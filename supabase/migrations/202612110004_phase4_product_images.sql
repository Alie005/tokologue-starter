-- Phase 4 Task 4: Product images.
--
-- A product may have at most eight images. The limit is enforced in the
-- database under a transaction-scoped advisory lock keyed by product, so
-- concurrent upload transactions cannot both pass a count check. Exactly
-- one primary image per product is enforced by a partial unique index plus
-- trigger maintenance under the same lock.
--
-- Storage objects live in the private `product-images` bucket (Task 12
-- migration) at {shop_id}/{product_id}/{image_id}.{ext}. The trigger below
-- binds every row to that exact path shape for its product's shop.

create or replace function public.is_product_member(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.products as product
    join public.shops as shop on shop.id = product.shop_id
    join public.seller_account_users as member
      on member.seller_account_id = shop.seller_account_id
    where product.id = p_product_id
      and member.profile_id = auth.uid()
  );
$$;

revoke execute on function public.is_product_member(uuid) from public;
revoke execute on function public.is_product_member(uuid) from anon;
grant execute on function public.is_product_member(uuid) to authenticated;

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  storage_bucket text not null default 'product-images'
    check (storage_bucket = 'product-images'),
  storage_path text not null check (length(trim(storage_path)) > 0),
  original_filename text,
  mime_type text not null
    check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null
    check (size_bytes between 1 and 5242880),
  width integer not null check (width between 1 and 12000),
  height integer not null check (height between 1 and 12000),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_primary boolean not null default false,
  status text not null default 'processing'
    check (status in ('processing', 'ready', 'failed')),
  alt_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint product_images_width_height_pixels
    check (width::bigint * height::bigint <= 40000000),
  constraint product_images_bucket_path_key unique (storage_bucket, storage_path)
);

create unique index product_images_one_primary_per_product_idx
  on public.product_images (product_id)
  where is_primary;

create index product_images_product_order_idx
  on public.product_images (product_id, sort_order, created_at);

create trigger product_images_set_updated_at
  before update on public.product_images
  for each row execute function public.set_updated_at();

create or replace function public.guard_product_image()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_shop_id uuid;
  v_prefix text;
  v_extension text;
  v_image_count integer;
begin
  -- Serialize image changes per product for the rest of this transaction.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('product_images:' || new.product_id::text)
  );

  select product.shop_id into v_shop_id
  from public.products as product
  where product.id = new.product_id;

  if not found then
    raise exception 'The image product was not found.'
      using errcode = '23503';
  end if;

  -- Bind the object path to this product's shop/product/image identifiers
  -- and require the extension to agree with the declared MIME type.
  v_prefix := v_shop_id::text || '/' || new.product_id::text || '/' || new.id::text || '.';
  if new.storage_path not like v_prefix || '%' then
    raise exception 'Image storage path must be {shop}/{product}/{image} for its owning product.'
      using errcode = '23514';
  end if;
  v_extension := substring(new.storage_path from pg_catalog.length(v_prefix) + 1);
  if (new.mime_type = 'image/jpeg' and v_extension not in ('jpg', 'jpeg'))
     or (new.mime_type = 'image/png' and v_extension <> 'png')
     or (new.mime_type = 'image/webp' and v_extension <> 'webp') then
    raise exception 'Image file extension must match its validated image type.'
      using errcode = '23514';
  end if;

  if TG_OP = 'INSERT' then
    select pg_catalog.count(*)::integer into v_image_count
    from public.product_images as image
    where image.product_id = new.product_id;

    if v_image_count >= 8 then
      raise exception 'A product can have at most eight images.'
        using errcode = '23514';
    end if;
  end if;

  if TG_OP = 'UPDATE' then
    if new.product_id is distinct from old.product_id
       or new.storage_bucket is distinct from old.storage_bucket
       or new.storage_path is distinct from old.storage_path then
      raise exception 'An image cannot be moved to another product or object path.'
        using errcode = 'P0001';
    end if;
  end if;

  -- Keep exactly one primary image under the same per-product lock.
  if new.is_primary then
    update public.product_images as image
    set is_primary = false
    where image.product_id = new.product_id
      and image.is_primary
      and (TG_OP = 'INSERT' or image.id <> new.id);
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_product_image() from public;
revoke execute on function public.guard_product_image() from anon;
revoke execute on function public.guard_product_image() from authenticated;

create trigger product_images_guard
  before insert or update on public.product_images
  for each row execute function public.guard_product_image();

alter table public.product_images enable row level security;

create policy product_images_select_member on public.product_images
  for select
  to authenticated
  using (public.is_product_member(product_id));

create policy product_images_insert_member on public.product_images
  for insert
  to authenticated
  with check (public.is_product_member(product_id));

create policy product_images_update_member on public.product_images
  for update
  to authenticated
  using (public.is_product_member(product_id))
  with check (public.is_product_member(product_id));

create policy product_images_delete_member on public.product_images
  for delete
  to authenticated
  using (public.is_product_member(product_id));

revoke all on table public.product_images from public;
revoke all on table public.product_images from anon;
revoke all on table public.product_images from authenticated;
grant select, insert, update, delete on table public.product_images to authenticated;
