-- ============================================================================
-- Migración: Corrección integral de funciones de Prenómina (create_period, refresh_workers, can_manage_prenomina)
-- ============================================================================

-- 1. Función can_manage_prenomina robusta
CREATE OR REPLACE FUNCTION public.can_manage_prenomina(p_entity_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
  SELECT public.can_access_entity(p_entity_id, 'prenomina.manage')
      OR public.can_access_entity(p_entity_id, 'workers.manage')
      OR public.can_access_entity(p_entity_id, 'prenomina.view');
$function$;

GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_prenomina(uuid) TO service_role;

-- 2. Función prenomina_create_period faltante (clave para abrir períodos y cargar trabajadores)
CREATE OR REPLACE FUNCTION public.prenomina_create_period(
    p_entity_id uuid,
    p_year integer,
    p_month integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
DECLARE
    v_period_id uuid;
    v_company_client_id uuid;
BEGIN
    IF NOT public.can_manage_prenomina(p_entity_id) THEN
        RAISE EXCEPTION 'Sin permiso para gestionar la prenómina de esta entidad';
    END IF;

    SELECT company_client_id INTO v_company_client_id
    FROM public.organization_entities
    WHERE id = p_entity_id;

    SELECT id INTO v_period_id
    FROM public.prenomina_periods
    WHERE organization_entity_id = p_entity_id
      AND period_year = p_year
      AND period_month = p_month
    LIMIT 1;

    IF v_period_id IS NULL THEN
        INSERT INTO public.prenomina_periods (
            company_client_id,
            organization_entity_id,
            period_year,
            period_month,
            status
        ) VALUES (
            v_company_client_id,
            p_entity_id,
            p_year,
            p_month,
            'BORRADOR'
        )
        RETURNING id INTO v_period_id;
    END IF;

    PERFORM public.prenomina_refresh_workers(v_period_id);

    RETURN v_period_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_create_period(uuid, integer, integer) TO service_role;

-- 3. Función prenomina_refresh_workers con cálculo de días laborables por posición y snapshots correctos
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
    v_entry_id uuid;
    v_cur_worked numeric(8,2);
    v_cur_manual boolean;
    v_eff_worked numeric(8,2);
    v_scale_amount numeric(14,2);
    v_base_earned numeric(14,2);
    w record;
    a record;
    p record;
    j record;
    ar record;
    oc record;
    sg record;
    c record;
    ep record;
    win record;
    calc record;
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

    FOR w, a, p, j, ar, oc, sg, c, ep, win, calc IN
        SELECT
            w_rec.*,
            a_rec.*,
            p_rec.*,
            j_rec.*,
            ar_rec.*,
            oc_rec.*,
            sg_rec.*,
            c_rec.*,
            ep_rec.*,
            win_rec.*,
            calc_rec.*
        FROM public.workers w_rec
        JOIN public.worker_position_assignments a_rec ON a_rec.worker_id = w_rec.id
        JOIN public.organization_positions p_rec ON p_rec.id = a_rec.position_id AND p_rec.organization_entity_id = w_rec.organization_entity_id
        LEFT JOIN public.organization_jobs j_rec ON j_rec.id = p_rec.job_id
        LEFT JOIN public.organization_areas ar_rec ON ar_rec.id = j_rec.area_id
        LEFT JOIN public.occupational_categories oc_rec ON oc_rec.id = j_rec.occupational_category_id
        LEFT JOIN public.salary_groups sg_rec ON sg_rec.id = j_rec.salary_group_id
        LEFT JOIN LATERAL (
            SELECT c1.id, c1.salary_amount, c1.salary_currency_code
            FROM public.employment_contracts c1
            WHERE c1.assignment_id = a_rec.id
            ORDER BY c1.is_current DESC, c1.created_at DESC
            LIMIT 1
        ) c_rec ON true
        LEFT JOIN LATERAL (
            SELECT ep1.hire_date, ep1.separation_date
            FROM public.worker_employment_periods ep1
            WHERE ep1.worker_id = w_rec.id
              AND ep1.hire_date <= LEAST(v_ref, v_today, COALESCE(a_rec.end_date, a_rec.scheduled_separation_date, v_ref))
              AND (ep1.separation_date IS NULL OR ep1.separation_date >= GREATEST(v_month_start, a_rec.start_date))
            ORDER BY ep1.hire_date DESC
            LIMIT 1
        ) ep_rec ON true
        CROSS JOIN LATERAL (
            SELECT
                GREATEST(v_month_start, a_rec.start_date, COALESCE(ep_rec.hire_date, a_rec.start_date)) AS eff_start,
                LEAST(v_ref, COALESCE(a_rec.end_date, a_rec.scheduled_separation_date, ep_rec.separation_date, v_ref)) AS eff_end,
                GREATEST(
                    0,
                    (
                        SELECT count(*)
                        FROM generate_series(
                            GREATEST(v_month_start, a_rec.start_date, COALESCE(ep_rec.hire_date, a_rec.start_date)),
                            LEAST(v_ref, COALESCE(a_rec.end_date, a_rec.scheduled_separation_date, ep_rec.separation_date, v_ref)),
                            interval '1 day'
                        ) AS g(d)
                        WHERE GREATEST(v_month_start, a_rec.start_date, COALESCE(ep_rec.hire_date, a_rec.start_date)) <= LEAST(v_ref, COALESCE(a_rec.end_date, a_rec.scheduled_separation_date, ep_rec.separation_date, v_ref))
                          AND (
                            CASE
                              WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a_rec.position_id) THEN
                                EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a_rec.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                              ELSE
                                extract(isodow from g.d) BETWEEN 1 AND 5
                            END
                          )
                    )
                )::numeric(10,2) AS max_workable_days
        ) win_rec
        CROSS JOIN LATERAL (
            SELECT
                coalesce(ab.cnt, 0)::numeric(10,2) AS absence_days,
                GREATEST(0, win_rec.max_workable_days - coalesce(ab.cnt, 0))::numeric(10,2) AS proposed_worked_days
            FROM (
                SELECT count(*) AS cnt
                FROM generate_series(win_rec.eff_start, win_rec.eff_end, interval '1 day') AS g(d)
                WHERE win_rec.eff_start <= win_rec.eff_end
                  AND (
                    CASE
                      WHEN EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a_rec.position_id) THEN
                        EXISTS (SELECT 1 FROM public.position_schedule_segments s WHERE s.position_id = a_rec.position_id AND s.day_of_week = extract(isodow from g.d)::smallint)
                      ELSE
                        extract(isodow from g.d) BETWEEN 1 AND 5
                    END
                  )
                  AND (
                    EXISTS (
                        SELECT 1 FROM public.worker_medical_certificates mc
                        WHERE mc.worker_id = w_rec.id
                          AND g.d::date >= mc.start_date
                          AND g.d::date <= GREATEST(mc.start_date, (mc.return_date - 1))
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.worker_vacations vv
                        WHERE vv.worker_id = w_rec.id
                          AND vv.status <> 'CANCELLED'
                          AND g.d::date >= vv.start_date
                          AND g.d::date <= vv.end_date
                    )
                  )
            ) ab
        ) calc_rec
        WHERE w_rec.organization_entity_id = v_period.organization_entity_id
          AND (w_rec.hire_date IS NULL OR w_rec.hire_date <= v_today)
          AND (ep_rec.hire_date IS NULL OR ep_rec.hire_date <= v_today)
          AND a_rec.start_date <= v_ref
          AND (COALESCE(a_rec.end_date, a_rec.scheduled_separation_date) IS NULL OR COALESCE(a_rec.end_date, a_rec.scheduled_separation_date) >= v_month_start)
          AND win_rec.eff_start <= win_rec.eff_end
    LOOP
        SELECT id, worked_days, worked_days_manual
        INTO v_entry_id, v_cur_worked, v_cur_manual
        FROM public.prenomina_worker_entries
        WHERE period_id = p_period_id
          AND worker_id = w.id
          AND (assignment_id = a.id OR (assignment_id IS NULL AND a.id IS NULL))
        LIMIT 1;

        IF v_entry_id IS NOT NULL AND COALESCE(v_cur_manual, false) THEN
            v_eff_worked := LEAST(COALESCE(v_cur_worked, 0), win.max_workable_days);
        ELSE
            v_eff_worked := COALESCE(calc.proposed_worked_days, 0);
        END IF;

        v_scale_amount := NULL;
        v_base_earned := NULL;

        IF sg.id IS NOT NULL THEN
            SELECT p_res.eff_scale_amount, p_res.prorated_base_earned
            INTO v_scale_amount, v_base_earned
            FROM public.prenomina_prorated_scale_salary(
                sg.id,
                win.eff_start,
                win.eff_end,
                v_eff_worked
            ) p_res;
        END IF;

        IF v_entry_id IS NULL THEN
            INSERT INTO public.prenomina_worker_entries (
                company_client_id, organization_entity_id, period_id, worker_id,
                worker_code_snapshot, worker_name_snapshot, identification_snapshot,
                area_name_snapshot, position_name_snapshot,
                assignment_id, window_start_date, window_end_date,
                salary_group_id, salary_group_sequence, salary_scale_amount,
                salary_currency, workday_hours,
                worked_days, max_workable_days, proposed_worked_days, worked_days_manual,
                base_earned
            ) VALUES (
                v_period.company_client_id, v_period.organization_entity_id, p_period_id, w.id,
                w.code,
                btrim(w.first_name || ' ' || w.first_surname || ' ' || coalesce(w.second_surname, '')),
                w.identification,
                ar.name, p.name,
                a.id, win.eff_start, win.eff_end,
                sg.id, sg.sequence_number, COALESCE(v_scale_amount, c.salary_amount, 0),
                COALESCE(c.salary_currency_code, 'CUP'), p.daily_hours,
                v_eff_worked, win.max_workable_days, calc.proposed_worked_days, false,
                COALESCE(v_base_earned, 0)
            );
            v_added := v_added + 1;
        ELSE
            UPDATE public.prenomina_worker_entries
            SET worker_code_snapshot = w.code,
                worker_name_snapshot = btrim(w.first_name || ' ' || w.first_surname || ' ' || coalesce(w.second_surname, '')),
                identification_snapshot = w.identification,
                area_name_snapshot = ar.name,
                position_name_snapshot = p.name,
                window_start_date = win.eff_start,
                window_end_date = win.eff_end,
                salary_group_id = sg.id,
                salary_group_sequence = sg.sequence_number,
                salary_scale_amount = COALESCE(v_scale_amount, c.salary_amount, 0),
                salary_currency = COALESCE(c.salary_currency_code, 'CUP'),
                workday_hours = p.daily_hours,
                worked_days = v_eff_worked,
                max_workable_days = win.max_workable_days,
                proposed_worked_days = calc.proposed_worked_days,
                base_earned = COALESCE(v_base_earned, 0)
            WHERE id = v_entry_id;
        END IF;
    END LOOP;

    PERFORM public.prenomina_recalc_entry(e.id) FROM public.prenomina_worker_entries e WHERE e.period_id = v_period.id;
    RETURN v_added;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.prenomina_refresh_workers(uuid) TO service_role;
