-- =============================================================================
-- MIGRATION: 20261203000002_saturday_half_day_270_minutes.sql
-- Updates the threshold for counting Saturday as a half day (0.5) from
-- <= 240 minutes (4h) to <= 270 minutes (4h 30m). Anything strictly > 270 min
-- is treated as a full working day (1.0).
-- Refreshes all BORRADOR prenomina periods so affected entries recalculate.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.position_saturday_is_half_day(p_position_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
  SELECT (public.position_saturday_duration_minutes(p_position_id) > 0
          AND public.position_saturday_duration_minutes(p_position_id) <= 270);
$$;

REVOKE EXECUTE ON FUNCTION public.position_saturday_is_half_day(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.position_saturday_is_half_day(uuid) TO authenticated, service_role;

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

COMMIT;
