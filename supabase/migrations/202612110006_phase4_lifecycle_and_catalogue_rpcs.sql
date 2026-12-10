-- Phase 4 Tasks 8-11 + 16-17: Product lifecycle workflows and catalogue RPCs.
--
-- Publication prerequisites and allowed transitions are enforced by the
-- products_guard_lifecycle_fields trigger (Task 3 migration). This migration
-- adds the historical-safe soft-delete RPC and narrow SECURITY DEFINER
-- catalogue functions. Seller catalogue access re-checks shop membership;
-- public catalogue access returns rows only when BOTH the shop and the
-- product are published (draft/unlisted/temporarily_closed/suspended/deleted
-- shops and draft/hidden/archived/deleted products are excluded).

-- ---------------------------------------------------------------------------
-- Task 11: seller_delete_product -- historical-safe soft deletion.
-- Sets status='deleted' + deleted_at and retains the product row (and its
-- images/variants metadata) so future order snapshots keep valid references.
-- ---------------------------------------------------------------------------
create or replace function public.seller_delete_product(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  select product.shop_id, product.status
    into v_shop_id, v_status
  from public.products as product
  where product.id = p_product_id
  for update;

  if not found then
    raise exception 'Product not found or inaccessible.'
      using errcode = 'P0002';
  end if;

  if not public.is_shop_member(v_shop_id) then
    raise exception 'You are not a member of this product shop.'
      using errcode = '42501';
  end if;

  -- Repeated deletion is a safe no-op.
  if v_status = 'deleted' then
    return;
  end if;

  update public.products
  set status = 'deleted',
      deleted_at = pg_catalog.clock_timestamp()
  where id = p_product_id;
end;
$$;

revoke execute on function public.seller_delete_product(uuid) from public;
revoke execute on function public.seller_delete_product(uuid) from anon;
grant execute on function public.seller_delete_product(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Shared catalogue return shape.
-- ---------------------------------------------------------------------------
-- list_seller_products / list_public_products return:
--   product_id, shop_id, title, description, price_minor, currency, status,
--   published_at, created_at, updated_at, platform_category_id,
--   platform_category_name, shop_category_id, shop_category_name,
--   primary_image_path, image_count, variant_count,
--   min_variant_price_minor, total_count

create or replace function public.list_seller_products(
  p_shop_id uuid,
  p_search text default null,
  p_status text default null,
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
  if auth.uid() is null or not public.is_shop_member(p_shop_id) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  if v_sort not in ('newest', 'oldest', 'name', 'price_asc', 'price_desc', 'published') then
    raise exception 'Unsupported catalogue sort "%".', v_sort
      using errcode = '22023';
  end if;

  if p_status is not null and p_status not in ('all', 'draft', 'published', 'hidden', 'archived', 'deleted') then
    raise exception 'Unsupported product status filter "%".', p_status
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
        where image.product_id = product.id
      ) as image_count,
      (
        select pg_catalog.count(*)
        from public.product_variants as variant
        where variant.product_id = product.id
      ) as variant_count,
      (
        select pg_catalog.min(variant.price_minor)
        from public.product_variants as variant
        where variant.product_id = product.id and variant.is_active
      ) as min_variant_price_minor,
      pg_catalog.count(*) over () as total_count
    from public.products as product
    left join public.platform_categories as platform_category
      on platform_category.id = product.platform_category_id
    left join public.shop_categories as shop_category
      on shop_category.id = product.shop_category_id
    where product.shop_id = p_shop_id
      and (
        (p_status is null or p_status = 'all' and product.status <> 'deleted')
        or product.status = p_status
      )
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

revoke execute on function public.list_seller_products(uuid, text, text, uuid, uuid, text, integer, integer) from public;
revoke execute on function public.list_seller_products(uuid, text, text, uuid, uuid, text, integer, integer) from anon;
grant execute on function public.list_seller_products(uuid, text, text, uuid, uuid, text, integer, integer) to authenticated;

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
     and shop.status = 'published'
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
   and shop.status = 'published'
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
   and shop.status = 'published'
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
   and shop.status = 'published'
  where variant.product_id = p_product_id
    and variant.is_active
  order by variant.sort_order asc, variant.created_at asc;
$$;

revoke execute on function public.list_public_product_variants(text, uuid) from public;
grant execute on function public.list_public_product_variants(text, uuid) to anon;
grant execute on function public.list_public_product_variants(text, uuid) to authenticated;
