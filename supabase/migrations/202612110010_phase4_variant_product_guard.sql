-- Phase 4 correction: a variant belongs to exactly one product for its whole
-- life. Prevent reassignment to another product (even within the same shop
-- or seller account) at the database layer.

create or replace function public.guard_product_variant_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.product_id is distinct from old.product_id then
    raise exception 'A variant cannot be moved to another product.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_product_variant_product() from public;
revoke execute on function public.guard_product_variant_product() from anon;
revoke execute on function public.guard_product_variant_product() from authenticated;

create trigger product_variants_guard_product
  before update on public.product_variants
  for each row execute function public.guard_product_variant_product();
