-- Phase 4 correction: COALESCE/NULLIF are SQL expressions, not pg_catalog
-- functions. Replace the catalogue listing RPCs from 202612110006 with
-- corrected bodies (identical logic, unqualified COALESCE/NULLIF).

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
  v_search text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));
  v_sort text := coalesce(nullif(pg_catalog.btrim(p_sort), ''), 'newest');
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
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
        or position(v_search in pg_catalog.lower(coalesce(product.description, ''))) > 0
        or position(v_search in pg_catalog.lower(coalesce(platform_category.name, ''))) > 0
        or position(v_search in pg_catalog.lower(coalesce(shop_category.name, ''))) > 0
        or exists (
          select 1
          from public.product_variants as variant
          where variant.product_id = product.id
            and (
              position(v_search in pg_catalog.lower(variant.name)) > 0
              or position(v_search in pg_catalog.lower(coalesce(variant.sku, ''))) > 0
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
