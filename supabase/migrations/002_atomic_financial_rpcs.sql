-- ============================================================================
-- SILVEN TRADING — CAPITAL CON VISIÓN
-- Migration 002: Atomic PostgreSQL Financial RPCs (Serializable/Row-Locked)
-- All financial mutations execute atomically with FOR UPDATE locking,
-- idempotency deduplication, High-Water Mark (HWM) fee protection, and
-- immutable audit trail recording actor_id / actor_email / UTC timestamp.
-- ============================================================================

-- Helper: format ARS label consistently on DB side for audit/notifications
CREATE OR REPLACE FUNCTION public.silven_format_ars(val NUMERIC)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN val < 0 THEN '-$' || to_char(ABS(ROUND(val, 2)), 'FM999G999G999G990D00')
    ELSE '$' || to_char(ROUND(val, 2), 'FM999G999G999G990D00')
  END;
$$;

-- Helper: compute live total investors equity & total units under row lock
CREATE OR REPLACE FUNCTION public.silven_compute_nav_locked(
  OUT total_equity NUMERIC(18, 2),
  OUT total_units NUMERIC(20, 8),
  OUT nav_per_unit NUMERIC(18, 8)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inv RECORD;
  prov_gross NUMERIC(18, 2);
  pre_fee NUMERIC(18, 2);
  eligible NUMERIC(18, 2);
  eff_rate NUMERIC(5, 2);
  est_fee NUMERIC(18, 2);
  cur_bal NUMERIC(18, 2);
BEGIN
  total_equity := 0;
  total_units := 0;

  FOR inv IN
    SELECT * FROM public.investors ORDER BY created_at ASC FOR UPDATE
  LOOP
    SELECT COALESCE(SUM(pa.gross_gain_ars), 0)
      INTO prov_gross
      FROM public.period_allocations pa
      JOIN public.period_results pr ON pr.id = pa.period_id
     WHERE pa.investor_id = inv.id AND pr.status = 'provisional';

    pre_fee := inv.finalized_balance_ars + prov_gross;
    eligible := GREATEST(0, pre_fee - inv.high_water_mark_ars);
    eff_rate := CASE WHEN inv.category = 'founder' THEN 0 ELSE inv.commission_rate END;
    est_fee := CASE
      WHEN eff_rate > 0 AND prov_gross > 0
      THEN ROUND(LEAST(prov_gross, eligible) * (eff_rate / 100.0), 2)
      ELSE 0
    END;
    cur_bal := ROUND(inv.finalized_balance_ars + (prov_gross - est_fee), 2);

    total_equity := total_equity + cur_bal;
    total_units := total_units + inv.units;
  END LOOP;

  IF total_units > 0 AND total_equity > 0 THEN
    nav_per_unit := ROUND(total_equity / total_units, 8);
  ELSE
    nav_per_unit := 1;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 1: Atomic Contribution Registration
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.silven_register_contribution(
  p_investor_id TEXT,
  p_amount_ars NUMERIC(18, 2),
  p_mov_date DATE,
  p_note TEXT,
  p_actor_id TEXT,
  p_actor_email TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cached JSONB;
  v_nav RECORD;
  v_inv RECORD;
  v_added_units NUMERIC(20, 8);
  v_new_balance NUMERIC(18, 2);
  v_new_equity NUMERIC(18, 2);
  v_new_units NUMERIC(20, 8);
  v_new_share NUMERIC(7, 2);
  v_mov_id TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT response_json INTO v_cached
      FROM public.idempotency_keys WHERE key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  IF p_amount_ars IS NULL OR p_amount_ars <= 0 THEN
    RAISE EXCEPTION 'El monto del aporte debe ser mayor a 0.';
  END IF;

  SELECT * INTO v_nav FROM public.silven_compute_nav_locked();

  SELECT * INTO v_inv FROM public.investors WHERE id = p_investor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inversor no encontrado.';
  END IF;

  v_added_units := ROUND(p_amount_ars / v_nav.nav_per_unit, 8);

  UPDATE public.investors
     SET total_contributions_ars = total_contributions_ars + p_amount_ars,
         finalized_balance_ars = finalized_balance_ars + p_amount_ars,
         high_water_mark_ars = high_water_mark_ars + p_amount_ars,
         units = units + v_added_units,
         version = version + 1,
         updated_at = v_now
   WHERE id = p_investor_id;

  v_new_equity := v_nav.total_equity + p_amount_ars;
  v_new_units := v_nav.total_units + v_added_units;
  v_new_share := CASE WHEN v_new_units > 0 THEN ROUND(((v_inv.units + v_added_units) / v_new_units) * 100.0, 2) ELSE 0 END;
  v_new_balance := ROUND(v_inv.finalized_balance_ars + p_amount_ars, 2);
  v_mov_id := 'mov-dep-' || EXTRACT(EPOCH FROM v_now)::BIGINT || '-' || substr(md5(random()::TEXT), 1, 6);

  INSERT INTO public.movements (
    id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
    movement_date, status, valuation_before_ars, idempotency_key, created_by, created_at
  ) VALUES (
    v_mov_id, p_investor_id, 'aporte', 'account_balance_wallet', 'Aporte de capital',
    to_char(p_mov_date, 'DD/MM/YYYY') || ' · Nueva participación ' || v_new_share || '%' ||
      CASE WHEN COALESCE(TRIM(p_note), '') <> '' THEN ' · ' || TRIM(p_note) ELSE '' END,
    p_amount_ars, v_new_balance, p_mov_date, 'final', v_nav.total_equity,
    p_idempotency_key, p_actor_id, v_now
  );

  INSERT INTO public.notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
  VALUES (
    'notif-' || v_mov_id, p_investor_id, 'add_card', 'Nuevo aporte acreditado',
    'Se acreditó tu aporte de ' || public.silven_format_ars(p_amount_ars) || ' ARS. Tu nueva participación es ' || v_new_share || '%.',
    to_char(p_mov_date, 'DD/MM/YYYY'), TRUE, 'positive', v_now
  );

  INSERT INTO public.audit_log (
    id, action, title, details, date_label, author, actor_id, actor_email, actor_role,
    entity_type, entity_id, before_state, after_state, created_at
  ) VALUES (
    'aud-' || v_mov_id, 'APORTE',
    'Aporte registrado: ' || v_inv.name || ' (+' || public.silven_format_ars(p_amount_ars) || ')',
    'Cuota actualizada a ' || v_new_share || '% sobre patrimonio valuado.',
    to_char(p_mov_date, 'DD/MM/YYYY'), 'Administrador', p_actor_id, p_actor_email, 'admin',
    'investor', p_investor_id,
    jsonb_build_object('balance_ars', v_inv.finalized_balance_ars, 'units', v_inv.units, 'hwm_ars', v_inv.high_water_mark_ars),
    jsonb_build_object('balance_ars', v_new_balance, 'units', v_inv.units + v_added_units, 'hwm_ars', v_inv.high_water_mark_ars + p_amount_ars),
    v_now
  );

  UPDATE public.app_settings SET value = v_now::TEXT, updated_at = v_now WHERE key = 'last_updated_at';

  v_result := jsonb_build_object(
    'ok', TRUE,
    'movementId', v_mov_id,
    'investorId', p_investor_id,
    'newBalanceARS', v_new_balance,
    'newSharePct', v_new_share
  );

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    INSERT INTO public.idempotency_keys (key, actor_id, endpoint, response_json, created_at)
    VALUES (p_idempotency_key, p_actor_id, 'POST /api/admin/contributions', v_result, v_now)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 2: Atomic Withdrawal Registration
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.silven_register_withdrawal(
  p_investor_id TEXT,
  p_amount_ars NUMERIC(18, 2),
  p_mov_date DATE,
  p_note TEXT,
  p_actor_id TEXT,
  p_actor_email TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cached JSONB;
  v_nav RECORD;
  v_inv RECORD;
  v_burned_units NUMERIC(20, 8);
  v_ratio NUMERIC(18, 8);
  v_new_hwm NUMERIC(18, 2);
  v_new_balance NUMERIC(18, 2);
  v_new_units NUMERIC(20, 8);
  v_new_share NUMERIC(7, 2);
  v_mov_id TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT response_json INTO v_cached
      FROM public.idempotency_keys WHERE key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  IF p_amount_ars IS NULL OR p_amount_ars <= 0 THEN
    RAISE EXCEPTION 'El monto del retiro debe ser mayor a 0.';
  END IF;

  SELECT * INTO v_nav FROM public.silven_compute_nav_locked();

  SELECT * INTO v_inv FROM public.investors WHERE id = p_investor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inversor no encontrado.';
  END IF;

  IF p_amount_ars > v_inv.finalized_balance_ars THEN
    RAISE EXCEPTION 'El retiro supera el saldo consolidado disponible del inversor.';
  END IF;

  v_burned_units := LEAST(v_inv.units, ROUND(p_amount_ars / v_nav.nav_per_unit, 8));
  v_ratio := CASE
    WHEN v_inv.finalized_balance_ars > 0
    THEN GREATEST(0, (v_inv.finalized_balance_ars - p_amount_ars) / v_inv.finalized_balance_ars)
    ELSE 0
  END;
  v_new_hwm := ROUND(v_inv.high_water_mark_ars * v_ratio, 2);
  v_new_balance := ROUND(v_inv.finalized_balance_ars - p_amount_ars, 2);

  UPDATE public.investors
     SET total_withdrawals_ars = total_withdrawals_ars + p_amount_ars,
         finalized_balance_ars = v_new_balance,
         high_water_mark_ars = v_new_hwm,
         units = GREATEST(0, units - v_burned_units),
         version = version + 1,
         updated_at = v_now
   WHERE id = p_investor_id;

  v_new_units := GREATEST(0, v_nav.total_units - v_burned_units);
  v_new_share := CASE WHEN v_new_units > 0 THEN ROUND((GREATEST(0, v_inv.units - v_burned_units) / v_new_units) * 100.0, 2) ELSE 0 END;
  v_mov_id := 'mov-wd-' || EXTRACT(EPOCH FROM v_now)::BIGINT || '-' || substr(md5(random()::TEXT), 1, 6);

  INSERT INTO public.movements (
    id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
    movement_date, status, valuation_before_ars, idempotency_key, created_by, created_at
  ) VALUES (
    v_mov_id, p_investor_id, 'retiro', 'south_east', 'Retiro de fondos',
    to_char(p_mov_date, 'DD/MM/YYYY') || ' · Nueva participación ' || v_new_share || '%' ||
      CASE WHEN COALESCE(TRIM(p_note), '') <> '' THEN ' · ' || TRIM(p_note) ELSE '' END,
    -p_amount_ars, v_new_balance, p_mov_date, 'final', v_nav.total_equity,
    p_idempotency_key, p_actor_id, v_now
  );

  INSERT INTO public.notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
  VALUES (
    'notif-' || v_mov_id, p_investor_id, 'south_east', 'Retiro procesado',
    'Se registró un retiro de ' || public.silven_format_ars(p_amount_ars) || ' ARS. Saldo actualizado: ' || public.silven_format_ars(v_new_balance) || ' ARS.',
    to_char(p_mov_date, 'DD/MM/YYYY'), TRUE, 'neutral', v_now
  );

  INSERT INTO public.audit_log (
    id, action, title, details, date_label, author, actor_id, actor_email, actor_role,
    entity_type, entity_id, before_state, after_state, created_at
  ) VALUES (
    'aud-' || v_mov_id, 'RETIRO',
    'Retiro registrado: ' || v_inv.name || ' (-' || public.silven_format_ars(p_amount_ars) || ')',
    'Participación actualizada a ' || v_new_share || '%.',
    to_char(p_mov_date, 'DD/MM/YYYY'), 'Administrador', p_actor_id, p_actor_email, 'admin',
    'investor', p_investor_id,
    jsonb_build_object('balance_ars', v_inv.finalized_balance_ars, 'units', v_inv.units, 'hwm_ars', v_inv.high_water_mark_ars),
    jsonb_build_object('balance_ars', v_new_balance, 'units', GREATEST(0, v_inv.units - v_burned_units), 'hwm_ars', v_new_hwm),
    v_now
  );

  UPDATE public.app_settings SET value = v_now::TEXT, updated_at = v_now WHERE key = 'last_updated_at';

  v_result := jsonb_build_object(
    'ok', TRUE,
    'movementId', v_mov_id,
    'investorId', p_investor_id,
    'newBalanceARS', v_new_balance,
    'newSharePct', v_new_share
  );

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    INSERT INTO public.idempotency_keys (key, actor_id, endpoint, response_json, created_at)
    VALUES (p_idempotency_key, p_actor_id, 'POST /api/admin/withdrawals', v_result, v_now)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 3: Atomic Auditable Counterpart Adjustment Movement
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.silven_record_adjustment(
  p_investor_id TEXT,
  p_amount_ars NUMERIC(18, 2),
  p_reason TEXT,
  p_mov_date DATE,
  p_actor_id TEXT,
  p_actor_email TEXT,
  p_reference_movement_id TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cached JSONB;
  v_nav RECORD;
  v_inv RECORD;
  v_delta_units NUMERIC(20, 8);
  v_new_balance NUMERIC(18, 2);
  v_next_units NUMERIC(20, 8);
  v_mov_id TEXT;
  v_now TIMESTAMPTZ := NOW();
  v_clean_reason TEXT := TRIM(COALESCE(p_reason, ''));
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT response_json INTO v_cached
      FROM public.idempotency_keys WHERE key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  IF LENGTH(v_clean_reason) < 8 THEN
    RAISE EXCEPTION 'Ingresá un motivo detallado de al menos 8 caracteres para auditoría.';
  END IF;

  IF p_amount_ars IS NULL OR p_amount_ars = 0 THEN
    RAISE EXCEPTION 'El monto de ajuste debe ser distinto de 0.';
  END IF;

  SELECT * INTO v_nav FROM public.silven_compute_nav_locked();

  SELECT * INTO v_inv FROM public.investors WHERE id = p_investor_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inversor no encontrado.';
  END IF;

  v_new_balance := ROUND(v_inv.finalized_balance_ars + p_amount_ars, 2);
  IF v_new_balance < 0 THEN
    RAISE EXCEPTION 'El ajuste negativo no puede dejar un saldo menor a $0,00 ARS.';
  END IF;

  v_delta_units := ROUND(p_amount_ars / v_nav.nav_per_unit, 8);
  v_next_units := GREATEST(0, v_inv.units + v_delta_units);

  UPDATE public.investors
     SET finalized_balance_ars = v_new_balance,
         finalized_gross_gain_ars = finalized_gross_gain_ars + p_amount_ars,
         finalized_net_gain_ars = finalized_net_gain_ars + p_amount_ars,
         units = v_next_units,
         version = version + 1,
         updated_at = v_now
   WHERE id = p_investor_id;

  v_mov_id := 'mov-adj-' || EXTRACT(EPOCH FROM v_now)::BIGINT || '-' || substr(md5(random()::TEXT), 1, 6);

  INSERT INTO public.movements (
    id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
    movement_date, status, valuation_before_ars, reference_movement_id, idempotency_key, created_by, created_at
  ) VALUES (
    v_mov_id, p_investor_id, 'ajuste', 'tune', 'Movimiento de ajuste contable',
    to_char(p_mov_date, 'DD/MM/YYYY') || ' · ' || v_clean_reason,
    p_amount_ars, v_new_balance, p_mov_date, 'final', v_nav.total_equity,
    p_reference_movement_id, p_idempotency_key, p_actor_id, v_now
  );

  INSERT INTO public.notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
  VALUES (
    'notif-' || v_mov_id, p_investor_id, 'tune', 'Ajuste contable registrado',
    'Se registró un ajuste auditable de ' || public.silven_format_ars(p_amount_ars) || ' ARS (' || v_clean_reason || '). Nuevo saldo: ' || public.silven_format_ars(v_new_balance) || ' ARS.',
    to_char(p_mov_date, 'DD/MM/YYYY'), TRUE, CASE WHEN p_amount_ars >= 0 THEN 'positive' ELSE 'neutral' END, v_now
  );

  INSERT INTO public.audit_log (
    id, action, title, details, date_label, author, actor_id, actor_email, actor_role,
    entity_type, entity_id, before_state, after_state, created_at
  ) VALUES (
    'aud-' || v_mov_id, 'AJUSTE',
    'Ajuste contable a ' || v_inv.name || ': ' || public.silven_format_ars(p_amount_ars),
    'Motivo: ' || v_clean_reason,
    to_char(p_mov_date, 'DD/MM/YYYY'), 'Administrador', p_actor_id, p_actor_email, 'admin',
    'investor', p_investor_id,
    jsonb_build_object('balance_ars', v_inv.finalized_balance_ars, 'units', v_inv.units),
    jsonb_build_object('balance_ars', v_new_balance, 'units', v_next_units, 'reference_movement_id', p_reference_movement_id),
    v_now
  );

  UPDATE public.app_settings SET value = v_now::TEXT, updated_at = v_now WHERE key = 'last_updated_at';

  v_result := jsonb_build_object(
    'ok', TRUE,
    'movementId', v_mov_id,
    'investorId', p_investor_id,
    'newBalanceARS', v_new_balance
  );

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    INSERT INTO public.idempotency_keys (key, actor_id, endpoint, response_json, created_at)
    VALUES (p_idempotency_key, p_actor_id, 'POST /api/admin/adjustments', v_result, v_now)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- ----------------------------------------------------------------------------
-- RPC 4: Atomic Monthly Close with High-Water Mark (HWM) Protection
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.silven_execute_monthly_close(
  p_month_key TEXT,
  p_actor_id TEXT,
  p_actor_email TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cached JSONB;
  v_open_count INTEGER;
  v_total_net_result NUMERIC(18, 2);
  v_total_commissions NUMERIC(18, 2) := 0;
  v_total_equity_after NUMERIC(18, 2) := 0;
  v_prev_pending NUMERIC(18, 2) := 0;
  v_prev_liquidated NUMERIC(18, 2) := 0;
  v_silven_pending_after NUMERIC(18, 2) := 0;
  v_hyperliquid_after NUMERIC(18, 2) := 0;
  v_inv RECORD;
  v_gross NUMERIC(18, 2);
  v_pre_fee NUMERIC(18, 2);
  v_eligible NUMERIC(18, 2);
  v_eff_rate NUMERIC(5, 2);
  v_comm NUMERIC(18, 2);
  v_net_gain NUMERIC(18, 2);
  v_new_bal NUMERIC(18, 2);
  v_new_hwm NUMERIC(18, 2);
  v_now TIMESTAMPTZ := NOW();
  v_close_date DATE;
  v_shares JSONB := '[]'::jsonb;
  v_result JSONB;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT response_json INTO v_cached
      FROM public.idempotency_keys WHERE key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_cached;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.locked_periods WHERE month_key = p_month_key) THEN
    RAISE EXCEPTION 'El mes % ya fue cerrado y bloqueado definitivamente.', p_month_key;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(net_result_ars), 0)
    INTO v_open_count, v_total_net_result
    FROM public.period_results
   WHERE month_key = p_month_key AND status = 'provisional';

  IF v_open_count = 0 THEN
    RAISE EXCEPTION 'No hay resultados provisionales pendientes de cierre en %.', p_month_key;
  END IF;

  v_close_date := (p_month_key || '-28')::DATE;

  -- Lock provisional periods & investors atomically
  UPDATE public.period_results
     SET status = 'closed'
   WHERE month_key = p_month_key AND status = 'provisional';

  FOR v_inv IN
    SELECT * FROM public.investors ORDER BY created_at ASC FOR UPDATE
  LOOP
    SELECT COALESCE(SUM(pa.gross_gain_ars), 0)
      INTO v_gross
      FROM public.period_allocations pa
      JOIN public.period_results pr ON pr.id = pa.period_id
     WHERE pr.month_key = p_month_key AND pa.investor_id = v_inv.id;

    v_pre_fee := ROUND(v_inv.finalized_balance_ars + v_gross, 2);
    v_eligible := GREATEST(0, v_pre_fee - v_inv.high_water_mark_ars);
    v_eff_rate := CASE WHEN v_inv.category = 'founder' THEN 0 ELSE v_inv.commission_rate END;
    v_comm := CASE
      WHEN v_eff_rate > 0 AND v_gross > 0
      THEN ROUND(LEAST(v_gross, v_eligible) * (v_eff_rate / 100.0), 2)
      ELSE 0
    END;
    v_net_gain := ROUND(v_gross - v_comm, 2);
    v_new_bal := ROUND(v_inv.finalized_balance_ars + v_net_gain, 2);
    v_new_hwm := ROUND(GREATEST(v_inv.high_water_mark_ars, v_new_bal), 2);

    v_total_commissions := v_total_commissions + v_comm;
    v_total_equity_after := v_total_equity_after + v_new_bal;

    UPDATE public.investors
       SET finalized_balance_ars = v_new_bal,
           finalized_gross_gain_ars = finalized_gross_gain_ars + v_gross,
           finalized_fees_paid_ars = finalized_fees_paid_ars + v_comm,
           finalized_net_gain_ars = finalized_net_gain_ars + v_net_gain,
           high_water_mark_ars = v_new_hwm,
           units = v_new_bal,
           version = version + 1,
           updated_at = v_now
     WHERE id = v_inv.id;

    INSERT INTO public.movements (
      id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
      movement_date, status, created_by, created_at
    ) VALUES (
      'mov-close-' || p_month_key || '-' || v_inv.id,
      v_inv.id,
      CASE WHEN v_net_gain >= 0 THEN 'ganancia' ELSE 'perdida' END,
      CASE WHEN v_net_gain >= 0 THEN 'verified' ELSE 'trending_down' END,
      'Cierre mensual definitivo (' || p_month_key || ')',
      CASE
        WHEN v_comm > 0 THEN 'Bruto ' || public.silven_format_ars(v_gross) || ' · Comisión SILVEN ' || public.silven_format_ars(v_comm) || ' (' || v_eff_rate || '%)'
        ELSE 'Resultado definitivo reinvertido · Sin comisión de gestión'
      END,
      v_net_gain, v_new_bal, v_close_date, 'final', p_actor_id, v_now
    ) ON CONFLICT (id) DO NOTHING;

    IF v_comm > 0 THEN
      INSERT INTO public.movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, created_by, created_at
      ) VALUES (
        'mov-fee-' || p_month_key || '-' || v_inv.id,
        v_inv.id, 'comision', 'receipt_long',
        'Comisión de gestión SILVEN (' || p_month_key || ')',
        v_eff_rate || '% sobre ganancia neta elegible (High-Water Mark)',
        -v_comm, v_new_bal, v_close_date, 'final', p_actor_id, v_now
      ) ON CONFLICT (id) DO NOTHING;
    END IF;

    INSERT INTO public.notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
    VALUES (
      'notif-close-' || p_month_key || '-' || v_inv.id,
      v_inv.id, 'verified', 'Cierre mensual definitivo ' || p_month_key,
      'Saldo confirmado: ' || public.silven_format_ars(v_new_bal) || ' ARS.',
      to_char(v_close_date, 'DD/MM/YYYY'), TRUE, CASE WHEN v_net_gain >= 0 THEN 'positive' ELSE 'neutral' END, v_now
    ) ON CONFLICT (id) DO NOTHING;
  END LOOP;

  SELECT COALESCE(NULLIF(value, '')::NUMERIC, 0) INTO v_prev_pending
    FROM public.app_settings WHERE key = 'silven_pending_commissions_ars';
  SELECT COALESCE(NULLIF(value, '')::NUMERIC, 0) INTO v_prev_liquidated
    FROM public.app_settings WHERE key = 'silven_liquidated_commissions_ars';

  v_silven_pending_after := ROUND(v_prev_pending + v_total_commissions, 2);
  v_hyperliquid_after := ROUND(v_total_equity_after + v_silven_pending_after, 2);

  IF v_total_commissions > 0 THEN
    UPDATE public.app_settings SET value = v_silven_pending_after::TEXT, updated_at = v_now
     WHERE key = 'silven_pending_commissions_ars';
    UPDATE public.app_settings SET value = ROUND(v_prev_liquidated + v_total_commissions, 2)::TEXT, updated_at = v_now
     WHERE key = 'silven_liquidated_commissions_ars';

    INSERT INTO public.silven_ledger (id, kind, title, month_key, amount_ars, notes, created_by, created_at)
    VALUES (
      'silv-close-' || p_month_key, 'liquidated',
      'Comisiones liquidadas · Cierre ' || p_month_key, p_month_key, v_total_commissions,
      'Ingresos confirmados de SILVEN TRADING al cierre mensual (HWM aplicado).',
      p_actor_id, v_now
    ) ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.locked_periods (
    month_key, closed_at, closed_by, total_net_result_ars, total_commissions_ars,
    investors_equity_ars, hyperliquid_balance_ars
  ) VALUES (
    p_month_key, v_now, p_actor_id, v_total_net_result, v_total_commissions,
    v_total_equity_after, v_hyperliquid_after
  );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'investorId', id,
    'name', name,
    'sharePct', CASE WHEN v_total_equity_after > 0 THEN ROUND((finalized_balance_ars / v_total_equity_after) * 100.0, 2) ELSE 0 END,
    'balanceARS', finalized_balance_ars
  )), '[]'::jsonb)
    INTO v_shares
    FROM public.investors;

  INSERT INTO public.valuation_snapshots (
    id, snapshot_date, event_type, description, investors_equity_ars,
    hyperliquid_balance_ars, nav_per_unit, shares_json, created_at
  ) VALUES (
    'snap-close-' || p_month_key, v_close_date, 'cierre_mensual',
    'Cierre mensual definitivo ' || p_month_key,
    v_total_equity_after, v_hyperliquid_after, 1, v_shares, v_now
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.audit_log (
    id, action, title, details, date_label, author, actor_id, actor_email, actor_role,
    entity_type, entity_id, created_at
  ) VALUES (
    'aud-close-' || p_month_key, 'CIERRE_MENSUAL',
    'Cierre mensual definitivo ' || p_month_key || ' bloqueado',
    'Resultado: ' || public.silven_format_ars(v_total_net_result) || ' · Comisiones SILVEN: ' || public.silven_format_ars(v_total_commissions),
    to_char(v_close_date, 'DD/MM/YYYY'), 'Administrador', p_actor_id, p_actor_email, 'admin',
    'locked_period', p_month_key, v_now
  );

  UPDATE public.app_settings SET value = v_now::TEXT, updated_at = v_now WHERE key = 'last_updated_at';

  v_result := jsonb_build_object(
    'ok', TRUE,
    'monthKey', p_month_key,
    'totalNetResultARS', v_total_net_result,
    'totalCommissionsARS', v_total_commissions,
    'totalInvestorsEquityAfterARS', v_total_equity_after,
    'hyperliquidBalanceAfterARS', v_hyperliquid_after
  );

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    INSERT INTO public.idempotency_keys (key, actor_id, endpoint, response_json, created_at)
    VALUES (p_idempotency_key, p_actor_id, 'POST /api/admin/monthly-close', v_result, v_now)
    ON CONFLICT (key) DO NOTHING;
  END IF;

  RETURN v_result;
END;
$$;

-- Restrict direct RPC execution strictly to service_role (server-verified Netlify Functions)
REVOKE ALL ON FUNCTION public.silven_compute_nav_locked() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.silven_register_contribution(TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.silven_register_withdrawal(TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.silven_record_adjustment(TEXT, NUMERIC, TEXT, DATE, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.silven_execute_monthly_close(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.silven_compute_nav_locked() TO service_role;
GRANT EXECUTE ON FUNCTION public.silven_register_contribution(TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.silven_register_withdrawal(TEXT, NUMERIC, DATE, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.silven_record_adjustment(TEXT, NUMERIC, TEXT, DATE, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.silven_execute_monthly_close(TEXT, TEXT, TEXT, TEXT) TO service_role;
