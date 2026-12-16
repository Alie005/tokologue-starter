-- Phase 10 refinement: retention repricing, combined subscription+retention
-- purchase, artifact-based purge eligibility, seller-wide notifications with
-- trigger-driven resolution, retention overview and notification feed RPCs.
-- Forward-only; no applied migration is modified. Business rules preserved:
-- 28-day first-shop trial, KES 250/shop/month, 15%/25% term discounts (no
-- stacking), bundle tiers of 5 up to 500, 3-day grace, server-side verified
-- M-Pesa activation only.
--
-- Retention repricing (owner refinement, supersedes the unapproved KES 250
-- retention assumption): the standard one-month arrangement is free; every
-- additional month costs KES 50 per shop per month, i.e.
-- charge = (months - 1) * 5000 minor units. Durations are 1..12 months per
-- shop (12 reuses the existing maximum supported commitment).

-- ---------------------------------------------------------------------------
-- 1. Relax period-length checks for retention durations (1..12 months)
-- ---------------------------------------------------------------------------

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname, m.relname as table_name
    from pg_catalog.pg_constraint as c
    join pg_catalog.pg_class as m on m.oid = c.conrelid
    join pg_catalog.pg_namespace as n on n.oid = m.relnamespace
    where n.nspname = 'public'
      and m.relname in ('retention_entitlements', 'payment_attempts')
      and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%billing_period_months%'
  loop
    execute pg_catalog.format('alter table public.%I drop constraint %I', v_con.table_name, v_con.conname);
  end loop;
end;
$$;

alter table public.retention_entitlements
  add constraint retention_entitlements_billing_period_months_check
  check (billing_period_months between 1 and 12);

alter table public.payment_attempts
  add constraint payment_attempts_billing_period_months_check
  check (billing_period_months between 1 and 12);

-- Allow the snapshot worker to record empty-period skips terminally.
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_catalog.pg_constraint as c
    join pg_catalog.pg_class as m on m.oid = c.conrelid
    join pg_catalog.pg_namespace as n on n.oid = m.relnamespace
    where n.nspname = 'public'
      and m.relname = 'snapshot_jobs'
      and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%pending%generated%'
  loop
    execute pg_catalog.format('alter table public.snapshot_jobs drop constraint %I', v_con.conname);
  end loop;
end;
$$;

alter table public.snapshot_jobs
  add constraint snapshot_jobs_status_check
  check (status in ('pending', 'generating', 'generated', 'notified', 'failed', 'purged', 'skipped_no_records'));

-- ---------------------------------------------------------------------------
-- 2. Retention charge helper (server-side pricing only)
-- ---------------------------------------------------------------------------

create or replace function public.retention_months_charge_minor(p_months integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_months between 1 and 12 then greatest(p_months - 1, 0)::bigint * 5000
    else null
  end;
$$;

revoke execute on function public.retention_months_charge_minor(integer) from public, anon, authenticated;
grant execute on function public.retention_months_charge_minor(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Notification context + resolution columns
-- ---------------------------------------------------------------------------

alter table public.seller_notifications
  add column if not exists shop_id uuid,
  add column if not exists order_id uuid,
  add column if not exists resolved_at timestamptz;

create index if not exists seller_notifications_order_idx
  on public.seller_notifications (order_id);
create index if not exists seller_notifications_shop_idx
  on public.seller_notifications (seller_account_id, shop_id, created_at desc);
create index if not exists seller_notifications_active_idx
  on public.seller_notifications (seller_account_id, resolved_at, created_at desc);

-- Extended enqueue with shop/order context (existing 6-arg overload kept).
create or replace function public.enqueue_seller_notification(
  p_account_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link_path text default null,
  p_dedupe_key text default null,
  p_shop_id uuid default null,
  p_order_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.seller_notifications (seller_account_id, kind, title, body, link_path, dedupe_key, shop_id, order_id)
  values (p_account_id, p_kind, p_title, p_body, p_link_path, p_dedupe_key, p_shop_id, p_order_id)
  on conflict (seller_account_id, dedupe_key) where dedupe_key is not null do nothing;
end;
$$;

revoke execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text, uuid, uuid) to service_role;

create or replace function public.resolve_seller_notification(
  p_account_id uuid,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.seller_notifications as n
  set resolved_at = coalesce(n.resolved_at, pg_catalog.now())
  where n.seller_account_id = p_account_id
    and n.dedupe_key = p_dedupe_key
    and n.resolved_at is null;
end;
$$;

revoke execute on function public.resolve_seller_notification(uuid, text) from public, anon, authenticated;
grant execute on function public.resolve_seller_notification(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Order/issue notification triggers.
-- Notifications are side effects only: they never block or alter the
-- authoritative order workflow, and they carry no customer contact data.
-- Resolution always reflects the underlying order/issue state.
-- ---------------------------------------------------------------------------

create or replace function public.notify_order_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_name text;
  v_link text := '/workspace/shops/' || new.shop_id::text || '/orders/' || new.id::text;
begin
  begin
    select s.name into v_shop_name from public.shops as s where s.id = new.shop_id;

    if tg_op = 'INSERT' then
      if new.status = 'pending' then
        perform public.enqueue_seller_notification(
          new.seller_account_id, 'pending_order', 'New order awaiting review',
          'Order ' || coalesce(new.order_reference, '') || ' from '
            || coalesce(v_shop_name, 'your shop')
            || ' is waiting for your review.',
          v_link, 'pending_order:' || new.id::text, new.shop_id, new.id);
      elsif new.status = 'cancellation_requested' then
        perform public.enqueue_seller_notification(
          new.seller_account_id, 'cancellation_request', 'Order cancellation requested',
          'Order ' || coalesce(new.order_reference, '')
            || ' from ' || coalesce(v_shop_name, 'your shop')
            || ' has requested cancellation. Review it on the order page — nothing changes until you decide.',
          v_link, 'cancellation_request:' || new.id::text, new.shop_id, new.id);
      end if;
    elsif tg_op = 'UPDATE' then
      if old.status = 'pending' and new.status <> 'pending' then
        perform public.resolve_seller_notification(
          new.seller_account_id, 'pending_order:' || new.id::text);
      end if;
      if new.status = 'cancellation_requested' and old.status <> 'cancellation_requested' then
        perform public.enqueue_seller_notification(
          new.seller_account_id, 'cancellation_request', 'Order cancellation requested',
          'Order ' || coalesce(new.order_reference, '')
            || ' from ' || coalesce(v_shop_name, 'your shop')
            || ' has requested cancellation. Review it on the order page — nothing changes until you decide.',
          v_link, 'cancellation_request:' || new.id::text, new.shop_id, new.id);
      elsif old.status = 'cancellation_requested' and new.status <> 'cancellation_requested' then
        perform public.resolve_seller_notification(
          new.seller_account_id, 'cancellation_request:' || new.id::text);
      end if;
    end if;
  exception when others then
    raise notice 'Order notification side effect skipped for order %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.notify_order_events() from public, anon, authenticated;

drop trigger if exists orders_notify_seller_events on public.orders;
create trigger orders_notify_seller_events
  after insert or update of status on public.orders
  for each row execute function public.notify_order_events();

create or replace function public.notify_issue_report_events()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_shop_name text;
  v_category_label text := case new.category
    when 'not_received' then 'item not received'
    when 'incorrect_items' then 'incorrect items'
    when 'missing_items' then 'missing items'
    when 'damaged' then 'damaged items'
    else 'an issue'
  end;
begin
  begin
    select s.seller_account_id, s.name into v_account_id, v_shop_name
    from public.shops as s where s.id = new.shop_id;

    if tg_op = 'INSERT' then
      perform public.enqueue_seller_notification(
        v_account_id, 'issue_report', 'Order issue reported',
        'A customer reported ' || v_category_label || ' on an order from '
          || coalesce(v_shop_name, 'your shop')
          || '. Review it on the order page.',
        '/workspace/shops/' || new.shop_id::text || '/orders/' || new.order_id::text,
        'issue_report:' || new.id::text, new.shop_id, new.order_id);
    elsif tg_op = 'UPDATE' and new.status <> 'open' and old.status = 'open' then
      perform public.resolve_seller_notification(
        v_account_id, 'issue_report:' || new.id::text);
    end if;
  exception when others then
    raise notice 'Issue report notification side effect skipped for report %: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.notify_issue_report_events() from public, anon, authenticated;

drop trigger if exists order_issue_reports_notify_seller on public.order_issue_reports;
create trigger order_issue_reports_notify_seller
  after insert or update of status on public.order_issue_reports
  for each row execute function public.notify_issue_report_events();

-- Backfill notifications for currently actionable events, and resolve stale
-- ones whose underlying state has already moved on.
do $$
declare
  v_row record;
begin
  for v_row in
    select o.id, o.seller_account_id, o.shop_id, o.order_reference, s.name as shop_name
    from public.orders as o
    left join public.shops as s on s.id = o.shop_id
    where o.status = 'pending'
  loop
    perform public.enqueue_seller_notification(
      v_row.seller_account_id, 'pending_order', 'New order awaiting review',
      'Order ' || coalesce(v_row.order_reference, '') || ' from '
        || coalesce(v_row.shop_name, 'your shop')
        || ' is waiting for your review.',
      '/workspace/shops/' || v_row.shop_id::text || '/orders/' || v_row.id::text,
      'pending_order:' || v_row.id::text, v_row.shop_id, v_row.id);
  end loop;

  for v_row in
    select o.id, o.seller_account_id, o.shop_id, o.order_reference, s.name as shop_name
    from public.orders as o
    left join public.shops as s on s.id = o.shop_id
    where o.status = 'cancellation_requested'
  loop
    perform public.enqueue_seller_notification(
      v_row.seller_account_id, 'cancellation_request', 'Order cancellation requested',
      'Order ' || coalesce(v_row.order_reference, '') || ' from '
        || coalesce(v_row.shop_name, 'your shop')
        || ' has requested cancellation. Review it on the order page — nothing changes until you decide.',
      '/workspace/shops/' || v_row.shop_id::text || '/orders/' || v_row.id::text,
      'cancellation_request:' || v_row.id::text, v_row.shop_id, v_row.id);
  end loop;

  for v_row in
    select r.id, r.shop_id, r.order_id, s.seller_account_id, s.name as shop_name,
           case r.category
             when 'not_received' then 'item not received'
             when 'incorrect_items' then 'incorrect items'
             when 'missing_items' then 'missing items'
             when 'damaged' then 'damaged items'
             else 'an issue'
           end as category_label
    from public.order_issue_reports as r
    join public.shops as s on s.id = r.shop_id
    where r.status = 'open'
  loop
    perform public.enqueue_seller_notification(
      v_row.seller_account_id, 'issue_report', 'Order issue reported',
      'A customer reported ' || v_row.category_label || ' on an order from '
        || coalesce(v_row.shop_name, 'your shop')
        || '. Review it on the order page.',
      '/workspace/shops/' || v_row.shop_id::text || '/orders/' || v_row.order_id::text,
      'issue_report:' || v_row.id::text, v_row.shop_id, v_row.order_id);
  end loop;

  update public.seller_notifications as n
  set resolved_at = pg_catalog.now()
  where n.resolved_at is null
    and (
      (n.kind = 'pending_order' and not exists (
        select 1 from public.orders as o
        where o.id = n.order_id and o.seller_account_id = n.seller_account_id
          and o.status = 'pending'))
      or (n.kind = 'cancellation_request' and not exists (
        select 1 from public.orders as o
        where o.id = n.order_id and o.seller_account_id = n.seller_account_id
          and o.status = 'cancellation_requested'))
      or (n.kind = 'issue_report' and not exists (
        select 1 from public.order_issue_reports as r
        where r.id = nullif(pg_catalog.split_part(n.dedupe_key, ':', 2), '')::uuid
          and r.status = 'open'))
    );
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Mark-read still resolves informational notifications only; actionable
-- notifications stay active until the underlying event resolves.
-- ---------------------------------------------------------------------------

create or replace function public.mark_notification_read(p_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  select n.seller_account_id into v_account_id
  from public.seller_notifications as n
  where n.id = p_notification_id;

  if not found then
    raise exception 'Notification not found.'
      using errcode = 'P0002';
  end if;

  if auth.uid() is null or not public.is_seller_account_member(v_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  update public.seller_notifications as n
  set is_read = true,
      read_at = coalesce(n.read_at, pg_catalog.now()),
      resolved_at = case
        when n.kind in ('payment_succeeded', 'snapshot_ready', 'bundle_downgraded')
          then coalesce(n.resolved_at, pg_catalog.now())
        else n.resolved_at
      end
  where n.id = p_notification_id;
end;
$$;

revoke execute on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Seller notification feed RPC: stored notifications with resolution
-- derived from authoritative underlying state. Billing alerts are resolved
-- when their condition has cleared (renewed/active coverage); informational
-- kinds resolve when read; order/issue kinds resolve via triggers above.
-- ---------------------------------------------------------------------------

create or replace function public.get_seller_notification_feed(
  p_account_id uuid,
  p_limit integer default 100
)
returns table (
  id uuid,
  kind text,
  title text,
  body text,
  link_path text,
  shop_id uuid,
  shop_name text,
  order_id uuid,
  is_read boolean,
  is_resolved boolean,
  resolved_at timestamptz,
  created_at timestamptz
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
  with resolved as (
    select
      n.id,
      n.resolved_at is not null
        or (n.kind in ('payment_succeeded', 'snapshot_ready', 'bundle_downgraded') and n.is_read)
        or (n.kind in ('subscription_grace', 'subscription_expired')
            and n.dedupe_key like 'sub_%:%'
            and exists (
              select 1 from public.shop_subscriptions as s
              where s.id = nullif(pg_catalog.split_part(n.dedupe_key, ':', 2), '')::uuid
                and s.status = 'active' and s.coverage_end > pg_catalog.now()))
        or (n.kind in ('bundle_grace', 'bundle_expired')
            and n.dedupe_key like 'bundle_%:%'
            and exists (
              select 1 from public.subscription_bundles as b
              where b.id = nullif(pg_catalog.split_part(n.dedupe_key, ':', 2), '')::uuid
                and b.status = 'active' and b.period_end > pg_catalog.now()))
        or (n.kind = 'trial_expiring'
            and exists (
              select 1 from public.seller_accounts as a
              join public.shop_subscriptions as s on s.shop_id = a.trial_shop_id
              where a.id = n.seller_account_id
                and s.status = 'active' and s.coverage_end > pg_catalog.now()))
        or (n.kind = 'downgrade_blocked'
            and n.dedupe_key like 'downgrade_blocked:%'
            and exists (
              select 1 from public.subscription_bundles as b
              where b.id = nullif(pg_catalog.split_part(n.dedupe_key, ':', 2), '')::uuid
                and b.scheduled_capacity is null))
        as is_resolved,
      coalesce(
        n.resolved_at,
        case when n.kind in ('payment_succeeded', 'snapshot_ready', 'bundle_downgraded') and n.is_read
          then n.read_at end) as effective_resolved_at
    from public.seller_notifications as n
    where n.seller_account_id = p_account_id
  )
  select
    n.id,
    n.kind,
    n.title,
    n.body,
    coalesce(
      n.link_path,
      case when n.order_id is not null and n.shop_id is not null
        then '/workspace/shops/' || n.shop_id::text || '/orders/' || n.order_id::text end),
    n.shop_id,
    s.name,
    n.order_id,
    n.is_read,
    r.is_resolved,
    r.effective_resolved_at,
    n.created_at
  from public.seller_notifications as n
  join resolved as r on r.id = n.id
  left join public.shops as s on s.id = n.shop_id
  order by n.created_at desc
  limit greatest(least(coalesce(p_limit, 100), 200), 1);
end;
$$;

revoke execute on function public.get_seller_notification_feed(uuid, integer) from public, anon;
grant execute on function public.get_seller_notification_feed(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Retention overview for the Sales snapshot table. Standard (no active
-- entitlement) is monthly/free; configured durations above one month are
-- the paid additional-month arrangement.
-- ---------------------------------------------------------------------------

create or replace function public.get_retention_overview(p_account_id uuid)
returns table (
  shop_id uuid,
  shop_name text,
  duration_months integer,
  payment_status text,
  amount_due_minor bigint,
  due_date timestamptz,
  period_end timestamptz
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
    case when ent.shop_id is not null then ent.billing_period_months else 1 end,
    case when ent.shop_id is not null and ent.billing_period_months > 1 then 'Paid' else 'Free' end,
    public.retention_months_charge_minor(
      case when ent.shop_id is not null then ent.billing_period_months else 1 end),
    pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month',
    ent.period_end
  from public.shops as s
  left join public.retention_entitlements as ent
    on ent.shop_id = s.id
   and ent.status in ('active', 'grace')
   and ent.period_end > pg_catalog.now()
  where s.seller_account_id = p_account_id
    and s.status <> 'deleted'
  order by s.name;
end;
$$;

revoke execute on function public.get_retention_overview(uuid) from public, anon;
grant execute on function public.get_retention_overview(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Combined quote: subscription (existing pricing) + retention selections.
-- ---------------------------------------------------------------------------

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
  currency text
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
    v_quote.currency;
end;
$$;

revoke execute on function public.quote_purchase(uuid[], integer, integer, jsonb) from public, anon;
grant execute on function public.quote_purchase(uuid[], integer, integer, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Payment creation with optional retention selections. Replaces the
-- six-argument signature (same semantics for existing kinds; retention
-- kinds repriced to the additional-month formula).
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
        select 1 from pg_catalog.jsonb_array_elements(p_retention) as seen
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
        v_shop_start := v_trial_end;
      end if;

      v_starts := v_starts || jsonb_build_object(v_shop_id::text, v_shop_start);
    end loop;

    v_base := 25000::bigint * v_count * p_billing_period_months;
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

    v_base := 25000::bigint * v_count * p_billing_period_months;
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

    v_base := 25000::bigint * v_count * v_bundle.billing_period_months;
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
-- 10. Verified-payment application: also applies retention selections for
-- combined attempts, and per-shop retention durations for retention kinds.
-- ---------------------------------------------------------------------------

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
      v_sel_months := coalesce(
        (select (elem ->> 'months')::integer
         from pg_catalog.jsonb_array_elements(v_retention) as elem
         where (elem ->> 'shop_id')::uuid = v_shop_id),
        v_attempt.billing_period_months);
      v_end := v_start + v_sel_months * interval '1 month';

      insert into public.retention_entitlements (
        shop_id, seller_account_id, interval_unit, billing_period_months, status,
        period_start, period_end, grace_end, cancel_at_period_end
      ) values (
        v_shop_id, v_attempt.seller_account_id, 'weekly', v_sel_months, 'active',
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

revoke execute on function public.apply_verified_payment(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_verified_payment(uuid, text, bigint, text) to service_role;

-- ---------------------------------------------------------------------------
-- 11. Snapshot delivery + purge policy: a safely stored artifact in the
-- seller workspace is sufficient. Email delivery/download never blocks
-- purge indefinitely; attempts remain recorded. Empty periods are handled
-- by the worker (no artifact is recorded), so nothing is purged for them.
-- ---------------------------------------------------------------------------

create or replace function public.record_snapshot_delivery_attempt(
  p_job_id uuid,
  p_success boolean,
  p_error_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.snapshot_jobs%rowtype;
begin
  perform public.assert_service_role();

  select j.* into v_job
  from public.snapshot_jobs as j
  where j.id = p_job_id
  for update;

  if not found then
    raise exception 'Snapshot job not found.'
      using errcode = 'P0002';
  end if;

  v_job.delivery_attempts := v_job.delivery_attempts + 1;

  if p_success then
    update public.snapshot_jobs as j
    set delivery_attempts = v_job.delivery_attempts,
        delivered_at = pg_catalog.now(),
        delivery_error = null,
        status = case when j.artifact_storage_path is not null then 'notified' else j.status end
    where j.id = p_job_id;
  else
    update public.snapshot_jobs as j
    set delivery_attempts = v_job.delivery_attempts,
        delivery_error = pg_catalog.left(coalesce(p_error_message, 'Delivery failed.'), 300),
        status = case
          when j.artifact_storage_path is null then 'failed'
          else 'generated'
        end
    where j.id = p_job_id;
  end if;

  select j.* into v_job from public.snapshot_jobs as j where j.id = p_job_id;

  perform public.enqueue_seller_notification(
    v_job.seller_account_id,
    'snapshot_ready',
    'Sales snapshot ready',
    'A sales snapshot for your records is ready to download in Sales records.',
    '/workspace/sales',
    'snapshot_ready:' || v_job.id::text);

  return jsonb_build_object(
    'job_id', v_job.id,
    'status', v_job.status,
    'delivery_attempts', v_job.delivery_attempts,
    'purgeable', v_job.artifact_storage_path is not null);
end;
$$;

revoke execute on function public.record_snapshot_delivery_attempt(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.record_snapshot_delivery_attempt(uuid, boolean, text) to service_role;

create or replace function public.purge_eligible_records()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.snapshot_jobs%rowtype;
  v_order_ids uuid[];
  v_purged_jobs integer := 0;
  v_purged_orders integer := 0;
  v_skipped_inflight integer := 0;
begin
  perform public.assert_service_role();

  for v_job in
    select j.*
    from public.snapshot_jobs as j
    where j.status in ('generated', 'notified')
      and j.artifact_storage_path is not null
      and j.artifact_bytes is not null
      and j.artifact_bytes > 0
      and j.period_end <= pg_catalog.now()
      and j.purge_completed_at is null
      and not exists (
        select 1 from public.retention_entitlements as ent
        where ent.shop_id = j.shop_id
          and ent.status in ('active', 'grace')
          and ent.period_start <= pg_catalog.now()
          and pg_catalog.now() < coalesce(ent.grace_end, ent.period_end + interval '3 days')
      )
    order by j.period_end, j.id
  loop
    if exists (
      select 1 from public.orders as o
      where o.shop_id = v_job.shop_id
        and o.submitted_at >= v_job.period_start
        and o.submitted_at < v_job.period_end
        and o.status in ('pending', 'accepted', 'processing', 'ready_for_collection', 'out_for_delivery', 'cancellation_requested')
    ) then
      v_skipped_inflight := v_skipped_inflight + 1;
      continue;
    end if;

    select pg_catalog.array_agg(o.id) into v_order_ids
    from public.orders as o
    where o.shop_id = v_job.shop_id
      and o.submitted_at >= v_job.period_start
      and o.submitted_at < v_job.period_end;

    if v_order_ids is not null then
      execute 'alter table public.order_status_history disable trigger order_status_history_append_only';

      delete from public.order_issue_reports where order_id = any (v_order_ids);
      delete from public.order_tracking_tokens where order_id = any (v_order_ids);
      delete from public.order_status_history where order_id = any (v_order_ids);
      delete from public.order_items where order_id = any (v_order_ids);
      delete from public.orders where id = any (v_order_ids);

      -- Orders removed by the scheduled purge resolve their notifications.
      update public.seller_notifications as n
      set resolved_at = coalesce(n.resolved_at, pg_catalog.now())
      where n.order_id = any (v_order_ids)
        and n.resolved_at is null;

      execute 'alter table public.order_status_history enable trigger order_status_history_append_only';
      v_purged_orders := v_purged_orders + pg_catalog.cardinality(v_order_ids);
    end if;

    update public.snapshot_jobs as j
    set status = 'purged',
        purge_completed_at = pg_catalog.now()
    where j.id = v_job.id;

    v_purged_jobs := v_purged_jobs + 1;
  end loop;

  return jsonb_build_object(
    'purged_jobs', v_purged_jobs,
    'purged_orders', v_purged_orders,
    'skipped_inflight', v_skipped_inflight);
end;
$$;

revoke execute on function public.purge_eligible_records() from public, anon, authenticated;
grant execute on function public.purge_eligible_records() to service_role;
