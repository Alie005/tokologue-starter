-- Phase 10 fix: get_sales_summary sums returned numeric (sum(bigint)), which
-- does not match the declared bigint result columns. Cast sums to bigint.
-- (Forward fix for 202612150001.)

create or replace function public.get_sales_summary(
  p_account_id uuid,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns table (
  shop_id uuid,
  shop_name text,
  order_count bigint,
  item_quantity bigint,
  gross_minor bigint,
  completed_gross_minor bigint,
  cancelled_count bigint,
  rejected_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_seller_account_member(p_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  return query
  select
    s.id,
    s.name,
    pg_catalog.count(o.id),
    coalesce(pg_catalog.sum(oi.quantity), 0)::bigint,
    coalesce(pg_catalog.sum(o.total_minor), 0)::bigint,
    coalesce(pg_catalog.sum(o.total_minor) filter (where o.status = 'completed'), 0)::bigint,
    pg_catalog.count(o.id) filter (where o.status = 'cancelled'),
    pg_catalog.count(o.id) filter (where o.status = 'rejected')
  from public.shops as s
  left join public.orders as o
    on o.shop_id = s.id
   and (p_from is null or o.submitted_at >= p_from)
   and (p_to is null or o.submitted_at < p_to)
  left join public.order_items as oi
    on oi.order_id = o.id
  where s.seller_account_id = p_account_id
    and s.status <> 'deleted'
  group by s.id, s.name
  order by s.name asc;
end;
$$;

revoke execute on function public.get_sales_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.get_sales_summary(uuid, timestamptz, timestamptz) to authenticated;
