-- ============================================================================
-- Migración: Excluir de prenómina a trabajadores con contrato por tiempo determinado vencido
-- Resuelve:
-- 1. Función pura public.prenomina_contract_is_expired para detectar contratos
--    DETERMINADO vigentes cuyo end_date ya venció respecto del período y fecha de Cuba.
-- 2. Actualización de public.prenomina_refresh_workers para:
--    - Resolver employment_contracts (por assignment_id o fallback worker_id si es NULL)
--      junto a employment_contract_types.code.
--    - Excluir asignaciones con contrato determinado vencido al enlazar, actualizar e insertar.
--    - Eliminar de períodos en BORRADOR los registros existentes cuyo contrato venció.
--    - Limitar la ventana efectiva del mes hasta end_date si el determinado vence en el mes
--      (cuando aún no está vencido a la fecha actual).
-- 3. Extensión de handle_worker_prenomina_auto_refresh() + trigger sobre
--    public.employment_contracts para refrescar prenóminas en BORRADOR tras renovaciones
--    o cambios contractuales.
-- 4. Recálculo inmediato de todos los períodos en BORRADOR.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prenomina_contract_is_expired(
    p_contract_type_code text,
    p_is_current boolean,
    p_end_date date,
    p_actual_end_date date,
    p_assignment_end_date date,
    p_month_start date,
    p_month_end date
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$
  SELECT (
    p_actual_end_date IS NOT NULL
    AND p_actual_end_date < p_month_start
  ) OR (
    COALESCE(p_is_current, false) = true
    AND p_actual_end_date IS NULL
    AND p_assignment_end_date IS NULL
    AND upper(btrim(COALESCE(p_contract_type_code, ''))) = 'DETERMINADO'
    AND p_end_date IS NOT NULL
    AND (
      p_end_date < p_month_start
      OR p_end_date < LEAST(p_month_end, public.cuba_current_date())
    )
  );
$function$;

GRANT EXECUTE ON FUNCTION public.prenomina_contract_is_expired(text, boolean, date, date, date, date, date) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.prenomina_contract_is_expired(text, boolean, date, date, date, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_contract_is_expired(text, boolean, date, date, date, date, date) TO service_role;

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
BEGIN
    SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Período de prenómina no encontrado'; END IF;
    IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina';
    END IF;
    IF v_period.status <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
    END IF;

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

    -- Actualizar registros existentes con snapshots y cálculos correctos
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
            CASE WHEN sg.id IS NOT NULL
                 THEN (
                   SELECT pr.eff_scale_amount
                   FROM public.prenomina_prorated_scale_salary(
                     sg.id,
                     win.eff_start,
                     win.eff_end,
                     calc.proposed_days,
                     COALESCE(p.daily_hours, 8)
                   ) pr
                 )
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
        cla_day_enabled = CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        cla_day_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        cla_night_enabled = CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        cla_night1_start = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_end = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night1_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        cla_night2_start = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_end = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        cla_night2_hourly_rate = CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
            THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        period_active_start = win.eff_start,
        period_active_end = win.eff_end,
        max_worked_days = win.max_active_days,
        absence_days_in_period = calc.absence_days,
        proposed_worked_days = calc.proposed_days,
        worked_days = CASE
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
                    SELECT count(*)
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
                        CASE
                          WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id) THEN
                            EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                          ELSE
                            extract(isodow from g.d) BETWEEN 1 AND 5
                        END
                      )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT count(*) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE win.eff_start <= win.eff_end
              AND (
                CASE
                  WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id) THEN
                    EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                  ELSE
                    extract(isodow from g.d) BETWEEN 1 AND 5
                END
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

    -- Insertar nuevas asignaciones que faltan (excluyendo contratos determinados vencidos)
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
            CASE WHEN sg.id IS NOT NULL
                 THEN (
                   SELECT pr.eff_scale_amount
                   FROM public.prenomina_prorated_scale_salary(
                     sg.id,
                     win.eff_start,
                     win.eff_end,
                     calc.proposed_days,
                     COALESCE(p.daily_hours, 8)
                   ) pr
                 )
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
        calc.proposed_days, win.eff_start, win.eff_end, win.max_active_days, calc.absence_days, calc.proposed_days, false,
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
        CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_day_enabled, false) ELSE false END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_day_enabled, false) THEN j.cla_day_hourly_rate ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) THEN coalesce(j.cla_night_enabled, false) ELSE false END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.hourly_rate FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 1) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.start_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
             THEN (SELECT s.end_time FROM public.organization_job_cla_night_segments s WHERE s.organization_job_id = j.id AND s.segment_order = 2) ELSE NULL END,
        CASE WHEN coalesce(j.has_abnormal_conditions, false) AND coalesce(j.cla_night_enabled, false)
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
                    SELECT count(*)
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
                        CASE
                          WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id) THEN
                            EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                          ELSE
                            extract(isodow from g.d) BETWEEN 1 AND 5
                        END
                      )
                )
            )::numeric(10,2) AS max_active_days
    ) win
    CROSS JOIN LATERAL (
        SELECT
            coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
            GREATEST(0, win.max_active_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_days
        FROM (
            SELECT count(*) AS cnt
            FROM generate_series(win.eff_start, win.eff_end, interval '1 day') AS g(d)
            WHERE win.eff_start <= win.eff_end
              AND (
                CASE
                  WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id) THEN
                    EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                  ELSE
                    extract(isodow from g.d) BETWEEN 1 AND 5
                END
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
    PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
    RETURN v_added;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO service_role;

-- Extender handle_worker_prenomina_auto_refresh para reaccionar a cambios contractuales
CREATE OR REPLACE FUNCTION public.handle_worker_prenomina_auto_refresh()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_entity_id uuid;
    v_period record;
BEGIN
    IF TG_TABLE_NAME = 'workers' THEN
        v_entity_id := NEW.organization_entity_id;
    ELSIF TG_TABLE_NAME = 'worker_position_assignments' THEN
        SELECT organization_entity_id INTO v_entity_id
        FROM public.organization_positions
        WHERE id = NEW.position_id;

        IF v_entity_id IS NULL THEN
            SELECT w.organization_entity_id INTO v_entity_id
            FROM public.workers w
            WHERE w.id = NEW.worker_id;
        END IF;
    ELSIF TG_TABLE_NAME = 'employment_contracts' THEN
        v_entity_id := NEW.organization_entity_id;

        IF v_entity_id IS NULL THEN
            SELECT w.organization_entity_id INTO v_entity_id
            FROM public.workers w
            WHERE w.id = NEW.worker_id;
        END IF;
    END IF;

    IF v_entity_id IS NOT NULL THEN
        FOR v_period IN
            SELECT id FROM public.prenomina_periods
            WHERE organization_entity_id = v_entity_id
              AND status = 'BORRADOR'
        LOOP
            PERFORM public.prenomina_refresh_workers(v_period.id);
        END LOOP;
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS contract_prenomina_auto_refresh_trg ON public.employment_contracts;
CREATE TRIGGER contract_prenomina_auto_refresh_trg
    AFTER INSERT OR UPDATE OF is_current, end_date, actual_end_date, contract_type_id, salary_amount, salary_currency_code ON public.employment_contracts
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_worker_prenomina_auto_refresh();

-- Refrescar períodos en BORRADOR existentes para depurar contratos determinados vencidos
DO $$
DECLARE
  v_period record;
BEGIN
  FOR v_period IN
    SELECT id FROM public.prenomina_periods
    WHERE status = 'BORRADOR'
  LOOP
    PERFORM public.prenomina_refresh_workers(v_period.id);
  END LOOP;
END $$;
