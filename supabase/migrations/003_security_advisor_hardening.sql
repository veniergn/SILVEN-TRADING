-- ============================================================================
-- SILVEN TRADING — CAPITAL CON VISIÓN
-- Migration 003: Move RLS helper functions to non-exposed `private` schema
-- & add covering index for movements.reference_movement_id (0 WARN advisors)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.investors
    WHERE auth_user_id = (SELECT auth.uid())
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION private.current_investor_id()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id
  FROM public.investors
  WHERE auth_user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.current_investor_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.current_investor_id() TO authenticated, service_role;

-- Update all RLS policies to reference private.* helpers (wrapped in SELECT for InitPlan caching)
DROP POLICY IF EXISTS app_settings_select ON public.app_settings;
CREATE POLICY app_settings_select ON public.app_settings
  FOR SELECT TO authenticated
  USING (is_public = TRUE OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS investors_select ON public.investors;
CREATE POLICY investors_select ON public.investors
  FOR SELECT TO authenticated
  USING (auth_user_id = (SELECT auth.uid()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS movements_select ON public.movements;
CREATE POLICY movements_select ON public.movements
  FOR SELECT TO authenticated
  USING (investor_id = (SELECT private.current_investor_id()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (investor_id = (SELECT private.current_investor_id()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS period_allocations_select ON public.period_allocations;
CREATE POLICY period_allocations_select ON public.period_allocations
  FOR SELECT TO authenticated
  USING (investor_id = (SELECT private.current_investor_id()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS commission_history_select ON public.commission_history;
CREATE POLICY commission_history_select ON public.commission_history
  FOR SELECT TO authenticated
  USING (investor_id = (SELECT private.current_investor_id()) OR (SELECT private.is_admin()));

DROP POLICY IF EXISTS period_results_admin_select ON public.period_results;
CREATE POLICY period_results_admin_select ON public.period_results
  FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS locked_periods_admin_select ON public.locked_periods;
CREATE POLICY locked_periods_admin_select ON public.locked_periods
  FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS valuation_snapshots_admin_select ON public.valuation_snapshots;
CREATE POLICY valuation_snapshots_admin_select ON public.valuation_snapshots
  FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS silven_ledger_admin_select ON public.silven_ledger;
CREATE POLICY silven_ledger_admin_select ON public.silven_ledger
  FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS audit_log_admin_select ON public.audit_log;
CREATE POLICY audit_log_admin_select ON public.audit_log
  FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS silven_proofs_admin_read ON storage.objects;
CREATE POLICY silven_proofs_admin_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'silven-proofs' AND (SELECT private.is_admin()));

DROP POLICY IF EXISTS silven_proofs_admin_insert ON storage.objects;
CREATE POLICY silven_proofs_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'silven-proofs' AND (SELECT private.is_admin()));

-- Drop legacy public-schema SECURITY DEFINER helpers
DROP FUNCTION IF EXISTS public.is_admin();
DROP FUNCTION IF EXISTS public.current_investor_id();

-- Covering index for self-referencing foreign key on movements
CREATE INDEX IF NOT EXISTS idx_movements_reference_movement_id
  ON public.movements(reference_movement_id);
