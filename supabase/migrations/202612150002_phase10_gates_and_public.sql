-- Phase 10 (part 2): order/publication eligibility gates and public
-- storefront expiry signals, now driven by per-shop subscription coverage
-- (shop_is_covered) instead of the account-level trial alone.
--
-- The function bodies below are mechanically carried forward from
-- 202612140001 (create_order) and 202612110019 (public/discovery RPCs) with
-- exactly one change each: the trial-only expiry expression is replaced by
-- "not public.shop_is_covered(shop)". No other behaviour changes.

-- ---------------------------------------------------------------------------
-- Publication gate: a draft may be published only when the shop is covered
-- (trial shop within trial, paid active/grace) or when this publication is
-- the account's first (which starts the 28-day trial). Platform moderators
-- and service/admin connections bypass (moderation restore paths).
-- ---------------------------------------------------------------------------

create or replace function public.guard_shop_publication_coverage()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_trial_started_at timestamptz;
  v_trial_shop_id uuid;
begin
  if session_user = 'postgres'
     or current_user = 'postgres'
     or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if public.is_platform_moderator() then
    return new;
  end if;

  if TG_OP = 'UPDATE'
     and new.status = 'published'
     and old.status <> 'published' then
    if public.shop_is_covered(new.id) then
      return new;
    end if;

    select a.trial_started_at, a.trial_shop_id
      into v_trial_started_at, v_trial_shop_id
    from public.seller_accounts as a
    where a.id = new.seller_account_id;

    -- First-ever publication starts the trial (handled by the existing
    -- after-update trial trigger).
    if v_trial_started_at is null and v_trial_shop_id is null then
      return new;
    end if;

    raise exception 'This shop does not have an active subscription. Add a plan in Billing before publishing.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_shop_publication_coverage() from public;
revoke execute on function public.guard_shop_publication_coverage() from anon;
revoke execute on function public.guard_shop_publication_coverage() from authenticated;

create trigger shops_z_guard_publication_coverage
  before insert or update on public.shops
  for each row execute function public.guard_shop_publication_coverage();

-- ---------------------------------------------------------------------------
-- create_order: subscription-covered shops only (body carried forward).
-- ---------------------------------------------------------------------------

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
    (not public.shop_is_covered(s.id))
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
-- Public storefront / discovery expiry signals (bodies carried forward).
-- Expired shops remain viewable by direct link but is_expired is true, so
-- the storefront shows the unavailable message and hides order actions.
-- ---------------------------------------------------------------------------

drop function if exists public.get_public_shop_by_slug(text);
create function public.get_public_shop_by_slug(p_slug text)
returns table (
  name text,
  slug text,
  description text,
  social_links jsonb,
  status text,
  is_expired boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    shop.name,
    shop.slug,
    shop.description,
    shop.social_links,
    shop.status,
    (not public.shop_is_covered(shop.id)) as is_expired
  from public.shops as shop
  join public.seller_accounts as account
    on account.id = shop.seller_account_id
  where shop.slug = p_slug
    and shop.status in ('published', 'unlisted', 'temporarily_closed')
  limit 1;
$$;

revoke execute on function public.get_public_shop_by_slug(text) from public;
grant execute on function public.get_public_shop_by_slug(text) to anon;
grant execute on function public.get_public_shop_by_slug(text) to authenticated;

drop function if exists public.list_discovery_shops(text, integer, integer);
create function public.list_discovery_shops(
  p_search text default null,
  p_limit integer default 24,
  p_offset integer default 0
)
returns table (
  slug text,
  name text,
  description text,
  status text,
  published_at timestamptz,
  product_count bigint,
  is_expired boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  return query
  with matched as (
    select
      shop.slug,
      shop.name,
      shop.description,
      shop.status,
      shop.published_at,
      (
        select pg_catalog.count(*)
        from public.products as product
        where product.shop_id = shop.id
          and product.status = 'published'
          and product.deleted_at is null
      ) as product_count,
      (not public.shop_is_covered(shop.id)) as is_expired
    from public.shops as shop
    join public.seller_accounts as account
      on account.id = shop.seller_account_id
    where shop.status = 'published'
      and (
        v_search = ''
        or position(v_search in pg_catalog.lower(shop.name)) > 0
        or position(v_search in pg_catalog.lower(coalesce(shop.description, ''))) > 0
      )
  )
  select
    matched.slug,
    matched.name,
    matched.description,
    matched.status,
    matched.published_at,
    matched.product_count,
    matched.is_expired,
    pg_catalog.count(*) over () as total_count
  from matched
  order by matched.published_at desc nulls last, pg_catalog.lower(matched.name) asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_discovery_shops(text, integer, integer) from public;
grant execute on function public.list_discovery_shops(text, integer, integer) to anon;
grant execute on function public.list_discovery_shops(text, integer, integer) to authenticated;

drop function if exists public.search_discovery_products(text, uuid, text, integer, integer);
create function public.search_discovery_products(
  p_search text default null,
  p_platform_category_id uuid default null,
  p_sort text default 'newest',
  p_limit integer default 24,
  p_offset integer default 0
)
returns table (
  product_id uuid,
  title text,
  description text,
  price_minor bigint,
  currency text,
  published_at timestamptz,
  created_at timestamptz,
  platform_category_id uuid,
  platform_category_name text,
  primary_image_path text,
  image_count bigint,
  variant_count bigint,
  min_variant_price_minor bigint,
  shop_slug text,
  shop_name text,
  shop_is_expired boolean,
  is_out_of_stock boolean,
  quantity_on_hand integer,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));
  v_sort text := coalesce(nullif(pg_catalog.btrim(p_sort), ''), 'newest');
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_sort not in ('newest', 'oldest', 'name', 'price_asc', 'price_desc') then
    raise exception 'Unsupported discovery sort "%".', v_sort
      using errcode = '22023';
  end if;

  return query
  with filtered as (
    select
      product.id,
      product.title,
      product.description,
      product.price_minor,
      product.currency,
      product.published_at,
      product.created_at,
      product.platform_category_id,
      platform_category.name as platform_category_name,
      shop.slug as shop_slug,
      shop.name as shop_name,
      (not public.shop_is_covered(shop.id)) as shop_is_expired,
      (
        select image.storage_path
        from public.product_images as image
        where image.product_id = product.id and image.status = 'ready'
        order by image.is_primary desc, image.sort_order asc, image.created_at asc
        limit 1
      ) as primary_image_path,
      (
        select pg_catalog.count(*)
        from public.product_images as image
        where image.product_id = product.id and image.status = 'ready'
      ) as image_count,
      (
        select pg_catalog.count(*)
        from public.product_variants as variant
        where variant.product_id = product.id and variant.is_active
      ) as variant_count,
      (
        select pg_catalog.min(variant.price_minor)
        from public.product_variants as variant
        where variant.product_id = product.id and variant.is_active
      ) as min_variant_price_minor,
      exists (
        select 1
        from public.inventory_items as item
        where item.product_id = product.id
          and item.variant_id is null
          and item.is_tracked
          and item.quantity_on_hand = 0
      ) or (
        exists (
          select 1
          from public.inventory_items as item
          where item.product_id = product.id
            and item.variant_id is not null
            and item.is_tracked
        )
        and not exists (
          select 1
          from public.inventory_items as item
          where item.product_id = product.id
            and item.variant_id is not null
            and item.is_tracked
            and item.quantity_on_hand > 0
        )
      ) as is_out_of_stock,
      (
        select item.quantity_on_hand
        from public.inventory_items as item
        where item.product_id = product.id
          and item.variant_id is null
          and item.is_tracked
          and item.show_stock_to_customers
      ) as quantity_on_hand
    from public.products as product
    join public.shops as shop
      on shop.id = product.shop_id
     and shop.status = 'published'
    join public.seller_accounts as account
      on account.id = shop.seller_account_id
    left join public.platform_categories as platform_category
      on platform_category.id = product.platform_category_id
    where product.status = 'published'
      and product.deleted_at is null
      and (p_platform_category_id is null or product.platform_category_id = p_platform_category_id)
      and (
        v_search = ''
        or position(v_search in pg_catalog.lower(product.title)) > 0
        or position(v_search in pg_catalog.lower(coalesce(product.description, ''))) > 0
        or position(v_search in pg_catalog.lower(shop.name)) > 0
      )
  )
  select
    filtered.id,
    filtered.title,
    filtered.description,
    filtered.price_minor,
    filtered.currency,
    filtered.published_at,
    filtered.created_at,
    filtered.platform_category_id,
    filtered.platform_category_name,
    filtered.primary_image_path,
    filtered.image_count,
    filtered.variant_count,
    filtered.min_variant_price_minor,
    filtered.shop_slug,
    filtered.shop_name,
    filtered.shop_is_expired,
    filtered.is_out_of_stock,
    filtered.quantity_on_hand,
    pg_catalog.count(*) over () as total_count
  from filtered
  order by
    case when v_sort = 'name' then pg_catalog.lower(filtered.title) end asc,
    case when v_sort = 'price_asc' then filtered.price_minor end asc,
    case when v_sort = 'price_desc' then filtered.price_minor end desc,
    case when v_sort = 'oldest' then filtered.created_at end asc,
    filtered.created_at desc,
    filtered.id asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.search_discovery_products(text, uuid, text, integer, integer) from public;
grant execute on function public.search_discovery_products(text, uuid, text, integer, integer) to anon;
grant execute on function public.search_discovery_products(text, uuid, text, integer, integer) to authenticated;
