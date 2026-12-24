-- =============================================================================
-- MIGRATION: 20261223000001_regular_prenomina_exclude_holidays.sql
-- Punto 4.3 (Prenómina ordinaria `REGULAR`):
--   1. Excluye los feriados de `public.entity_annual_holidays` de la entidad en
--      `max_worked_days`, `absence_days_in_period` y `proposed_worked_days`,
--      tanto en el UPDATE como en el INSERT de `prenomina_refresh_workers` y en
--      `prenomina_upsert_inputs`.
--   2. Garantiza que un feriado dentro de vacaciones o certificado médico no se
--      descuente dos veces (también se excluye en el cálculo de ausencias `ab`).
--   3. Mantiene intactos `HOLIDAY`, saldos de vacaciones y períodos `CERRADA`.
--   4. Recalcula únicamente borradores (`BORRADOR`) de tipo `REGULAR`.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers(p_period_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_period public.prenomina_periods%ROWTYPE;
    v_scale_id uuid;
    v_month_start date;
    v_month_end date;
    v_added integer := 0;
    v_is_holiday_period boolean := false;
BEGIN
    SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
    IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
    END IF;
    IF v_period.status <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
    END IF;

    v_is_holiday_period := (COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY');
    v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
    v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
    v_scale_id := public.resolve_salary_scale_for_entity(v_period.organization_entity_id);

    -- Enlazar filas sin assignment_id cuando existe una sola asignación válida no vencida
    UPDATE public.prenomina_worker_entries e
    SET assignment_id = a.id, employment_contract_id = c.id, updated_at = now()
    FROM public.worker_position_assignments a
    JOIN public.workers w ON w.id = a.worker_id
    LEFT JOIN LATERAL (
        SELECT
            c1.id,
            c1.is_current,
            c1.end_date,
            c1.actual_end_date,
            ct.code AS contract_type_code
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
            c1.assignment_id = a.id
            OR (c1.assignment_id IS NULL AND c1.worker_id = a.worker_id AND a.is_current = true)
        )
        ORDER BY
            CASE WHEN c1.assignment_id = a.id THEN 0 ELSE 1 END ASC,
            c1.is_current DESC,
            c1.start_date DESC,
            c1.created_at DESC
        LIMIT 1
    ) c ON true
    WHERE e.period_id = v_period.id
      AND e.assignment_id IS NULL
      AND a.worker_id = e.worker_id
      AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
      AND a.start_date <= v_month_end
      AND (COALESCE(a.end_date, a.scheduled_separation_date) IS NULL OR COALESCE(a.end_date, a.scheduled_separation_date) >= v_month_start)
      AND NOT (
        c.id IS NOT NULL
        AND public.prenomina_contract_is_expired(
            c.contract_type_code,
            c.is_current,
            c.end_date,
            c.actual_end_date,
            COALESCE(a.end_date, a.scheduled_separation_date),
            v_month_start,
            v_month_end
        )
      )
      AND (
        SELECT count(*)
        FROM public.worker_position_assignments a2
        WHERE a2.worker_id = e.worker_id
          AND a2.start_date <= v_month_end
          AND (COALESCE(a2.end_date, a2.scheduled_separation_date) IS NULL OR COALESCE(a2.end_date, a2.scheduled_separation_date) >= v_month_start)
      ) = 1
      AND NOT EXISTS (
        SELECT 1 FROM public.prenomina_worker_entries x
        WHERE x.period_id = e.period_id AND x.assignment_id = a.id AND x.id <> e.id
      );

    -- Actualizar registros existentes (para REGULAR excluye feriados de max_active_days y absence_days)
    UPDATE public.prenomina_worker_entries e SET
        employment_contract_id = c.id,
        worker_name_snapshot = trim(concat_ws(' ', w.first_name, w.first_surname, w.second_surname)),
        identification_snapshot = w.identification,
        area_name_snapshot = ar.name,
        job_name_snapshot = j.name,
        position_name_snapshot = p.name,
        salary_group_id = sg.id,
        salary_group_sequence = sg.sequence_number,
        salary_scale_id = sg.salary_scale_id,
        salary_scale_amount = COALESCE(
            CASE WHEN sg.id IS NOT NULL THEN
                CASE WHEN v_is_holiday_period THEN
                    (SELECT r.amount FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                ELSE
                    (
                      SELECT pr.eff_scale_amount
                      FROM public.prenomina_prorated_scale_salary(
                        sg.id,
                        win.eff_start,
                        win.eff_end,
                        calc.proposed_days,
                        COALESCE(p.daily_hours, 8)
                      ) pr
                    )
                END
            ELSE NULL END,
            c.salary_amount
        ),
        salary_currency = COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (SELECT r.currency_code FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                 ELSE NULL END,
            c.salary_currency_code,
            'CUP'
        ),
        workday_hours = p.daily_hours,
        employment_start_date_snapshot = tn.start_date,
        tenure_reference_date = v_month_end,
        tenure_years = tn.years,
        tenure_months = tn.months_rem,
        tenure_total_months = CASE WHEN tn.years IS NULL THEN NULL ELSE (tn.years * 12 + tn.months_rem)::numeric(10,2) END,
        tenure_band_id = band.id,
        tenure_band_label = CASE
            WHEN band.id IS NOT NULL THEN
              CASE
                WHEN band.to_months IS NULL THEN 'Desde ' || trim(to_char(band.from_months, 'FM999999990')) || ' meses'
                ELSE trim(to_char(band.from_months, 'FM999999990')) || '–' || trim(to_char(band.to_months, 'FM999999990')) || ' meses'
              END
            WHEN tn.start_date IS NOT NULL AND (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'Menos del tramo inicial (0 CUP)'
            ELSE NULL
        END,
        tenure_base_amount = COALESCE(band.amount, 0),
        tenure_status = CASE
            WHEN tn.start_date IS NULL THEN 'NO_START_DATE'
            WHEN band.id IS NOT NULL THEN 'OK'
            WHEN (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'OK'
            ELSE 'NO_BAND'
        END,
        has_masters_degree_snapshot = coalesce(w.has_masters_degree, false),
        has_doctorate_degree_snapshot = coalesce(w.has_doctorate_degree, false),
        academic_category = ac.res->>'category',
        academic_monthly_amount = CASE WHEN ac.res->>'amount' IS NULL THEN NULL ELSE (ac.res->>'amount')::numeric END,
        academic_status = CASE
            WHEN ac.res->>'category' IS NULL THEN 'OK'
            WHEN ac.res->>'amount' IS NULL THEN 'NOT_CONFIGURED'
            ELSE 'OK' END,
        cla_day_enabled = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        cla_day_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        cla_night_enabled = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        cla_night1_start = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_end = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night2_start = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_end = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_hourly_rate = CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        period_active_start = win.eff_start,
        period_active_end = win.eff_end,
        max_worked_days = CASE WHEN v_is_holiday_period THEN e.max_worked_days ELSE win.max_active_days END,
        absence_days_in_period = CASE WHEN v_is_holiday_period THEN 0 ELSE calc.absence_days END,
        proposed_worked_days = CASE WHEN v_is_holiday_period THEN e.proposed_worked_days ELSE calc.proposed_days END,
        worked_days = CASE
            WHEN v_is_holiday_period THEN e.worked_days
            WHEN NOT e.worked_days_manual THEN calc.proposed_days
            ELSE LEAST(e.worked_days, win.max_active_days)
        END,
        updated_at = now()
    FROM public.worker_position_assignments a
    JOIN public.workers w ON w.id = a.worker_id
    JOIN public.organization_positions p ON p.id = a.position_id AND p.organization_entity_id = w.organization_entity_id
    LEFT JOIN public.organization_jobs j ON j.id = p.job_id
    LEFT JOIN public.organization_areas ar ON ar.id = j.area_id
    LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
    LEFT JOIN LATERAL (
        SELECT
            c1.id,
            c1.salary_amount,
            c1.salary_currency_code,
            c1.is_current,
            c1.end_date,
            c1.actual_end_date,
            ct.code AS contract_type_code
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
            c1.assignment_id = a.id
            OR (c1.assignment_id IS NULL AND c1.worker_id = a.worker_id AND a.is_current = true)
        )
        ORDER BY
            CASE WHEN c1.assignment_id = a.id THEN 0 ELSE 1 END ASC,
            c1.is_current DESC,
            c1.start_date DESC,
            c1.created_at DESC
        LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
        SELECT ep.hire_date, ep.separation_date
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = w.id
          AND ep.hire_date <= v_month_end
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, a.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1
    ) ep ON true
    CROSS JOIN LATERAL (
        SELECT
            GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) AS eff_start,
            LEAST(
                v_month_end,
                COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                COALESCE(c.actual_end_date, v_month_end),
                CASE
                    WHEN c.id IS NOT NULL
                     AND COALESCE(c.is_current, false) = true
                     AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                     AND c.end_date IS NOT NULL
                    THEN c.end_date
                    ELSE v_month_end
                END
            ) AS eff_end,
            GREATEST(
                0,
                (
                    SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0)
                    FROM generate_series(
                        GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)),
                        LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        ),
                        interval '1 day'
                    ) AS g(d)
                    WHERE GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) <= LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        )
                      AND (
                        v_is_holiday_period
                        OR NOT EXISTS (
                            SELECT 1
                            FROM public.entity_annual_holidays h
                            WHERE h.organization_entity_id = v_period.organization_entity_id
                              AND h.holiday_date = g.d::date
                        )
                      )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE NOT v_is_holiday_period
              AND win.eff_start <= win.eff_end
              AND NOT EXISTS (
                SELECT 1
                FROM public.entity_annual_holidays h
                WHERE h.organization_entity_id = v_period.organization_entity_id
                  AND h.holiday_date = g.d::date
              )
              AND (
                EXISTS (
                    SELECT 1 FROM public.worker_medical_certificates mc
                    WHERE mc.worker_id = w.id
                      AND g.d::date >= mc.start_date
                      AND g.d::date <= GREATEST(mc.start_date, (mc.return_date - 1))
                )
                OR EXISTS (
                    SELECT 1 FROM public.worker_vacations vv
                    WHERE vv.worker_id = w.id
                      AND vv.status <> 'CANCELLED'
                      AND g.d::date >= vv.start_date
                      AND g.d::date <= vv.end_date
                )
              )
        ) ab
    ) calc
    LEFT JOIN LATERAL (
        SELECT s.sd AS start_date,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('year', age(v_month_end, s.sd))::int END AS years,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('month', age(v_month_end, s.sd))::int END AS months_rem
        FROM (SELECT COALESCE(w.employment_start_date, ep.hire_date, w.hire_date) AS sd) s
    ) tn ON true
    LEFT JOIN LATERAL (
        SELECT t.* FROM public.tenure_payment_scales t
        WHERE tn.years IS NOT NULL AND t.organization_entity_id = v_period.organization_entity_id AND t.is_active = true
          AND (tn.years * 12 + tn.months_rem) >= t.from_months
          AND (t.to_months IS NULL OR (tn.years * 12 + tn.months_rem) < t.to_months)
        ORDER BY t.from_months DESC LIMIT 1
    ) band ON true
    LEFT JOIN LATERAL (
        SELECT public.resolve_academic_category_payment_for_flags(
            v_period.organization_entity_id,
            coalesce(w.has_masters_degree, false),
            coalesce(w.has_doctorate_degree, false)
        ) AS res
    ) ac ON true
    WHERE e.period_id = v_period.id
      AND e.assignment_id = a.id
      AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
      AND (ep.hire_date IS NULL OR ep.hire_date <= v_month_end)
      AND a.start_date <= v_month_end
      AND (COALESCE(a.end_date, a.scheduled_separation_date) IS NULL OR COALESCE(a.end_date, a.scheduled_separation_date) >= v_month_start)
      AND NOT (
        c.id IS NOT NULL
        AND public.prenomina_contract_is_expired(
            c.contract_type_code,
            c.is_current,
            c.end_date,
            c.actual_end_date,
            COALESCE(a.end_date, a.scheduled_separation_date),
            v_month_start,
            v_month_end
        )
      )
      AND win.eff_start <= win.eff_end;

    -- Eliminar asignaciones que ya no solapan el período o cuyo contrato determinado ya venció
    DELETE FROM public.prenomina_worker_entries e
    WHERE e.period_id = v_period.id
      AND (
        (e.assignment_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.worker_position_assignments va
            JOIN public.organization_positions vp ON vp.id = va.position_id
            JOIN public.workers vw ON vw.id = va.worker_id
            LEFT JOIN LATERAL (
                SELECT
                    c1.id,
                    c1.is_current,
                    c1.end_date,
                    c1.actual_end_date,
                    ct.code AS contract_type_code
                FROM public.employment_contracts c1
                JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
                WHERE (
                    c1.assignment_id = va.id
                    OR (c1.assignment_id IS NULL AND c1.worker_id = va.worker_id AND va.is_current = true)
                )
                ORDER BY
                    CASE WHEN c1.assignment_id = va.id THEN 0 ELSE 1 END ASC,
                    c1.is_current DESC,
                    c1.start_date DESC,
                    c1.created_at DESC
                LIMIT 1
            ) vc ON true
            WHERE va.id = e.assignment_id
              AND vp.organization_entity_id = e.organization_entity_id
              AND (vw.hire_date IS NULL OR vw.hire_date <= v_month_end)
              AND va.start_date <= v_month_end
              AND (COALESCE(va.end_date, va.scheduled_separation_date) IS NULL OR COALESCE(va.end_date, va.scheduled_separation_date) >= v_month_start)
              AND NOT (
                vc.id IS NOT NULL
                AND public.prenomina_contract_is_expired(
                    vc.contract_type_code,
                    vc.is_current,
                    vc.end_date,
                    vc.actual_end_date,
                    COALESCE(va.end_date, va.scheduled_separation_date),
                    v_month_start,
                    v_month_end
                )
              )
        ))
        OR
        (e.assignment_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM public.worker_position_assignments va
            JOIN public.organization_positions vp ON vp.id = va.position_id
            JOIN public.workers vw ON vw.id = va.worker_id
            LEFT JOIN LATERAL (
                SELECT
                    c1.id,
                    c1.is_current,
                    c1.end_date,
                    c1.actual_end_date,
                    ct.code AS contract_type_code
                FROM public.employment_contracts c1
                JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
                WHERE (
                    c1.assignment_id = va.id
                    OR (c1.assignment_id IS NULL AND c1.worker_id = va.worker_id AND va.is_current = true)
                )
                ORDER BY
                    CASE WHEN c1.assignment_id = va.id THEN 0 ELSE 1 END ASC,
                    c1.is_current DESC,
                    c1.start_date DESC,
                    c1.created_at DESC
                LIMIT 1
            ) vc ON true
            WHERE va.worker_id = e.worker_id
              AND vp.organization_entity_id = e.organization_entity_id
              AND (vw.hire_date IS NULL OR vw.hire_date <= v_month_end)
              AND va.start_date <= v_month_end
              AND (COALESCE(va.end_date, va.scheduled_separation_date) IS NULL OR COALESCE(va.end_date, va.scheduled_separation_date) >= v_month_start)
              AND NOT (
                vc.id IS NOT NULL
                AND public.prenomina_contract_is_expired(
                    vc.contract_type_code,
                    vc.is_current,
                    vc.end_date,
                    vc.actual_end_date,
                    COALESCE(va.end_date, va.scheduled_separation_date),
                    v_month_start,
                    v_month_end
                )
              )
        ))
      );

    -- Insertar nuevas asignaciones que faltan (para REGULAR excluye feriados de max_active_days y absence_days)
    INSERT INTO public.prenomina_worker_entries (
        period_id, organization_entity_id, worker_id, assignment_id, employment_contract_id,
        worker_name_snapshot, identification_snapshot, area_name_snapshot, job_name_snapshot, position_name_snapshot,
        salary_group_id, salary_group_sequence, salary_scale_id, salary_scale_amount, salary_currency, workday_hours,
        worked_days, period_active_start, period_active_end, max_worked_days, absence_days_in_period, proposed_worked_days, worked_days_manual,
        employment_start_date_snapshot, tenure_reference_date, tenure_years, tenure_months, tenure_total_months,
        tenure_band_id, tenure_band_label, tenure_base_amount, tenure_status,
        has_masters_degree_snapshot, has_doctorate_degree_snapshot, academic_category,
        academic_status, academic_monthly_amount,
        cla_day_enabled, cla_day_hourly_rate, cla_night_enabled,
        cla_night1_start, cla_night1_end, cla_night1_hourly_rate,
        cla_night2_start, cla_night2_end, cla_night2_hourly_rate
    )
    SELECT v_period.id, v_period.organization_entity_id, w.id, a.id, c.id,
        trim(concat_ws(' ', w.first_name, w.first_surname, w.second_surname)), w.identification,
        ar.name, j.name, p.name, sg.id, sg.sequence_number, sg.salary_scale_id,
        COALESCE(
            CASE WHEN sg.id IS NOT NULL THEN
                CASE WHEN v_is_holiday_period THEN
                    (SELECT r.amount FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                ELSE
                    (
                      SELECT pr.eff_scale_amount
                      FROM public.prenomina_prorated_scale_salary(
                        sg.id,
                        win.eff_start,
                        win.eff_end,
                        calc.proposed_days,
                        COALESCE(p.daily_hours, 8)
                      ) pr
                    )
                END
            ELSE NULL END,
            c.salary_amount
        ),
        COALESCE(
            CASE WHEN sg.id IS NOT NULL
                 THEN (SELECT r.currency_code FROM public.resolve_salary_group_value(sg.id, win.eff_end) r)
                 ELSE NULL END,
            c.salary_currency_code,
            'CUP'
        ),
        p.daily_hours,
        CASE WHEN v_is_holiday_period THEN 0 ELSE calc.proposed_days END,
        win.eff_start,
        win.eff_end,
        CASE WHEN v_is_holiday_period THEN NULL ELSE win.max_active_days END,
        CASE WHEN v_is_holiday_period THEN 0 ELSE calc.absence_days END,
        CASE WHEN v_is_holiday_period THEN 0 ELSE calc.proposed_days END,
        false,
        tn.start_date, v_month_end, tn.years, tn.months_rem,
        CASE WHEN tn.years IS NULL THEN NULL ELSE (tn.years * 12 + tn.months_rem)::numeric(10,2) END,
        band.id,
        CASE
            WHEN band.id IS NOT NULL THEN
              CASE
                WHEN band.to_months IS NULL THEN 'Desde ' || trim(to_char(band.from_months, 'FM999999990')) || ' meses'
                ELSE trim(to_char(band.from_months, 'FM999999990')) || '–' || trim(to_char(band.to_months, 'FM999999990')) || ' meses'
              END
            WHEN tn.start_date IS NOT NULL AND (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'Menos del tramo inicial (0 CUP)'
            ELSE NULL
        END,
        COALESCE(band.amount, 0),
        CASE
            WHEN tn.start_date IS NULL THEN 'NO_START_DATE'
            WHEN band.id IS NOT NULL THEN 'OK'
            WHEN (COALESCE(tn.years, 0) * 12 + COALESCE(tn.months_rem, 0)) < COALESCE((
              SELECT min(tmin.from_months) FROM public.tenure_payment_scales tmin
              WHERE tmin.organization_entity_id = v_period.organization_entity_id AND tmin.is_active = true
            ), 0) THEN 'OK'
            ELSE 'NO_BAND'
        END,
        coalesce(w.has_masters_degree, false), coalesce(w.has_doctorate_degree, false),
        ac.res->>'category',
        CASE WHEN ac.res->>'category' IS NULL THEN 'OK'
             WHEN ac.res->>'amount' IS NULL THEN 'NOT_CONFIGURED'
             ELSE 'OK' END,
        CASE WHEN ac.res->>'amount' IS NULL THEN NULL ELSE (ac.res->>'amount')::numeric END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN NOT v_is_holiday_period AND coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END
    FROM public.workers w
    JOIN public.worker_position_assignments a ON a.worker_id = w.id
    JOIN public.organization_positions p ON p.id = a.position_id AND p.organization_entity_id = w.organization_entity_id
    LEFT JOIN public.organization_jobs j ON j.id = p.job_id
    LEFT JOIN public.organization_areas ar ON ar.id = j.area_id
    LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
    LEFT JOIN LATERAL (
        SELECT
            c1.id,
            c1.salary_amount,
            c1.salary_currency_code,
            c1.is_current,
            c1.end_date,
            c1.actual_end_date,
            ct.code AS contract_type_code
        FROM public.employment_contracts c1
        JOIN public.employment_contract_types ct ON ct.id = c1.contract_type_id
        WHERE (
            c1.assignment_id = a.id
            OR (c1.assignment_id IS NULL AND c1.worker_id = a.worker_id AND a.is_current = true)
        )
        ORDER BY
            CASE WHEN c1.assignment_id = a.id THEN 0 ELSE 1 END ASC,
            c1.is_current DESC,
            c1.start_date DESC,
            c1.created_at DESC
        LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
        SELECT ep.hire_date, ep.separation_date
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = w.id
          AND ep.hire_date <= v_month_end
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, a.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1
    ) ep ON true
    CROSS JOIN LATERAL (
        SELECT
            GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) AS eff_start,
            LEAST(
                v_month_end,
                COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                COALESCE(c.actual_end_date, v_month_end),
                CASE
                    WHEN c.id IS NOT NULL
                     AND COALESCE(c.is_current, false) = true
                     AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                     AND c.end_date IS NOT NULL
                    THEN c.end_date
                    ELSE v_month_end
                END
            ) AS eff_end,
            GREATEST(
                0,
                (
                    SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0)
                    FROM generate_series(
                        GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)),
                        LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        ),
                        interval '1 day'
                    ) AS g(d)
                    WHERE GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) <= LEAST(
                            v_month_end,
                            COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_month_end),
                            COALESCE(c.actual_end_date, v_month_end),
                            CASE
                                WHEN c.id IS NOT NULL
                                 AND COALESCE(c.is_current, false) = true
                                 AND upper(btrim(COALESCE(c.contract_type_code, ''))) = 'DETERMINADO'
                                 AND c.end_date IS NOT NULL
                                THEN c.end_date
                                ELSE v_month_end
                            END
                        )
                      AND (
                        v_is_holiday_period
                        OR NOT EXISTS (
                            SELECT 1
                            FROM public.entity_annual_holidays h
                            WHERE h.organization_entity_id = v_period.organization_entity_id
                              AND h.holiday_date = g.d::date
                        )
                      )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT COALESCE(SUM(public.position_weekday_day_weight(a.position_id, extract(isodow from g.d)::int, true)), 0) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE NOT v_is_holiday_period
              AND win.eff_start <= win.eff_end
              AND NOT EXISTS (
                SELECT 1
                FROM public.entity_annual_holidays h
                WHERE h.organization_entity_id = v_period.organization_entity_id
                  AND h.holiday_date = g.d::date
              )
              AND (
                EXISTS (
                    SELECT 1 FROM public.worker_medical_certificates mc
                    WHERE mc.worker_id = w.id
                      AND g.d::date >= mc.start_date
                      AND g.d::date <= GREATEST(mc.start_date, (mc.return_date - 1))
                )
                OR EXISTS (
                    SELECT 1 FROM public.worker_vacations vv
                    WHERE vv.worker_id = w.id
                      AND vv.status <> 'CANCELLED'
                      AND g.d::date >= vv.start_date
                      AND g.d::date <= vv.end_date
                )
              )
        ) ab
    ) calc
    LEFT JOIN LATERAL (
        SELECT s.sd AS start_date,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('year', age(v_month_end, s.sd))::int END AS years,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_month_end THEN date_part('month', age(v_month_end, s.sd))::int END AS months_rem
        FROM (SELECT COALESCE(w.employment_start_date, ep.hire_date, w.hire_date) AS sd) s
    ) tn ON true
    LEFT JOIN LATERAL (
        SELECT t.* FROM public.tenure_payment_scales t
        WHERE tn.years IS NOT NULL AND t.organization_entity_id = v_period.organization_entity_id AND t.is_active = true
          AND (tn.years * 12 + tn.months_rem) >= t.from_months
          AND (t.to_months IS NULL OR (tn.years * 12 + tn.months_rem) < t.to_months)
        ORDER BY t.from_months DESC LIMIT 1
    ) band ON true
    LEFT JOIN LATERAL (
        SELECT public.resolve_academic_category_payment_for_flags(
            v_period.organization_entity_id,
            coalesce(w.has_masters_degree, false),
            coalesce(w.has_doctorate_degree, false)
        ) AS res
    ) ac ON true
    WHERE w.organization_entity_id = v_period.organization_entity_id
      AND (w.hire_date IS NULL OR w.hire_date <= v_month_end)
      AND (ep.hire_date IS NULL OR ep.hire_date <= v_month_end)
      AND a.start_date <= v_month_end
      AND (COALESCE(a.end_date, a.scheduled_separation_date) IS NULL OR COALESCE(a.end_date, a.scheduled_separation_date) >= v_month_start)
      AND NOT (
        c.id IS NOT NULL
        AND public.prenomina_contract_is_expired(
            c.contract_type_code,
            c.is_current,
            c.end_date,
            c.actual_end_date,
            COALESCE(a.end_date, a.scheduled_separation_date),
            v_month_start,
            v_month_end
        )
      )
      AND win.eff_start <= win.eff_end
      AND NOT EXISTS (
        SELECT 1 FROM public.prenomina_worker_entries x
        WHERE x.period_id = v_period.id AND x.assignment_id = a.id
      );

    GET DIAGNOSTICS v_added = ROW_COUNT;

    -- Si es prenómina de días feriados, sincronizar `prenomina_holiday_entries`
    IF v_is_holiday_period THEN
      DELETE FROM public.prenomina_holiday_entries he
      WHERE he.period_id = v_period.id
        AND NOT EXISTS (
          SELECT 1
          FROM public.entity_annual_holidays h
          JOIN public.prenomina_worker_entries e ON e.id = he.worker_entry_id
          WHERE h.organization_entity_id = v_period.organization_entity_id
            AND h.holiday_year = v_period.period_year
            AND extract(month FROM h.holiday_date)::int = v_period.period_month
            AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
            AND h.holiday_date = he.holiday_date
            AND (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
            AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
        );

      UPDATE public.prenomina_holiday_entries he SET
        holiday_id = h.id,
        holiday_name_snapshot = h.name,
        day_weight = COALESCE(
          public.position_weekday_day_weight(
            (SELECT a2.position_id FROM public.prenomina_worker_entries e2 JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id WHERE e2.id = he.worker_entry_id),
            extract(isodow from he.holiday_date)::int,
            true
          ),
          1.0
        ),
        daily_hours = CASE
          WHEN COALESCE(he.daily_hours_manual, false) THEN he.daily_hours
          ELSE public.position_date_scheduled_hours(
            (SELECT a2.position_id FROM public.prenomina_worker_entries e2 JOIN public.worker_position_assignments a2 ON a2.id = e2.assignment_id WHERE e2.id = he.worker_entry_id),
            he.holiday_date,
            COALESCE((SELECT e2.workday_hours FROM public.prenomina_worker_entries e2 WHERE e2.id = he.worker_entry_id), 8)
          )
        END,
        updated_at = now()
      FROM public.entity_annual_holidays h
      WHERE he.period_id = v_period.id
        AND h.organization_entity_id = v_period.organization_entity_id
        AND h.holiday_date = he.holiday_date;

      INSERT INTO public.prenomina_holiday_entries (
        period_id, worker_entry_id, organization_entity_id, holiday_id,
        holiday_date, holiday_name_snapshot,
        worked, pay_if_not_worked, payment_multiplier,
        pay_tenure, tenure_multiplier, day_weight, daily_hours, daily_hours_manual
      )
      SELECT
        v_period.id,
        e.id,
        v_period.organization_entity_id,
        h.id,
        h.holiday_date,
        h.name,
        false,
        true,
        1,
        false,
        1,
        public.position_weekday_day_weight(a.position_id, extract(isodow from h.holiday_date)::int, true),
        public.position_date_scheduled_hours(
          a.position_id,
          h.holiday_date,
          COALESCE(e.workday_hours, p.daily_hours, 8)
        ),
        false
      FROM public.prenomina_worker_entries e
      LEFT JOIN public.worker_position_assignments a ON a.id = e.assignment_id
      LEFT JOIN public.organization_positions p ON p.id = a.position_id
      JOIN public.entity_annual_holidays h
        ON h.organization_entity_id = v_period.organization_entity_id
       AND h.holiday_year = v_period.period_year
       AND extract(month FROM h.holiday_date)::int = v_period.period_month
       AND (v_period.holiday_ids IS NULL OR h.id = ANY(v_period.holiday_ids))
      WHERE e.period_id = v_period.id
        AND (e.period_active_start IS NULL OR h.holiday_date >= e.period_active_start)
        AND (e.period_active_end IS NULL OR h.holiday_date <= e.period_active_end)
        AND NOT EXISTS (
          SELECT 1 FROM public.prenomina_holiday_entries x
          WHERE x.worker_entry_id = e.id AND x.holiday_date = h.holiday_date
        );
    END IF;

    PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
    RETURN v_added;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION public.prenomina_upsert_inputs(
  p_entry_id uuid,
  p_worked_days numeric,
  p_salary_scale_amount numeric,
  p_workday_hours numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_entry public.prenomina_worker_entries%ROWTYPE;
  v_period public.prenomina_periods%ROWTYPE;
  v_month_start date;
  v_month_end date;
  v_days_in_month numeric;
  v_max_active_days numeric;
  v_asgn_start date;
  v_asgn_end date;
  v_hire_date date;
  v_sep_date date;
  v_eff_start date;
  v_eff_end date;
  v_position_id uuid;
BEGIN
  SELECT * INTO v_entry FROM public.prenomina_worker_entries WHERE id = p_entry_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Registro de prenómina no encontrado'; END IF;
  SELECT * INTO v_period FROM public.prenomina_periods WHERE id = v_entry.period_id;
  IF NOT public.can_access_entity(v_period.organization_entity_id, 'prenomina.manage') THEN
    RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
  END IF;
  IF v_period.status <> 'BORRADOR' THEN
    RAISE EXCEPTION 'La prenómina está cerrada y no puede editarse';
  END IF;
  IF COALESCE(v_period.period_type, 'REGULAR') = 'HOLIDAY' THEN
    RAISE EXCEPTION 'En prenómina de días feriados la captura se realiza desde la configuración de feriados';
  END IF;
  IF coalesce(p_worked_days, 0) < 0 THEN
    RAISE EXCEPTION 'Los días trabajados no pueden ser negativos';
  END IF;

  v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
  v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
  v_days_in_month := extract(day from v_month_end)::numeric;

  IF coalesce(p_worked_days, 0) > v_days_in_month THEN
    RAISE EXCEPTION 'Los días trabajados (%) no pueden superar los días del mes (%)',
      p_worked_days, v_days_in_month;
  END IF;

  IF v_entry.assignment_id IS NOT NULL THEN
    SELECT a.start_date, COALESCE(a.end_date, a.scheduled_separation_date), a.position_id
      INTO v_asgn_start, v_asgn_end, v_position_id
    FROM public.worker_position_assignments a
    WHERE a.id = v_entry.assignment_id;
  END IF;

  SELECT ep.hire_date, ep.separation_date
    INTO v_hire_date, v_sep_date
  FROM public.worker_employment_periods ep
  WHERE ep.worker_id = v_entry.worker_id
    AND ep.hire_date <= coalesce(v_asgn_end, v_month_end)
    AND (ep.separation_date IS NULL OR ep.separation_date >= coalesce(v_asgn_start, v_month_start))
  ORDER BY ep.hire_date DESC
  LIMIT 1;

  IF v_hire_date IS NULL THEN
    SELECT w.hire_date INTO v_hire_date FROM public.workers w WHERE w.id = v_entry.worker_id;
  END IF;

  v_eff_start := greatest(
    v_month_start,
    coalesce(v_asgn_start, v_hire_date, v_month_start),
    coalesce(v_hire_date, v_asgn_start, v_month_start)
  );
  v_eff_end := least(v_month_end, coalesce(v_asgn_end, v_sep_date, v_month_end));

  IF v_eff_start > v_eff_end THEN
    v_max_active_days := 0;
  ELSE
    SELECT COALESCE(SUM(public.position_weekday_day_weight(v_position_id, extract(isodow from g.d)::int, true)), 0)::numeric(10,2)
    INTO v_max_active_days
    FROM generate_series(v_eff_start, v_eff_end, interval '1 day') g(d)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.entity_annual_holidays h
      WHERE h.organization_entity_id = v_period.organization_entity_id
        AND h.holiday_date = g.d::date
    );
  END IF;

  IF coalesce(p_worked_days, 0) > v_max_active_days THEN
    RAISE EXCEPTION 'Los días trabajados (%) no pueden superar los días de alta del trabajador en el período (%)',
      p_worked_days, v_max_active_days;
  END IF;

  IF p_salary_scale_amount IS NOT NULL AND p_salary_scale_amount < 0 THEN
    RAISE EXCEPTION 'El salario escala no puede ser negativo';
  END IF;
  IF p_workday_hours IS NOT NULL AND p_workday_hours <= 0 THEN
    RAISE EXCEPTION 'La jornada debe ser mayor que cero';
  END IF;

  UPDATE public.prenomina_worker_entries SET
    worked_days = coalesce(p_worked_days, 0),
    worked_days_manual = (coalesce(p_worked_days, 0) <> coalesce(proposed_worked_days, -1)),
    max_worked_days = v_max_active_days,
    period_active_start = v_eff_start,
    period_active_end = v_eff_end,
    salary_scale_amount = p_salary_scale_amount,
    workday_hours = p_workday_hours,
    updated_at = now()
  WHERE id = p_entry_id;

  PERFORM public.prenomina_recalc_entry(p_entry_id);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prenomina_upsert_inputs(uuid, numeric, numeric, numeric) TO authenticated, service_role;

-- Recalcular solo borradores REGULAR existentes (no toca CERRADA ni HOLIDAY)
DO $$
DECLARE
  v_period record;
BEGIN
  FOR v_period IN
    SELECT id FROM public.prenomina_periods
    WHERE status = 'BORRADOR'
      AND COALESCE(period_type, 'REGULAR') = 'REGULAR'
  LOOP
    PERFORM public.prenomina_refresh_workers(v_period.id);
  END LOOP;
END $$;

COMMIT;
