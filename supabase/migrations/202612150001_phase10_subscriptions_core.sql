-- Phase 10 (part 1): subscriptions, M-Pesa billing boundary, notifications,
-- sales records, snapshots and retention.
--
-- Owner-approved Phase 10 rules implemented here:
--   * One-time 28-day trial starts at first shop publication and covers only
--     that first published shop. Accounts whose trial already started under
--     the Phase 3 rules (trial_shop_id is null) are grandfathered: their
--     shared trial keeps its original 30-day end so no seller is locked out
--     retroactively.
--   * KES 250 per shop per month. Individual shops, or bundles whose
--     capacity is a multiple of 5 (5..500 shops). Period discounts:
--     1 month 0%, 6 months 15%, 12 months 25%. No stacking.
--   * Calendar-month coverage periods. Upgrades are prorated for the
--     remaining period; downgrades/cancellations take effect at period end.
--   * A payment attempt is recorded before any M-Pesa STK Push checkout.
--     Coverage changes only inside apply_verified_payment(), which the
--     Edge Functions call solely after server-side STK Query verification
--     of the callback result. Every provider callback is written to an
--     idempotent provider-event log.
--   * Lifecycle: trial -> pending (uncovered) -> active -> 3-day grace ->
--     expired. Expiry never deletes shops or orders.
--   * Records classes: operational order detail (purged only after a
--     snapshot artifact exists and delivery was attempted twice or
--     delivered), billing/audit records (append-only, retained), and
--     monthly aggregates (retained, no customer PII).
--   * Extended retention (weekly snapshots + deferred purge) is sold per
--     shop at the same KES 250/shop/month pricing table. The owner spec did
--     not state a separate retention price; this is the documented default
--     to confirm before production billing is enabled.

-- ---------------------------------------------------------------------------
-- seller_accounts: trial end + trial shop (new trials only)
-- ---------------------------------------------------------------------------

alter table public.seller_accounts
  add column if not exists trial_ends_at timestamptz;

alter table public.seller_accounts
  add column if not exists trial_shop_id uuid references public.shops (id) on delete set null;

create index if not exists seller_accounts_trial_ends_at_idx
  on public.seller_accounts (trial_ends_at)
  where trial_ends_at is not null;

-- New trials: 28 days, first published shop only.
create or replace function public.seller_accounts_maybe_start_trial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.published_at is not null and old.published_at is null then
    update public.seller_accounts
    set trial_started_at = coalesce(trial_started_at, new.published_at),
        trial_ends_at = coalesce(trial_ends_at, new.published_at + interval '28 days'),
        trial_shop_id = coalesce(trial_shop_id, new.id)
    where id = new.seller_account_id
      and trial_started_at is null;
  end if;
  return new;
end;
$$;

revoke execute on function public.seller_accounts_maybe_start_trial() from public;
revoke execute on function public.seller_accounts_maybe_start_trial() from anon;
revoke execute on function public.seller_accounts_maybe_start_trial() from authenticated;

-- Close the direct-forge path for the two new trial columns (the Phase 3
-- guard already protects trial_started_at; definer trigger updates run as
-- the function owner and are unaffected).
create or replace function public.guard_seller_account_trial_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if TG_OP = 'INSERT' and (
      new.trial_started_at is not null
      or new.trial_ends_at is not null
      or new.trial_shop_id is not null
    ) then
      raise exception 'Seller trial state is managed by first shop publication.'
        using errcode = '42501';
    elsif TG_OP = 'UPDATE' and (
      new.trial_started_at is distinct from old.trial_started_at
      or new.trial_ends_at is distinct from old.trial_ends_at
      or new.trial_shop_id is distinct from old.trial_shop_id
    ) then
      raise exception 'Seller trial state is managed by first shop publication.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_seller_account_trial_fields() from public;
revoke execute on function public.guard_seller_account_trial_fields() from anon;
revoke execute on function public.guard_seller_account_trial_fields() from authenticated;

-- Trial status derivation: new trials end at trial_ends_at (28 days, first
-- shop); grandfathered trials keep trial_started_at + 30 days.
create or replace function public.get_seller_account_trial_status(p_account_id uuid)
returns table (
  status text,
  started_at timestamptz,
  ends_at timestamptz,
  days_remaining integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_started_at timestamptz;
  v_ends_at timestamptz;
  v_now timestamptz := pg_catalog.now();
begin
  if auth.uid() is null
     or not public.is_seller_account_member(p_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  select account.trial_started_at,
         coalesce(account.trial_ends_at, account.trial_started_at + interval '30 days')
    into v_started_at, v_ends_at
  from public.seller_accounts as account
  where account.id = p_account_id;

  if not found then
    raise exception 'Seller account not found.'
      using errcode = 'P0002';
  end if;

  if v_started_at is null then
    return query select 'not_started'::text, null::timestamptz, null::timestamptz, null::integer;
    return;
  end if;

  return query
  select
    case when v_ends_at > v_now then 'active' else 'expired' end,
    v_started_at,
    v_ends_at,
    greatest(0, ceil(extract(epoch from (v_ends_at - v_now)) / 86400))::integer;
end;
$$;

revoke execute on function public.get_seller_account_trial_status(uuid) from public, anon;
grant execute on function public.get_seller_account_trial_status(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Subscription tables
-- ---------------------------------------------------------------------------

create table public.subscription_bundles (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  capacity integer not null check (capacity % 5 = 0 and capacity between 5 and 500),
  billing_period_months integer not null check (billing_period_months in (1, 6, 12)),
  status text not null default 'active'
    check (status in ('active', 'grace', 'expired', 'cancelled')),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  grace_end timestamptz not null check (grace_end >= period_end),
  cancel_at_period_end boolean not null default false,
  scheduled_capacity integer
    check (scheduled_capacity is null or (scheduled_capacity % 5 = 0 and scheduled_capacity between 5 and 500)),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index subscription_bundles_account_idx
  on public.subscription_bundles (seller_account_id, status, period_end);

create table public.bundle_shops (
  bundle_id uuid not null references public.subscription_bundles (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  added_at timestamptz not null default pg_catalog.now(),
  primary key (bundle_id, shop_id)
);

create unique index bundle_shops_shop_unique on public.bundle_shops (shop_id);
create index bundle_shops_account_idx on public.bundle_shops (seller_account_id);

-- One current arrangement row per shop; history lives in the audit table.
create table public.shop_subscriptions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  shop_id uuid not null unique references public.shops (id) on delete cascade,
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  bundle_id uuid references public.subscription_bundles (id) on delete set null,
  arrangement text not null check (arrangement in ('individual', 'bundle')),
  billing_period_months integer not null check (billing_period_months in (1, 6, 12)),
  status text not null default 'active'
    check (status in ('active', 'grace', 'expired', 'cancelled')),
  coverage_start timestamptz not null,
  coverage_end timestamptz not null check (coverage_end > coverage_start),
  grace_end timestamptz not null check (grace_end >= coverage_end),
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint shop_subscriptions_arrangement_shape check (
    (arrangement = 'bundle' and bundle_id is not null)
    or (arrangement = 'individual' and bundle_id is null)
  )
);

create index shop_subscriptions_account_idx
  on public.shop_subscriptions (seller_account_id, status, coverage_end);

create table public.retention_entitlements (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  interval_unit text not null default 'weekly' check (interval_unit in ('weekly', 'monthly')),
  delivery_weekday integer check (delivery_weekday is null or delivery_weekday between 0 and 6),
  billing_period_months integer not null check (billing_period_months in (1, 6, 12)),
  status text not null default 'active'
    check (status in ('active', 'grace', 'expired', 'cancelled')),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  grace_end timestamptz not null check (grace_end >= period_end),
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create index retention_entitlements_account_idx
  on public.retention_entitlements (seller_account_id, status, period_end);

-- ---------------------------------------------------------------------------
-- Payment attempts and idempotent provider-event log
-- ---------------------------------------------------------------------------

create table public.payment_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  kind text not null
    check (kind in ('purchase', 'renewal', 'upgrade', 'retention_purchase', 'retention_renewal')),
  arrangement text not null check (arrangement in ('individual', 'bundle', 'retention')),
  bundle_id uuid references public.subscription_bundles (id) on delete set null,
  shop_ids uuid[] not null check (pg_catalog.array_length(shop_ids, 1) >= 1),
  billing_period_months integer not null check (billing_period_months in (1, 6, 12)),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'created'
    check (status in ('created', 'pending', 'initiated', 'succeeded', 'failed', 'abandoned')),
  phone_number text,
  provider text not null default 'mpesa',
  checkout_request_id text unique,
  merchant_request_id text,
  provider_receipt_number text,
  failure_reason text,
  intended jsonb not null default '{}'::jsonb,
  coverage_start timestamptz,
  coverage_end timestamptz,
  expires_at timestamptz not null,
  succeeded_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);

create unique index payment_attempts_receipt_unique
  on public.payment_attempts (provider_receipt_number)
  where provider_receipt_number is not null;

create index payment_attempts_account_created_idx
  on public.payment_attempts (seller_account_id, created_at desc);
create index payment_attempts_status_created_idx
  on public.payment_attempts (status, created_at);

create table public.payment_provider_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  provider text not null default 'mpesa',
  provider_event_id text not null,
  payment_attempt_id uuid references public.payment_attempts (id) on delete set null,
  checkout_request_id text,
  result_code text,
  receipt_number text,
  amount_minor bigint,
  phone_number text,
  raw_payload jsonb not null default '{}'::jsonb,
  outcome text,
  error_message text,
  received_at timestamptz not null default pg_catalog.now(),
  processed_at timestamptz,
  unique (provider, provider_event_id)
);

create index payment_provider_events_checkout_idx
  on public.payment_provider_events (checkout_request_id, received_at desc);

-- ---------------------------------------------------------------------------
-- Audit, exceptional admin actions, notifications
-- ---------------------------------------------------------------------------

create table public.subscription_audit_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  shop_id uuid references public.shops (id) on delete set null,
  bundle_id uuid references public.subscription_bundles (id) on delete set null,
  payment_attempt_id uuid references public.payment_attempts (id) on delete set null,
  actor_kind text not null check (actor_kind in ('seller', 'system', 'provider', 'admin')),
  actor_profile_id uuid references public.profiles (id) on delete restrict,
  action text not null,
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);

create index subscription_audit_account_created_idx
  on public.subscription_audit_events (seller_account_id, created_at desc);

create or replace function public.guard_subscription_audit_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Subscription audit events are append-only and cannot be %.', TG_OP
    using errcode = '42501';
end;
$$;

revoke execute on function public.guard_subscription_audit_append_only() from public;
revoke execute on function public.guard_subscription_audit_append_only() from anon;
revoke execute on function public.guard_subscription_audit_append_only() from authenticated;

create trigger subscription_audit_append_only
  before update or delete on public.subscription_audit_events
  for each row execute function public.guard_subscription_audit_append_only();

create table public.exceptional_admin_actions (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  admin_profile_id uuid not null references public.profiles (id) on delete restrict,
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  shop_id uuid references public.shops (id) on delete set null,
  action text not null,
  reason text not null check (pg_catalog.length(pg_catalog.btrim(reason)) between 1 and 500),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default pg_catalog.now()
);

create table public.seller_notifications (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  link_path text,
  is_read boolean not null default false,
  dedupe_key text,
  created_at timestamptz not null default pg_catalog.now(),
  read_at timestamptz
);

create unique index seller_notifications_dedupe_unique
  on public.seller_notifications (seller_account_id, dedupe_key)
  where dedupe_key is not null;

create index seller_notifications_account_idx
  on public.seller_notifications (seller_account_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Sales aggregates (retained class: no customer PII) and snapshot jobs
-- ---------------------------------------------------------------------------

create table public.monthly_sales_aggregates (
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  shop_id uuid not null references public.shops (id) on delete restrict,
  period_month date not null,
  fulfillment_method text not null check (fulfillment_method in ('delivery', 'collection')),
  status_bucket text not null check (status_bucket in ('completed', 'cancelled', 'rejected', 'other')),
  order_count bigint not null default 0 check (order_count >= 0),
  gross_minor bigint not null default 0 check (gross_minor >= 0),
  item_quantity bigint not null default 0 check (item_quantity >= 0),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (seller_account_id, shop_id, period_month, fulfillment_method, status_bucket)
);

create table public.snapshot_jobs (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete restrict,
  shop_id uuid not null references public.shops (id) on delete restrict,
  frequency text not null check (frequency in ('monthly', 'weekly', 'manual')),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  status text not null default 'pending'
    check (status in ('pending', 'generating', 'generated', 'notified', 'failed', 'purged')),
  artifact_storage_path text,
  artifact_bytes bigint check (artifact_bytes is null or artifact_bytes >= 0),
  artifact_generated_at timestamptz,
  delivery_attempts integer not null default 0 check (delivery_attempts >= 0),
  delivery_error text,
  delivered_at timestamptz,
  purge_completed_at timestamptz,
  error_message text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (seller_account_id, shop_id, frequency, period_start)
);

create index snapshot_jobs_status_idx on public.snapshot_jobs (status, period_start);
create index snapshot_jobs_account_idx on public.snapshot_jobs (seller_account_id, created_at desc);

-- updated_at triggers
create trigger subscription_bundles_set_updated_at
  before update on public.subscription_bundles
  for each row execute function public.set_updated_at();
create trigger shop_subscriptions_set_updated_at
  before update on public.shop_subscriptions
  for each row execute function public.set_updated_at();
create trigger retention_entitlements_set_updated_at
  before update on public.retention_entitlements
  for each row execute function public.set_updated_at();
create trigger payment_attempts_set_updated_at
  before update on public.payment_attempts
  for each row execute function public.set_updated_at();
create trigger monthly_sales_aggregates_set_updated_at
  before update on public.monthly_sales_aggregates
  for each row execute function public.set_updated_at();
create trigger snapshot_jobs_set_updated_at
  before update on public.snapshot_jobs
  for each row execute function public.set_updated_at();

-- Private bucket for generated snapshot artifacts (service role only).
insert into storage.buckets (id, name, public)
values ('sales-exports', 'sales-exports', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Row Level Security: members may read their account rows; all writes go
-- through SECURITY DEFINER RPCs.
-- ---------------------------------------------------------------------------

alter table public.subscription_bundles enable row level security;
alter table public.bundle_shops enable row level security;
alter table public.shop_subscriptions enable row level security;
alter table public.retention_entitlements enable row level security;
alter table public.payment_attempts enable row level security;
alter table public.payment_provider_events enable row level security;
alter table public.subscription_audit_events enable row level security;
alter table public.exceptional_admin_actions enable row level security;
alter table public.seller_notifications enable row level security;
alter table public.monthly_sales_aggregates enable row level security;
alter table public.snapshot_jobs enable row level security;

create policy subscription_bundles_select_member on public.subscription_bundles
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy bundle_shops_select_member on public.bundle_shops
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy shop_subscriptions_select_member on public.shop_subscriptions
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy retention_entitlements_select_member on public.retention_entitlements
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy payment_attempts_select_member on public.payment_attempts
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy subscription_audit_select_member on public.subscription_audit_events
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy seller_notifications_select_member on public.seller_notifications
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy seller_notifications_update_member on public.seller_notifications
  for update to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()))
  with check (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy monthly_sales_aggregates_select_member on public.monthly_sales_aggregates
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy snapshot_jobs_select_member on public.snapshot_jobs
  for select to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
-- payment_provider_events and exceptional_admin_actions: no client policies.

revoke all on public.subscription_bundles from public, anon;
revoke all on public.bundle_shops from public, anon;
revoke all on public.shop_subscriptions from public, anon;
revoke all on public.retention_entitlements from public, anon;
revoke all on public.payment_attempts from public, anon;
revoke all on public.payment_provider_events from public, anon, authenticated;
revoke all on public.subscription_audit_events from public, anon;
revoke all on public.exceptional_admin_actions from public, anon, authenticated;
revoke all on public.seller_notifications from public, anon;
revoke all on public.monthly_sales_aggregates from public, anon;
revoke all on public.snapshot_jobs from public, anon;

grant select on public.subscription_bundles to authenticated;
grant select on public.bundle_shops to authenticated;
grant select on public.shop_subscriptions to authenticated;
grant select on public.retention_entitlements to authenticated;
grant select, update (is_read, read_at) on public.seller_notifications to authenticated;
grant select on public.payment_attempts to authenticated;
grant select on public.subscription_audit_events to authenticated;
grant select on public.monthly_sales_aggregates to authenticated;
grant select on public.snapshot_jobs to authenticated;

-- ---------------------------------------------------------------------------
-- Internal helpers (service role / owner only)
-- ---------------------------------------------------------------------------

create or replace function public.assert_service_role()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if session_user = 'postgres'
     or current_user = 'postgres'
     or coalesce(auth.role(), '') = 'service_role' then
    return;
  end if;
  -- auth.role() is the portable check when the JWT role helper exists.
  if pg_catalog.current_setting('request.jwt.claims', true) is not null
     and pg_catalog.current_setting('request.jwt.claims', true) <> ''
     and (pg_catalog.current_setting('request.jwt.claims', true)::jsonb ->> 'role') = 'service_role' then
    return;
  end if;
  raise exception 'Service role access is required.'
    using errcode = '42501';
end;
$$;

revoke execute on function public.assert_service_role() from public, anon, authenticated;
grant execute on function public.assert_service_role() to service_role;

create or replace function public.enqueue_seller_notification(
  p_account_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link_path text default null,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.seller_notifications (seller_account_id, kind, title, body, link_path, dedupe_key)
  values (p_account_id, p_kind, p_title, p_body, p_link_path, p_dedupe_key)
  on conflict (seller_account_id, dedupe_key) where dedupe_key is not null do nothing;
end;
$$;

revoke execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text) to service_role;

create or replace function public.record_subscription_audit(
  p_account_id uuid,
  p_action text,
  p_actor_kind text,
  p_shop_id uuid default null,
  p_bundle_id uuid default null,
  p_payment_attempt_id uuid default null,
  p_actor_profile_id uuid default null,
  p_reason text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.subscription_audit_events (
    seller_account_id, shop_id, bundle_id, payment_attempt_id,
    actor_kind, actor_profile_id, action, reason, details
  ) values (
    p_account_id, p_shop_id, p_bundle_id, p_payment_attempt_id,
    p_actor_kind, p_actor_profile_id, p_action, p_reason, coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

revoke execute on function public.record_subscription_audit(uuid, text, text, uuid, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_subscription_audit(uuid, text, text, uuid, uuid, uuid, uuid, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Coverage derivation (single source of truth for order/publication/public
-- storefront gates). Time-based so it is correct even between lifecycle runs.
-- ---------------------------------------------------------------------------

create or replace function public.shop_is_covered(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.shops as s
      join public.seller_accounts as a on a.id = s.seller_account_id
      where s.id = p_shop_id
        and (
          (
            a.trial_shop_id = s.id
            and pg_catalog.now() < coalesce(
              a.trial_ends_at, a.trial_started_at + interval '28 days')
          )
          or (
            -- Grandfathered Phase 3 trials (started before trial_shop_id
            -- existed): shared account trial with its original 30-day end.
            a.trial_shop_id is null
            and a.trial_started_at is not null
            and pg_catalog.now() < a.trial_started_at + interval '30 days'
          )
        )
    )
    or exists (
      select 1
      from public.shop_subscriptions as sub
      where sub.shop_id = p_shop_id
        and sub.status in ('active', 'grace')
        and sub.coverage_start <= pg_catalog.now()
        and pg_catalog.now() < coalesce(
          sub.grace_end, sub.coverage_end + interval '3 days')
    );
$$;

revoke execute on function public.shop_is_covered(uuid) from public, anon;
grant execute on function public.shop_is_covered(uuid) to authenticated, service_role;

create or replace function public.shop_coverage_state(p_shop_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub public.shop_subscriptions%rowtype;
  v_has_sub boolean := false;
  v_trial_shop_id uuid;
  v_trial_end timestamptz;
begin
  select sub.* into v_sub
  from public.shop_subscriptions as sub
  where sub.shop_id = p_shop_id;
  v_has_sub := found;

  if found and v_sub.status in ('active', 'grace') then
    if pg_catalog.now() < v_sub.coverage_start then
      return 'pending';
    elsif pg_catalog.now() < v_sub.coverage_end then
      return 'active';
    elsif pg_catalog.now() < coalesce(v_sub.grace_end, v_sub.coverage_end + interval '3 days') then
      return 'grace';
    else
      return 'expired';
    end if;
  end if;

  select a.trial_shop_id,
         case when a.trial_shop_id is not null
           then coalesce(a.trial_ends_at, a.trial_started_at + interval '28 days')
           else coalesce(a.trial_ends_at, a.trial_started_at + interval '30 days')
         end
    into v_trial_shop_id, v_trial_end
  from public.seller_accounts as a
  join public.shops as s on s.seller_account_id = a.id
  where s.id = p_shop_id;

  if v_trial_shop_id = p_shop_id or (v_trial_shop_id is null and v_trial_end is not null) then
    if v_trial_end is not null and pg_catalog.now() < v_trial_end then
      return 'trial';
    elsif v_trial_end is not null then
      return 'expired';
    end if;
  end if;

  if v_has_sub and v_sub.status = 'expired' then
    return 'expired';
  end if;

  return 'none';
end;
$$;

revoke execute on function public.shop_coverage_state(uuid) from public, anon;
grant execute on function public.shop_coverage_state(uuid) to authenticated, service_role;

create or replace function public.subscription_discount_percent(p_months integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_months
    when 1 then 0
    when 6 then 15
    when 12 then 25
    else null
  end;
$$;

revoke execute on function public.subscription_discount_percent(integer) from public;

-- Quote for a new individual/bundle arrangement. Server-side pricing only;
-- the client never supplies amounts.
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

  select pg_catalog.min(s.seller_account_id),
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

-- ---------------------------------------------------------------------------
-- Payment attempts: created (unpaid) before any STK Push. Coverage is only
-- ever applied by apply_verified_payment() after server-side verification.
-- ---------------------------------------------------------------------------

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
    v_new_capacity := pg_catalog.greatest(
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
    v_frac := pg_catalog.least(pg_catalog.greatest(v_frac, 0), 1);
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

revoke execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer) from public, anon;
grant execute on function public.create_subscription_payment(text, uuid[], integer, text, uuid, integer) to authenticated;

-- Applies a payment ONLY after the caller (Edge Function) has verified the
-- result server-to-server with Safaricom (STK Query). Idempotent: replaying
-- the same receipt for a succeeded attempt is a no-op.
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
    set capacity = pg_catalog.greatest(5, coalesce(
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

revoke execute on function public.apply_verified_payment(uuid, text, bigint, text) from public, anon, authenticated;
grant execute on function public.apply_verified_payment(uuid, text, bigint, text) to service_role;

create or replace function public.record_payment_provider_event(
  p_provider_event_id text,
  p_checkout_request_id text,
  p_result_code text,
  p_receipt_number text,
  p_amount_minor bigint,
  p_phone_number text,
  p_raw_payload jsonb default '{}'::jsonb,
  p_outcome text default null,
  p_error_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt_id uuid;
  v_attempt_status text;
  v_inserted boolean := false;
begin
  perform public.assert_service_role();

  select a.id, a.status into v_attempt_id, v_attempt_status
  from public.payment_attempts as a
  where a.checkout_request_id = p_checkout_request_id
  limit 1;

  insert into public.payment_provider_events (
    provider, provider_event_id, payment_attempt_id, checkout_request_id,
    result_code, receipt_number, amount_minor, phone_number,
    raw_payload, outcome, error_message, processed_at
  ) values (
    'mpesa', p_provider_event_id, v_attempt_id, p_checkout_request_id,
    p_result_code, p_receipt_number, p_amount_minor, p_phone_number,
    coalesce(p_raw_payload, '{}'::jsonb), p_outcome, p_error_message, pg_catalog.now()
  )
  on conflict (provider, provider_event_id) do nothing
  returning true into v_inserted;

  if coalesce(v_inserted, false) then
    return jsonb_build_object('duplicate', false, 'attempt_id', v_attempt_id, 'attempt_status', v_attempt_status);
  end if;

  select e.payment_attempt_id, a.status
    into v_attempt_id, v_attempt_status
  from public.payment_provider_events as e
  left join public.payment_attempts as a on a.id = e.payment_attempt_id
  where e.provider = 'mpesa' and e.provider_event_id = p_provider_event_id;

  return jsonb_build_object('duplicate', true, 'attempt_id', v_attempt_id, 'attempt_status', v_attempt_status);
end;
$$;

revoke execute on function public.record_payment_provider_event(text, text, text, text, bigint, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.record_payment_provider_event(text, text, text, text, bigint, text, jsonb, text, text) to service_role;

create or replace function public.record_stk_push_initiated(
  p_attempt_id uuid,
  p_checkout_request_id text,
  p_merchant_request_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  perform public.assert_service_role();

  update public.payment_attempts as a
  set status = 'initiated',
      checkout_request_id = p_checkout_request_id,
      merchant_request_id = p_merchant_request_id
  where a.id = p_attempt_id
    and a.status in ('created', 'pending')
  returning a.seller_account_id into v_account_id;

  if not found then
    raise exception 'Payment attempt is not awaiting STK Push initiation.'
      using errcode = 'P0001';
  end if;

  perform public.record_subscription_audit(
    v_account_id, 'stk_push_initiated', 'provider',
    null, null, p_attempt_id, null, null,
    jsonb_build_object('checkout_request_id', p_checkout_request_id,
                       'merchant_request_id', p_merchant_request_id));
end;
$$;

revoke execute on function public.record_stk_push_initiated(uuid, text, text) from public, anon, authenticated;
grant execute on function public.record_stk_push_initiated(uuid, text, text) to service_role;

create or replace function public.fail_payment_attempt(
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
    raise exception 'A succeeded payment attempt cannot be failed.'
      using errcode = 'P0001';
  end if;

  if v_attempt.status = 'failed' then
    return jsonb_build_object('failed', true, 'duplicate', true, 'attempt_id', v_attempt.id);
  end if;

  update public.payment_attempts as a
  set status = 'failed',
      failure_reason = pg_catalog.left(coalesce(p_reason, 'Payment failed.'), 300)
  where a.id = v_attempt.id;

  perform public.record_subscription_audit(
    v_attempt.seller_account_id, 'payment_failed', 'provider',
    null, v_attempt.bundle_id, v_attempt.id, null,
    pg_catalog.left(coalesce(p_reason, 'Payment failed.'), 300),
    jsonb_build_object('kind', v_attempt.kind));

  perform public.enqueue_seller_notification(
    v_attempt.seller_account_id,
    'payment_failed',
    'Payment not completed',
    'Your M-Pesa payment was not completed, so your plan coverage has not changed.',
    '/workspace/billing',
    'payment_failed:' || v_attempt.id::text);

  return jsonb_build_object('failed', true, 'duplicate', false, 'attempt_id', v_attempt.id);
end;
$$;

revoke execute on function public.fail_payment_attempt(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_payment_attempt(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- Records: monthly aggregates (retained), snapshot jobs, purge.
-- ---------------------------------------------------------------------------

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
  select
    o.seller_account_id,
    o.shop_id,
    v_month,
    o.fulfillment_method,
    case o.status
      when 'completed' then 'completed'
      when 'cancelled' then 'cancelled'
      when 'rejected' then 'rejected'
      else 'other'
    end,
    pg_catalog.count(*),
    coalesce(pg_catalog.sum(o.total_minor), 0),
    coalesce((
      select pg_catalog.sum(oi.quantity)
      from public.order_items as oi
      where oi.order_id = o.id
    ), 0)
  from public.orders as o
  where o.submitted_at >= v_start and o.submitted_at < v_end
  group by o.seller_account_id, o.shop_id, o.fulfillment_method,
    case o.status
      when 'completed' then 'completed'
      when 'cancelled' then 'cancelled'
      when 'rejected' then 'rejected'
      else 'other'
    end;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke execute on function public.refresh_monthly_sales_aggregates(date) from public, anon, authenticated;
grant execute on function public.refresh_monthly_sales_aggregates(date) to service_role;

create or replace function public.create_due_snapshot_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month_start timestamptz := pg_catalog.date_trunc('month', pg_catalog.now()) - interval '1 month';
  v_month_end timestamptz := pg_catalog.date_trunc('month', pg_catalog.now());
  v_week_start timestamptz := pg_catalog.date_trunc('week', pg_catalog.now()) - interval '7 days';
  v_week_end timestamptz := pg_catalog.date_trunc('week', pg_catalog.now());
  v_inserted integer := 0;
  v_count integer;
begin
  perform public.assert_service_role();

  -- Monthly snapshots for shops not under extended (weekly) retention.
  insert into public.snapshot_jobs (
    seller_account_id, shop_id, frequency, period_start, period_end, status
  )
  select
    s.seller_account_id, s.id, 'monthly', v_month_start, v_month_end, 'pending'
  from public.shops as s
  where s.status <> 'deleted'
    and not exists (
      select 1 from public.retention_entitlements as ent
      where ent.shop_id = s.id
        and ent.status in ('active', 'grace')
        and ent.period_start < v_month_end
        and ent.period_end > v_month_start
    )
  on conflict (seller_account_id, shop_id, frequency, period_start) do nothing;

  get diagnostics v_count = row_count;
  v_inserted := v_inserted + v_count;

  -- Weekly snapshots for shops under extended retention.
  insert into public.snapshot_jobs (
    seller_account_id, shop_id, frequency, period_start, period_end, status
  )
  select distinct
    ent.seller_account_id, ent.shop_id, 'weekly', v_week_start, v_week_end, 'pending'
  from public.retention_entitlements as ent
  where ent.status in ('active', 'grace')
    and ent.period_start < v_week_end
    and ent.period_end > v_week_start
  on conflict (seller_account_id, shop_id, frequency, period_start) do nothing;

  get diagnostics v_count = row_count;
  v_inserted := v_inserted + v_count;

  return v_inserted;
end;
$$;

revoke execute on function public.create_due_snapshot_jobs() from public, anon, authenticated;
grant execute on function public.create_due_snapshot_jobs() to service_role;

create or replace function public.record_snapshot_artifact(
  p_job_id uuid,
  p_storage_path text,
  p_artifact_bytes bigint default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_service_role();

  update public.snapshot_jobs as job
  set status = 'generated',
      artifact_storage_path = p_storage_path,
      artifact_bytes = p_artifact_bytes,
      artifact_generated_at = pg_catalog.now(),
      error_message = null
  where job.id = p_job_id;

  if not found then
    raise exception 'Snapshot job not found.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.record_snapshot_artifact(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.record_snapshot_artifact(uuid, text, bigint) to service_role;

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
    'A sales snapshot for your records is ready to download in Billing.',
    '/workspace/billing',
    'snapshot_ready:' || v_job.id::text);

  return jsonb_build_object(
    'job_id', v_job.id,
    'status', v_job.status,
    'delivery_attempts', v_job.delivery_attempts,
    'purgeable', v_job.artifact_storage_path is not null
      and (v_job.delivered_at is not null or v_job.delivery_attempts >= 2));
end;
$$;

revoke execute on function public.record_snapshot_delivery_attempt(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.record_snapshot_delivery_attempt(uuid, boolean, text) to service_role;

-- Purges operational order detail ONLY for snapshot jobs whose artifact was
-- recorded and whose delivery succeeded or exhausted its two attempts.
-- Billing/audit rows and monthly aggregates are never touched. Shops under
-- active extended retention are deferred. In-flight orders are kept.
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
      and (j.delivered_at is not null or j.delivery_attempts >= 2)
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
      -- Temporarily disable the append-only history trigger (owner-level
      -- ALTER; transactional, so a rollback re-enables it). Child rows are
      -- deleted explicitly first; billing/audit records are untouched.
      execute 'alter table public.order_status_history disable trigger order_status_history_append_only';

      delete from public.order_issue_reports where order_id = any (v_order_ids);
      delete from public.order_tracking_tokens where order_id = any (v_order_ids);
      delete from public.order_status_history where order_id = any (v_order_ids);
      delete from public.order_items where order_id = any (v_order_ids);
      delete from public.orders where id = any (v_order_ids);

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

-- Idempotent lifecycle pass: payment-attempt expiry, subscription/bundle/
-- retention transitions, scheduled downgrade resolution, notifications,
-- due snapshot jobs, previous-month aggregates, and safe purge.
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

  update public.payment_attempts as a
  set status = 'abandoned',
      failure_reason = 'Payment attempt expired before payment was confirmed.'
  where (a.status = 'created' and a.expires_at < v_now)
     or (a.status = 'initiated' and a.created_at < v_now - interval '24 hours');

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

-- ---------------------------------------------------------------------------
-- Seller-facing billing and plan management RPCs
-- ---------------------------------------------------------------------------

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
  retention_period_end timestamptz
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
    ent.period_end
  from public.shops as s
  join public.seller_accounts as a on a.id = s.seller_account_id
  left join public.shop_subscriptions as sub on sub.shop_id = s.id
  left join public.subscription_bundles as b on b.id = sub.bundle_id
  left join public.retention_entitlements as ent on ent.shop_id = s.id
  where s.seller_account_id = p_account_id
    and s.status <> 'deleted'
  order by s.name asc;
end;
$$;

revoke execute on function public.get_billing_shops(uuid) from public, anon;
grant execute on function public.get_billing_shops(uuid) to authenticated;

create or replace function public.set_shop_cancel_at_period_end(p_shop_id uuid, p_cancel boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.shop_subscriptions%rowtype;
begin
  if auth.uid() is null or not public.is_shop_member(p_shop_id) then
    raise exception 'Shop membership is required.'
      using errcode = '42501';
  end if;

  select sub.* into v_sub
  from public.shop_subscriptions as sub
  where sub.shop_id = p_shop_id
  for update;

  if not found then
    raise exception 'No subscription exists for this shop.'
      using errcode = 'P0002';
  end if;

  if v_sub.arrangement = 'bundle' then
    raise exception 'Bundle shops are cancelled at bundle level.'
      using errcode = '22023';
  end if;

  update public.shop_subscriptions as sub
  set cancel_at_period_end = p_cancel
  where sub.shop_id = p_shop_id;

  perform public.record_subscription_audit(
    v_sub.seller_account_id, 'cancel_at_period_end_set', 'seller',
    p_shop_id, null, null, auth.uid(), null,
    jsonb_build_object('cancel_at_period_end', p_cancel));
end;
$$;

revoke execute on function public.set_shop_cancel_at_period_end(uuid, boolean) from public, anon;
grant execute on function public.set_shop_cancel_at_period_end(uuid, boolean) to authenticated;

create or replace function public.set_bundle_cancel_at_period_end(p_bundle_id uuid, p_cancel boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bundle public.subscription_bundles%rowtype;
begin
  select b.* into v_bundle
  from public.subscription_bundles as b
  where b.id = p_bundle_id
  for update;

  if not found then
    raise exception 'Bundle not found.'
      using errcode = 'P0002';
  end if;

  if auth.uid() is null or not public.is_seller_account_member(v_bundle.seller_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  update public.subscription_bundles as b
  set cancel_at_period_end = p_cancel
  where b.id = p_bundle_id;

  update public.shop_subscriptions as sub
  set cancel_at_period_end = p_cancel
  where sub.bundle_id = p_bundle_id;

  perform public.record_subscription_audit(
    v_bundle.seller_account_id, 'bundle_cancel_at_period_end_set', 'seller',
    null, p_bundle_id, null, auth.uid(), null,
    jsonb_build_object('cancel_at_period_end', p_cancel));
end;
$$;

revoke execute on function public.set_bundle_cancel_at_period_end(uuid, boolean) from public, anon;
grant execute on function public.set_bundle_cancel_at_period_end(uuid, boolean) to authenticated;

create or replace function public.schedule_bundle_downgrade(p_bundle_id uuid, p_new_capacity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bundle public.subscription_bundles%rowtype;
begin
  select b.* into v_bundle
  from public.subscription_bundles as b
  where b.id = p_bundle_id
  for update;

  if not found then
    raise exception 'Bundle not found.'
      using errcode = 'P0002';
  end if;

  if auth.uid() is null or not public.is_seller_account_member(v_bundle.seller_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if p_new_capacity % 5 <> 0 or p_new_capacity < 5 or p_new_capacity > 500
     or p_new_capacity >= v_bundle.capacity then
    raise exception 'New capacity must be a lower multiple of 5 between 5 and 500.'
      using errcode = '22023';
  end if;

  update public.subscription_bundles as b
  set scheduled_capacity = p_new_capacity
  where b.id = p_bundle_id;

  perform public.record_subscription_audit(
    v_bundle.seller_account_id, 'bundle_downgrade_scheduled', 'seller',
    null, p_bundle_id, null, auth.uid(), null,
    jsonb_build_object('from_capacity', v_bundle.capacity, 'to_capacity', p_new_capacity));
end;
$$;

revoke execute on function public.schedule_bundle_downgrade(uuid, integer) from public, anon;
grant execute on function public.schedule_bundle_downgrade(uuid, integer) to authenticated;

create or replace function public.remove_shop_from_bundle(p_shop_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bundle_id uuid;
  v_account_id uuid;
begin
  if auth.uid() is null or not public.is_shop_member(p_shop_id) then
    raise exception 'Shop membership is required.'
      using errcode = '42501';
  end if;

  select bs.bundle_id, bs.seller_account_id into v_bundle_id, v_account_id
  from public.bundle_shops as bs
  where bs.shop_id = p_shop_id;

  if not found then
    raise exception 'This shop is not in a bundle.'
      using errcode = 'P0002';
  end if;

  delete from public.bundle_shops where shop_id = p_shop_id;
  delete from public.shop_subscriptions where shop_id = p_shop_id;

  perform public.record_subscription_audit(
    v_account_id, 'shop_removed_from_bundle', 'seller',
    p_shop_id, v_bundle_id, null, auth.uid(), null, '{}'::jsonb);
end;
$$;

revoke execute on function public.remove_shop_from_bundle(uuid) from public, anon;
grant execute on function public.remove_shop_from_bundle(uuid) to authenticated;

create or replace function public.set_retention_cancel_at_period_end(p_shop_id uuid, p_cancel boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
begin
  if auth.uid() is null or not public.is_shop_member(p_shop_id) then
    raise exception 'Shop membership is required.'
      using errcode = '42501';
  end if;

  update public.retention_entitlements as ent
  set cancel_at_period_end = p_cancel
  where ent.shop_id = p_shop_id
  returning ent.seller_account_id into v_account_id;

  if not found then
    raise exception 'No retention entitlement exists for this shop.'
      using errcode = 'P0002';
  end if;

  perform public.record_subscription_audit(
    v_account_id, 'retention_cancel_at_period_end_set', 'seller',
    p_shop_id, null, null, auth.uid(), null,
    jsonb_build_object('cancel_at_period_end', p_cancel));
end;
$$;

revoke execute on function public.set_retention_cancel_at_period_end(uuid, boolean) from public, anon;
grant execute on function public.set_retention_cancel_at_period_end(uuid, boolean) to authenticated;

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
      read_at = coalesce(n.read_at, pg_catalog.now())
  where n.id = p_notification_id;
end;
$$;

revoke execute on function public.mark_notification_read(uuid) from public, anon;
grant execute on function public.mark_notification_read(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Account-wide sales ledger, summary and CSV export (member-checked).
-- Month-to-date and lifetime figures are derived live here; the retained
-- monthly aggregates table is refreshed by the lifecycle for closed months.
-- ---------------------------------------------------------------------------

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
    coalesce(pg_catalog.sum(oi.quantity), 0),
    coalesce(pg_catalog.sum(o.total_minor), 0),
    coalesce(pg_catalog.sum(o.total_minor) filter (where o.status = 'completed'), 0),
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
  v_limit integer := pg_catalog.least(pg_catalog.greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := pg_catalog.greatest(coalesce(p_offset, 0), 0);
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

revoke execute on function public.list_sales_ledger(uuid, uuid, timestamptz, timestamptz, text, integer, integer) from public, anon;
grant execute on function public.list_sales_ledger(uuid, uuid, timestamptz, timestamptz, text, integer, integer) to authenticated;

create or replace function public.csv_escape(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_text is null then ''
    when p_text ~ '[",\n\r]' then '"' || pg_catalog.replace(p_text, '"', '""') || '"'
    else p_text
  end;
$$;

revoke execute on function public.csv_escape(text) from public;

create or replace function public.export_sales_ledger_csv(
  p_account_id uuid,
  p_shop_id uuid default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_status text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_csv text;
  v_rows bigint;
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

  select
    'order_reference,submitted_at,shop_name,customer_name,customer_whatsapp,fulfillment_method,status,product_title,variant_name,quantity,unit_price_minor,line_total_minor,order_total_minor' || pg_catalog.chr(10)
    || coalesce(pg_catalog.string_agg(
        pg_catalog.array_to_string(pg_catalog.array_cat(pg_catalog.array_cat(
          pg_catalog.array_cat(
            pg_catalog.array_cat(
              pg_catalog.array_cat(
                pg_catalog.array_cat(
                  pg_catalog.array_cat(
                    pg_catalog.array_cat(
                      pg_catalog.array_cat(
                        pg_catalog.array_cat(
                          pg_catalog.array_cat(
                            pg_catalog.array_cat(
                              ARRAY[public.csv_escape(o.order_reference)],
                              ARRAY[public.csv_escape(o.submitted_at::text)]),
                            ARRAY[public.csv_escape(s.name)]),
                          ARRAY[public.csv_escape(o.customer_name)]),
                        ARRAY[public.csv_escape(o.customer_whatsapp)]),
                      ARRAY[public.csv_escape(o.fulfillment_method)]),
                    ARRAY[public.csv_escape(o.status)]),
                  ARRAY[public.csv_escape(oi.product_title)]),
                ARRAY[public.csv_escape(oi.variant_name)]),
              ARRAY[public.csv_escape(oi.quantity::text)]),
            ARRAY[public.csv_escape(oi.unit_price_minor::text)]),
          ARRAY[public.csv_escape(oi.line_total_minor::text)]),
        ARRAY[public.csv_escape(o.total_minor::text)]), ','),
        pg_catalog.chr(10)),
      ''),
    pg_catalog.count(*)
  into v_csv, v_rows
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  join public.order_items as oi on oi.order_id = o.id
  where o.seller_account_id = p_account_id
    and (p_shop_id is null or o.shop_id = p_shop_id)
    and (p_from is null or o.submitted_at >= p_from)
    and (p_to is null or o.submitted_at < p_to)
    and (p_status is null or p_status = '' or o.status = p_status);

  perform public.record_subscription_audit(
    p_account_id, 'sales_export', 'seller',
    p_shop_id, null, null, auth.uid(), null,
    jsonb_build_object('rows', v_rows, 'from', p_from, 'to', p_to, 'status', p_status));

  return v_csv;
end;
$$;

revoke execute on function public.export_sales_ledger_csv(uuid, uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.export_sales_ledger_csv(uuid, uuid, timestamptz, timestamptz, text) to authenticated;

-- Exceptional moderator corrections require a reason and are recorded in
-- both the exceptional-actions table and the subscription audit log.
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
    v_new_end := pg_catalog.greatest(v_sub.coverage_end, pg_catalog.now() + v_days * interval '1 day');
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

revoke execute on function public.admin_subscription_correction(uuid, uuid, text, text, integer) from public, anon;
grant execute on function public.admin_subscription_correction(uuid, uuid, text, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Scheduling (guarded): lifecycle every 15 minutes; records housekeeping
-- daily. Snapshot artifact generation/delivery runs in the Edge Function
-- (sales-snapshots) because it needs Storage + email providers.
-- ---------------------------------------------------------------------------

do $cron$
begin
  create extension if not exists pg_cron;

  perform cron.schedule(
    'tokologue-subscription-lifecycle',
    '*/15 * * * *',
    $job$select public.run_subscription_lifecycle()$job$);

  perform cron.schedule(
    'tokologue-records-housekeeping',
    '5 0 * * *',
    $job$select public.create_due_snapshot_jobs()$job$);
exception
  when others then
    raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end
$cron$;
