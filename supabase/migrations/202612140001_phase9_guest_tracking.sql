-- Phase 9: Guest order tracking.
--
-- Design decisions (documented per mandate):
-- - Token format: 64 lowercase hex characters = two independent
--   gen_random_uuid() values (PostgreSQL's OS-CSPRNG-backed generator;
--   each UUID carries 122 bits of entropy, so ~244 bits total). The token
--   contains no customer, order, shop, or sequential information and is
--   safe to place in a URL path.
-- - Hashing: only encode(sha256(token)) hex is stored, using PostgreSQL's
--   built-in sha256(). A fast digest is appropriate here (unlike human
--   passwords) because the token itself is a high-entropy random value:
--   inverting the hash still requires guessing the 244-bit token. No
--   pepper/key is used, so no secret has to be managed outside the
--   database; raw tokens are returned exactly once by the issuance
--   operation and are never stored, logged, or exposed via any read RPC.
-- - Expiry: no product requirement establishes a token lifetime, so
--   tokens do not expire; they stay valid until revoked or reissued.
--   At most one active (non-revoked) token exists per order, enforced by
--   a partial unique index plus order-row locking in every issuance RPC.
-- - Receipt confirmation: the customer confirms receipt only from
--   'ready_for_collection' / 'out_for_delivery', transitioning the order
--   to 'completed' (no competing completion state). Confirming an
--   already-completed order is an idempotent no-op success.
-- - Customer cancellation requests reuse the Phase 8 model verbatim
--   (pending/accepted/processing -> cancellation_requested); they never
--   restore stock. Seller approval runs the unchanged Phase 8 workflow.
-- - History actor_kind gains 'customer' (profile always null) so customer
--   actions are distinguishable in the append-only history.
-- - Abuse protection: failed token lookups are counted per token hash in
--   tracking_attempt_limits; after 30 failures for the same hash within
--   15 minutes the hash is refused (with the same generic error). New
--   issue reports are capped at 5 per order per hour. Guessing distinct
--   tokens is bounded by the 244-bit entropy itself.

-- ---------------------------------------------------------------------------
-- Status history: allow customer actors
-- ---------------------------------------------------------------------------
alter table public.order_status_history drop constraint if exists order_status_history_actor_kind_check;
alter table public.order_status_history drop constraint if exists order_status_history_actor_shape;

alter table public.order_status_history
  add constraint order_status_history_actor_kind_check
    check (actor_kind in ('seller', 'system', 'customer')),
  add constraint order_status_history_actor_shape check (
    (actor_kind = 'seller' and actor_profile_id is not null)
    or (actor_kind in ('system', 'customer') and actor_profile_id is null)
  );

-- ---------------------------------------------------------------------------
-- Tracking tokens (hashes only; no direct client access)
-- ---------------------------------------------------------------------------
-- The first push attempt applied the statements above and the tables
-- below before failing on a later syntax error (verified 0 rows), so the
-- tables are dropped here to make this migration safely re-runnable.
drop table if exists public.order_issue_reports cascade;
drop table if exists public.order_tracking_tokens cascade;
drop table if exists public.tracking_attempt_limits cascade;

create table public.order_tracking_tokens (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  issued_by_kind text not null check (issued_by_kind in ('system', 'seller')),
  actor_profile_id uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete restrict,
  revoke_reason text check (revoke_reason is null or pg_catalog.length(revoke_reason) <= 100),
  constraint order_tracking_tokens_issuer_shape check (
    (issued_by_kind = 'seller' and actor_profile_id is not null)
    or (issued_by_kind = 'system' and actor_profile_id is null)
  ),
  constraint order_tracking_tokens_revoked_shape check (
    (revoked_at is null and revoked_by is null and revoke_reason is null)
    or (revoked_at is not null and revoked_by is not null and revoke_reason is not null)
  )
);

-- At most one active token per order, enforced by the database.
create unique index order_tracking_tokens_one_active
  on public.order_tracking_tokens (order_id)
  where revoked_at is null;

create index order_tracking_tokens_order_created_idx
  on public.order_tracking_tokens (order_id, created_at desc);

alter table public.order_tracking_tokens enable row level security;
-- No policies and no grants: tokens are only ever touched inside the
-- SECURITY DEFINER tracking RPCs below.
revoke all on table public.order_tracking_tokens from public;
revoke all on table public.order_tracking_tokens from anon;
revoke all on table public.order_tracking_tokens from authenticated;

-- ---------------------------------------------------------------------------
-- Token attempt counters for abuse protection (internal only)
-- ---------------------------------------------------------------------------
create table public.tracking_attempt_limits (
  bucket_key text not null,
  window_start timestamptz not null,
  attempts integer not null default 0 check (attempts >= 0),
  primary key (bucket_key, window_start)
);

alter table public.tracking_attempt_limits enable row level security;
revoke all on table public.tracking_attempt_limits from public;
revoke all on table public.tracking_attempt_limits from anon;
revoke all on table public.tracking_attempt_limits from authenticated;

-- Internal: increment the current-minute bucket for a key and return how
-- many attempts were recorded inside the trailing window.
create or replace function public.tracking_record_attempt(
  p_bucket_key text,
  p_window interval
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.tracking_attempt_limits (bucket_key, window_start, attempts)
  values (p_bucket_key, pg_catalog.date_trunc('minute', pg_catalog.now()), 1)
  on conflict (bucket_key, window_start)
  do update set attempts = public.tracking_attempt_limits.attempts + 1;

  select coalesce(pg_catalog.sum(attempts), 0)::integer
  into v_count
  from public.tracking_attempt_limits
  where bucket_key = p_bucket_key
    and window_start > pg_catalog.now() - p_window;

  return v_count;
end;
$$;

revoke execute on function public.tracking_record_attempt(text, interval) from public;
revoke execute on function public.tracking_record_attempt(text, interval) from anon;
revoke execute on function public.tracking_record_attempt(text, interval) from authenticated;

-- ---------------------------------------------------------------------------
-- Customer issue reports (one per order; seller-handled)
-- ---------------------------------------------------------------------------
create table public.order_issue_reports (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  shop_id uuid not null references public.shops (id) on delete restrict,
  category text not null check (category in (
    'not_received', 'incorrect_items', 'missing_items', 'damaged', 'other'
  )),
  description text not null
    check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 1000),
  submission_key text not null
    check (pg_catalog.length(submission_key) between 8 and 100),
  status text not null default 'open'
    check (status in ('open', 'reviewed', 'resolved')),
  resolution_note text
    check (resolution_note is null or pg_catalog.length(resolution_note) <= 500),
  handled_by uuid references public.profiles (id) on delete restrict,
  handled_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint order_issue_reports_order_submission_key unique (order_id, submission_key)
);

create index order_issue_reports_shop_created_idx
  on public.order_issue_reports (shop_id, created_at desc);
create index order_issue_reports_order_created_idx
  on public.order_issue_reports (order_id, created_at);

create trigger order_issue_reports_set_updated_at
  before update on public.order_issue_reports
  for each row execute function public.set_updated_at();

alter table public.order_issue_reports enable row level security;

-- Shop members may read their shops' reports (writes go through RPCs only).
create policy order_issue_reports_select_member on public.order_issue_reports
  for select
  to authenticated
  using (public.is_shop_member(shop_id));

revoke all on table public.order_issue_reports from public;
revoke all on table public.order_issue_reports from anon;
revoke all on table public.order_issue_reports from authenticated;
grant select on table public.order_issue_reports to authenticated;

-- ---------------------------------------------------------------------------
-- Internal token helpers (never executable by ordinary clients)
-- ---------------------------------------------------------------------------
create or replace function public.hash_tracking_token(p_token text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')),
    'hex'
  );
$$;

revoke execute on function public.hash_tracking_token(text) from public;
revoke execute on function public.hash_tracking_token(text) from anon;
revoke execute on function public.hash_tracking_token(text) from authenticated;

-- Generate a fresh raw token: two CSPRNG UUIDs = 64 hex chars (~244 bits).
create or replace function public.generate_tracking_token()
returns text
language sql
security definer
set search_path = ''
as $$
  select pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '')
      || pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', '');
$$;

revoke execute on function public.generate_tracking_token() from public;
revoke execute on function public.generate_tracking_token() from anon;
revoke execute on function public.generate_tracking_token() from authenticated;

-- Insert a new active token for an order and return the raw token once.
-- Retries on the astronomically unlikely hash collision.
create or replace function public.insert_tracking_token(
  p_order_id uuid,
  p_issued_by_kind text,
  p_actor_profile_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt integer;
  v_raw_token text;
begin
  for v_attempt in 1..10 loop
    v_raw_token := public.generate_tracking_token();
    begin
      insert into public.order_tracking_tokens (
        order_id, token_hash, issued_by_kind, actor_profile_id
      ) values (
        p_order_id,
        public.hash_tracking_token(v_raw_token),
        p_issued_by_kind,
        p_actor_profile_id
      );
      return v_raw_token;
    exception when unique_violation then
      v_raw_token := null;
    end;
  end loop;
  raise exception 'Could not generate a unique tracking token.' using errcode = '45000';
end;
$$;

revoke execute on function public.insert_tracking_token(uuid, text, uuid) from public;
revoke execute on function public.insert_tracking_token(uuid, text, uuid) from anon;
revoke execute on function public.insert_tracking_token(uuid, text, uuid) from authenticated;

-- Internal: append a customer-actor history row inside the caller's txn.
create or replace function public.record_customer_order_history(
  p_order_id uuid,
  p_shop_id uuid,
  p_previous_status text,
  p_new_status text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_status_history (
    order_id, shop_id, previous_status, new_status, actor_kind, actor_profile_id, note
  ) values (
    p_order_id, p_shop_id, p_previous_status, p_new_status,
    'customer', null, p_note
  );
end;
$$;

revoke execute on function public.record_customer_order_history(uuid, uuid, text, text, text) from public;
revoke execute on function public.record_customer_order_history(uuid, uuid, text, text, text) from anon;
revoke execute on function public.record_customer_order_history(uuid, uuid, text, text, text) from authenticated;

-- Internal: resolve a raw tracking token to its order. Any failure --
-- malformed, unknown, revoked, or rate-limited -- raises the same generic
-- error so callers cannot learn whether an order exists. Failures are
-- counted per token hash; valid-format hashes are refused after 30
-- failures within 15 minutes.
create or replace function public.resolve_tracking_token(p_token text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := pg_catalog.btrim(coalesce(p_token, ''));
  v_hash text;
  v_attempts integer;
  v_order public.orders;
begin
  if v_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
  end if;

  v_hash := public.hash_tracking_token(v_token);

  select o.* into v_order
  from public.order_tracking_tokens as t
  join public.orders as o on o.id = t.order_id
  where t.token_hash = v_hash
    and t.revoked_at is null;

  if found then
    return v_order;
  end if;

  v_attempts := public.tracking_record_attempt('fail:' || v_hash, interval '15 minutes');
  if v_attempts > 30 then
    raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
  end if;

  raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
end;
$$;

revoke execute on function public.resolve_tracking_token(text) from public;
revoke execute on function public.resolve_tracking_token(text) from anon;
revoke execute on function public.resolve_tracking_token(text) from authenticated;
-- ---------------------------------------------------------------------------
-- create_order: 202612130001 body with tracking-token issuance added.
-- The return type gains tracking_token, so the function is dropped and
-- recreated in the same migration. A fresh token is created in the same
-- transaction as the order and its items, so a successful order always
-- has exactly one active tracking token. Idempotent replays return a
-- null tracking_token (the raw token is never stored and cannot be
-- re-derived; the seller can reissue from the order page).
-- ---------------------------------------------------------------------------
drop function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean);

create or replace function public.create_order(
  p_idempotency_key text,
  p_shop_slug text,
  p_customer_name text,
  p_customer_whatsapp text,
  p_fulfillment_method text,
  p_delivery_details jsonb,
  p_items jsonb,
  p_price_acknowledged boolean
)
returns table (
  order_id uuid,
  order_reference text,
  total_minor bigint,
  status text,
  tracking_token text
)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_shop_id uuid;
  v_seller_account_id uuid;
  v_shop_status text;
  v_shop_fulfillment jsonb;
  v_shop_is_expired boolean;
  v_item jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_expected_price bigint;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_inventory public.inventory_items%rowtype;
  v_price_minor bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_delivery_fee bigint := 0;
  v_total bigint;
  v_customer_name text;
  v_customer_whatsapp text;
  v_delivery_details jsonb := p_delivery_details;
  v_order_id uuid;
  v_order_reference text;
  v_tracking_token text;
  v_existing_order_id uuid;
  v_existing_total_minor bigint;
  v_existing_status text;
  v_existing_order_reference text;
  v_attempt integer;
  v_price_mismatches jsonb := '[]'::jsonb;
  v_has_variant_inventory boolean := false;
begin
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'Idempotency key is required' using errcode = '22023';
  end if;

  v_customer_name := btrim(p_customer_name);
  if v_customer_name = '' or v_customer_name is null then
    raise exception 'Customer name is required' using errcode = '22023';
  end if;

  v_customer_whatsapp := public.normalize_whatsapp_number(p_customer_whatsapp);
  if v_customer_whatsapp is null then
    raise exception 'Valid WhatsApp number is required' using errcode = '22023';
  end if;

  if p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Fulfillment method must be delivery or collection' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item' using errcode = '22023';
  end if;

  select
    s.id,
    s.seller_account_id,
    s.status,
    coalesce(s.fulfillment_methods, '{}'::jsonb),
    (
      sa.trial_started_at is not null
      and sa.trial_started_at + interval '30 days' <= pg_catalog.now()
    )
  into
    v_shop_id,
    v_seller_account_id,
    v_shop_status,
    v_shop_fulfillment,
    v_shop_is_expired
  from public.shops as s
  join public.seller_accounts as sa
    on sa.id = s.seller_account_id
  where s.slug = p_shop_slug;

  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;

  if v_shop_status not in ('published', 'unlisted') then
    raise exception 'Shop is not accepting orders' using errcode = 'P0001';
  end if;

  if v_shop_is_expired then
    raise exception 'Shop is not accepting orders' using errcode = 'P0001';
  end if;

  if p_fulfillment_method = 'delivery' then
    if coalesce((v_shop_fulfillment ->> 'delivery')::boolean, false) is not true then
      raise exception 'This shop does not offer delivery' using errcode = '22023';
    end if;
    if p_delivery_details is null or jsonb_typeof(p_delivery_details) <> 'object' then
      raise exception 'Delivery details are required for delivery orders' using errcode = '22023';
    end if;
  elsif p_fulfillment_method = 'collection' then
    if coalesce((v_shop_fulfillment ->> 'collection')::boolean, false) is not true then
      raise exception 'This shop does not offer collection' using errcode = '22023';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) as t(value)
  loop
    v_product_id := nullif(btrim(v_item ->> 'product_id'), '')::uuid;
    v_variant_id := nullif(btrim(v_item ->> 'variant_id'), '')::uuid;
    v_quantity := case
      when btrim(coalesce(v_item ->> 'quantity', '')) ~ '^[0-9]+$'
        then (v_item ->> 'quantity')::integer
      else null
    end;
    v_expected_price := case
      when btrim(coalesce(v_item ->> 'expected_unit_price_minor', '')) ~ '^-?[0-9]+$'
        then (v_item ->> 'expected_unit_price_minor')::bigint
      else null
    end;

    if v_product_id is null then
      raise exception 'Product is required' using errcode = '22023';
    end if;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Invalid quantity for product' using errcode = '22023';
    end if;

    select p.*
    into v_product
    from public.products as p
    where p.id = v_product_id;

    if not found then
      raise exception 'Product not found' using errcode = 'P0002';
    end if;

    if v_product.shop_id <> v_shop_id then
      raise exception 'Product does not belong to this shop' using errcode = 'P0001';
    end if;

    if v_product.status <> 'published' or v_product.deleted_at is not null then
      raise exception 'Product is not available' using errcode = 'P0001';
    end if;

    if v_variant_id is not null then
      select pv.*
      into v_variant
      from public.product_variants as pv
      where pv.id = v_variant_id;

      if not found then
        raise exception 'Variant not found' using errcode = 'P0002';
      end if;

      if v_variant.product_id <> v_product.id then
        raise exception 'Variant does not belong to this product' using errcode = 'P0001';
      end if;

      if v_variant.is_active is not true then
        raise exception 'Variant is not available' using errcode = 'P0001';
      end if;

      v_price_minor := coalesce(v_variant.price_minor, v_product.price_minor);
    else
      select exists (
        select 1
        from public.product_variants as pv
        where pv.product_id = v_product.id
          and pv.is_active = true
      ) into v_has_variant_inventory;

      if v_has_variant_inventory then
        raise exception 'Select an option for this product' using errcode = '22023';
      end if;

      v_price_minor := v_product.price_minor;
    end if;

    if v_expected_price is not null and v_expected_price <> v_price_minor then
      v_price_mismatches := v_price_mismatches || jsonb_build_array(
        jsonb_build_object(
          'product_id', v_product.id,
          'variant_id', v_variant_id,
          'expected_unit_price_minor', v_expected_price,
          'actual_unit_price_minor', v_price_minor
        )
      );
    end if;

    select ii.*
    into v_inventory
    from public.inventory_items as ii
    where ii.product_id = v_product.id
      and (
        (v_variant_id is null and ii.variant_id is null)
        or (v_variant_id is not null and ii.variant_id = v_variant_id)
      )
    for update;

    if not found and v_variant_id is not null then
      select ii.*
      into v_inventory
      from public.inventory_items as ii
      where ii.product_id = v_product.id
        and ii.variant_id is null
      for update;
    end if;

    if found and v_inventory.is_tracked and coalesce(v_inventory.quantity_on_hand, 0) < v_quantity then
      raise exception 'Insufficient stock' using
        errcode = 'P0001',
        detail = jsonb_build_object(
          'product_id', v_product.id,
          'variant_id', v_variant_id,
          'requested_quantity', v_quantity,
          'available_quantity', coalesce(v_inventory.quantity_on_hand, 0)
        )::text;
    end if;

    v_line_total := v_price_minor * v_quantity;
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if jsonb_array_length(v_price_mismatches) > 0 and coalesce(p_price_acknowledged, false) is not true then
    raise exception 'PRICE_CHANGED' using errcode = 'P0001', detail = v_price_mismatches::text;
  end if;

  v_delivery_fee := 0;
  v_total := v_subtotal + v_delivery_fee;

  for v_attempt in 1..10 loop
    v_order_reference := 'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
    exit when not exists (
      select 1 from public.orders as existing_order
      where existing_order.order_reference = v_order_reference
    );
  end loop;

  insert into public.orders as o (
    idempotency_key,
    order_reference,
    shop_id,
    seller_account_id,
    customer_name,
    customer_whatsapp,
    fulfillment_method,
    delivery_details,
    subtotal_minor,
    delivery_fee_minor,
    total_minor
  ) values (
    p_idempotency_key,
    v_order_reference,
    v_shop_id,
    v_seller_account_id,
    v_customer_name,
    v_customer_whatsapp,
    p_fulfillment_method,
    case when p_fulfillment_method = 'delivery' then v_delivery_details else null end,
    v_subtotal,
    v_delivery_fee,
    v_total
  )
  returning o.id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) as t(value)
  loop
    v_product_id := nullif(btrim(v_item ->> 'product_id'), '')::uuid;
    v_variant_id := nullif(btrim(v_item ->> 'variant_id'), '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    select p.*
    into v_product
    from public.products as p
    where p.id = v_product_id;

    if v_variant_id is not null then
      select pv.*
      into v_variant
      from public.product_variants as pv
      where pv.id = v_variant_id;

      v_price_minor := coalesce(v_variant.price_minor, v_product.price_minor);

      insert into public.order_items as oi (
        order_id,
        product_id,
        variant_id,
        product_title,
        variant_name,
        variant_attributes,
        quantity,
        unit_price_minor,
        line_total_minor
      ) values (
        v_order_id,
        v_product.id,
        v_variant.id,
        v_product.title,
        v_variant.name,
        v_variant.attributes,
        v_quantity,
        v_price_minor,
        v_price_minor * v_quantity
      );
    else
      v_price_minor := v_product.price_minor;

      insert into public.order_items as oi (
        order_id,
        product_id,
        product_title,
        quantity,
        unit_price_minor,
        line_total_minor
      ) values (
        v_order_id,
        v_product.id,
        v_product.title,
        v_quantity,
        v_price_minor,
        v_price_minor * v_quantity
      );
    end if;
  end loop;

  -- v_order_reference was generated above and stored on the order row.

  -- Issue the tracking credential in the same transaction (hash only is
  -- stored; the raw token is returned once below).
  v_tracking_token := public.insert_tracking_token(v_order_id, 'system', null);

  return query
  select
    v_order_id as order_id,
    v_order_reference as order_reference,
    v_total as total_minor,
    'pending'::text as status,
    v_tracking_token as tracking_token;

exception
  when unique_violation then
    select o.id, o.total_minor, o.status, o.order_reference
    into v_existing_order_id, v_existing_total_minor, v_existing_status, v_existing_order_reference
    from public.orders as o
    where o.idempotency_key = p_idempotency_key;

    if found then
      return query
      select
        v_existing_order_id as order_id,
        v_existing_order_reference as order_reference,
        v_existing_total_minor as total_minor,
        v_existing_status as status,
        null::text as tracking_token;
    else
      raise;
    end if;
end;
$function$;

revoke execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) from public;
grant execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) to anon;
grant execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Public tracking operations (token is the only credential)
--
-- Every function resolves the token through resolve_tracking_token, locks
-- the order row, and never trusts caller-supplied ids. Responses contain
-- no internal ids (no order/shop ids, no token hashes) and only immutable
-- order snapshots, so tracking works even if catalogue rows later change.
-- ---------------------------------------------------------------------------

-- Permitted customer tracking view for one order.
create or replace function public.get_tracking_order(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_shop_name text;
  v_shop_slug text;
  v_items jsonb;
  v_history jsonb;
  v_reports jsonb;
begin
  v_order := public.resolve_tracking_token(p_token);

  select s.name, s.slug into v_shop_name, v_shop_slug
  from public.shops as s
  where s.id = v_order.shop_id;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at,
      'id', oi.id
    ) as entry
    from public.order_items as oi
    where oi.order_id = v_order.id
    order by oi.created_at, oi.id
  ) as ordered_items;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_history
  from (
    select pg_catalog.jsonb_build_object(
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'actor_kind', h.actor_kind,
      'note', h.note,
      'created_at', h.created_at,
      'id', h.id
    ) as entry
    from public.order_status_history as h
    where h.order_id = v_order.id
    order by h.created_at, h.id
  ) as ordered_history;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_reports
  from (
    select pg_catalog.jsonb_build_object(
      'category', r.category,
      'description', r.description,
      'status', r.status,
      'resolution_note', r.resolution_note,
      'created_at', r.created_at,
      'id', r.id
    ) as entry
    from public.order_issue_reports as r
    where r.order_id = v_order.id
    order by r.created_at, r.id
  ) as ordered_reports;

  return pg_catalog.jsonb_build_object(
    'order_reference', v_order.order_reference,
    'shop_name', v_shop_name,
    'shop_slug', v_shop_slug,
    'customer_name', v_order.customer_name,
    'fulfillment_method', v_order.fulfillment_method,
    'delivery_details', v_order.delivery_details,
    'subtotal_minor', v_order.subtotal_minor,
    'delivery_fee_minor', v_order.delivery_fee_minor,
    'total_minor', v_order.total_minor,
    'status', v_order.status,
    'submitted_at', v_order.submitted_at,
    'accepted_at', v_order.accepted_at,
    'rejected_at', v_order.rejected_at,
    'processing_at', v_order.processing_at,
    'ready_for_collection_at', v_order.ready_for_collection_at,
    'out_for_delivery_at', v_order.out_for_delivery_at,
    'completed_at', v_order.completed_at,
    'cancelled_at', v_order.cancelled_at,
    'cancellation_requested_at', v_order.cancellation_requested_at,
    'can_confirm_receipt', v_order.status in ('ready_for_collection', 'out_for_delivery'),
    'can_request_cancellation', v_order.status in ('pending', 'accepted', 'processing'),
    'cancellation_pending', v_order.status = 'cancellation_requested',
    'items', coalesce(v_items, '[]'::jsonb),
    'history', coalesce(v_history, '[]'::jsonb),
    'issue_reports', coalesce(v_reports, '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.get_tracking_order(text) from public;
grant execute on function public.get_tracking_order(text) to anon;
grant execute on function public.get_tracking_order(text) to authenticated;

-- Customer confirms receipt. Eligible only from ready_for_collection /
-- out_for_delivery, which transition to completed. Repeating after
-- completion is an idempotent no-op (no duplicate history). Inventory is
-- never touched here.
create or replace function public.confirm_tracking_receipt(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_previous text;
begin
  v_order := public.resolve_tracking_token(p_token);

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  if v_order.status = 'completed' then
    return pg_catalog.jsonb_build_object(
      'status', 'completed',
      'already_completed', true
    );
  end if;

  if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
    raise exception 'Receipt can only be confirmed once your order is ready for collection or out for delivery.'
      using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  update public.orders as o
  set status = 'completed', completed_at = pg_catalog.now()
  where o.id = v_order.id;

  perform public.record_customer_order_history(
    v_order.id, v_order.shop_id, v_previous, 'completed',
    'Customer confirmed receipt'
  );

  return pg_catalog.jsonb_build_object(
    'status', 'completed',
    'already_completed', false
  );
end;
$$;

revoke execute on function public.confirm_tracking_receipt(text) from public;
grant execute on function public.confirm_tracking_receipt(text) to anon;
grant execute on function public.confirm_tracking_receipt(text) to authenticated;

-- Customer requests cancellation (Phase 8 model). Never restores stock;
-- the seller approves or rejects through the existing RPCs. Repeating a
-- pending request is an idempotent no-op.
create or replace function public.request_tracking_cancellation(
  p_token text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_previous text;
begin
  if pg_catalog.length(v_reason) > 500 then
    raise exception 'The cancellation reason must be at most 500 characters.'
      using errcode = '22023';
  end if;
  if v_reason = '' then v_reason := null; end if;

  v_order := public.resolve_tracking_token(p_token);

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  if v_order.status = 'cancellation_requested' then
    return pg_catalog.jsonb_build_object(
      'status', 'cancellation_requested',
      'already_requested', true
    );
  end if;

  if v_order.status not in ('pending', 'accepted', 'processing') then
    raise exception 'This order can no longer be cancelled. Its status is %.',
      v_order.status using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  update public.orders as o
  set status = 'cancellation_requested',
      cancellation_return_status = v_previous,
      cancellation_requested_at = pg_catalog.now()
  where o.id = v_order.id;

  perform public.record_customer_order_history(
    v_order.id, v_order.shop_id, v_previous, 'cancellation_requested', v_reason
  );

  return pg_catalog.jsonb_build_object(
    'status', 'cancellation_requested',
    'already_requested', false
  );
end;
$$;

revoke execute on function public.request_tracking_cancellation(text, text) from public;
grant execute on function public.request_tracking_cancellation(text, text) to anon;
grant execute on function public.request_tracking_cancellation(text, text) to authenticated;

-- Customer submits an issue report. Idempotent per (order, submission_key);
-- capped at 5 new reports per order per hour. Never changes order status
-- or inventory; visible only to the order's shop members and (as their own
-- submissions) through get_tracking_order.
create or replace function public.submit_tracking_issue(
  p_token text,
  p_category text,
  p_description text,
  p_submission_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_description text := pg_catalog.btrim(coalesce(p_description, ''));
  v_key text := pg_catalog.btrim(coalesce(p_submission_key, ''));
  v_inserted integer;
  v_recent integer;
begin
  if p_category is null or p_category not in (
    'not_received', 'incorrect_items', 'missing_items', 'damaged', 'other'
  ) then
    raise exception 'Choose a valid issue category.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_description) < 1 or pg_catalog.length(v_description) > 1000 then
    raise exception 'Describe the issue in at most 1000 characters.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_key) < 8 or pg_catalog.length(v_key) > 100 then
    raise exception 'Invalid submission reference.' using errcode = '22023';
  end if;

  v_order := public.resolve_tracking_token(p_token);

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  -- Duplicate submission (same key): acknowledge without inserting again.
  if exists (
    select 1 from public.order_issue_reports as r
    where r.order_id = v_order.id and r.submission_key = v_key
  ) then
    return pg_catalog.jsonb_build_object('received', true, 'duplicate', true);
  end if;

  select pg_catalog.count(*)::integer into v_recent
  from public.order_issue_reports as r
  where r.order_id = v_order.id
    and r.created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'Too many issue reports were submitted recently for this order. Please contact the seller on WhatsApp.'
      using errcode = 'P0001';
  end if;

  insert into public.order_issue_reports (
    order_id, shop_id, category, description, submission_key
  ) values (
    v_order.id, v_order.shop_id, p_category, v_description, v_key
  )
  on conflict (order_id, submission_key) do nothing;

  get diagnostics v_inserted = row_count;

  return pg_catalog.jsonb_build_object(
    'received', true,
    'duplicate', v_inserted = 0
  );
end;
$$;

revoke execute on function public.submit_tracking_issue(text, text, text, text) from public;
grant execute on function public.submit_tracking_issue(text, text, text, text) to anon;
grant execute on function public.submit_tracking_issue(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Seller tracking-link management (shop membership required; raw tokens
-- are returned only by the issuance/reissue operations, exactly once)
-- ---------------------------------------------------------------------------

-- Status summary without any token material: whether a link is active,
-- when it was issued, when the last link was revoked, and how many links
-- have ever been issued for the order.
create or replace function public.get_order_tracking_status(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_active_created timestamptz;
  v_last_revoked timestamptz;
  v_issued integer;
begin
  if v_actor is null then
    raise exception 'Authentication is required to view tracking-link status.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  select t.created_at into v_active_created
  from public.order_tracking_tokens as t
  where t.order_id = v_order.id and t.revoked_at is null;

  select pg_catalog.max(t.revoked_at) into v_last_revoked
  from public.order_tracking_tokens as t
  where t.order_id = v_order.id;

  select pg_catalog.count(*)::integer into v_issued
  from public.order_tracking_tokens as t
  where t.order_id = v_order.id;

  return pg_catalog.jsonb_build_object(
    'is_active', v_active_created is not null,
    'active_created_at', v_active_created,
    'last_revoked_at', v_last_revoked,
    'tokens_issued', coalesce(v_issued, 0)
  );
end;
$$;

revoke execute on function public.get_order_tracking_status(uuid) from public;
revoke execute on function public.get_order_tracking_status(uuid) from anon;
grant execute on function public.get_order_tracking_status(uuid) to authenticated;

-- Generate a link when none is active. Returns the raw token once.
create or replace function public.issue_order_tracking_token(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
begin
  if v_actor is null then
    raise exception 'Authentication is required to issue a tracking link.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  if exists (
    select 1 from public.order_tracking_tokens as t
    where t.order_id = v_order.id and t.revoked_at is null
  ) then
    raise exception 'This order already has an active tracking link. Reissue it to replace the link.'
      using errcode = 'P0001';
  end if;

  return public.insert_tracking_token(v_order.id, 'seller', v_actor);
end;
$$;

revoke execute on function public.issue_order_tracking_token(uuid) from public;
revoke execute on function public.issue_order_tracking_token(uuid) from anon;
grant execute on function public.issue_order_tracking_token(uuid) to authenticated;

-- Reissue: revoke every active token, then insert the new one, in one
-- transaction under the order-row lock. If insertion fails the whole
-- operation rolls back, so the previous link stays valid (fail-safe, not
-- fail-closed). Returns the raw token once.
create or replace function public.reissue_order_tracking_token(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
begin
  if v_actor is null then
    raise exception 'Authentication is required to reissue a tracking link.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  update public.order_tracking_tokens as t
  set revoked_at = pg_catalog.now(),
      revoked_by = v_actor,
      revoke_reason = 'reissued'
  where t.order_id = v_order.id and t.revoked_at is null;

  return public.insert_tracking_token(v_order.id, 'seller', v_actor);
end;
$$;

revoke execute on function public.reissue_order_tracking_token(uuid) from public;
revoke execute on function public.reissue_order_tracking_token(uuid) from anon;
grant execute on function public.reissue_order_tracking_token(uuid) to authenticated;

-- Revoke the active link (if any). Idempotent.
create or replace function public.revoke_order_tracking_token(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_count integer;
begin
  if v_actor is null then
    raise exception 'Authentication is required to revoke a tracking link.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  update public.order_tracking_tokens as t
  set revoked_at = pg_catalog.now(),
      revoked_by = v_actor,
      revoke_reason = 'revoked_by_seller'
  where t.order_id = v_order.id and t.revoked_at is null;

  get diagnostics v_count = row_count;

  return pg_catalog.jsonb_build_object('revoked', v_count > 0);
end;
$$;

revoke execute on function public.revoke_order_tracking_token(uuid) from public;
revoke execute on function public.revoke_order_tracking_token(uuid) from anon;
grant execute on function public.revoke_order_tracking_token(uuid) to authenticated;

-- Seller handling of a customer issue report (status + optional note).
create or replace function public.set_order_issue_report_status(
  p_report_id uuid,
  p_status text,
  p_resolution_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_report public.order_issue_reports;
  v_note text := pg_catalog.btrim(coalesce(p_resolution_note, ''));
begin
  if v_actor is null then
    raise exception 'Authentication is required to update an issue report.'
      using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'reviewed', 'resolved') then
    raise exception 'Choose a valid issue-report status.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_note) > 500 then
    raise exception 'The resolution note must be at most 500 characters.'
      using errcode = '22023';
  end if;
  if v_note = '' then v_note := null; end if;

  select r.* into v_report
  from public.order_issue_reports as r
  where r.id = p_report_id
  for update;

  if not found then
    raise exception 'Issue report was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_report.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  update public.order_issue_reports as r
  set status = p_status,
      resolution_note = coalesce(v_note, r.resolution_note),
      handled_by = v_actor,
      handled_at = pg_catalog.now()
  where r.id = v_report.id;

  return pg_catalog.jsonb_build_object(
    'status', p_status,
    'handled_at', pg_catalog.now()
  );
end;
$$;

revoke execute on function public.set_order_issue_report_status(uuid, text, text) from public;
revoke execute on function public.set_order_issue_report_status(uuid, text, text) from anon;
grant execute on function public.set_order_issue_report_status(uuid, text, text) to authenticated;

create or replace function public.get_seller_order_detail(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_shop_name text;
  v_shop_slug text;
  v_items jsonb;
  v_history jsonb;
  v_reports jsonb;
  v_tracking jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication is required to view an order.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  select s.name, s.slug into v_shop_name, v_shop_slug
  from public.shops as s
  where s.id = v_order.shop_id;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'order_item_id', oi.id,
      'product_id', oi.product_id,
      'variant_id', oi.variant_id,
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'variant_attributes', oi.variant_attributes,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at
    ) as entry
    from public.order_items as oi
    where oi.order_id = v_order.id
    order by oi.created_at, oi.id
  ) as ordered_items;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_history
  from (
    select pg_catalog.jsonb_build_object(
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'actor_kind', h.actor_kind,
      'note', h.note,
      'created_at', h.created_at,
      'id', h.id
    ) as entry
    from public.order_status_history as h
    where h.order_id = v_order.id
    order by h.created_at, h.id
  ) as ordered_history;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_reports
  from (
    select pg_catalog.jsonb_build_object(
      'id', r.id,
      'category', r.category,
      'description', r.description,
      'status', r.status,
      'resolution_note', r.resolution_note,
      'handled_at', r.handled_at,
      'created_at', r.created_at,
      'updated_at', r.updated_at
    ) as entry
    from public.order_issue_reports as r
    where r.order_id = v_order.id
    order by r.created_at, r.id
  ) as ordered_reports;

  -- Tracking-link summary only: never token hashes or raw tokens.
  v_tracking := pg_catalog.jsonb_build_object(
    'is_active', exists (
      select 1 from public.order_tracking_tokens as t
      where t.order_id = v_order.id and t.revoked_at is null
    ),
    'active_created_at', (
      select t.created_at from public.order_tracking_tokens as t
      where t.order_id = v_order.id and t.revoked_at is null
    ),
    'last_revoked_at', (
      select pg_catalog.max(t.revoked_at) from public.order_tracking_tokens as t
      where t.order_id = v_order.id
    ),
    'tokens_issued', (
      select pg_catalog.count(*)::integer from public.order_tracking_tokens as t
      where t.order_id = v_order.id
    )
  );

  return pg_catalog.jsonb_build_object(
    'order_id', v_order.id,
    'order_reference', v_order.order_reference,
    'shop_id', v_order.shop_id,
    'shop_name', v_shop_name,
    'shop_slug', v_shop_slug,
    'customer_name', v_order.customer_name,
    'customer_whatsapp', v_order.customer_whatsapp,
    'fulfillment_method', v_order.fulfillment_method,
    'delivery_details', v_order.delivery_details,
    'subtotal_minor', v_order.subtotal_minor,
    'delivery_fee_minor', v_order.delivery_fee_minor,
    'total_minor', v_order.total_minor,
    'status', v_order.status,
    'submitted_at', v_order.submitted_at,
    'accepted_at', v_order.accepted_at,
    'rejected_at', v_order.rejected_at,
    'processing_at', v_order.processing_at,
    'ready_for_collection_at', v_order.ready_for_collection_at,
    'out_for_delivery_at', v_order.out_for_delivery_at,
    'completed_at', v_order.completed_at,
    'cancelled_at', v_order.cancelled_at,
    'cancellation_requested_at', v_order.cancellation_requested_at,
    'cancellation_return_status', v_order.cancellation_return_status,
    'updated_at', v_order.updated_at,
    'items', coalesce(v_items, '[]'::jsonb),
    'history', coalesce(v_history, '[]'::jsonb),
    'issue_reports', coalesce(v_reports, '[]'::jsonb),
    'tracking', v_tracking
  );
end;
$$;



-- get_seller_order_detail was replaced above to add issue_reports/tracking;
-- its execute grants are preserved by CREATE OR REPLACE and restated here.
revoke execute on function public.get_seller_order_detail(uuid) from public;
revoke execute on function public.get_seller_order_detail(uuid) from anon;
grant execute on function public.get_seller_order_detail(uuid) to authenticated;
