-- Phase 10 M-Pesa payment lifecycle forward migration (staging only).
-- Captures corrections applied directly to staging after 202612170004 was
-- originally applied. Do not edit 202612170004; this forward migration
-- reconciles the drift between the applied migration and the intended schema.
--
-- Changes:
-- 1. Grant service_role table access on payment_attempts and
--    payment_provider_events (Edge Functions execute as service_role).
-- 2. Replace pg_catalog.greatest with CASE in apply_verified_payment
--    renewal/bundle branch (PostgreSQL 17 does not expose greatest in
--    pg_catalog; set search_path = '' prevents unqualified lookup).
-- 3. Per-shop retention-month calculation in apply_verified_payment
--    retention_purchase/retention_renewal branches (was applying the
--    bundle MAX months to every shop instead of each shop's own months).
-- 4. Restore combined-attempts retention-entitlement logic for
--    purchase/renewal/upgrade kinds with retention selections > 1 month.

-- 1. Edge Functions run as service_role and need table access.
grant select, insert, update, delete on public.payment_attempts to service_role;
grant select, insert, update, delete on public.payment_provider_events to service_role;

-- 2. Replace apply_verified_payment with corrected version (pg_catalog.greatest
--    replaced by CASE; per-shop retention months; combined-attempts retention
--    block restored).
create or replace function public.apply_verified_payment(
  p_attempt_id uuid,
  p_receipt_number text,
  p_amount_minor bigint,
  p_phone_number text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_starts jsonb;
  v_shop_id uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_bundle public.subscription_bundles%rowtype;
  v_new_bundle_id uuid;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_shop_months integer;
  v_retention jsonb;
  v_sel record;
  v_sel_months integer;
begin
  perform public.assert_service_role();

  select a.* into v_attempt
  from public.payment_attempts as a
  where a.id = p_attempt_id
  for update;

  if not found then
    raise exception 'Payment attempt not found.'
      using errcode = 'P0002';
  end if;

  if v_attempt.status = 'succeeded' then
    if v_attempt.provider_receipt_number = p_receipt_number then
      return jsonb_build_object('applied', false, 'duplicate', true, 'attempt_id', v_attempt.id);
    end if;
    raise exception 'Payment attempt already succeeded with a different receipt.'
      using errcode = 'P0001';
  end if;

  if v_attempt.status = 'failed' then
    raise exception 'A failed payment attempt cannot be applied.'
      using errcode = 'P0001';
  end if;

  -- Allow created/pending/initiated (normal) and abandoned (unresolved expiry
  -- after bounded reconciliation window). Abandoned here means unresolved, not
  -- a definitive provider failure; a later server-verified success is honored.
  if v_attempt.status not in ('created', 'pending', 'initiated', 'abandoned') then
    raise exception 'Payment attempt is not payable.'
      using errcode = 'P0001';
  end if;

  if p_receipt_number is null or pg_catalog.btrim(p_receipt_number) = '' then
    raise exception 'Provider receipt number is required.'
      using errcode = '22023';
  end if;

  if p_amount_minor is distinct from v_attempt.amount_minor then
    raise exception 'Payment amount does not match the payment attempt.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.payment_attempts as other
    where other.provider_receipt_number = p_receipt_number and other.id <> v_attempt.id
  ) then
    raise exception 'Provider receipt has already been applied to another attempt.'
      using errcode = 'P0001';
  end if;

  v_starts := coalesce(v_attempt.intended -> 'shop_starts', '{}'::jsonb);
  v_retention := coalesce(v_attempt.intended -> 'retention', '[]'::jsonb);

  if v_attempt.kind = 'purchase' and v_attempt.arrangement = 'individual' then
    v_shop_id := v_attempt.shop_ids[1];
    v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_attempt.coverage_start, pg_catalog.now());
    v_end := v_start + v_attempt.billing_period_months * interval '1 month';

    insert into public.shop_subscriptions (
      shop_id, seller_account_id, bundle_id, arrangement, billing_period_months,
      status, coverage_start, coverage_end, grace_end, cancel_at_period_end
    ) values (
      v_shop_id, v_attempt.seller_account_id, null, 'individual', v_attempt.billing_period_months,
      'active', v_start, v_end, v_end + interval '3 days', false
    )
    on conflict (shop_id) do update set
      seller_account_id = excluded.seller_account_id,
      bundle_id = null,
      arrangement = 'individual',
      billing_period_months = excluded.billing_period_months,
      status = 'active',
      coverage_start = excluded.coverage_start,
      coverage_end = excluded.coverage_end,
      grace_end = excluded.grace_end,
      cancel_at_period_end = false;

  elsif v_attempt.kind = 'purchase' and v_attempt.arrangement = 'bundle' then
    v_period_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_period_end := (select pg_catalog.max((value)::timestamptz + v_attempt.billing_period_months * interval '1 month') from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_period_start := coalesce(v_period_start, v_attempt.coverage_start, pg_catalog.now());
    v_period_end := coalesce(v_period_end, v_attempt.coverage_end, v_period_start + v_attempt.billing_period_months * interval '1 month');

    insert into public.subscription_bundles (
      seller_account_id, capacity, billing_period_months, status,
      period_start, period_end, grace_end, cancel_at_period_end
    ) values (
      v_attempt.seller_account_id,
      (v_attempt.intended ->> 'capacity')::integer,
      v_attempt.billing_period_months, 'active',
      v_period_start, v_period_end, v_period_end + interval '3 days', false
    )
    returning id into v_new_bundle_id;

    for v_shop_id in select pg_catalog.unnest(v_attempt.shop_ids) as shop_id loop
      v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_period_start);
      v_end := v_start + v_attempt.billing_period_months * interval '1 month';

      insert into public.bundle_shops (bundle_id, shop_id, seller_account_id)
      values (v_new_bundle_id, v_shop_id, v_attempt.seller_account_id)
      on conflict (shop_id) do nothing;

      insert into public.shop_subscriptions (
        shop_id, seller_account_id, bundle_id, arrangement, billing_period_months,
        status, coverage_start, coverage_end, grace_end, cancel_at_period_end
      ) values (
        v_shop_id, v_attempt.seller_account_id, v_new_bundle_id, 'bundle', v_attempt.billing_period_months,
        'active', v_start, v_end, v_end + interval '3 days', false
      )
      on conflict (shop_id) do update set
        seller_account_id = excluded.seller_account_id,
        bundle_id = excluded.bundle_id,
        arrangement = 'bundle',
        billing_period_months = excluded.billing_period_months,
        status = 'active',
        coverage_start = excluded.coverage_start,
        coverage_end = excluded.coverage_end,
        grace_end = excluded.grace_end,
        cancel_at_period_end = false;
    end loop;

  elsif v_attempt.kind = 'renewal' and v_attempt.arrangement = 'individual' then
    v_shop_id := v_attempt.shop_ids[1];
    v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_attempt.coverage_start);
    v_end := v_start + v_attempt.billing_period_months * interval '1 month';

    update public.shop_subscriptions as sub
    set billing_period_months = v_attempt.billing_period_months,
        status = 'active',
        coverage_start = v_start,
        coverage_end = v_end,
        grace_end = v_end + interval '3 days',
        cancel_at_period_end = false
    where sub.shop_id = v_shop_id;

    if not found then
      raise exception 'Subscription to renew was not found.'
        using errcode = 'P0002';
    end if;

  elsif v_attempt.kind = 'renewal' and v_attempt.arrangement = 'bundle' then
    select b.* into v_bundle
    from public.subscription_bundles as b
    where b.id = v_attempt.bundle_id
    for update;

    if not found then
      raise exception 'Bundle to renew was not found.'
        using errcode = 'P0002';
    end if;

    for v_shop_id in select pg_catalog.unnest(v_attempt.shop_ids) as shop_id loop
      v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_attempt.coverage_start);
      v_end := v_start + v_attempt.billing_period_months * interval '1 month';

      update public.shop_subscriptions as sub
      set billing_period_months = v_attempt.billing_period_months,
          status = 'active',
          coverage_start = v_start,
          coverage_end = v_end,
          grace_end = v_end + interval '3 days',
          cancel_at_period_end = false
      where sub.shop_id = v_shop_id;
    end loop;

    update public.subscription_bundles as b
    set capacity = CASE WHEN coalesce(
          nullif(v_attempt.intended ->> 'new_capacity', '')::integer, b.capacity) > 5
          THEN coalesce(nullif(v_attempt.intended ->> 'new_capacity', '')::integer, b.capacity)
          ELSE 5 END,
        billing_period_months = v_attempt.billing_period_months,
        status = 'active',
        period_start = v_attempt.coverage_start,
        period_end = v_attempt.coverage_end,
        grace_end = v_attempt.coverage_end + interval '3 days',
        cancel_at_period_end = false,
        scheduled_capacity = null
    where b.id = v_bundle.id;

  elsif v_attempt.kind = 'upgrade' then
    select b.* into v_bundle
    from public.subscription_bundles as b
    where b.id = v_attempt.bundle_id
    for update;

    if not found then
      raise exception 'Bundle to upgrade was not found.'
        using errcode = 'P0002';
    end if;

    update public.subscription_bundles as b
    set capacity = (v_attempt.intended ->> 'new_capacity')::integer
    where b.id = v_bundle.id;

    for v_shop_id in select pg_catalog.unnest(v_attempt.shop_ids) as shop_id loop
      v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_attempt.coverage_start, pg_catalog.now());
      v_end := v_attempt.coverage_end;

      insert into public.bundle_shops (bundle_id, shop_id, seller_account_id)
      values (v_bundle.id, v_shop_id, v_attempt.seller_account_id)
      on conflict (shop_id) do nothing;

      insert into public.shop_subscriptions (
        shop_id, seller_account_id, bundle_id, arrangement, billing_period_months,
        status, coverage_start, coverage_end, grace_end, cancel_at_period_end
      ) values (
        v_shop_id, v_attempt.seller_account_id, v_bundle.id, 'bundle', v_bundle.billing_period_months,
        'active', v_start, v_end, v_bundle.grace_end, false
      )
      on conflict (shop_id) do update set
        seller_account_id = excluded.seller_account_id,
        bundle_id = excluded.bundle_id,
        arrangement = 'bundle',
        billing_period_months = excluded.billing_period_months,
        status = 'active',
        coverage_start = excluded.coverage_start,
        coverage_end = excluded.coverage_end,
        grace_end = excluded.grace_end,
        cancel_at_period_end = false;
    end loop;

  elsif v_attempt.kind in ('retention_purchase', 'retention_renewal') then
    for v_shop_id in select pg_catalog.unnest(v_attempt.shop_ids) as shop_id loop
      v_start := coalesce(nullif(v_starts ->> v_shop_id::text, '')::timestamptz, v_attempt.coverage_start, pg_catalog.now());
      v_shop_months := coalesce((
        select (elem ->> 'months')::integer
        from pg_catalog.jsonb_array_elements(coalesce(v_attempt.intended -> 'retention', '[]'::jsonb)) as elem
        where (elem ->> 'shop_id')::uuid = v_shop_id
        limit 1
      ), v_attempt.billing_period_months);
      v_end := v_start + v_shop_months * interval '1 month';

      insert into public.retention_entitlements (
        shop_id, seller_account_id, interval_unit, billing_period_months, status,
        period_start, period_end, grace_end, cancel_at_period_end
      ) values (
        v_shop_id, v_attempt.seller_account_id, 'weekly', v_shop_months, 'active',
        v_start, v_end, v_end + interval '3 days', false
      )
      on conflict (shop_id) do update set
        seller_account_id = excluded.seller_account_id,
        interval_unit = excluded.interval_unit,
        billing_period_months = excluded.billing_period_months,
        status = 'active',
        period_start = excluded.period_start,
        period_end = excluded.period_end,
        grace_end = excluded.grace_end,
        cancel_at_period_end = false;
    end loop;

  else
    raise exception 'Unsupported payment attempt arrangement.'
      using errcode = 'P0001';
  end if;

  -- Combined attempts: apply extended-retention selections (durations above
  -- the free first month) alongside the subscription. One-month selections
  -- are the free standard arrangement and create no entitlement row.
  if v_attempt.kind in ('purchase', 'renewal', 'upgrade')
     and pg_catalog.jsonb_typeof(v_retention) = 'array' then
    for v_sel in
      select (elem ->> 'shop_id')::uuid as shop_id,
             (elem ->> 'months')::integer as months
      from pg_catalog.jsonb_array_elements(v_retention) as elem
      where (elem ->> 'months')::integer > 1
    loop
      v_start := pg_catalog.now();
      v_end := v_start + v_sel.months * interval '1 month';
      insert into public.retention_entitlements (
        shop_id, seller_account_id, interval_unit, billing_period_months, status,
        period_start, period_end, grace_end, cancel_at_period_end
      ) values (
        v_sel.shop_id, v_attempt.seller_account_id, 'weekly', v_sel.months, 'active',
        v_start, v_end, v_end + interval '3 days', false
      )
      on conflict (shop_id) do update set
        seller_account_id = excluded.seller_account_id,
        interval_unit = excluded.interval_unit,
        billing_period_months = excluded.billing_period_months,
        status = 'active',
        period_start = excluded.period_start,
        period_end = excluded.period_end,
        grace_end = excluded.grace_end,
        cancel_at_period_end = false;
    end loop;
  end if;

  update public.payment_attempts as a
  set status = 'succeeded',
      provider_receipt_number = p_receipt_number,
      phone_number = coalesce(p_phone_number, a.phone_number),
      succeeded_at = pg_catalog.now(),
      failure_reason = null
  where a.id = v_attempt.id;

  perform public.record_subscription_audit(
    v_attempt.seller_account_id, 'payment_applied', 'provider',
    case when pg_catalog.cardinality(v_attempt.shop_ids) = 1 then v_attempt.shop_ids[1] else null end,
    v_attempt.bundle_id, v_attempt.id, null, null,
    jsonb_build_object('kind', v_attempt.kind, 'arrangement', v_attempt.arrangement,
                       'amount_minor', v_attempt.amount_minor,
                       'receipt_number', p_receipt_number,
                       'applied_from_status', v_attempt.status));

  perform public.enqueue_seller_notification(
    v_attempt.seller_account_id,
    'payment_succeeded',
    'Payment confirmed',
    'Your M-Pesa payment was confirmed and your plan coverage has been updated.',
    '/workspace/billing',
    'payment_succeeded:' || v_attempt.id::text);

  return jsonb_build_object('applied', true, 'duplicate', false, 'attempt_id', v_attempt.id, 'kind', v_attempt.kind);
end;
$$;

revoke execute on function public.apply_verified_payment(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_verified_payment(uuid, text, bigint, text) to service_role;
