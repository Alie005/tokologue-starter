-- Phase 8/9 remediation (Workstreams D + G):
-- - Seller order lists: WhatsApp digit matching also tries the
--   leading-zero-stripped form, so partial local-format searches such as
--   '0712' or '0712 34' match numbers stored as +2547... (full formatted
--   numbers already matched via normalization; fragments in stored form
--   matched via digits substring).
-- - get_tracking_order: internal row ids (order_items.id,
--   order_status_history.id, order_issue_reports.id) are no longer
--   exposed in the public payload; ordering is unchanged.
-- - list_public_products / get_public_product: the internal shop_id
--   column is removed from these slug-based public APIs (product_id
--   remains: it is the public product-route identifier). Category ids
--   remain as public filter identifiers.

-- ---------------------------------------------------------------------------
-- D: local-partial WhatsApp matching in seller order lists
-- ---------------------------------------------------------------------------
create or replace function public.list_seller_orders(
  p_shop_id uuid,
  p_status text default null,
  p_fulfillment_method text default null,
  p_search text default null,
  p_submitted_from timestamptz default null,
  p_submitted_to timestamptz default null,
  p_limit integer default 20,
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
  item_count integer,
  submitted_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_search text := pg_catalog.btrim(coalesce(p_search, ''));
  v_digits text := pg_catalog.regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_digits_local text := nullif(pg_catalog.ltrim(v_digits, '0'), '');
  v_normalized text := public.normalize_whatsapp_number(coalesce(p_search, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_actor is null then
    raise exception 'Authentication is required to list orders.'
      using errcode = '42501';
  end if;
  if not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;
  if p_status is not null and p_status not in (
    'pending', 'accepted', 'rejected', 'processing',
    'ready_for_collection', 'out_for_delivery', 'completed',
    'cancelled', 'cancellation_requested'
  ) then
    raise exception 'Invalid order status filter.' using errcode = '22023';
  end if;
  if p_fulfillment_method is not null and p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Invalid fulfillment method filter.' using errcode = '22023';
  end if;

  return query
  select
    o.id as order_id,
    o.order_reference,
    o.shop_id,
    s.name as shop_name,
    o.customer_name,
    o.customer_whatsapp,
    o.fulfillment_method,
    o.status,
    o.subtotal_minor,
    o.delivery_fee_minor,
    o.total_minor,
    (
      select pg_catalog.count(*)::integer
      from public.order_items as oi
      where oi.order_id = o.id
    ) as item_count,
    o.submitted_at,
    pg_catalog.count(*) over () as total_count
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  where o.shop_id = p_shop_id
    and (p_status is null or o.status = p_status)
    and (p_fulfillment_method is null or o.fulfillment_method = p_fulfillment_method)
    and (p_submitted_from is null or o.submitted_at >= p_submitted_from)
    and (p_submitted_to is null or o.submitted_at < p_submitted_to)
    and (
      v_search = ''
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.order_reference)
         ) > 0
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.customer_name)
         ) > 0
      or (v_normalized is not null and o.customer_whatsapp = v_normalized)
      or (v_digits <> '' and position(
           v_digits in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or (v_digits_local is not null and v_digits_local <> v_digits and position(
           v_digits_local in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or exists (
        select 1
        from public.order_items as oi2
        where oi2.order_id = o.id
          and position(
                pg_catalog.lower(v_search) in pg_catalog.lower(oi2.product_title)
              ) > 0
      )
    )
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from public;
revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from anon;
grant execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

create or replace function public.list_seller_orders_all(
  p_shop_id uuid default null,
  p_status text default null,
  p_fulfillment_method text default null,
  p_search text default null,
  p_submitted_from timestamptz default null,
  p_submitted_to timestamptz default null,
  p_limit integer default 20,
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
  item_count integer,
  submitted_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_search text := pg_catalog.btrim(coalesce(p_search, ''));
  v_digits text := pg_catalog.regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_digits_local text := nullif(pg_catalog.ltrim(v_digits, '0'), '');
  v_normalized text := public.normalize_whatsapp_number(coalesce(p_search, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_actor is null then
    raise exception 'Authentication is required to list orders.'
      using errcode = '42501';
  end if;
  if p_shop_id is not null and not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;
  if p_status is not null and p_status not in (
    'pending', 'accepted', 'rejected', 'processing',
    'ready_for_collection', 'out_for_delivery', 'completed',
    'cancelled', 'cancellation_requested'
  ) then
    raise exception 'Invalid order status filter.' using errcode = '22023';
  end if;
  if p_fulfillment_method is not null and p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Invalid fulfillment method filter.' using errcode = '22023';
  end if;

  return query
  select
    o.id as order_id,
    o.order_reference,
    o.shop_id,
    s.name as shop_name,
    o.customer_name,
    o.customer_whatsapp,
    o.fulfillment_method,
    o.status,
    o.subtotal_minor,
    o.delivery_fee_minor,
    o.total_minor,
    (
      select pg_catalog.count(*)::integer
      from public.order_items as oi
      where oi.order_id = o.id
    ) as item_count,
    o.submitted_at,
    pg_catalog.count(*) over () as total_count
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  where public.is_shop_member(o.shop_id)
    and (p_shop_id is null or o.shop_id = p_shop_id)
    and (p_status is null or o.status = p_status)
    and (p_fulfillment_method is null or o.fulfillment_method = p_fulfillment_method)
    and (p_submitted_from is null or o.submitted_at >= p_submitted_from)
    and (p_submitted_to is null or o.submitted_at < p_submitted_to)
    and (
      v_search = ''
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.order_reference)
         ) > 0
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.customer_name)
         ) > 0
      or (v_normalized is not null and o.customer_whatsapp = v_normalized)
      or (v_digits <> '' and position(
           v_digits in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or (v_digits_local is not null and v_digits_local <> v_digits and position(
           v_digits_local in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or exists (
        select 1
        from public.order_items as oi2
        where oi2.order_id = o.id
          and position(
                pg_catalog.lower(v_search) in pg_catalog.lower(oi2.product_title)
              ) > 0
      )
    )
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from public;
revoke execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from anon;
grant execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- G: public tracking payload without internal row ids
-- ---------------------------------------------------------------------------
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

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at
    ) as entry,
    oi.created_at as c_sort,
    oi.id as id_sort
    from public.order_items as oi
    where oi.order_id = v_order.id
  ) as ordered_items;

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_history
  from (
    select pg_catalog.jsonb_build_object(
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'actor_kind', h.actor_kind,
      'note', h.note,
      'created_at', h.created_at
    ) as entry,
    h.created_at as c_sort,
    h.id as id_sort
    from public.order_status_history as h
    where h.order_id = v_order.id
  ) as ordered_history;

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_reports
  from (
    select pg_catalog.jsonb_build_object(
      'category', r.category,
      'description', r.description,
      'status', r.status,
      'resolution_note', r.resolution_note,
      'created_at', r.created_at
    ) as entry,
    r.created_at as c_sort,
    r.id as id_sort
    from public.order_issue_reports as r
    where r.order_id = v_order.id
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

-- ---------------------------------------------------------------------------
-- G: public product APIs without internal shop_id
-- ---------------------------------------------------------------------------
drop function if exists public.list_public_products(text, text, uuid, uuid, text, integer, integer);

create or replace function public.list_public_products(
  p_shop_slug text,
  p_search text default null,
  p_platform_category_id uuid default null,
  p_shop_category_id uuid default null,
  p_sort text default 'newest',
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  product_id uuid,
  title text,
  description text,
  price_minor bigint,
  currency text,
  status text,
  published_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  platform_category_id uuid,
  platform_category_name text,
  shop_category_id uuid,
  shop_category_name text,
  primary_image_path text,
  image_count bigint,
  variant_count bigint,
  min_variant_price_minor bigint,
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
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_sort not in ('newest', 'oldest', 'name', 'price_asc', 'price_desc', 'published') then
    raise exception 'Unsupported catalogue sort "%".', v_sort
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
      product.status,
      product.published_at,
      product.created_at,
      product.updated_at,
      product.platform_category_id,
      platform_category.name as platform_category_name,
      product.shop_category_id,
      shop_category.name as shop_category_name,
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
      pg_catalog.count(*) over () as total_count
    from public.products as product
    join public.shops as shop
      on shop.id = product.shop_id
     and shop.slug = p_shop_slug
     and shop.status in ('published', 'unlisted', 'temporarily_closed')
    left join public.platform_categories as platform_category
      on platform_category.id = product.platform_category_id
    left join public.shop_categories as shop_category
      on shop_category.id = product.shop_category_id
    where product.status = 'published'
      and product.deleted_at is null
      and (p_platform_category_id is null or product.platform_category_id = p_platform_category_id)
      and (p_shop_category_id is null or product.shop_category_id = p_shop_category_id)
      and (
        v_search = ''
        or position(v_search in pg_catalog.lower(product.title)) > 0
        or position(v_search in pg_catalog.lower(coalesce(product.description, ''))) > 0
        or position(v_search in pg_catalog.lower(coalesce(platform_category.name, ''))) > 0
        or position(v_search in pg_catalog.lower(coalesce(shop_category.name, ''))) > 0
        or exists (
          select 1
          from public.product_variants as variant
          where variant.product_id = product.id
            and variant.is_active
            and (
              position(v_search in pg_catalog.lower(variant.name)) > 0
              or position(v_search in pg_catalog.lower(coalesce(variant.sku, ''))) > 0
            )
        )
      )
  )
  select
    filtered.id,
    filtered.title,
    filtered.description,
    filtered.price_minor,
    filtered.currency,
    filtered.status,
    filtered.published_at,
    filtered.created_at,
    filtered.updated_at,
    filtered.platform_category_id,
    filtered.platform_category_name,
    filtered.shop_category_id,
    filtered.shop_category_name,
    filtered.primary_image_path,
    filtered.image_count,
    filtered.variant_count,
    filtered.min_variant_price_minor,
    filtered.total_count
  from filtered
  order by
    case when v_sort = 'name' then pg_catalog.lower(filtered.title) end asc,
    case when v_sort = 'price_asc' then filtered.price_minor end asc,
    case when v_sort = 'price_desc' then filtered.price_minor end desc,
    case when v_sort = 'oldest' then filtered.created_at end asc,
    case when v_sort = 'published' then filtered.published_at end desc nulls last,
    filtered.created_at desc,
    filtered.id asc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_public_products(text, text, uuid, uuid, text, integer, integer) from public;
grant execute on function public.list_public_products(text, text, uuid, uuid, text, integer, integer) to anon;
grant execute on function public.list_public_products(text, text, uuid, uuid, text, integer, integer) to authenticated;

drop function if exists public.get_public_product(text, uuid);

create or replace function public.get_public_product(
  p_shop_slug text,
  p_product_id uuid
)
returns table (
  product_id uuid,
  shop_slug text,
  title text,
  description text,
  price_minor bigint,
  currency text,
  published_at timestamptz,
  created_at timestamptz,
  platform_category_id uuid,
  platform_category_name text,
  shop_category_id uuid,
  shop_category_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    product.id,
    shop.slug,
    product.title,
    product.description,
    product.price_minor,
    product.currency,
    product.published_at,
    product.created_at,
    product.platform_category_id,
    platform_category.name,
    product.shop_category_id,
    shop_category.name
  from public.products as product
  join public.shops as shop
    on shop.id = product.shop_id
   and shop.slug = p_shop_slug
   and shop.status in ('published', 'unlisted', 'temporarily_closed')
  left join public.platform_categories as platform_category
    on platform_category.id = product.platform_category_id
  left join public.shop_categories as shop_category
    on shop_category.id = product.shop_category_id
  where product.id = p_product_id
    and product.status = 'published'
    and product.deleted_at is null
  limit 1;
$$;

revoke execute on function public.get_public_product(text, uuid) from public;
grant execute on function public.get_public_product(text, uuid) to anon;
grant execute on function public.get_public_product(text, uuid) to authenticated;
