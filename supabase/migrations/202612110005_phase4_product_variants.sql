-- Phase 4 Task 5: Product variants.
--
-- Minimal extensible model approved for this phase: each variant belongs to
-- exactly one product, has a stable id and display name, optional SKU,
-- optional KES price override (integer minor units), and a small validated
-- attribute map such as {"Size": "Large", "Colour": "Red"}. No inventory,
-- stock quantities, or fulfilment behaviour are introduced here; inventory
-- belongs to a later phase. Variant visibility follows the parent product
-- plus each variant's own is_active flag.

create or replace function public.validate_variant_attributes(p_attributes jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    pg_catalog.jsonb_typeof(p_attributes) = 'object'
    and (
      (select pg_catalog.count(*)
       from pg_catalog.jsonb_object_keys(p_attributes) as k(key))
      between 1 and 10
    )
    and not exists (
      select 1
      from pg_catalog.jsonb_each(p_attributes) as item(key, value)
      where pg_catalog.length(pg_catalog.btrim(item.key)) between 1 and 50
        is not true
         or pg_catalog.jsonb_typeof(item.value) <> 'string'
         or pg_catalog.length(pg_catalog.btrim(item.value #>> '{}')) between 1 and 100
            is not true
    );
$$;

revoke execute on function public.validate_variant_attributes(jsonb) from public;
revoke execute on function public.validate_variant_attributes(jsonb) from anon;
revoke execute on function public.validate_variant_attributes(jsonb) from authenticated;

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  sku text check (sku is null or length(trim(sku)) between 1 and 64),
  attributes jsonb not null default '{}'::jsonb
    constraint product_variants_attributes_valid
    check (public.validate_variant_attributes(attributes)),
  price_minor bigint check (price_minor is null or price_minor >= 0),
  currency text not null default 'KES' check (currency = 'KES'),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index product_variants_product_sku_lower_key
  on public.product_variants (product_id, lower(sku))
  where sku is not null;

create index product_variants_product_order_idx
  on public.product_variants (product_id, sort_order, created_at);

create trigger product_variants_set_updated_at
  before update on public.product_variants
  for each row execute function public.set_updated_at();

alter table public.product_variants enable row level security;

create policy product_variants_select_member on public.product_variants
  for select
  to authenticated
  using (public.is_product_member(product_id));

create policy product_variants_insert_member on public.product_variants
  for insert
  to authenticated
  with check (public.is_product_member(product_id));

create policy product_variants_update_member on public.product_variants
  for update
  to authenticated
  using (public.is_product_member(product_id))
  with check (public.is_product_member(product_id));

create policy product_variants_delete_member on public.product_variants
  for delete
  to authenticated
  using (public.is_product_member(product_id));

revoke all on table public.product_variants from public;
revoke all on table public.product_variants from anon;
revoke all on table public.product_variants from authenticated;
grant select, insert, update, delete on table public.product_variants to authenticated;
