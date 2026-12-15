-- Phase 10 fix: greatest()/least() are SQL value functions and cannot be
-- called as pg_catalog.greatest(int, int) at runtime. Recreate the four
-- affected functions with unqualified calls (bodies carried forward from
-- 202612150001 with only that change).

create or replace function public.create_subscription_payment(
  p_kind text,
  p_shop_ids uuid[],
  p_billing_period_months integer,
  p_phone_number text,
  p_bundle_id uuid default null,
  p_bundle_capacity integer default null
)
returns table (
  attempt_id uuid,
  amount_minor bigint,
  currency text,
  status text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_account_id uuid;
  v_count integer;
  v_phone text;
  v_amount bigint;
  v_arrangement text;
  v_discount integer;
  v_base bigint;
  v_starts jsonb := '{}'::jsonb;
  v_coverage_start timestamptz;
  v_coverage_end timestamptz;
  v_intended jsonb;
  v_attempt_id uuid;
  v_expires_at timestamptz := pg_catalog.now() + interval '30 minutes';
  v_shop_id uuid;
  v_shop_start timestamptz;
  v_trial_end timestamptz;
  v_bundle public.subscription_bundles%rowtype;
  v_sub public.shop_subscriptions%rowtype;
  v_ent public.retention_entitlements%rowtype;
  v_anchor timestamptz;
  v_full_net bigint;
  v_frac numeric;
  v_new_capacity integer;
  v_total_selected integer;
begin
  if v_uid is null then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if p_kind not in ('purchase', 'renewal', 'upgrade', 'retention_purchase', 'retention_renewal') then
    raise exception 'Unsupported payment kind.'
      using errcode = '22023';
  end if;

  v_discount := public.subscription_discount_percent(p_billing_period_months);
  if v_discount is null then
    raise exception 'Billing period must be 1, 6 or 12 months.'
      using errcode = '22023';
  end if;

  if p_shop_ids is null or pg_catalog.cardinality(p_shop_ids) = 0 then
    raise exception 'Select at least one shop.'
      using errcode = '22023';
  end if;

  v_count := pg_catalog.cardinality(p_shop_ids);
  if (select pg_catalog.count(distinct x) from pg_catalog.unnest(p_shop_ids) as x) <> v_count then
    raise exception 'Duplicate shops are not allowed.'
      using errcode = '22023';
  end if;

  if (select pg_catalog.count(*) from public.shops as s where s.id = any (p_shop_ids)) <> v_count then
    raise exception 'Shop not found.'
      using errcode = 'P0002';
  end if;

  if (select pg_catalog.count(distinct s.seller_account_id)
        from public.shops as s where s.id = any (p_shop_ids)) <> 1 then
    raise exception 'All shops must belong to the same seller account.'
      using errcode = '22023';
  end if;

  select s.seller_account_id into v_account_id
  from public.shops as s
  where s.id = p_shop_ids[1];

  if not public.is_seller_account_member(v_account_id, v_uid) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_account_id::text));

  v_phone := public.normalize_whatsapp_number(p_phone_number);
  if v_phone is null then
    raise exception 'Valid M-Pesa phone number is required (for example 0712345678).'
      using errcode = '22023';
  end if;

  if p_kind = 'purchase' then
    if p_bundle_id is not null then
      raise exception 'bundle_id is only used for renewal or upgrade.'
        using errcode = '22023';
    end if;

    if p_bundle_capacity is not null then
      v_arrangement := 'bundle';
      if p_bundle_capacity % 5 <> 0 or p_bundle_capacity < 5 or p_bundle_capacity > 500 then
        raise exception 'Bundle capacity must be a multiple of 5 between 5 and 500.'
          using errcode = '22023';
      end if;
      if v_count <> p_bundle_capacity then
        raise exception 'A new bundle must select exactly its capacity in shops.'
          using errcode = '22023';
      end if;
    else
      v_arrangement := 'individual';
      if v_count <> 1 then
        raise exception 'An individual plan covers exactly one shop. Use a bundle for multiple shops.'
          using errcode = '22023';
      end if;
    end if;

    for v_shop_id in select pg_catalog.unnest(p_shop_ids) as shop_id loop
      if exists (
        select 1 from public.shop_subscriptions as sub
        where sub.shop_id = v_shop_id
          and sub.status in ('active', 'grace')
          and sub.coverage_end > pg_catalog.now()
      ) then
        raise exception 'A selected shop already has paid coverage. Use renewal instead.'
          using errcode = 'P0001';
      end if;

      v_shop_start := pg_catalog.now();
      select coalesce(a.trial_ends_at, a.trial_started_at + interval '28 days')
        into v_trial_end
      from public.seller_accounts as a
      where a.id = v_account_id and a.trial_shop_id = v_shop_id;
      if found and v_trial_end > pg_catalog.now() then
        -- No double charge: paid coverage for the trial shop starts when
        -- the trial ends.
        v_shop_start := v_trial_end;
      end if;

      v_starts := v_starts || jsonb_build_object(v_shop_id::text, v_shop_start);
    end loop;

    v_base := 25000::bigint * v_count * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100;
    v_coverage_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_coverage_end := (select pg_catalog.max((value)::timestamptz + p_billing_period_months * interval '1 month') from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_intended := jsonb_build_object(
      'shop_starts', v_starts,
      'capacity', coalesce(p_bundle_capacity, v_count));

  elsif p_kind = 'renewal' then
    if p_bundle_id is not null then
      v_arrangement := 'bundle';
      select b.* into v_bundle
      from public.subscription_bundles as b
      where b.id = p_bundle_id
      for update;

      if not found or v_bundle.seller_account_id <> v_account_id then
        raise exception 'Bundle not found.'
          using errcode = 'P0002';
      end if;
      if v_bundle.status not in ('active', 'grace') then
        raise exception 'This bundle has expired. Purchase a new plan instead.'
          using errcode = 'P0001';
      end if;
      if pg_catalog.now() < v_bundle.period_start then
        raise exception 'This bundle already has coverage scheduled.'
          using errcode = 'P0001';
      end if;
      if v_count <> (select pg_catalog.count(*) from public.bundle_shops as bs where bs.bundle_id = v_bundle.id)
         or exists (select 1 from pg_catalog.unnest(p_shop_ids) as x(shop_id)
                    where not exists (select 1 from public.bundle_shops as bs
                                      where bs.bundle_id = v_bundle.id and bs.shop_id = x.shop_id)) then
        raise exception 'Renewal must cover exactly the shops currently in the bundle.'
          using errcode = '22023';
      end if;

      v_anchor := v_bundle.period_end;
      -- A scheduled downgrade takes effect for this renewal period.
      if v_bundle.scheduled_capacity is not null and v_count <= v_bundle.scheduled_capacity then
        v_intended := jsonb_build_object('new_capacity', v_bundle.scheduled_capacity);
      else
        v_intended := '{}'::jsonb;
      end if;
    else
      v_arrangement := 'individual';
      if v_count <> 1 then
        raise exception 'An individual renewal covers exactly one shop.'
          using errcode = '22023';
      end if;

      select sub.* into v_sub
      from public.shop_subscriptions as sub
      where sub.shop_id = p_shop_ids[1]
      for update;

      if not found or v_sub.arrangement <> 'individual' or v_sub.seller_account_id <> v_account_id then
        raise exception 'No individual subscription exists for this shop.'
          using errcode = 'P0002';
      end if;
      if v_sub.status not in ('active', 'grace') then
        raise exception 'This subscription has expired. Purchase a new plan instead.'
          using errcode = 'P0001';
      end if;
      if pg_catalog.now() < v_sub.coverage_start then
        raise exception 'This shop already has coverage scheduled.'
          using errcode = 'P0001';
      end if;

      v_anchor := v_sub.coverage_end;
      v_intended := '{}'::jsonb;
    end if;

    for v_shop_id in select pg_catalog.unnest(p_shop_ids) as shop_id loop
      v_starts := v_starts || jsonb_build_object(v_shop_id::text, v_anchor);
    end loop;

    v_base := 25000::bigint * v_count * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100;
    v_coverage_start := v_anchor;
    v_coverage_end := v_anchor + p_billing_period_months * interval '1 month';
    v_intended := v_intended || jsonb_build_object('shop_starts', v_starts);

  elsif p_kind = 'upgrade' then
    v_arrangement := 'bundle';
    if p_bundle_id is null then
      raise exception 'bundle_id is required for an upgrade.'
        using errcode = '22023';
    end if;

    select b.* into v_bundle
    from public.subscription_bundles as b
    where b.id = p_bundle_id
    for update;

    if not found or v_bundle.seller_account_id <> v_account_id then
      raise exception 'Bundle not found.'
        using errcode = 'P0002';
    end if;
    if pg_catalog.now() >= v_bundle.period_end then
      raise exception 'This bundle period has ended. Renew the bundle before adding shops.'
        using errcode = 'P0001';
    end if;

    for v_shop_id in select pg_catalog.unnest(p_shop_ids) as shop_id loop
      if exists (select 1 from public.bundle_shops as bs where bs.shop_id = v_shop_id) then
        raise exception 'A selected shop is already in a bundle.'
          using errcode = 'P0001';
      end if;
      if exists (
        select 1 from public.shop_subscriptions as sub
        where sub.shop_id = v_shop_id and sub.status in ('active', 'grace')
          and sub.coverage_end > pg_catalog.now()
      ) then
        raise exception 'A selected shop already has paid coverage.'
          using errcode = 'P0001';
      end if;
      v_starts := v_starts || jsonb_build_object(v_shop_id::text, pg_catalog.now());
    end loop;

    v_total_selected := (select pg_catalog.count(*) from public.bundle_shops as bs where bs.bundle_id = v_bundle.id) + v_count;
    v_new_capacity := greatest(
      v_bundle.capacity,
      ((v_total_selected + 4) / 5) * 5);
    if v_new_capacity > 500 then
      raise exception 'Bundle capacity cannot exceed 500 shops.'
        using errcode = '22023';
    end if;

    v_base := 25000::bigint * v_count * v_bundle.billing_period_months;
    v_full_net := v_base - (v_base * public.subscription_discount_percent(v_bundle.billing_period_months)) / 100;
    v_frac := extract(epoch from (v_bundle.period_end - pg_catalog.now()))
      / pg_catalog.nullif(extract(epoch from (v_bundle.period_end - v_bundle.period_start)), 0);
    v_frac := least(greatest(v_frac, 0), 1);
    v_amount := pg_catalog.round(v_full_net::numeric * v_frac)::bigint;
    if v_amount < 1 then
      raise exception 'Nothing remains in the current bundle period to upgrade.'
        using errcode = 'P0001';
    end if;

    v_coverage_start := pg_catalog.now();
    v_coverage_end := v_bundle.period_end;
    v_intended := jsonb_build_object(
      'shop_starts', v_starts,
      'new_capacity', v_new_capacity);

  elsif p_kind = 'retention_purchase' then
    v_arrangement := 'retention';
    if p_bundle_id is not null then
      raise exception 'bundle_id is not used for retention purchases.'
        using errcode = '22023';
    end if;

    for v_shop_id in select pg_catalog.unnest(p_shop_ids) as shop_id loop
      if exists (
        select 1 from public.retention_entitlements as ent
        where ent.shop_id = v_shop_id
          and ent.status in ('active', 'grace')
          and ent.period_end > pg_catalog.now()
      ) then
        raise exception 'A selected shop already has extended retention. Use renewal instead.'
          using errcode = 'P0001';
      end if;
      v_starts := v_starts || jsonb_build_object(v_shop_id::text, pg_catalog.now());
    end loop;

    v_base := 25000::bigint * v_count * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100;
    v_coverage_start := pg_catalog.now();
    v_coverage_end := v_coverage_start + p_billing_period_months * interval '1 month';
    v_intended := jsonb_build_object('shop_starts', v_starts);

  else -- retention_renewal
    v_arrangement := 'retention';
    if p_bundle_id is not null then
      raise exception 'bundle_id is not used for retention renewals.'
        using errcode = '22023';
    end if;

    for v_shop_id in select pg_catalog.unnest(p_shop_ids) as shop_id loop
      select ent.* into v_ent
      from public.retention_entitlements as ent
      where ent.shop_id = v_shop_id
      for update;

      if not found or v_ent.seller_account_id <> v_account_id then
        raise exception 'No retention entitlement exists for a selected shop.'
          using errcode = 'P0002';
      end if;
      if v_ent.status not in ('active', 'grace') then
        raise exception 'Extended retention has expired for a selected shop. Purchase it again instead.'
          using errcode = 'P0001';
      end if;
      v_starts := v_starts || jsonb_build_object(v_shop_id::text, v_ent.period_end);
    end loop;

    v_base := 25000::bigint * v_count * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100;
    v_coverage_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_coverage_end := (select pg_catalog.max((value)::timestamptz + p_billing_period_months * interval '1 month') from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_intended := jsonb_build_object('shop_starts', v_starts);
  end if;

  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, bundle_id, shop_ids,
    billing_period_months, amount_minor, currency, status, phone_number,
    intended, coverage_start, coverage_end, expires_at
  ) values (
    v_account_id, p_kind, v_arrangement, p_bundle_id, p_shop_ids,
    p_billing_period_months, v_amount, 'KES', 'created', v_phone,
    v_intended, v_coverage_start, v_coverage_end, v_expires_at
  )
  returning id into v_attempt_id;

  perform public.record_subscription_audit(
    v_account_id, 'payment_attempt_created', 'seller',
    null, p_bundle_id, v_attempt_id, v_uid, null,
    jsonb_build_object('kind', p_kind, 'arrangement', v_arrangement,
                       'amount_minor', v_amount, 'shop_count', v_count));

  return query select v_attempt_id, v_amount, 'KES'::text, 'created'::text, v_expires_at;
end;
$$;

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

  if v_attempt.status not in ('created', 'pending', 'initiated') then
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
    set capacity = greatest(5, coalesce(
          nullif(v_attempt.intended ->> 'new_capacity', '')::integer, b.capacity)),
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
      v_end := v_start + v_attempt.billing_period_months * interval '1 month';

      insert into public.retention_entitlements (
        shop_id, seller_account_id, interval_unit, billing_period_months, status,
        period_start, period_end, grace_end, cancel_at_period_end
      ) values (
        v_shop_id, v_attempt.seller_account_id, 'weekly', v_attempt.billing_period_months, 'active',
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

  update public.payment_attempts as a
  set status = 'succeeded',
      provider_receipt_number = p_receipt_number,
      phone_number = coalesce(p_phone_number, a.phone_number),
      succeeded_at = pg_catalog.now()
  where a.id = v_attempt.id;

  perform public.record_subscription_audit(
    v_attempt.seller_account_id, 'payment_applied', 'provider',
    case when pg_catalog.cardinality(v_attempt.shop_ids) = 1 then v_attempt.shop_ids[1] else null end,
    v_attempt.bundle_id, v_attempt.id, null, null,
    jsonb_build_object('kind', v_attempt.kind, 'arrangement', v_attempt.arrangement,
                       'amount_minor', v_attempt.amount_minor,
                       'receipt_number', p_receipt_number));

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

create or replace function public.list_sales_ledger(
  p_account_id uuid,
  p_shop_id uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  order_id uuid,
  order_reference text,
  shop_id uuid,
  shop_name text,
  customer_name text,
  customer_whatsapp text,
  fulfillment_method text,
  status text,
  subtotal_minor bigint,
  delivery_fee_minor bigint,
  total_minor bigint,
  submitted_at timestamptz,
  item_count bigint,
  item_quantity bigint,
  items jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if auth.uid() is null or not public.is_seller_account_member(p_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if p_shop_id is not null and not exists (
    select 1 from public.shops as s
    where s.id = p_shop_id and s.seller_account_id = p_account_id
  ) then
    raise exception 'Shop not found.'
      using errcode = 'P0002';
  end if;

  return query
  select
    o.id,
    o.order_reference,
    o.shop_id,
    s.name,
    o.customer_name,
    o.customer_whatsapp,
    o.fulfillment_method,
    o.status,
    o.subtotal_minor,
    o.delivery_fee_minor,
    o.total_minor,
    o.submitted_at,
    pg_catalog.count(oi.id),
    coalesce(pg_catalog.sum(oi.quantity), 0),
    coalesce(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'product_title', oi.product_title,
        'variant_name', oi.variant_name,
        'quantity', oi.quantity,
        'unit_price_minor', oi.unit_price_minor,
        'line_total_minor', oi.line_total_minor
      ) order by oi.product_title, oi.id
    ) filter (where oi.id is not null), '[]'::jsonb)
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  left join public.order_items as oi on oi.order_id = o.id
  where o.seller_account_id = p_account_id
    and (p_shop_id is null or o.shop_id = p_shop_id)
    and (p_from is null or o.submitted_at >= p_from)
    and (p_to is null or o.submitted_at < p_to)
    and (p_status is null or p_status = '' or o.status = p_status)
  group by o.id, s.name
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

create or replace function public.admin_subscription_correction(
  p_account_id uuid,
  p_shop_id uuid,
  p_action text,
  p_reason text,
  p_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := coalesce(p_days, 30);
  v_sub public.shop_subscriptions%rowtype;
  v_new_end timestamptz;
begin
  if not public.is_platform_moderator() then
    raise exception 'Platform moderator access is required.'
      using errcode = '42501';
  end if;

  if p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'A reason of 1 to 500 characters is required.'
      using errcode = '22023';
  end if;

  if p_action not in ('extend_coverage', 'restore_coverage', 'cancel_subscription') then
    raise exception 'Unsupported admin subscription action.'
      using errcode = '22023';
  end if;

  if v_days < 1 or v_days > 365 then
    raise exception 'Days must be between 1 and 365.'
      using errcode = '22023';
  end if;

  if p_shop_id is null then
    raise exception 'A shop is required for this correction.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.shops as s
    where s.id = p_shop_id and s.seller_account_id = p_account_id
  ) then
    raise exception 'Shop not found in this seller account.'
      using errcode = 'P0002';
  end if;

  select sub.* into v_sub
  from public.shop_subscriptions as sub
  where sub.shop_id = p_shop_id
  for update;

  if p_action = 'extend_coverage' then
    if found then
      v_new_end := v_sub.coverage_end + v_days * interval '1 day';
      update public.shop_subscriptions as sub
      set coverage_end = v_new_end,
          grace_end = v_new_end + interval '3 days',
          status = case when v_new_end > pg_catalog.now() then 'active' else sub.status end
      where sub.shop_id = p_shop_id;
    elsif exists (
      select 1 from public.seller_accounts as a
      where a.id = p_account_id and a.trial_shop_id = p_shop_id
    ) then
      update public.seller_accounts as a
      set trial_ends_at = coalesce(a.trial_ends_at, a.trial_started_at + interval '28 days')
        + v_days * interval '1 day'
      where a.id = p_account_id;
    else
      raise exception 'No subscription or trial exists for this shop to extend.'
        using errcode = 'P0002';
    end if;

  elsif p_action = 'restore_coverage' then
    if not found then
      raise exception 'No subscription exists for this shop to restore.'
        using errcode = 'P0002';
    end if;
    v_new_end := greatest(v_sub.coverage_end, pg_catalog.now() + v_days * interval '1 day');
    update public.shop_subscriptions as sub
    set coverage_end = v_new_end,
        grace_end = v_new_end + interval '3 days',
        status = 'active',
        cancel_at_period_end = false
    where sub.shop_id = p_shop_id;

  else -- cancel_subscription
    if not found then
      raise exception 'No subscription exists for this shop to cancel.'
        using errcode = 'P0002';
    end if;
    update public.shop_subscriptions as sub
    set status = 'cancelled'
    where sub.shop_id = p_shop_id;
  end if;

  insert into public.exceptional_admin_actions (
    admin_profile_id, seller_account_id, shop_id, action, reason, details
  ) values (
    auth.uid(), p_account_id, p_shop_id, p_action, pg_catalog.btrim(p_reason),
    jsonb_build_object('days', v_days)
  );

  perform public.record_subscription_audit(
    p_account_id, 'admin_correction:' || p_action, 'admin',
    p_shop_id, null, null, auth.uid(), pg_catalog.btrim(p_reason),
    jsonb_build_object('days', v_days));

  perform public.enqueue_seller_notification(
    p_account_id, 'admin_correction', 'Plan updated by Tokologue',
    'Tokologue support made an exceptional adjustment to your shop plan: ' || p_action || '.',
    '/workspace/billing',
    'admin_correction:' || p_shop_id::text || ':' || p_action || ':' || pg_catalog.now()::date::text);

  return jsonb_build_object('action', p_action, 'shop_id', p_shop_id, 'days', v_days);
end;
$$;


revoke execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer) from public, anon;
grant execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer) to authenticated;
revoke execute on function public.apply_verified_payment(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_verified_payment(uuid, text, bigint, text) to service_role;
revoke execute on function public.list_sales_ledger(uuid, uuid, timestamptz, timestamptz, text, integer, integer) from public, anon;
grant execute on function public.list_sales_ledger(uuid, uuid, timestamptz, timestamptz, text, integer, integer) to authenticated;
revoke execute on function public.admin_subscription_correction(uuid, uuid, text, text, integer) from public, anon;
grant execute on function public.admin_subscription_correction(uuid, uuid, text, text, integer) to authenticated;
