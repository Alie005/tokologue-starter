-- Phase 4 Task 3: Product catalogue tables.
--
-- Every product belongs to exactly one shop; every shop belongs to exactly
-- one seller account. Authorization always goes through shop membership of
-- the authenticated user. Prices are stored as integer KES minor units
-- (cents) -- never floating point. The product status model covers the
-- Phase 4 lifecycle: draft -> published -> hidden, archive/restore, and a
-- historical-safe soft deletion (status = 'deleted' with deleted_at).
--
-- Tasks 8-11 lifecycle transitions are enforced here by a trusted trigger so
-- direct API/database requests cannot bypass publication prerequisites,
-- shop-state restrictions, or the immutability of system timestamps.

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete restrict,
  platform_category_id uuid references public.platform_categories (id) on delete restrict,
  shop_category_id uuid,
  title text not null check (length(trim(title)) between 1 and 200),
  description text,
  price_minor bigint not null check (price_minor >= 0),
  currency text not null default 'KES' check (currency = 'KES'),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'hidden', 'archived', 'deleted')),
  published_at timestamptz,
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_shop_id_id_key unique (shop_id, id),
  constraint products_shop_category_same_shop_fk
    foreign key (shop_id, shop_category_id)
    references public.shop_categories (shop_id, id) on delete restrict,
  constraint products_deleted_at_matches_status
    check ((status = 'deleted') = (deleted_at is not null)),
  constraint products_archived_at_matches_status
    check ((status = 'archived') = (archived_at is not null))
);

create index products_shop_status_created_idx
  on public.products (shop_id, status, created_at desc);
create index products_shop_status_published_idx
  on public.products (shop_id, status, published_at desc);
create index products_shop_status_price_idx
  on public.products (shop_id, status, price_minor);
create index products_shop_lower_title_idx
  on public.products (shop_id, lower(title));
create index products_shop_platform_category_idx
  on public.products (shop_id, platform_category_id)
  where platform_category_id is not null;
create index products_shop_shop_category_idx
  on public.products (shop_id, shop_category_id)
  where shop_category_id is not null;

create trigger products_set_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Lifecycle guard: creation state, system timestamps, shop immutability,
-- allowed transitions, and publication prerequisites.
-- ---------------------------------------------------------------------------
create or replace function public.guard_product_lifecycle_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_shop_status text;
begin
  if TG_OP = 'INSERT' then
    if current_user = 'authenticated' then
      if new.status <> 'draft' then
        raise exception 'Products must be created as drafts; publish them explicitly after creation.'
          using errcode = '42501';
      end if;
      if new.published_at is not null
         or new.archived_at is not null
         or new.deleted_at is not null then
        raise exception 'Product lifecycle timestamps are system managed.'
          using errcode = '42501';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE: a product can never move to another shop.
  if new.shop_id is distinct from old.shop_id then
    raise exception 'A product cannot be moved to another shop.'
      using errcode = 'P0001';
  end if;

  if current_user = 'authenticated' then
    if new.published_at is distinct from old.published_at then
      raise exception 'Product publication timestamps are system managed.'
        using errcode = '42501';
    end if;
    if new.deleted_at is distinct from old.deleted_at then
      raise exception 'Product deletion timestamps are system managed; use the deletion workflow.'
        using errcode = '42501';
    end if;
    if new.archived_at is distinct from old.archived_at then
      raise exception 'Product archive timestamps are system managed.'
        using errcode = '42501';
    end if;

    if old.status = 'deleted' then
      raise exception 'Deleted products cannot be modified.'
        using errcode = 'P0001';
    end if;

    if new.status is distinct from old.status then
      if not (
        (old.status = 'draft' and new.status = 'published')
        or (old.status = 'hidden' and new.status = 'published')
        or (old.status = 'published' and new.status = 'hidden')
        or (old.status in ('draft', 'published', 'hidden') and new.status = 'archived')
        or (old.status = 'archived' and new.status = 'draft')
      ) then
        raise exception 'Unsupported product status transition from % to %.',
          old.status, new.status
          using errcode = 'P0001';
      end if;

      if new.status = 'published' then
        select shop.status into v_shop_status
        from public.shops as shop
        where shop.id = new.shop_id;

        if not found then
          raise exception 'The product shop was not found.'
            using errcode = 'P0002';
        end if;
        if v_shop_status <> 'published' then
          raise exception 'A product can be published only while its shop is published.'
            using errcode = 'P0001';
        end if;
        if length(trim(new.title)) = 0 or new.price_minor is null or new.price_minor < 0 then
          raise exception 'A product needs a title and a valid KES price before publication.'
            using errcode = 'P0001';
        end if;
      end if;
    end if;
  end if;

  -- System-managed timestamps (also applies to owner-run workflows).
  if new.status = 'published' and old.status <> 'published' and new.published_at is null then
    new.published_at := pg_catalog.now();
  end if;
  if new.status = 'archived' and old.status <> 'archived' then
    new.archived_at := pg_catalog.now();
  elsif new.status <> 'archived' then
    new.archived_at := null;
  end if;
  if new.status = 'deleted' and old.status <> 'deleted' and new.deleted_at is null then
    new.deleted_at := pg_catalog.now();
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_product_lifecycle_fields() from public;
revoke execute on function public.guard_product_lifecycle_fields() from anon;
revoke execute on function public.guard_product_lifecycle_fields() from authenticated;

create trigger products_guard_lifecycle_fields
  before insert or update on public.products
  for each row execute function public.guard_product_lifecycle_fields();

alter table public.products enable row level security;

create policy products_select_member on public.products
  for select
  to authenticated
  using (public.is_shop_member(shop_id));

create policy products_insert_member on public.products
  for insert
  to authenticated
  with check (public.is_shop_member(shop_id));

create policy products_update_member on public.products
  for update
  to authenticated
  using (public.is_shop_member(shop_id))
  with check (public.is_shop_member(shop_id));

-- Deliberately no DELETE policy and no DELETE grant: deletion is a
-- historical-safe soft delete through seller_delete_product (Task 11).

revoke all on table public.products from public;
revoke all on table public.products from anon;
revoke all on table public.products from authenticated;
grant select, insert, update on table public.products to authenticated;
