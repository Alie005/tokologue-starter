-- Phase 6 gap-fix: expired-shop visibility signal + storage/public-image
-- direct-link alignment + discovery expiry signal.
--
-- - Adds `is_expired` (derived from seller_accounts.trial_started_at; account
--   trial expired => shop cannot accept orders) to public shop RPCs. This does
--   not change shop lifecycle or trial rules; it exposes existing account state
--   needed for the PRD rule "expired shops remain viewable but cannot accept
--   orders".
-- - Aligns public product-image storage read access with Phase 6 direct-link
--   visibility: published/unlisted/temporarily_closed shops may serve ready
--   images for published products; draft/suspended/deleted shops remain blocked.
-- - URL builder centralization is in frontend code.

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
    (
      account.trial_started_at is not null
      and account.trial_started_at + interval '30 days' <= pg_catalog.now()
    ) as is_expired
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
      (
        account.trial_started_at is not null
        and account.trial_started_at + interval '30 days' <= pg_catalog.now()
      ) as is_expired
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
      (
        account.trial_started_at is not null
        and account.trial_started_at + interval '30 days' <= pg_catalog.now()
      ) as shop_is_expired,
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

-- Storage/public image path policy must match direct-link shop visibility.
create or replace function public.is_public_product_image_path(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.product_images as image
    join public.products as product
      on product.id = image.product_id
     and product.status = 'published'
     and product.deleted_at is null
    join public.shops as shop
      on shop.id = product.shop_id
     and shop.status in ('published', 'unlisted', 'temporarily_closed')
    where image.storage_path = p_path
      and image.status = 'ready'
  );
$$;

revoke execute on function public.is_public_product_image_path(text) from public;
grant execute on function public.is_public_product_image_path(text) to anon;
grant execute on function public.is_public_product_image_path(text) to authenticated;
