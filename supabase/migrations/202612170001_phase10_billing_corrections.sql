-- Phase 10 billing corrections (forward-only; applied migrations unchanged).
-- 1. Status-based monthly pricing: Published KES 250/shop/month, Unlisted
--    KES 300/shop/month, determined server-side from the actual shop status.
-- 2. Partial bundle tiers: capacity = ceil(selected / 5) * 5 (max 500);
--    unused slots are charged at KES 250/month.
-- 3. get_billing_shops exposes the last verified payment date per shop.

create or replace function public.shop_monthly_rate_minor(p_shop_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select s.status into v_status
  from public.shops as s
  where s.id = p_shop_id;

  if v_status = 'unlisted' then
    return 30000;
  end if;
  return 25000;
end;
$$;

revoke execute on function public.shop_monthly_rate_minor(uuid) from public, anon;
grant execute on function public.shop_monthly_rate_minor(uuid) to authenticated;

drop function if exists public.quote_purchase(uuid[], integer, integer, jsonb);
drop function if exists public.quote_subscription(uuid[], integer, integer);

create or replace function public.quote_subscription(
  p_shop_ids uuid[],
  p_billing_period_months integer,
  p_bundle_capacity integer default null
)
returns table (
  seller_account_id uuid,
  arrangement text,
  shop_count integer,
  bundle_capacity integer,
  billing_period_months integer,
  discount_percent integer,
  base_minor bigint,
  discount_minor bigint,
  total_minor bigint,
  currency text,
  published_count integer,
  unlisted_count integer,
  unused_slots integer,
  selected_monthly_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_account_id uuid;
  v_discount integer;
  v_base bigint;
  v_discount_minor bigint;
  v_arrangement text;
  v_capacity integer;
  v_published integer := 0;
  v_unlisted integer := 0;
  v_selected_monthly bigint := 0;
  v_unused integer := 0;
  v_monthly_base bigint := 0;
begin
  if auth.uid() is null then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if p_billing_period_months is null
     or public.subscription_discount_percent(p_billing_period_months) is null then
    raise exception 'Billing period must be 1, 6 or 12 months.'
      using errcode = '22023';
  end if;

  if p_shop_ids is null or pg_catalog.cardinality(p_shop_ids) = 0 then
    raise exception 'Select at least one shop.'
      using errcode = '22023';
  end if;

  v_count := (select pg_catalog.count(distinct shop_id) from pg_catalog.unnest(p_shop_ids) as shop_id);
  if v_count <> pg_catalog.cardinality(p_shop_ids) then
    raise exception 'Duplicate shops are not allowed.'
      using errcode = '22023';
  end if;

  select (pg_catalog.array_agg(distinct s.seller_account_id))[1],
         pg_catalog.count(distinct s.seller_account_id)::integer
    into v_account_id, v_count
  from public.shops as s
  where s.id = any (p_shop_ids);

  if v_account_id is null then
    raise exception 'Shop not found.'
      using errcode = 'P0002';
  end if;

  if (select pg_catalog.count(*) from public.shops as s where s.id = any (p_shop_ids)) <> pg_catalog.cardinality(p_shop_ids) then
    raise exception 'Shop not found.'
      using errcode = 'P0002';
  end if;

  if (select pg_catalog.count(distinct s.seller_account_id)
        from public.shops as s where s.id = any (p_shop_ids)) <> 1 then
    raise exception 'All shops must belong to the same seller account.'
      using errcode = '22023';
  end if;

  if not public.is_seller_account_member(v_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  v_count := pg_catalog.cardinality(p_shop_ids);

  select pg_catalog.count(*) filter (where s.status = 'published'),
         pg_catalog.count(*) filter (where s.status = 'unlisted'),
         pg_catalog.coalesce(pg_catalog.sum(public.shop_monthly_rate_minor(s.id)), 0)
    into v_published, v_unlisted, v_selected_monthly
  from public.shops as s
  where s.id = any (p_shop_ids);

  if p_bundle_capacity is not null then
    v_arrangement := 'bundle';
    v_capacity := p_bundle_capacity;
    if v_capacity % 5 <> 0 or v_capacity < 5 or v_capacity > 500 then
      raise exception 'Bundle capacity must be a multiple of 5 between 5 and 500.'
        using errcode = '22023';
    end if;
    if v_count > v_capacity then
      raise exception 'Selected shops exceed bundle capacity.'
        using errcode = '22023';
    end if;
    v_capacity := ((v_count + 4) / 5) * 5;
    v_unused := v_capacity - v_count;
    v_monthly_base := v_selected_monthly + v_unused * 25000;
  else
    v_arrangement := 'individual';
    v_capacity := null;
    v_unused := 0;
    if v_count <> 1 then
      raise exception 'An individual plan covers exactly one shop. Use a bundle for multiple shops.'
        using errcode = '22023';
    end if;
    v_monthly_base := v_selected_monthly;
  end if;

  v_discount := public.subscription_discount_percent(p_billing_period_months);
  v_base := v_monthly_base * p_billing_period_months;
  v_discount_minor := (v_base * v_discount) / 100;

  return query select
    v_account_id,
    v_arrangement,
    v_count,
    v_capacity,
    p_billing_period_months,
    v_discount,
    v_base,
    v_discount_minor,
    v_base - v_discount_minor,
    'KES'::text,
    v_published,
    v_unlisted,
    v_unused,
    v_selected_monthly;
end;
$$;

revoke execute on function public.quote_subscription(uuid[], integer, integer) from public, anon;
grant execute on function public.quote_subscription(uuid[], integer, integer) to authenticated;

create or replace function public.quote_purchase(
  p_shop_ids uuid[],
  p_billing_period_months integer,
  p_bundle_capacity integer default null,
  p_retention_selections jsonb default null
)
returns table (
  seller_account_id uuid,
  arrangement text,
  shop_count integer,
  bundle_capacity integer,
  billing_period_months integer,
  discount_percent integer,
  base_minor bigint,
  discount_minor bigint,
  retention_minor bigint,
  total_minor bigint,
  currency text,
  published_count integer,
  unlisted_count integer,
  unused_slots integer,
  selected_monthly_minor bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_quote record;
  v_retention bigint := 0;
  v_sel record;
begin
  select q.* into v_quote
  from public.quote_subscription(p_shop_ids, p_billing_period_months, p_bundle_capacity) as q;

  if p_retention_selections is not null and pg_catalog.jsonb_typeof(p_retention_selections) = 'array' then
    for v_sel in
      select nullif(elem ->> 'shop_id', '')::uuid as shop_id,
             nullif(elem ->> 'months', '')::integer as months
      from pg_catalog.jsonb_array_elements(p_retention_selections) as elem
    loop
      if v_sel.shop_id is null or public.retention_months_charge_minor(v_sel.months) is null then
        raise exception 'Each retention selection needs a shop and a duration of 1 to 12 months.'
          using errcode = '22023';
      end if;
      if not exists (
        select 1 from public.shops as s
        where s.id = v_sel.shop_id and s.seller_account_id = v_quote.seller_account_id
      ) then
        raise exception 'Retention can only be configured for shops on your seller account.'
          using errcode = '22023';
      end if;
      v_retention := v_retention + public.retention_months_charge_minor(v_sel.months);
    end loop;
  end if;

  return query select
    v_quote.seller_account_id,
    v_quote.arrangement,
    v_quote.shop_count,
    v_quote.bundle_capacity,
    v_quote.billing_period_months,
    v_quote.discount_percent,
    v_quote.base_minor,
    v_quote.discount_minor,
    v_retention,
    v_quote.total_minor + v_retention,
    v_quote.currency,
    v_quote.published_count,
    v_quote.unlisted_count,
    v_quote.unused_slots,
    v_quote.selected_monthly_minor;
end;
$$;

revoke execute on function public.quote_purchase(uuid[], integer, integer, jsonb) from public, anon;
grant execute on function public.quote_purchase(uuid[], integer, integer, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- create_subscription_payment with status-based rates and partial tiers.
-- (Body carried forward from 202612160002 with only those changes.)
-- ---------------------------------------------------------------------------

drop function if exists public.create_subscription_payment(text, uuid[], integer, text, uuid, integer);

create or replace function public.create_subscription_payment(
  p_kind text,
  p_shop_ids uuid[],
  p_billing_period_months integer,
  p_phone_number text,
  p_bundle_id uuid default null,
  p_bundle_capacity integer default null,
  p_retention_selections jsonb default null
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
  v_retention jsonb := '[]'::jsonb;
  v_retention_total bigint := 0;
  v_sel record;
  v_sel_months integer;
  v_retention_months integer;
  v_selected_monthly bigint := 0;
  v_new_tier integer;
begin
  if v_uid is null then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if p_kind not in ('purchase', 'renewal', 'upgrade', 'retention_purchase', 'retention_renewal') then
    raise exception 'Unsupported payment kind.'
      using errcode = '22023';
  end if;

  if p_kind in ('purchase', 'renewal', 'upgrade') then
    v_discount := public.subscription_discount_percent(p_billing_period_months);
    if v_discount is null then
      raise exception 'Billing period must be 1, 6 or 12 months.'
        using errcode = '22023';
    end if;
  elsif p_billing_period_months is null or p_billing_period_months not between 1 and 12 then
    raise exception 'Retention duration must be between 1 and 12 months.'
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

  -- Validate retention selections once (applies to every kind). A selection
  -- with an existing active entitlement is a renewal, handled by the
  -- retention_renewal kind; every other kind requires a clean slate.
  if p_retention_selections is not null then
    if pg_catalog.jsonb_typeof(p_retention_selections) <> 'array' then
      raise exception 'Retention selections must be a list of shops and durations.'
        using errcode = '22023';
    end if;
    for v_sel in
      select nullif(elem ->> 'shop_id', '')::uuid as shop_id,
             nullif(elem ->> 'months', '')::integer as months
      from pg_catalog.jsonb_array_elements(p_retention_selections) as elem
    loop
      if v_sel.shop_id is null or public.retention_months_charge_minor(v_sel.months) is null then
        raise exception 'Each retention selection needs a shop and a duration of 1 to 12 months.'
          using errcode = '22023';
      end if;
      if not exists (
        select 1 from public.shops as s
        where s.id = v_sel.shop_id and s.seller_account_id = v_account_id
      ) then
        raise exception 'Retention can only be configured for shops on your seller account.'
          using errcode = '22023';
      end if;
      if exists (
        select 1 from pg_catalog.jsonb_array_elements(v_retention) as seen
        where (seen ->> 'shop_id')::uuid = v_sel.shop_id
      ) then
        raise exception 'Duplicate retention selection for a shop.'
          using errcode = '22023';
      end if;
      if p_kind <> 'retention_renewal' and exists (
        select 1 from public.retention_entitlements as ent
        where ent.shop_id = v_sel.shop_id
          and ent.status in ('active', 'grace')
          and ent.period_end > pg_catalog.now()
      ) then
        raise exception 'A selected shop already has extended retention. Use retention renewal instead.'
          using errcode = 'P0001';
      end if;
      v_retention := v_retention || jsonb_build_object(
        'shop_id', v_sel.shop_id, 'months', v_sel.months,
        'charge_minor', public.retention_months_charge_minor(v_sel.months));
      v_retention_total := v_retention_total + public.retention_months_charge_minor(v_sel.months);
    end loop;
  end if;

  select pg_catalog.coalesce(pg_catalog.sum(public.shop_monthly_rate_minor(s.id)), 0) into v_selected_monthly
  from public.shops as s where s.id = any (p_shop_ids);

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
      if v_count > p_bundle_capacity then
        raise exception 'A bundle purchase cannot select more shops than its tier capacity.'
          using errcode = '22023';
      end if;
      p_bundle_capacity := ((v_count + 4) / 5) * 5;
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
        v_shop_start := v_trial_end;
      end if;

      v_starts := v_starts || jsonb_build_object(v_shop_id::text, v_shop_start);
    end loop;

    v_base := (v_selected_monthly + (coalesce(p_bundle_capacity, v_count) - v_count) * 25000) * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100 + v_retention_total;
    v_coverage_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_coverage_end := (select pg_catalog.max((value)::timestamptz + p_billing_period_months * interval '1 month') from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    v_intended := jsonb_build_object(
      'shop_starts', v_starts,
      'capacity', coalesce(p_bundle_capacity, v_count),
      'retention', v_retention);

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

    v_base := (v_selected_monthly + (greatest(coalesce(nullif(v_intended ->> 'new_capacity', '')::integer, v_bundle.capacity), v_count) - v_count) * 25000) * p_billing_period_months;
    v_amount := v_base - (v_base * v_discount) / 100 + v_retention_total;
    v_coverage_start := v_anchor;
    v_coverage_end := v_anchor + p_billing_period_months * interval '1 month';
    v_intended := v_intended || jsonb_build_object('shop_starts', v_starts, 'retention', v_retention);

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

    v_new_tier := v_new_capacity;
    v_base := (v_selected_monthly + (v_new_tier - v_total_selected) * 25000) * v_bundle.billing_period_months;
    v_full_net := v_base - (v_base * public.subscription_discount_percent(v_bundle.billing_period_months)) / 100;
    v_frac := extract(epoch from (v_bundle.period_end - pg_catalog.now()))
      / nullif(extract(epoch from (v_bundle.period_end - v_bundle.period_start)), 0);
    v_frac := least(greatest(v_frac, 0), 1);
    v_amount := pg_catalog.round(v_full_net::numeric * v_frac)::bigint + v_retention_total;
    if v_amount < 1 then
      raise exception 'Nothing remains in the current bundle period to upgrade.'
        using errcode = 'P0001';
    end if;

    v_coverage_start := pg_catalog.now();
    v_coverage_end := v_bundle.period_end;
    v_intended := jsonb_build_object(
      'shop_starts', v_starts,
      'new_capacity', v_new_capacity,
      'retention', v_retention);

  elsif p_kind = 'retention_purchase' then
    v_arrangement := 'retention';
    if p_bundle_id is not null then
      raise exception 'bundle_id is not used for retention purchases.'
        using errcode = '22023';
    end if;

    if p_retention_selections is not null then
      -- Per-shop durations from the validated selections.
      v_coverage_start := pg_catalog.now();
      for v_sel in
        select (elem ->> 'shop_id')::uuid as shop_id,
               (elem ->> 'months')::integer as months
        from pg_catalog.jsonb_array_elements(v_retention) as elem
      loop
        v_starts := v_starts || jsonb_build_object(v_sel.shop_id::text, v_coverage_start);
        v_coverage_end := greatest(
          coalesce(v_coverage_end, v_coverage_start),
          v_coverage_start + v_sel.months * interval '1 month');
      end loop;
      v_amount := v_retention_total;
      v_retention_months := (select pg_catalog.max((elem ->> 'months')::integer)
                             from pg_catalog.jsonb_array_elements(v_retention) as elem);
    else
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
      v_amount := public.retention_months_charge_minor(p_billing_period_months) * v_count;
      v_retention_months := p_billing_period_months;
      v_coverage_start := pg_catalog.now();
      v_coverage_end := v_coverage_start + p_billing_period_months * interval '1 month';
    end if;

    if v_amount is null or v_amount < 1 then
      raise exception 'A one-month retention arrangement is free — no payment is needed for it.'
        using errcode = '22023';
    end if;
    v_intended := jsonb_build_object('shop_starts', v_starts, 'retention', v_retention);

  else -- retention_renewal
    v_arrangement := 'retention';
    if p_bundle_id is not null then
      raise exception 'bundle_id is not used for retention renewals.'
        using errcode = '22023';
    end if;

    if p_retention_selections is not null then
      for v_sel in
        select (elem ->> 'shop_id')::uuid as shop_id,
               (elem ->> 'months')::integer as months
        from pg_catalog.jsonb_array_elements(v_retention) as elem
      loop
        select ent.* into v_ent
        from public.retention_entitlements as ent
        where ent.shop_id = v_sel.shop_id
        for update;

        if not found or v_ent.seller_account_id <> v_account_id then
          raise exception 'No retention entitlement exists for a selected shop.'
            using errcode = 'P0002';
        end if;
        if v_ent.status not in ('active', 'grace') then
          raise exception 'Extended retention has expired for a selected shop. Purchase it again instead.'
            using errcode = 'P0001';
        end if;
        v_starts := v_starts || jsonb_build_object(v_sel.shop_id::text, v_ent.period_end);
        v_coverage_end := greatest(
          coalesce(v_coverage_end, v_ent.period_end),
          v_ent.period_end + v_sel.months * interval '1 month');
      end loop;
      v_amount := v_retention_total;
      v_retention_months := (select pg_catalog.max((elem ->> 'months')::integer)
                             from pg_catalog.jsonb_array_elements(v_retention) as elem);
      v_coverage_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    else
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
      v_amount := public.retention_months_charge_minor(p_billing_period_months) * v_count;
      v_retention_months := p_billing_period_months;
      v_coverage_start := (select pg_catalog.min((value)::timestamptz) from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
      v_coverage_end := (select pg_catalog.max((value)::timestamptz + p_billing_period_months * interval '1 month') from pg_catalog.jsonb_each_text(v_starts) as e(key, value));
    end if;

    if v_amount is null or v_amount < 1 then
      raise exception 'A one-month retention arrangement is free — no payment is needed for it.'
        using errcode = '22023';
    end if;
    v_intended := jsonb_build_object('shop_starts', v_starts, 'retention', v_retention);
  end if;

  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, bundle_id, shop_ids,
    billing_period_months, amount_minor, currency, status, phone_number,
    intended, coverage_start, coverage_end, expires_at
  ) values (
    v_account_id, p_kind, v_arrangement, p_bundle_id, p_shop_ids,
    coalesce(v_retention_months, p_billing_period_months), v_amount, 'KES', 'created', v_phone,
    v_intended, v_coverage_start, v_coverage_end, v_expires_at
  )
  returning id into v_attempt_id;

  perform public.record_subscription_audit(
    v_account_id, 'payment_attempt_created', 'seller',
    null, p_bundle_id, v_attempt_id, v_uid, null,
    jsonb_build_object('kind', p_kind, 'arrangement', v_arrangement,
                       'amount_minor', v_amount, 'shop_count', v_count,
                       'retention_minor', v_retention_total));

  return query select v_attempt_id, v_amount, 'KES'::text, 'created'::text, v_expires_at;
end;
$$;

revoke execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer, jsonb) from public, anon;
grant execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer, jsonb) to authenticated;

-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- get_billing_shops: same columns as before plus last_paid_at (latest
-- verified subscription payment succeeded_at covering the shop).
-- ---------------------------------------------------------------------------

drop function if exists public.get_billing_shops(uuid);

create or replace function public.get_billing_shops(p_account_id uuid)
returns table (
  shop_id uuid,
  shop_name text,
  slug text,
  shop_status text,
  coverage_state text,
  coverage_source text,
  coverage_start timestamptz,
  coverage_end timestamptz,
  grace_end timestamptz,
  arrangement text,
  bundle_id uuid,
  bundle_capacity integer,
  cancel_at_period_end boolean,
  billing_period_months integer,
  is_trial_shop boolean,
  trial_ends_at timestamptz,
  retention_status text,
  retention_period_end timestamptz,
  last_paid_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_state text;
begin
  if auth.uid() is null or not public.is_seller_account_member(p_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  return query
  select
    s.id,
    s.name,
    s.slug,
    s.status,
    public.shop_coverage_state(s.id),
    case public.shop_coverage_state(s.id)
      when 'trial' then 'trial'
      when 'active' then 'paid'
      when 'grace' then 'paid'
      when 'pending' then 'paid'
      else 'none'
    end,
    sub.coverage_start,
    sub.coverage_end,
    sub.grace_end,
    sub.arrangement,
    sub.bundle_id,
    b.capacity,
    coalesce(b.cancel_at_period_end, sub.cancel_at_period_end, false),
    coalesce(b.billing_period_months, sub.billing_period_months),
    (a.trial_shop_id = s.id),
    coalesce(a.trial_ends_at, a.trial_started_at + interval '30 days'),
    ent.status,
    ent.period_end,
    paid.last_paid_at
  from public.shops as s
  join public.seller_accounts as a on a.id = s.seller_account_id
  left join public.shop_subscriptions as sub on sub.shop_id = s.id
  left join public.subscription_bundles as b on b.id = sub.bundle_id
  left join public.retention_entitlements as ent on ent.shop_id = s.id
  left join lateral (
    select pg_catalog.max(pa.succeeded_at) as last_paid_at
    from public.payment_attempts as pa
    where pa.status = 'succeeded'
      and pa.succeeded_at is not null
      and s.id = any (pa.shop_ids)
      and pa.kind in ('purchase', 'renewal', 'upgrade')
  ) as paid on true
  where s.seller_account_id = p_account_id
    and s.status <> 'deleted'
  order by s.name asc;
end;
$$;

revoke execute on function public.get_billing_shops(uuid) from public, anon;
grant execute on function public.get_billing_shops(uuid) to authenticated;
