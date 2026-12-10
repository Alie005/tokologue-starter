-- Phase 4 Task 2: Shop-created categories.
--
-- Each shop-created category belongs to exactly one shop. Only members of the
-- owning seller account (through that shop) may manage it. Products in
-- Task 3 reference categories with a composite foreign key on
-- (shop_id, shop_category_id), so a category from another shop can never be
-- attached to a product.

-- Shared helper used by Phase 4 RLS policies. SECURITY DEFINER with a pinned
-- empty search_path because it joins shops and memberships; it only answers
-- whether the current authenticated user belongs to the shop's account.
create or replace function public.is_shop_member(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shops as shop
    join public.seller_account_users as member
      on member.seller_account_id = shop.seller_account_id
    where shop.id = p_shop_id
      and member.profile_id = auth.uid()
  );
$$;

revoke execute on function public.is_shop_member(uuid) from public;
revoke execute on function public.is_shop_member(uuid) from anon;
grant execute on function public.is_shop_member(uuid) to authenticated;

create table public.shop_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null
    constraint shop_categories_slug_format
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text,
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Referenced by the composite product foreign key in Task 3.
  constraint shop_categories_shop_id_id_key unique (shop_id, id),
  constraint shop_categories_shop_slug_key unique (shop_id, slug)
);

create unique index shop_categories_shop_lower_name_key
  on public.shop_categories (shop_id, lower(name));

create index shop_categories_shop_active_sort_idx
  on public.shop_categories (shop_id, sort_order, lower(name))
  where is_active;

create trigger shop_categories_set_updated_at
  before update on public.shop_categories
  for each row execute function public.set_updated_at();

alter table public.shop_categories enable row level security;

create policy shop_categories_select_member on public.shop_categories
  for select
  to authenticated
  using (public.is_shop_member(shop_id));

create policy shop_categories_insert_member on public.shop_categories
  for insert
  to authenticated
  with check (public.is_shop_member(shop_id));

create policy shop_categories_update_member on public.shop_categories
  for update
  to authenticated
  using (public.is_shop_member(shop_id))
  with check (public.is_shop_member(shop_id));

create policy shop_categories_delete_member on public.shop_categories
  for delete
  to authenticated
  using (public.is_shop_member(shop_id));

revoke all on table public.shop_categories from public;
revoke all on table public.shop_categories from anon;
revoke all on table public.shop_categories from authenticated;
grant select, insert, update, delete on table public.shop_categories to authenticated;
