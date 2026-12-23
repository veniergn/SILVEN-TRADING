-- ============================================================================
-- SILVEN TRADING — CAPITAL CON VISIÓN
-- Migration 004: Username login support + server-only credentials & sessions
-- Strictly server-side tables (RLS enabled, zero client policies, REVOKE ALL).
-- ============================================================================

ALTER TABLE public.investors
  ADD COLUMN IF NOT EXISTS username TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_investors_username_lower
  ON public.investors (LOWER(username))
  WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.investor_credentials (
  investor_id TEXT PRIMARY KEY REFERENCES public.investors(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_sessions (
  token TEXT PRIMARY KEY,
  investor_id TEXT NOT NULL REFERENCES public.investors(id) ON DELETE CASCADE,
  auth_user_id UUID,
  role TEXT NOT NULL CHECK (role IN ('admin', 'investor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_investor ON public.user_sessions(investor_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_expires ON public.user_sessions(expires_at);

ALTER TABLE public.investor_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.investor_credentials FROM anon, authenticated;
REVOKE ALL ON TABLE public.user_sessions FROM anon, authenticated;
