-- Phase 10 fix: refresh_monthly_sales_aggregates correlated on o.id while
-- grouping by shop/fulfillment/bucket (42803). Rebuild via a per-order CTE
-- so order counts and gross totals are not multiplied by item rows.

create or replace function public.refresh_monthly_sales_aggregates(p_period_month date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month date := coalesce(p_period_month, (pg_catalog.date_trunc('month', pg_catalog.now()) - interval '1 month')::date);
  v_start timestamptz := v_month::timestamptz;
  v_end timestamptz := (v_month + interval '1 month')::timestamptz;
  v_inserted integer;
begin
  perform public.assert_service_role();

  delete from public.monthly_sales_aggregates as agg
  where agg.period_month = v_month;

  insert into public.monthly_sales_aggregates (
    seller_account_id, shop_id, period_month, fulfillment_method, status_bucket,
    order_count, gross_minor, item_quantity
  )
  with order_totals as (
    select
      o.seller_account_id,
      o.shop_id,
      o.fulfillment_method,
      case o.status
        when 'completed' then 'completed'
        when 'cancelled' then 'cancelled'
        when 'rejected' then 'rejected'
        else 'other'
      end as status_bucket,
      o.total_minor,
      coalesce(pg_catalog.sum(oi.quantity), 0) as qty
    from public.orders as o
    left join public.order_items as oi on oi.order_id = o.id
    where o.submitted_at >= v_start and o.submitted_at < v_end
    group by o.id, o.seller_account_id, o.shop_id, o.fulfillment_method, o.status, o.total_minor
  )
  select
    t.seller_account_id,
    t.shop_id,
    v_month,
    t.fulfillment_method,
    t.status_bucket,
    pg_catalog.count(*),
    coalesce(pg_catalog.sum(t.total_minor), 0),
    coalesce(pg_catalog.sum(t.qty), 0)
  from order_totals as t
  group by t.seller_account_id, t.shop_id, t.fulfillment_method, t.status_bucket;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke execute on function public.refresh_monthly_sales_aggregates(date) from public, anon, authenticated;
grant execute on function public.refresh_monthly_sales_aggregates(date) to service_role;
