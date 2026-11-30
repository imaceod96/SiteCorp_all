-- ============================================================================
-- Migración: Corregir cálculo de días propuestos y laborables en prenómina
-- Basado estrictamente en los días laborables configurados en el puesto (position_schedule_segments).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.prenomina_refresh_workers(p_period_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_period public.prenomina_periods%ROWTYPE;
    v_month_start date;
    v_month_end date;
    v_ref date;
    v_today date := public.cuba_current_date();
    v_scale_id uuid;
    v_added integer := 0;
BEGIN
    SELECT * INTO v_period FROM public.prenomina_periods WHERE id = p_period_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Período de prenómina no encontrado';
    END IF;

    IF NOT public.can_manage_prenomina(v_period.organization_entity_id) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina de esta entidad';
    END IF;

    IF v_period.status <> 'BORRADOR' THEN
        RAISE EXCEPTION 'La prenómina está cerrada y no puede actualizarse';
    END IF;

    v_month_start := make_date(v_period.period_year, v_period.period_month, 1);
    v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
    v_ref := LEAST(v_today, v_month_end);

    IF v_month_start > v_today THEN
        RETURN 0;
    END IF;

    v_scale_id := public.resolve_salary_scale_for_entity(v_period.organization_entity_id);

    INSERT INTO public.prenomina_worker_entries (
        period_id, worker_id, assignment_id, organization_entity_id,
        first_name, first_surname, second_surname, identification,
        position_name, area_name, occupational_category,
        salary_group_id, salary_group_sequence, salary_scale_id,
        salary_scale_amount, salary_currency_code, workday_hours,
        worked_days, period_active_start, period_active_end,
        max_worked_days, absence_days, proposed_worked_days, worked_days_manual,
        employment_start_date, reference_date, tenure_years, tenure_months_rem,
        tenure_months_total, tenure_scale_id, tenure_band_label, tenure_base_amount,
        tenure_status, has_masters_degree, has_doctorate_degree,
        academic_category_name, academic_status, academic_monthly_amount,
        cla_day_enabled, cla_day_hourly_rate,
        cla_night_enabled, cla_night1_start, cla_night1_end, cla_night1_hourly_rate,
        cla_night2_start, cla_night2_end, cla_night2_hourly_rate
    )
    SELECT
        v_period.id,
        w.id,
        a.id,
        w.organization_entity_id,
        w.first_name,
        w.first_surname,
        w.second_surname,
        w.identification,
        p.name,
        ar.name,
        oc.name,
        sg.id,
        sg.sequence_number,
        COALESCE(sg.salary_scale_id, v_scale_id),
        COALESCE(
            CASE WHEN sg.salary_scale_id IS NOT NULL AND sg.salary_scale_id = v_scale_id
                 THEN (SELECT r.amount FROM public.resolve_salary_group_value(sg.id, LEAST(v_ref, win.eff_end)) r)
                 ELSE NULL END,
            c.salary_amount
        ),
        COALESCE(
            CASE WHEN sg.salary_scale_id IS NOT NULL AND sg.salary_scale_id = v_scale_id
                 THEN (SELECT r.currency_code FROM public.resolve_salary_group_value(sg.id, LEAST(v_ref, win.eff_end)) r)
                 ELSE NULL END,
            c.salary_currency_code,
            'CUP'
        ),
        p.daily_hours,
        calc.proposed_days,
        win.eff_start,
        win.eff_end,
        win.max_active_days,
        calc.absence_days,
        calc.proposed_days,
        false,
        tn.start_date,
        v_ref,
        tn.years,
        tn.months_rem,
        CASE WHEN tn.years IS NULL THEN NULL ELSE (tn.years * 12 + tn.months_rem)::numeric(10,2) END,
        band.id,
        CASE WHEN band.id IS NULL THEN NULL
             WHEN band.to_months IS NULL THEN 'Desde ' || trim(to_char(band.from_months, 'FM999999990')) || ' meses'
             ELSE trim(to_char(band.from_months, 'FM999999990')) || '–' || trim(to_char(band.to_months, 'FM999999990')) || ' meses' END,
        band.amount,
        CASE WHEN tn.start_date IS NULL THEN 'NO_START_DATE' WHEN band.id IS NULL THEN 'NO_BAND' ELSE 'OK' END,
        coalesce(w.has_masters_degree, false),
        coalesce(w.has_doctorate_degree, false),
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
    LEFT JOIN public.occupational_categories oc ON oc.id = j.occupational_category_id
    LEFT JOIN public.salary_groups sg ON sg.id = j.salary_group_id
    LEFT JOIN LATERAL (
        SELECT c1.id, c1.salary_amount, c1.salary_currency_code
        FROM public.employment_contracts c1
        WHERE c1.assignment_id = a.id
        ORDER BY c1.is_current DESC, c1.created_at DESC
        LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
        SELECT ep.hire_date, ep.separation_date
        FROM public.worker_employment_periods ep
        WHERE ep.worker_id = w.id
          AND ep.hire_date <= LEAST(v_ref, v_today, COALESCE(a.end_date, a.scheduled_separation_date, v_ref))
          AND (ep.separation_date IS NULL OR ep.separation_date >= GREATEST(v_month_start, a.start_date))
        ORDER BY ep.hire_date DESC
        LIMIT 1
    ) ep ON true
    CROSS JOIN LATERAL (
        SELECT
            GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) AS eff_start,
            LEAST(v_ref, COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_ref)) AS eff_end,
            GREATEST(
                0,
                (
                    SELECT count(*)
                    FROM generate_series(
                        GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)),
                        LEAST(v_ref, COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_ref)),
                        interval '1 day'
                    ) AS g(d)
                    WHERE GREATEST(v_month_start, a.start_date, COALESCE(ep.hire_date, a.start_date)) <= LEAST(v_ref, COALESCE(a.end_date, a.scheduled_separation_date, ep.separation_date, v_ref))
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
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_ref THEN date_part('year', age(v_ref, s.sd))::int END AS years,
               CASE WHEN s.sd IS NOT NULL AND s.sd <= v_ref THEN date_part('month', age(v_ref, s.sd))::int END AS months_rem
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
      AND (w.hire_date IS NULL OR w.hire_date <= v_today)
      AND (ep.hire_date IS NULL OR ep.hire_date <= v_today)
      AND a.start_date <= v_ref
      AND (COALESCE(a.end_date, a.scheduled_separation_date) IS NULL OR COALESCE(a.end_date, a.scheduled_separation_date) >= v_month_start)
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
