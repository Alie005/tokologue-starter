-- Phase 6: Customer discovery and browsing.
--
-- Direct-link visibility: published, unlisted, and temporarily_closed shops
-- are reachable by their standalone URL (PRD: unlisted shops remain
-- accessible through direct links; temporarily closed shops remain visible
-- but must not be presented as accepting orders). Draft, suspended, and
-- deleted shops expose no ordinary public storefront content. The Phase 4
-- public catalogue RPCs and Phase 5 availability RPC are re-created below
-- with only their shop-status predicate widened to the direct-link set;
-- product predicates (published, not deleted) are unchanged.
--
-- Global discovery (list_discovery_shops, search_discovery_products) is
-- stricter: published shops only. Unlisted shops never leak into discovery.

create or replace function public.get_public_shop_by_slug(p_slug text)
returns table (
  name text,
  slug text,
  description text,
  social_links jsonb,
  status text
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
    shop.status
  from public.shops as shop
  where shop.slug = p_slug
    and shop.status in ('published', 'unlisted', 'temporarily_closed')
  limit 1;
$$;

revoke execute on function public.get_public_shop_by_slug(text) from public;
grant execute on function public.get_public_shop_by_slug(text) to anon;
grant execute on function public.get_public_shop_by_slug(text) to authenticated;


-- Phase 4 public catalogue RPCs re-created with the direct-link shop
-- status set (published, unlisted, temporarily_closed).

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
  shop_id uuid,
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
  v_search text := pg_catalog.lower(pg_catalog.btrim(pg_catalog.coalesce(p_search, '')));
  v_sort text := pg_catalog.coalesce(nullif(pg_catalog.btrim(p_sort), ''), 'newest');
  v_limit integer := pg_catalog.least(pg_catalog.greatest(pg_catalog.coalesce(p_limit, 50), 1), 100);
  v_offset integer := pg_catalog.greatest(pg_catalog.coalesce(p_offset, 0), 0);
begin
  if v_sort not in ('newest', 'oldest', 'name', 'price_asc', 'price_desc', 'published') then
    raise exception 'Unsupported catalogue sort "%".', v_sort
      using errcode = '22023';
  end if;

  return query
  with filtered as (
    select
      product.id,
      product.shop_id,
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
        or position(v_search in pg_catalog.lower(pg_catalog.coalesce(product.description, ''))) > 0
        or position(v_search in pg_catalog.lower(pg_catalog.coalesce(platform_category.name, ''))) > 0
        or position(v_search in pg_catalog.lower(pg_catalog.coalesce(shop_category.name, ''))) > 0
        or exists (
          select 1
          from public.product_variants as variant
          where variant.product_id = product.id
            and variant.is_active
            and (
              position(v_search in pg_catalog.lower(variant.name)) > 0
              or position(v_search in pg_catalog.lower(pg_catalog.coalesce(variant.sku, ''))) > 0
            )
        )
      )
  )
  select
    filtered.id,
    filtered.shop_id,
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

create or replace function public.get_public_product(
  p_shop_slug text,
  p_product_id uuid
)
returns table (
  product_id uuid,
  shop_id uuid,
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
    product.shop_id,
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

create or replace function public.list_public_product_images(
  p_shop_slug text,
  p_product_id uuid
)
returns table (
  id uuid,
  storage_path text,
  mime_type text,
  width integer,
  height integer,
  sort_order integer,
  is_primary boolean,
  alt_text text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    image.id,
    image.storage_path,
    image.mime_type,
    image.width,
    image.height,
    image.sort_order,
    image.is_primary,
    image.alt_text
  from public.product_images as image
  join public.products as product
    on product.id = image.product_id
   and product.status = 'published'
   and product.deleted_at is null
  join public.shops as shop
    on shop.id = product.shop_id
   and shop.slug = p_shop_slug
   and shop.status in ('published', 'unlisted', 'temporarily_closed')
  where image.product_id = p_product_id
    and image.status = 'ready'
  order by image.is_primary desc, image.sort_order asc, image.created_at asc;
$$;

revoke execute on function public.list_public_product_images(text, uuid) from public;
grant execute on function public.list_public_product_images(text, uuid) to anon;
grant execute on function public.list_public_product_images(text, uuid) to authenticated;

create or replace function public.list_public_product_variants(
  p_shop_slug text,
  p_product_id uuid
)
returns table (
  id uuid,
  name text,
  sku text,
  attributes jsonb,
  price_minor bigint,
  currency text,
  sort_order integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    variant.id,
    variant.name,
    variant.sku,
    variant.attributes,
    variant.price_minor,
    variant.currency,
    variant.sort_order
  from public.product_variants as variant
  join public.products as product
    on product.id = variant.product_id
   and product.status = 'published'
   and product.deleted_at is null
  join public.shops as shop
    on shop.id = product.shop_id
   and shop.slug = p_shop_slug
   and shop.status in ('published', 'unlisted', 'temporarily_closed')
  where variant.product_id = p_product_id
    and variant.is_active
  order by variant.sort_order asc, variant.created_at asc;
$$;

revoke execute on function public.list_public_product_variants(text, uuid) from public;
grant execute on function public.list_public_product_variants(text, uuid) to anon;
grant execute on function public.list_public_product_variants(text, uuid) to authenticated;
-- Phase 5 public availability re-created with the same direct-link
-- shop status set; quantity privacy rules unchanged.

create or replace function public.list_public_availability(
  p_shop_slug text
)
returns table (
  product_id uuid,
  variant_id uuid,
  is_available boolean,
  quantity_on_hand integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select
    product.id,
    item.variant_id,
    item.quantity_on_hand > 0,
    case when item.show_stock_to_customers then item.quantity_on_hand else null end
  from public.products as product
  join public.shops as shop
    on shop.id = product.shop_id
   and shop.slug = p_shop_slug
   and shop.status in ('published', 'unlisted', 'temporarily_closed')
  join public.inventory_items as item
    on item.product_id = product.id
   and item.is_tracked
  left join public.product_variants as variant
    on variant.id = item.variant_id
   and variant.is_active
  where product.status = 'published'
    and product.deleted_at is null
    and (item.variant_id is null or variant.id is not null);
end;
$$;

revoke execute on function public.list_public_availability(text) from public;
grant execute on function public.list_public_availability(text) to anon;
grant execute on function public.list_public_availability(text) to authenticated;


-- ---------------------------------------------------------------------------
-- Global discovery: published shops only.
-- ---------------------------------------------------------------------------
create or replace function public.list_discovery_shops(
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
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := pg_catalog.lower(pg_catalog.btrim(pg_catalog.coalesce(p_search, '')));
  v_limit integer := pg_catalog.least(pg_catalog.greatest(pg_catalog.coalesce(p_limit, 24), 1), 100);
  v_offset integer := pg_catalog.greatest(pg_catalog.coalesce(p_offset, 0), 0);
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
      ) as product_count
    from public.shops as shop
    where shop.status = 'published'
      and (
        v_search = ''
        or position(v_search in pg_catalog.lower(shop.name)) > 0
        or position(v_search in pg_catalog.lower(pg_catalog.coalesce(shop.description, ''))) > 0
      )
  )
  select
    matched.slug,
    matched.name,
    matched.description,
    matched.status,
    matched.published_at,
    matched.product_count,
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

-- Global product discovery across published shops only. Out-of-stock
-- products remain visible; is_out_of_stock is computed from tracked
-- inventory only (product-level quantity zero, or every tracked variant at
-- zero). The exact quantity is returned only for product-level tracked
-- items whose seller opted in to customer quantity visibility.
create or replace function public.search_discovery_products(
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
  v_search text := pg_catalog.lower(pg_catalog.btrim(pg_catalog.coalesce(p_search, '')));
  v_sort text := pg_catalog.coalesce(nullif(pg_catalog.btrim(p_sort), ''), 'newest');
  v_limit integer := pg_catalog.least(pg_catalog.greatest(pg_catalog.coalesce(p_limit, 24), 1), 100);
  v_offset integer := pg_catalog.greatest(pg_catalog.coalesce(p_offset, 0), 0);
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
    left join public.platform_categories as platform_category
      on platform_category.id = product.platform_category_id
    where product.status = 'published'
      and product.deleted_at is null
      and (p_platform_category_id is null or product.platform_category_id = p_platform_category_id)
      and (
        v_search = ''
        or position(v_search in pg_catalog.lower(product.title)) > 0
        or position(v_search in pg_catalog.lower(pg_catalog.coalesce(product.description, ''))) > 0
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

-- Discovery query support: published-product recency and title search.
create index if not exists products_public_discovery_idx
  on public.products (published_at desc, created_at desc)
  where status = 'published' and deleted_at is null;
create index if not exists products_public_title_idx
  on public.products (lower(title))
  where status = 'published' and deleted_at is null;
