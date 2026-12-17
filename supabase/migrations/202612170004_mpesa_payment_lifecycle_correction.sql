-- Phase 10 M-Pesa payment lifecycle correction (staging only).
-- Fixes:
-- - allow verified late-success application for unresolved/abandoned initiated
--   attempts (never for definitive failures) so a real payment is not lost;
-- - stop lifecycle from blindly abandoning initiated attempts without a final
--   provider verification (reconcile performs bounded final verification);
-- - record reconciliation metadata on attempts for audit/retry visibility.

alter table public.payment_attempts
  add column if not exists last_reconciled_at timestamptz,
  add column if not exists reconcile_attempts integer not null default 0,
  add column if not exists last_provider_result_code text,
  add column if not exists last_provider_result_desc text;

create index if not exists payment_attempts_reconcile_idx
  on public.payment_attempts (status, created_at, last_reconciled_at)
  where status = 'initiated';

-- Edge Functions run as service_role and need table access for reconcile/callback.
grant select, insert, update, delete on public.payment_attempts to service_role;
grant select, insert, update, delete on public.payment_provider_events to service_role;

-- Apply a verified payment. Idempotent. Allows late verified success for an
-- unresolved/abandoned attempt (abandonment is a bounded unresolved outcome,
-- not proof of provider failure) so real money is never silently discarded.
-- Definitive provider failures remain terminal and cannot become success.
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
-- Lifecycle correction: do not abandon initiated attempts without a final
-- provider verification. Reconciliation owns initiated-attempt resolution
-- (it can query Daraja and will record a final unresolved outcome only after
-- a final query). Lifecycle only abandons stale attempts that never reached
-- STK initiation (created/pending) after their own expiry window.
create or replace function public.run_subscription_lifecycle()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_abandoned integer := 0;
  v_grace integer := 0;
  v_expired integer := 0;
  v_downgraded integer := 0;
  v_count integer;
  v_row record;
  v_selected integer;
  v_snapshot_jobs integer;
  v_aggregates integer;
  v_purge jsonb;
begin
  perform public.assert_service_role();

  -- Abandon only attempts that never reached provider initiation and have
  -- expired. Initiated attempts are resolved by mpesa-reconcile, which must
  -- perform a final Daraja query before any terminal unresolved outcome.
  update public.payment_attempts as a
  set status = 'abandoned',
      failure_reason = coalesce(a.failure_reason, 'Payment attempt expired before payment was confirmed.')
  where a.status = 'created'
    and a.expires_at < v_now;

  get diagnostics v_count = row_count;
  v_abandoned := v_count;

  -- Resolve scheduled bundle downgrades at period end.
  for v_row in
    select b.id, b.seller_account_id, b.capacity, b.scheduled_capacity, b.period_end
    from public.subscription_bundles as b
    where b.scheduled_capacity is not null
      and b.period_end <= v_now
      and b.status in ('active', 'grace')
  loop
    select pg_catalog.count(*) into v_selected
    from public.bundle_shops as bs
    where bs.bundle_id = v_row.id;

    if v_selected <= v_row.scheduled_capacity then
      update public.subscription_bundles as b
      set capacity = v_row.scheduled_capacity,
          scheduled_capacity = null
      where b.id = v_row.id;
      v_downgraded := v_downgraded + 1;
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'bundle_downgraded', 'Bundle capacity updated',
        'Your bundle capacity changed at the end of the paid period. Renew at the new capacity in Billing.',
        '/workspace/billing',
        'downgraded:' || v_row.id::text || ':' || v_row.period_end::date::text);
    else
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'downgrade_blocked', 'Bundle downgrade needs attention',
        'Your bundle still has more selected shops than the scheduled capacity. Remove shops in Billing before the new capacity can take effect.',
        '/workspace/billing',
        'downgrade_blocked:' || v_row.id::text || ':' || v_row.period_end::date::text);
    end if;
  end loop;

  -- Shop subscription transitions.
  for v_row in
    select sub.id, sub.seller_account_id, sub.shop_id, sub.status, sub.coverage_end, sub.grace_end
    from public.shop_subscriptions as sub
    where (sub.status = 'active' and sub.coverage_end <= v_now and v_now < sub.grace_end)
       or (sub.status in ('active', 'grace') and v_now >= sub.grace_end)
  loop
    if v_now >= v_row.grace_end then
      update public.shop_subscriptions as sub
      set status = 'expired'
      where sub.id = v_row.id;
      v_expired := v_expired + 1;
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'subscription_expired', 'Shop plan expired',
        'A shop plan has expired. The shop can no longer accept orders until a plan is renewed or purchased in Billing. Your shop and order records are preserved.',
        '/workspace/billing',
        'sub_expired:' || v_row.id::text || ':' || v_row.grace_end::date::text);
    else
      update public.shop_subscriptions as sub
      set status = 'grace'
      where sub.id = v_row.id;
      v_grace := v_grace + 1;
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'subscription_grace', 'Shop plan in grace period',
        'A shop plan period has ended. Renew within the 3-day grace period to keep accepting orders without interruption.',
        '/workspace/billing',
        'sub_grace:' || v_row.id::text || ':' || v_row.coverage_end::date::text);
    end if;
  end loop;

  -- Bundle transitions mirror their period/grace dates.
  for v_row in
   select b.id, b.seller_account_id, b.status, b.period_end, b.grace_end
    from public.subscription_bundles as b
    where (b.status = 'active' and b.period_end <= v_now and v_now < b.grace_end)
       or (b.status in ('active', 'grace') and v_now >= b.grace_end)
  loop
    if v_now >= v_row.grace_end then
      update public.subscription_bundles as b set status = 'expired' where b.id = v_row.id;
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'bundle_expired', 'Bundle expired',
        'A shop bundle has expired. Renew in Billing to restore order acceptance for its shops.',
        '/workspace/billing',
        'bundle_expired:' || v_row.id::text || ':' || v_row.grace_end::date::text);
    else
      update public.subscription_bundles as b set status = 'grace' where b.id = v_row.id;
      perform public.enqueue_seller_notification(
        v_row.seller_account_id, 'bundle_grace', 'Bundle in grace period',
        'A bundle period has ended. Renew within the 3-day grace period to keep its shops accepting orders.',
        '/workspace/billing',
        'bundle_grace:' || v_row.id::text || ':' || v_row.period_end::date::text);
    end if;
  end loop;

  -- Retention transitions.
  for v_row in
    select ent.shop_id, ent.seller_account_id, ent.status, ent.period_end, ent.grace_end
    from public.retention_entitlements as ent
    where (ent.status = 'active' and ent.period_end <= v_now and v_now < ent.grace_end)
       or (ent.status in ('active', 'grace') and v_now >= ent.grace_end)
  loop
    if v_now >= v_row.grace_end then
      update public.retention_entitlements as ent
      set status = 'expired'
      where ent.shop_id = v_row.shop_id;
    else
      update public.retention_entitlements as ent
      set status = 'grace'
      where ent.shop_id = v_row.shop_id;
    end if;
  end loop;

  -- Trial ending notices (new 28-day trials first, then legacy).
  insert into public.seller_notifications (seller_account_id, kind, title, body, link_path, dedupe_key)
  select
    a.id, 'trial_expiring', 'Free trial ending soon',
    'Your free trial for your first published shop ends soon. Add a plan in Billing so the shop can keep accepting orders.',
    '/workspace/billing',
    'trial_expiring:' || coalesce(a.trial_ends_at, a.trial_started_at + interval '30 days')::date::text
  from public.seller_accounts as a
  where a.trial_started_at is not null
    and coalesce(a.trial_ends_at, a.trial_started_at + interval '30 days') between v_now and v_now + interval '3 days'
  on conflict (seller_account_id, dedupe_key) where dedupe_key is not null do nothing;

  -- Records housekeeping.
  v_snapshot_jobs := public.create_due_snapshot_jobs();
  v_aggregates := public.refresh_monthly_sales_aggregates(
    (pg_catalog.date_trunc('month', v_now) - interval '1 month')::date);
  v_purge := public.purge_eligible_records();

  return jsonb_build_object(
    'abandoned_attempts', v_abandoned,
    'grace_started', v_grace,
    'expired_subscriptions', v_expired,
    'downgrades_applied', v_downgraded,
    'snapshot_jobs_created', v_snapshot_jobs,
    'aggregate_rows_refreshed', v_aggregates,
    'purge', v_purge);
end;
$$;

revoke execute on function public.run_subscription_lifecycle() from public, anon, authenticated;
grant execute on function public.run_subscription_lifecycle() to service_role;

-- Record reconciliation metadata for an initiated attempt. Service role only.
create or replace function public.record_reconcile_check(
  p_attempt_id uuid,
  p_result_code text,
  p_result_desc text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_service_role();
  update public.payment_attempts as a
  set last_reconciled_at = pg_catalog.now(),
      reconcile_attempts = coalesce(a.reconcile_attempts, 0) + 1,
      last_provider_result_code = pg_catalog.left(coalesce(p_result_code, ''), 40),
      last_provider_result_desc = pg_catalog.left(coalesce(p_result_desc, ''), 300)
  where a.id = p_attempt_id
    and a.status in ('created', 'pending', 'initiated', 'abandoned');
end;
$$;

revoke execute on function public.record_reconcile_check(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_reconcile_check(uuid, text, text) to service_role;

-- Mark an unresolved initiated attempt as abandoned only after a final
-- reconciliation query found no definitive outcome. This preserves audit
-- information and keeps the outcome distinct from a provider-confirmed
-- failure. Late verified success remains applicable via
-- apply_verified_payment().
create or replace function public.abandon_unresolved_payment_attempt(
  p_attempt_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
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
    return jsonb_build_object('abandoned', false, 'reason', 'already_succeeded', 'attempt_id', v_attempt.id);
  end if;
  if v_attempt.status = 'failed' then
    return jsonb_build_object('abandoned', false, 'reason', 'already_failed', 'attempt_id', v_attempt.id);
  end if;
  if v_attempt.status = 'abandoned' then
    return jsonb_build_object('abandoned', true, 'duplicate', true, 'attempt_id', v_attempt.id);
  end if;
  if v_attempt.status not in ('created', 'pending', 'initiated') then
    raise exception 'Payment attempt cannot be abandoned from this status.'
      using errcode = 'P0001';
  end if;

  update public.payment_attempts as a
  set status = 'abandoned',
      failure_reason = pg_catalog.left(coalesce(p_reason, 'Payment outcome could not be confirmed.'), 300)
  where a.id = v_attempt.id;

  perform public.record_subscription_audit(
    v_attempt.seller_account_id, 'payment_unresolved_abandoned', 'system',
    null, v_attempt.bundle_id, v_attempt.id, null,
    pg_catalog.left(coalesce(p_reason, 'Payment outcome could not be confirmed.'), 300),
    jsonb_build_object('kind', v_attempt.kind, 'previous_status', v_attempt.status,
                       'last_provider_result_code', v_attempt.last_provider_result_code));

  perform public.enqueue_seller_notification(
    v_attempt.seller_account_id,
    'payment_unresolved',
    'Payment confirmation pending',
    'We could not confirm the final M-Pesa result for this payment. If money was deducted, contact support with your M-Pesa message before trying again.',
    '/workspace/billing',
    'payment_unresolved:' || v_attempt.id::text);

  return jsonb_build_object('abandoned', true, 'duplicate', false, 'attempt_id', v_attempt.id);
end;
$$;

revoke execute on function public.abandon_unresolved_payment_attempt(uuid, text) from public, anon, authenticated;
grant execute on function public.abandon_unresolved_payment_attempt(uuid, text) to service_role;
