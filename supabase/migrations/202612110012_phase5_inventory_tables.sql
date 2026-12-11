-- Phase 5 Task 1/2: Inventory items and append-only inventory events.
--
-- A product is tracked at exactly one level: product-level (one item with
-- variant_id IS NULL) or variant-level (one item per variant, no product
-- level item). Exclusivity is serialized by locking the parent product row
-- (see guard_inventory_level_exclusivity and set_inventory_tracking), so
-- concurrent transactions cannot establish both levels.
--
-- Untracked is an explicit persistent state (is_tracked = false,
-- quantity_on_hand IS NULL); it is never represented as zero. Quantity
-- changes are only possible through the SECURITY DEFINER RPCs in the next
-- migration: ordinary clients receive SELECT-only grants on both tables,
-- and inventory_events additionally carries an unconditional append-only
-- trigger.

alter table public.product_variants
  add constraint product_variants_product_id_id_key unique (product_id, id);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  product_id uuid not null,
  variant_id uuid,
  is_tracked boolean not null default false,
  quantity_on_hand integer,
  show_stock_to_customers boolean not null default false,
  low_stock_threshold integer check (low_stock_threshold is null or low_stock_threshold >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_items_shop_product_fk
    foreign key (shop_id, product_id)
    references public.products (shop_id, id) on delete restrict,
  constraint inventory_items_product_variant_fk
    foreign key (product_id, variant_id)
    references public.product_variants (product_id, id) on delete restrict,
  constraint inventory_items_tracking_quantity_shape
    check (
      (is_tracked and quantity_on_hand is not null)
      or (not is_tracked and quantity_on_hand is null)
    ),
  constraint inventory_items_quantity_nonnegative
    check (quantity_on_hand is null or quantity_on_hand >= 0),
  constraint inventory_items_quantity_bounded
    check (quantity_on_hand is null or quantity_on_hand <= 1000000000)
);

create unique index inventory_items_product_level_key
  on public.inventory_items (product_id)
  where variant_id is null;
create unique index inventory_items_variant_level_key
  on public.inventory_items (variant_id)
  where variant_id is not null;
create index inventory_items_shop_product_idx
  on public.inventory_items (shop_id, product_id);
create index inventory_items_product_idx
  on public.inventory_items (product_id);

create trigger inventory_items_set_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- Level exclusivity guard. Runs before INSERT/UPDATE of the subject columns
-- and first locks the parent product row: concurrent creations for the same
-- product serialize on that lock, so the existence check below cannot race.
-- The seller RPCs take the same product-row lock before writing, making the
-- trigger and RPC paths mutually consistent.
create or replace function public.guard_inventory_level_exclusivity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1
  from public.products as product
  where product.id = new.product_id
  for update;

  if not found then
    raise exception 'The inventory product was not found.'
      using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.inventory_items as item
    where item.product_id = new.product_id
      and item.id is distinct from new.id
      and (
        (new.variant_id is null and item.variant_id is not null)
        or (new.variant_id is not null and item.variant_id is null)
      )
  ) then
    raise exception 'This product already uses the other inventory tracking level; stock cannot be tracked at both product and variant level.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_inventory_level_exclusivity() from public;
revoke execute on function public.guard_inventory_level_exclusivity() from anon;
revoke execute on function public.guard_inventory_level_exclusivity() from authenticated;

create trigger inventory_items_guard_level_exclusivity
  before insert or update of product_id, variant_id on public.inventory_items
  for each row execute function public.guard_inventory_level_exclusivity();

alter table public.inventory_items enable row level security;

create policy inventory_items_select_member on public.inventory_items
  for select
  to authenticated
  using (public.is_shop_member(shop_id));

-- Deliberately no INSERT/UPDATE/DELETE policies or grants: all writes go
-- through the Phase 5 SECURITY DEFINER RPCs so every change is paired with
-- an inventory event in the same transaction.

revoke all on table public.inventory_items from public;
revoke all on table public.inventory_items from anon;
revoke all on table public.inventory_items from authenticated;
grant select on table public.inventory_items to authenticated;

create table public.inventory_events (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references public.inventory_items (id) on delete restrict,
  shop_id uuid not null references public.shops (id) on delete restrict,
  product_id uuid not null references public.products (id) on delete restrict,
  variant_id uuid references public.product_variants (id) on delete restrict,
  event_kind text not null
    check (event_kind in (
      'initial_stock',
      'manual_increase',
      'manual_decrease',
      'tracking_enabled',
      'tracking_disabled',
      'order_deduction',
      'stock_restoration'
    )),
  quantity_before integer,
  quantity_delta integer,
  quantity_after integer,
  reason text,
  actor_kind text not null check (actor_kind in ('seller', 'system')),
  actor_profile_id uuid references public.profiles (id) on delete restrict,
  operation_ref text,
  created_at timestamptz not null default now(),
  constraint inventory_events_before_nonnegative
    check (quantity_before is null or quantity_before >= 0),
  constraint inventory_events_after_nonnegative
    check (quantity_after is null or quantity_after >= 0),
  constraint inventory_events_actor_shape
    check (
      (actor_kind = 'seller' and actor_profile_id is not null)
      or (actor_kind = 'system' and actor_profile_id is null)
    ),
  constraint inventory_events_kind_shape
    check (
      case event_kind
        when 'initial_stock' then
          quantity_before = 0
          and quantity_delta is not null
          and quantity_after is not null
          and quantity_delta = quantity_after
        when 'tracking_enabled' then
          quantity_before is null
          and quantity_delta is null
          and quantity_after is not null
        when 'tracking_disabled' then
          quantity_delta is null
          and quantity_after is null
        when 'manual_increase' then
          quantity_before is not null
          and quantity_delta is not null
          and quantity_delta > 0
          and quantity_after = quantity_before + quantity_delta
          and reason is not null
          and length(pg_catalog.btrim(reason)) between 1 and 500
        when 'manual_decrease' then
          quantity_before is not null
          and quantity_delta is not null
          and quantity_delta < 0
          and quantity_after = quantity_before + quantity_delta
          and reason is not null
          and length(pg_catalog.btrim(reason)) between 1 and 500
        when 'order_deduction' then
          quantity_before is not null
          and quantity_delta is not null
          and quantity_delta < 0
          and quantity_after = quantity_before + quantity_delta
        when 'stock_restoration' then
          quantity_before is not null
          and quantity_delta is not null
          and quantity_delta > 0
          and quantity_after = quantity_before + quantity_delta
        else false
      end
    )
);

create index inventory_events_item_created_idx
  on public.inventory_events (inventory_item_id, created_at desc);
create index inventory_events_shop_created_idx
  on public.inventory_events (shop_id, created_at desc);
create index inventory_events_product_created_idx
  on public.inventory_events (product_id, created_at desc);

-- One event per logical future order operation: Phase 8 order acceptance
-- supplies an operation_ref per line item operation, making duplicate
-- deductions/restorations impossible to record twice.
create unique index inventory_events_operation_ref_key
  on public.inventory_events (event_kind, operation_ref)
  where operation_ref is not null;

create or replace function public.guard_inventory_event_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Inventory events are append-only and cannot be %.', TG_OP
    using errcode = '42501';
end;
$$;

revoke execute on function public.guard_inventory_event_append_only() from public;
revoke execute on function public.guard_inventory_event_append_only() from anon;
revoke execute on function public.guard_inventory_event_append_only() from authenticated;

create trigger inventory_events_append_only
  before update or delete on public.inventory_events
  for each row execute function public.guard_inventory_event_append_only();

-- Snapshot consistency guard. The separate foreign keys on inventory_events
-- prove each identifier exists, but not that shop_id/product_id/variant_id
-- describe the referenced inventory item. A composite foreign key cannot
-- enforce this for product-level rows because MATCH SIMPLE skips the check
-- whenever variant_id is NULL, so a trigger compares the full snapshot
-- (using IS NOT DISTINCT FROM for the nullable variant) against the item.
create or replace function public.guard_inventory_event_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_item public.inventory_items;
begin
  select item.* into v_item
  from public.inventory_items as item
  where item.id = new.inventory_item_id;

  if not found then
    raise exception 'The inventory event item was not found.'
      using errcode = 'P0002';
  end if;

  if new.shop_id is distinct from v_item.shop_id
     or new.product_id is distinct from v_item.product_id
     or new.variant_id is distinct from v_item.variant_id then
    raise exception 'Inventory event snapshot does not match its inventory item.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_inventory_event_snapshot() from public;
revoke execute on function public.guard_inventory_event_snapshot() from anon;
revoke execute on function public.guard_inventory_event_snapshot() from authenticated;

create trigger inventory_events_guard_snapshot
  before insert on public.inventory_events
  for each row execute function public.guard_inventory_event_snapshot();

alter table public.inventory_events enable row level security;

create policy inventory_events_select_member on public.inventory_events
  for select
  to authenticated
  using (public.is_shop_member(shop_id));

-- Deliberately no INSERT/UPDATE/DELETE policies or grants: events are
-- written only inside the Phase 5 SECURITY DEFINER RPCs, atomically with
-- the quantity change they describe.

revoke all on table public.inventory_events from public;
revoke all on table public.inventory_events from anon;
revoke all on table public.inventory_events from authenticated;
grant select on table public.inventory_events to authenticated;
