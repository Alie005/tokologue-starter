-- Phase 5 corrective migration: replace the four inventory RPCs from
-- 202612110013 with identical bodies except plain coalesce() calls.
-- pg_catalog.coalesce does not exist in PostgreSQL (coalesce is a SQL
-- construct, not a pg_catalog function); the staging behavior suite
-- surfaced this at runtime. Grants are re-applied idempotently.

-- Phase 5 Task 5: Transactional inventory functions.
--
-- Every function is SECURITY DEFINER with an empty search_path because it
-- writes tables that ordinary clients cannot write directly. Seller-facing
-- functions re-check shop membership against auth.uid() and record the
-- authenticated profile as the actor; client-supplied actor ids are never
-- accepted. Internal deduction/restoration primitives record a 'system'
-- actor and are NOT executable by ordinary clients: a future Phase 8
-- order-acceptance SECURITY DEFINER function (running as the owner) will
-- call them inside the order-acceptance transaction.
--
-- Concurrency: quantity changes lock the inventory item row FOR UPDATE and
-- compute the result inside the transaction, so concurrent adjustments
-- serialize and the quantity_after >= 0 checks can never be bypassed. The
-- quantity update and its event insert commit or roll back together.
-- Tracking-level changes additionally lock the parent product row first
-- (see set_inventory_tracking and guard_inventory_level_exclusivity).

create or replace function public.adjust_inventory(
  p_item_id uuid,
  p_delta integer,
  p_reason text
)
returns public.inventory_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_item public.inventory_items;
  v_before integer;
  v_after integer;
  v_after_big bigint;
begin
  if v_actor is null then
    raise exception 'Authentication is required to adjust stock.'
      using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 then
    raise exception 'Adjustment quantity must be a non-zero whole number.'
      using errcode = 'P0001';
  end if;
  if length(v_reason) = 0 or length(v_reason) > 500 then
    raise exception 'An adjustment reason is required (at most 500 characters).'
      using errcode = 'P0001';
  end if;

  select item.* into v_item
  from public.inventory_items as item
  where item.id = p_item_id
  for update;

  if not found then
    raise exception 'Inventory item was not found.'
      using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_item.shop_id) then
    raise exception 'You do not have permission to adjust stock for this shop.'
      using errcode = '42501';
  end if;
  if not v_item.is_tracked then
    raise exception 'This item is not tracked. Enable stock tracking before adjusting it.'
      using errcode = 'P0001';
  end if;

  v_before := v_item.quantity_on_hand;
  v_after_big := v_before::bigint + p_delta::bigint;
  if v_after_big < 0 then
    raise exception 'Adjustment of % would make stock negative (current: %).', p_delta, v_before
      using errcode = 'P0001';
  end if;
  if v_after_big > 1000000000 then
    raise exception 'Adjustment would exceed the maximum stock quantity of 1000000000 (current: %).', v_before
      using errcode = 'P0001';
  end if;
  v_after := v_after_big::integer;

  update public.inventory_items as item
  set quantity_on_hand = v_after
  where item.id = p_item_id
  returning item.* into v_item;

  insert into public.inventory_events (
    inventory_item_id, shop_id, product_id, variant_id, event_kind,
    quantity_before, quantity_delta, quantity_after, reason,
    actor_kind, actor_profile_id, operation_ref
  ) values (
    v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
    case when p_delta > 0 then 'manual_increase' else 'manual_decrease' end,
    v_before, p_delta, v_after, v_reason,
    'seller', v_actor, null
  );

  return v_item;
end;
$$;

create or replace function public.set_inventory_tracking(
  p_product_id uuid,
  p_variant_id uuid,
  p_is_tracked boolean,
  p_initial_quantity integer,
  p_show_to_customers boolean
)
returns public.inventory_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_shop_id uuid;
  v_item public.inventory_items;
  v_show boolean;
begin
  if v_actor is null then
    raise exception 'Authentication is required to change inventory tracking.'
      using errcode = '42501';
  end if;
  if p_is_tracked is null then
    raise exception 'A tracking state is required.'
      using errcode = 'P0001';
  end if;

  -- Serialize all tracking-level changes for this product on its row lock.
  select product.shop_id into v_shop_id
  from public.products as product
  where product.id = p_product_id
  for update;

  if not found then
    raise exception 'Product was not found.'
      using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_shop_id) then
    raise exception 'You do not have permission to manage inventory for this shop.'
      using errcode = '42501';
  end if;

  if p_variant_id is not null and not exists (
    select 1
    from public.product_variants as variant
    where variant.id = p_variant_id
      and variant.product_id = p_product_id
  ) then
    raise exception 'The variant does not belong to this product.'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.inventory_items as item
    where item.product_id = p_product_id
      and (
        (p_variant_id is null and item.variant_id is not null)
        or (p_variant_id is not null and item.variant_id is null)
      )
  ) then
    raise exception 'This product already uses the other inventory tracking level; stock cannot be tracked at both product and variant level.'
      using errcode = 'P0001';
  end if;

  select item.* into v_item
  from public.inventory_items as item
  where item.product_id = p_product_id
    and item.variant_id is not distinct from p_variant_id
  for update;

  v_show := coalesce(p_show_to_customers, v_item.show_stock_to_customers, false);

  if p_is_tracked then
    if p_initial_quantity is null or p_initial_quantity < 0 or p_initial_quantity > 1000000000 then
      if v_item.is_tracked then
        -- Already tracked: a repeat call (for example a visibility change)
        -- never resets quantity, so the initial quantity is not required.
        update public.inventory_items as item
        set show_stock_to_customers = v_show
        where item.id = v_item.id
        returning item.* into v_item;
        return v_item;
      end if;
      raise exception 'An initial stock quantity of 0 or more is required when enabling tracking.'
        using errcode = 'P0001';
    end if;

    if not found then
      insert into public.inventory_items (
        shop_id, product_id, variant_id, is_tracked,
        quantity_on_hand, show_stock_to_customers
      ) values (
        v_shop_id, p_product_id, p_variant_id, true,
        p_initial_quantity, v_show
      )
      returning * into v_item;

      insert into public.inventory_events (
        inventory_item_id, shop_id, product_id, variant_id, event_kind,
        quantity_before, quantity_delta, quantity_after, reason,
        actor_kind, actor_profile_id, operation_ref
      ) values (
        v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
        'initial_stock', 0, p_initial_quantity, p_initial_quantity, null,
        'seller', v_actor, null
      );
    elsif not v_item.is_tracked then
      update public.inventory_items as item
      set is_tracked = true,
          quantity_on_hand = p_initial_quantity,
          show_stock_to_customers = v_show
      where item.id = v_item.id
      returning item.* into v_item;

      insert into public.inventory_events (
        inventory_item_id, shop_id, product_id, variant_id, event_kind,
        quantity_before, quantity_delta, quantity_after, reason,
        actor_kind, actor_profile_id, operation_ref
      ) values (
        v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
        'tracking_enabled', null, null, p_initial_quantity, null,
        'seller', v_actor, null
      );
    else
      -- Idempotent repeat while tracked: update visibility only, never
      -- quantity, and record no misleading event.
      update public.inventory_items as item
      set show_stock_to_customers = v_show
      where item.id = v_item.id
      returning item.* into v_item;
    end if;
  else
    if not found then
      -- First-time explicit untracked creation: tracking was never enabled,
      -- so no tracking_disabled event is recorded.
      insert into public.inventory_items (
        shop_id, product_id, variant_id, is_tracked,
        quantity_on_hand, show_stock_to_customers
      ) values (
        v_shop_id, p_product_id, p_variant_id, false,
        null, v_show
      )
      returning * into v_item;
    elsif v_item.is_tracked then
      insert into public.inventory_events (
        inventory_item_id, shop_id, product_id, variant_id, event_kind,
        quantity_before, quantity_delta, quantity_after, reason,
        actor_kind, actor_profile_id, operation_ref
      ) values (
        v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
        'tracking_disabled', v_item.quantity_on_hand, null, null, null,
        'seller', v_actor, null
      );

      update public.inventory_items as item
      set is_tracked = false,
          quantity_on_hand = null,
          show_stock_to_customers = v_show
      where item.id = v_item.id
      returning item.* into v_item;
    else
      update public.inventory_items as item
      set show_stock_to_customers = v_show
      where item.id = v_item.id
      returning item.* into v_item;
    end if;
  end if;

  return v_item;
end;
$$;

-- Internal Phase 8 primitives. Execute is revoked from ordinary clients
-- below; only the database owner (for example a future DEFINER
-- order-acceptance function) can invoke them. p_operation_ref must uniquely
-- identify the logical order operation (for example the order line item)
-- so the same deduction/restoration can never be applied twice; the item
-- row lock plus the operation_ref unique index enforce this together.
create or replace function public.apply_inventory_deduction(
  p_item_id uuid,
  p_quantity integer,
  p_operation_ref text
)
returns public.inventory_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.inventory_items;
  v_before integer;
  v_after integer;
  v_after_big bigint;
  v_ref text := pg_catalog.btrim(coalesce(p_operation_ref, ''));
begin
  if length(v_ref) = 0 then
    raise exception 'An order operation reference is required for stock deduction.'
      using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Deduction quantity must be a positive whole number.'
      using errcode = 'P0001';
  end if;

  select item.* into v_item
  from public.inventory_items as item
  where item.id = p_item_id
  for update;

  if not found then
    raise exception 'Inventory item was not found.'
      using errcode = 'P0002';
  end if;

  if not v_item.is_tracked then
    return v_item;
  end if;

  if exists (
    select 1
    from public.inventory_events as event
    where event.event_kind = 'order_deduction'
      and event.operation_ref = v_ref
  ) then
    raise exception 'This order operation has already deducted stock.'
      using errcode = 'P0001';
  end if;

  v_before := v_item.quantity_on_hand;
  v_after_big := v_before::bigint - p_quantity::bigint;
  if v_after_big < 0 then
    raise exception 'Insufficient stock for deduction of % (current: %).', p_quantity, v_before
      using errcode = 'P0001';
  end if;
  v_after := v_after_big::integer;

  update public.inventory_items as item
  set quantity_on_hand = v_after
  where item.id = p_item_id
  returning item.* into v_item;

  insert into public.inventory_events (
    inventory_item_id, shop_id, product_id, variant_id, event_kind,
    quantity_before, quantity_delta, quantity_after, reason,
    actor_kind, actor_profile_id, operation_ref
  ) values (
    v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
    'order_deduction', v_before, -p_quantity,
    v_after, null, 'system', null, v_ref
  );

  return v_item;
end;
$$;

create or replace function public.apply_inventory_restoration(
  p_item_id uuid,
  p_quantity integer,
  p_operation_ref text
)
returns public.inventory_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.inventory_items;
  v_before integer;
  v_after integer;
  v_after_big bigint;
  v_ref text := pg_catalog.btrim(coalesce(p_operation_ref, ''));
begin
  if length(v_ref) = 0 then
    raise exception 'An order operation reference is required for stock restoration.'
      using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Restoration quantity must be a positive whole number.'
      using errcode = 'P0001';
  end if;

  select item.* into v_item
  from public.inventory_items as item
  where item.id = p_item_id
  for update;

  if not found then
    raise exception 'Inventory item was not found.'
      using errcode = 'P0002';
  end if;

  if not v_item.is_tracked then
    return v_item;
  end if;

  if exists (
    select 1
    from public.inventory_events as event
    where event.event_kind = 'stock_restoration'
      and event.operation_ref = v_ref
  ) then
    raise exception 'This order operation has already restored stock.'
      using errcode = 'P0001';
  end if;

  v_before := v_item.quantity_on_hand;
  v_after_big := v_before::bigint + p_quantity::bigint;
  if v_after_big > 1000000000 then
    raise exception 'Restoration would exceed the maximum stock quantity of 1000000000 (current: %).', v_before
      using errcode = 'P0001';
  end if;
  v_after := v_after_big::integer;

  update public.inventory_items as item
  set quantity_on_hand = v_after
  where item.id = p_item_id
  returning item.* into v_item;

  insert into public.inventory_events (
    inventory_item_id, shop_id, product_id, variant_id, event_kind,
    quantity_before, quantity_delta, quantity_after, reason,
    actor_kind, actor_profile_id, operation_ref
  ) values (
    v_item.id, v_item.shop_id, v_item.product_id, v_item.variant_id,
    'stock_restoration', v_before, p_quantity, v_after, null,
    'system', null, v_ref
  );

  return v_item;
end;
$$;

revoke execute on function public.adjust_inventory(uuid, integer, text) from public;
revoke execute on function public.adjust_inventory(uuid, integer, text) from anon;
grant execute on function public.adjust_inventory(uuid, integer, text) to authenticated;

revoke execute on function public.set_inventory_tracking(uuid, uuid, boolean, integer, boolean) from public;
revoke execute on function public.set_inventory_tracking(uuid, uuid, boolean, integer, boolean) from anon;
grant execute on function public.set_inventory_tracking(uuid, uuid, boolean, integer, boolean) to authenticated;

revoke execute on function public.apply_inventory_deduction(uuid, integer, text) from public;
revoke execute on function public.apply_inventory_deduction(uuid, integer, text) from anon;
revoke execute on function public.apply_inventory_deduction(uuid, integer, text) from authenticated;

revoke execute on function public.apply_inventory_restoration(uuid, integer, text) from public;
revoke execute on function public.apply_inventory_restoration(uuid, integer, text) from anon;
revoke execute on function public.apply_inventory_restoration(uuid, integer, text) from authenticated;
