-- ============================================================================
-- SILVEN TRADING — CAPITAL CON VISIÓN
-- Migration 001: Cloud PostgreSQL Financial Schema, RLS, Realtime & Storage
-- All timestamps stored in UTC (TIMESTAMPTZ); financial amounts in NUMERIC.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS public.investors (
  id TEXT PRIMARY KEY,
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  first_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'investor')),
  category TEXT NOT NULL CHECK (category IN ('founder', 'external')),
  commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 60.00 CHECK (commission_rate >= 0 AND commission_rate <= 100),
  initial_capital_ars NUMERIC(18, 2) NOT NULL CHECK (initial_capital_ars >= 0),
  total_contributions_ars NUMERIC(18, 2) NOT NULL CHECK (total_contributions_ars >= 0),
  total_withdrawals_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00 CHECK (total_withdrawals_ars >= 0),
  finalized_balance_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00 CHECK (finalized_balance_ars >= 0),
  finalized_gross_gain_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  finalized_fees_paid_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  finalized_net_gain_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  high_water_mark_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00 CHECK (high_water_mark_ars >= 0),
  units NUMERIC(20, 8) NOT NULL DEFAULT 0 CHECK (units >= 0),
  push_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_investors_auth_user_id ON public.investors(auth_user_id);
CREATE INDEX IF NOT EXISTS idx_investors_email_lower ON public.investors(LOWER(email));

-- Strictly server-side administrative PIN & lockout state (zero client access)
CREATE TABLE IF NOT EXISTS public.admin_security_state (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  admin_pin_hash TEXT NOT NULL,
  pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
  pin_lockout_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Serverless-safe 5-minute administrative PIN unlock tracking
CREATE TABLE IF NOT EXISTS public.admin_sessions (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL,
  last_activity_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Server-side idempotency store to prevent duplicate movements across retries/devices
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  key TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_idempotency_created_at ON public.idempotency_keys(created_at DESC);

CREATE TABLE IF NOT EXISTS public.commission_history (
  id TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  old_rate NUMERIC(5, 2) NOT NULL,
  new_rate NUMERIC(5, 2) NOT NULL,
  note TEXT NOT NULL,
  changed_by TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commission_history_investor ON public.commission_history(investor_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS public.period_results (
  id TEXT PRIMARY KEY,
  month_key TEXT NOT NULL CHECK (month_key ~ '^\d{4}-\d{2}$'),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('balance_diff', 'direct_net')),
  currency TEXT NOT NULL CHECK (currency IN ('USDT', 'USDC')),
  previous_balance_crypto NUMERIC(18, 6) NOT NULL,
  current_balance_crypto NUMERIC(18, 6) NOT NULL,
  contributions_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  withdrawals_ars NUMERIC(18, 2) NOT NULL DEFAULT 0.00,
  exchange_rate NUMERIC(18, 6) NOT NULL CHECK (exchange_rate > 0),
  net_result_crypto NUMERIC(18, 6) NOT NULL,
  net_result_ars NUMERIC(18, 2) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('provisional', 'closed')),
  notes TEXT NOT NULL DEFAULT '',
  proof_image TEXT,
  proof_storage_path TEXT,
  idempotency_key TEXT UNIQUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_period_results_month_status ON public.period_results(month_key, status);
CREATE INDEX IF NOT EXISTS idx_period_results_end_date ON public.period_results(end_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.period_allocations (
  id TEXT PRIMARY KEY,
  period_id TEXT NOT NULL REFERENCES public.period_results(id) ON DELETE CASCADE,
  investor_id TEXT NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  share_pct NUMERIC(7, 4) NOT NULL,
  gross_gain_ars NUMERIC(18, 2) NOT NULL,
  estimated_fee_ars NUMERIC(18, 2) NOT NULL,
  net_gain_ars NUMERIC(18, 2) NOT NULL,
  UNIQUE (period_id, investor_id)
);

CREATE INDEX IF NOT EXISTS idx_period_allocations_investor ON public.period_allocations(investor_id);

CREATE TABLE IF NOT EXISTS public.locked_periods (
  month_key TEXT PRIMARY KEY CHECK (month_key ~ '^\d{4}-\d{2}$'),
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_by TEXT,
  total_net_result_ars NUMERIC(18, 2) NOT NULL,
  total_commissions_ars NUMERIC(18, 2) NOT NULL,
  investors_equity_ars NUMERIC(18, 2) NOT NULL,
  hyperliquid_balance_ars NUMERIC(18, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.movements (
  id TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ganancia', 'perdida', 'aporte', 'comision', 'ajuste', 'retiro')),
  icon TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  amount_ars NUMERIC(18, 2) NOT NULL,
  resulting_balance_ars NUMERIC(18, 2) NOT NULL,
  movement_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'final' CHECK (status IN ('provisional', 'final')),
  valuation_before_ars NUMERIC(18, 2),
  reference_movement_id TEXT REFERENCES public.movements(id) ON DELETE SET NULL,
  idempotency_key TEXT UNIQUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_movements_investor_date ON public.movements(investor_id, movement_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_movements_kind_date ON public.movements(kind, movement_date);

CREATE TABLE IF NOT EXISTS public.valuation_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_date DATE NOT NULL,
  event_type TEXT NOT NULL,
  description TEXT NOT NULL,
  investors_equity_ars NUMERIC(18, 2) NOT NULL,
  hyperliquid_balance_ars NUMERIC(18, 2) NOT NULL,
  nav_per_unit NUMERIC(18, 8) NOT NULL,
  shares_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_valuation_snapshots_created ON public.valuation_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS public.silven_ledger (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('generated', 'liquidated', 'withdrawn', 'reinvested')),
  title TEXT NOT NULL,
  month_key TEXT,
  amount_ars NUMERIC(18, 2) NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT UNIQUE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_silven_ledger_created ON public.silven_ledger(created_at DESC);

CREATE TABLE IF NOT EXISTS public.operations (
  id TEXT PRIMARY KEY,
  asset TEXT NOT NULL,
  icon TEXT NOT NULL,
  date_label TEXT NOT NULL,
  time_label TEXT NOT NULL,
  type_label TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Cerrada', 'Abierta')),
  capital_ars NUMERIC(18, 2) NOT NULL,
  result_ars NUMERIC(18, 2) NOT NULL,
  result_pct NUMERIC(8, 2) NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_operations_created ON public.operations(created_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  icon TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  time_label TEXT NOT NULL,
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  tone TEXT NOT NULL DEFAULT 'positive' CHECK (tone IN ('positive', 'neutral')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_investor_created ON public.notifications(investor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  date_label TEXT NOT NULL,
  author TEXT NOT NULL,
  actor_id TEXT,
  actor_email TEXT,
  actor_role TEXT,
  entity_type TEXT,
  entity_id TEXT,
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created ON public.audit_log(created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. Default Public & Financial Settings (idempotent)
-- ----------------------------------------------------------------------------

INSERT INTO public.app_settings (key, value, is_public) VALUES
  ('exchange_rate', '1785.7142857142858', TRUE),
  ('base_exchange_rate', '1785.7142857142858', TRUE),
  ('hyperliquid_currency', 'USDT', TRUE),
  ('last_updated_at', NOW()::TEXT, TRUE),
  ('silven_pending_commissions_ars', '0', FALSE),
  ('silven_liquidated_commissions_ars', '0', FALSE),
  ('silven_withdrawn_commissions_ars', '0', FALSE),
  ('silven_reinvested_commissions_ars', '0', FALSE)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. Row Level Security (RLS) Helpers & Strict Policies
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_admin()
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

CREATE OR REPLACE FUNCTION public.current_investor_id()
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

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_investor_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_investor_id() TO authenticated, service_role;

-- Enable RLS on EVERY table
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_security_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.period_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.period_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.locked_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.valuation_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.silven_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- app_settings: authenticated users see only public settings; admins see all
DROP POLICY IF EXISTS app_settings_select ON public.app_settings;
CREATE POLICY app_settings_select ON public.app_settings
  FOR SELECT TO authenticated
  USING (is_public = TRUE OR public.is_admin());

-- investors: strict row isolation (investor sees ONLY own row; admin sees all)
-- Zero direct INSERT/UPDATE/DELETE from client; all writes go through validated server endpoints.
DROP POLICY IF EXISTS investors_select ON public.investors;
CREATE POLICY investors_select ON public.investors
  FOR SELECT TO authenticated
  USING (auth_user_id = (SELECT auth.uid()) OR public.is_admin());

-- movements: investor sees ONLY own movements; admin sees all
DROP POLICY IF EXISTS movements_select ON public.movements;
CREATE POLICY movements_select ON public.movements
  FOR SELECT TO authenticated
  USING (investor_id = public.current_investor_id() OR public.is_admin());

-- notifications: investor sees ONLY own notifications; admin sees all
DROP POLICY IF EXISTS notifications_select ON public.notifications;
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated
  USING (investor_id = public.current_investor_id() OR public.is_admin());

-- period_allocations: investor sees ONLY own allocations; admin sees all
DROP POLICY IF EXISTS period_allocations_select ON public.period_allocations;
CREATE POLICY period_allocations_select ON public.period_allocations
  FOR SELECT TO authenticated
  USING (investor_id = public.current_investor_id() OR public.is_admin());

-- commission_history: investor sees ONLY own history; admin sees all
DROP POLICY IF EXISTS commission_history_select ON public.commission_history;
CREATE POLICY commission_history_select ON public.commission_history
  FOR SELECT TO authenticated
  USING (investor_id = public.current_investor_id() OR public.is_admin());

-- operations: authenticated users can read shared fund operations (no investor-private data)
DROP POLICY IF EXISTS operations_select ON public.operations;
CREATE POLICY operations_select ON public.operations
  FOR SELECT TO authenticated
  USING (TRUE);

-- Admin-only read tables (zero visibility for external investors)
DROP POLICY IF EXISTS period_results_admin_select ON public.period_results;
CREATE POLICY period_results_admin_select ON public.period_results
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS locked_periods_admin_select ON public.locked_periods;
CREATE POLICY locked_periods_admin_select ON public.locked_periods
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS valuation_snapshots_admin_select ON public.valuation_snapshots;
CREATE POLICY valuation_snapshots_admin_select ON public.valuation_snapshots
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS silven_ledger_admin_select ON public.silven_ledger;
CREATE POLICY silven_ledger_admin_select ON public.silven_ledger
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS audit_log_admin_select ON public.audit_log;
CREATE POLICY audit_log_admin_select ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Note: admin_security_state, admin_sessions, and idempotency_keys intentionally have
-- NO authenticated/anon RLS policies -> strictly accessible via service_role only.
REVOKE ALL ON TABLE public.admin_security_state FROM anon, authenticated;
REVOKE ALL ON TABLE public.admin_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE public.idempotency_keys FROM anon, authenticated;

-- Explicit minimal read grants for authenticated role (all filtered strictly by RLS above)
GRANT SELECT ON TABLE
  public.app_settings,
  public.investors,
  public.movements,
  public.notifications,
  public.period_allocations,
  public.commission_history,
  public.operations,
  public.period_results,
  public.locked_periods,
  public.valuation_snapshots,
  public.silven_ledger,
  public.audit_log
TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Supabase Realtime Publication
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'investors',
    'movements',
    'notifications',
    'period_results',
    'period_allocations',
    'operations',
    'silven_ledger',
    'audit_log',
    'app_settings',
    'locked_periods',
    'valuation_snapshots'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Private Storage Bucket for Financial Proofs / Receipts
-- ----------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'silven-proofs',
  'silven-proofs',
  FALSE,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS silven_proofs_admin_read ON storage.objects;
CREATE POLICY silven_proofs_admin_read ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'silven-proofs' AND public.is_admin());

DROP POLICY IF EXISTS silven_proofs_admin_insert ON storage.objects;
CREATE POLICY silven_proofs_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'silven-proofs' AND public.is_admin());
