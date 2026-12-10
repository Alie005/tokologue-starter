-- Phase 4 Tasks 12-14: Product image storage bucket and policies.
--
-- One private bucket (`product-images`) holds optimized product images.
-- Bucket-level limits enforce the 5 MB maximum and the allowed image MIME
-- types at the storage API; database CHECK constraints in Task 4 enforce
-- them again for metadata rows. Object paths are
-- {shop_id}/{product_id}/{image_id}.{ext}; storage policies resolve the
-- product/shop from the path and apply the same membership rules as the
-- public tables. Anonymous read is allowed only for ready images of
-- published products in published shops.

create or replace function public.can_manage_product_image_path(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[];
  v_shop_id uuid;
  v_product_id uuid;
begin
  v_parts := pg_catalog.string_to_array(p_path, '/');
  if pg_catalog.cardinality(v_parts) <> 3 then
    return false;
  end if;

  begin
    v_shop_id := v_parts[1]::uuid;
    v_product_id := v_parts[2]::uuid;
  exception when others then
    return false;
  end;

  return exists (
    select 1
    from public.products as product
    where product.id = v_product_id
      and product.shop_id = v_shop_id
      and public.is_shop_member(v_shop_id)
  );
end;
$$;

revoke execute on function public.can_manage_product_image_path(text) from public;
revoke execute on function public.can_manage_product_image_path(text) from anon;
grant execute on function public.can_manage_product_image_path(text) to authenticated;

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
     and shop.status = 'published'
    where image.storage_path = p_path
      and image.status = 'ready'
  );
$$;

revoke execute on function public.is_public_product_image_path(text) from public;
grant execute on function public.is_public_product_image_path(text) to anon;
grant execute on function public.is_public_product_image_path(text) to authenticated;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'product-images',
  'product-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists product_images_storage_select_member on storage.objects;
drop policy if exists product_images_storage_select_public on storage.objects;
drop policy if exists product_images_storage_insert_member on storage.objects;
drop policy if exists product_images_storage_update_member on storage.objects;
drop policy if exists product_images_storage_delete_member on storage.objects;

create policy product_images_storage_select_member on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.can_manage_product_image_path(name)
  );

create policy product_images_storage_select_public on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'product-images'
    and public.is_public_product_image_path(name)
  );

create policy product_images_storage_insert_member on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and public.can_manage_product_image_path(name)
  );

create policy product_images_storage_update_member on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.can_manage_product_image_path(name)
  )
  with check (
    bucket_id = 'product-images'
    and public.can_manage_product_image_path(name)
  );

create policy product_images_storage_delete_member on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.can_manage_product_image_path(name)
  );
