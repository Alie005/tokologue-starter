-- Phase 10 fix: quote_subscription used pg_catalog.min(uuid), which does not
-- exist in PostgreSQL. Select the single account id via array_agg instead.
-- (Forward fix for 202612150001; the applied migration is unchanged.)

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
  currency text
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
  else
    v_arrangement := 'individual';
    v_capacity := null;
    if v_count <> 1 then
      raise exception 'An individual plan covers exactly one shop. Use a bundle for multiple shops.'
        using errcode = '22023';
    end if;
  end if;

  v_discount := public.subscription_discount_percent(p_billing_period_months);
  v_base := 25000::bigint * v_count * p_billing_period_months;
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
    'KES'::text;
end;
$$;

revoke execute on function public.quote_subscription(uuid[], integer, integer) from public, anon;
grant execute on function public.quote_subscription(uuid[], integer, integer) to authenticated;
