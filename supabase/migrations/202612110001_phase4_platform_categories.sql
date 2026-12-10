-- Phase 4 Task 1: Platform-level categories.
--
-- Platform categories are the shared Tokologue taxonomy managed by the
-- platform (database owner / migrations), read-only for sellers and shoppers.
-- No taxonomy values are seeded here because the approved documents do not
-- define a category list; platform administrators can insert rows through a
-- reviewed migration. Shop-created categories are a separate model (Task 2).

create table public.platform_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  slug text not null
    constraint platform_categories_slug_format
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text,
  sort_order integer not null default 0 check (sort_order >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_categories_slug_key unique (slug)
);

create unique index platform_categories_lower_name_key
  on public.platform_categories (lower(name));

create index platform_categories_active_sort_idx
  on public.platform_categories (sort_order, lower(name))
  where is_active;

create trigger platform_categories_set_updated_at
  before update on public.platform_categories
  for each row execute function public.set_updated_at();

alter table public.platform_categories enable row level security;

-- Authenticated sellers may read every platform category (including inactive
-- ones) so product forms can label existing references. Anonymous shoppers
-- may read only active categories. No client role may create or modify
-- platform categories; those operations stay with the database owner.
create policy platform_categories_select_authenticated on public.platform_categories
  for select
  to authenticated
  using (true);

create policy platform_categories_select_public_active on public.platform_categories
  for select
  to anon
  using (is_active);

revoke all on table public.platform_categories from public;
revoke all on table public.platform_categories from anon;
revoke all on table public.platform_categories from authenticated;
grant select on table public.platform_categories to anon;
grant select on table public.platform_categories to authenticated;
