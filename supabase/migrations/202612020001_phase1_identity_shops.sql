-- Phase 1: Database foundation
-- Identity, seller accounts, membership and shops.
--
-- Conventions:
--   * UUID primary keys (gen_random_uuid from pgcrypto).
--   * timestamptz timestamps stored in UTC (database default now()).
--   * snake_case identifiers.
--   * Row Level Security enabled on every table; access is granted only via
--     explicit policies. There is no public/anon read access at this stage.
--
-- Ownership model:
--   auth.users (1) -- (1) profiles
--   profiles (N) -- (N) seller_account_users (N) -- (1) seller_accounts
--   seller_accounts (1) -- (N) shops
--   A seller account is created by its owner (owner_profile_id) and the owner is
--   inserted into seller_account_users automatically by trigger. Additional
--   members can be added later. A seller account may own unlimited shops.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per authenticated user
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- seller_accounts: the seller's business identity
-- ---------------------------------------------------------------------------

create table public.seller_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_profile_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index seller_accounts_owner_profile_id_idx
  on public.seller_accounts (owner_profile_id);

create trigger seller_accounts_set_updated_at
  before update on public.seller_accounts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- seller_account_users: explicit membership / authorization path
-- ---------------------------------------------------------------------------

create table public.seller_account_users (
  seller_account_id uuid not null references public.seller_accounts (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (seller_account_id, profile_id)
);

create index seller_account_users_profile_id_idx
  on public.seller_account_users (profile_id);

-- SECURITY DEFINER membership/ownership checks avoid recursive RLS evaluation
-- when used inside policies on seller_account_users and shops. search_path is
-- pinned to public to prevent search_path hijacking.
create or replace function public.is_seller_account_member(p_account uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.seller_account_users u
    where u.seller_account_id = p_account
      and u.profile_id = p_user
  );
$$;

create or replace function public.is_seller_account_owner(p_account uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.seller_accounts a
    where a.id = p_account
      and a.owner_profile_id = p_user
  );
$$;

-- The helper functions are SECURITY DEFINER and are only needed by policies that
-- run as `authenticated`. Do not grant EXECUTE to PUBLIC/anon, which would let
-- unauthenticated callers probe account membership.
revoke execute on function public.is_seller_account_member(uuid, uuid) from public;
revoke execute on function public.is_seller_account_owner(uuid, uuid) from public;
grant execute on function public.is_seller_account_member(uuid, uuid) to authenticated;
grant execute on function public.is_seller_account_owner(uuid, uuid) to authenticated;

-- When a seller account is created, its owner becomes an 'owner' member.
-- SECURITY DEFINER so the insert is not blocked by RLS on seller_account_users.
create or replace function public.add_seller_account_owner_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.seller_account_users (seller_account_id, profile_id, role)
  values (new.id, new.owner_profile_id, 'owner');
  return new;
end;
$$;

create trigger seller_accounts_add_owner_member
  after insert on public.seller_accounts
  for each row execute function public.add_seller_account_owner_member();

-- ---------------------------------------------------------------------------
-- shops: independently managed entities owned by a seller account
-- ---------------------------------------------------------------------------

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  seller_account_id uuid not null references public.seller_accounts (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  slug text not null unique check (length(trim(slug)) > 0),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'unlisted', 'temporarily_closed', 'suspended', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shops_seller_account_id_idx
  on public.shops (seller_account_id);

create trigger shops_set_updated_at
  before update on public.shops
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.seller_accounts enable row level security;
alter table public.seller_account_users enable row level security;
alter table public.shops enable row level security;

-- profiles: a user may only see and manage their own profile.
create policy profiles_select_own on public.profiles
  for select
  to authenticated
  using (id = auth.uid());
create policy profiles_insert_own on public.profiles
  for insert
  to authenticated
  with check (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update
  to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- seller_accounts: visible/manageable by members; created by the owner.
create policy seller_accounts_select_member on public.seller_accounts
  for select
  to authenticated
  using (public.is_seller_account_member(id, auth.uid()));
create policy seller_accounts_insert_owner on public.seller_accounts
  for insert
  to authenticated
  with check (owner_profile_id = auth.uid());
-- Only the owner may update a seller account. A member-level WITH CHECK cannot
-- reference OLD, so allowing members to update would let them reassign
-- owner_profile_id and hijack ownership. Member editing of account details is
-- deferred to a later phase.
create policy seller_accounts_update_owner on public.seller_accounts
  for update
  to authenticated
  using (public.is_seller_account_owner(id, auth.uid()))
  with check (public.is_seller_account_owner(id, auth.uid()));
create policy seller_accounts_delete_owner on public.seller_accounts
  for delete
  to authenticated
  using (owner_profile_id = auth.uid());

-- seller_account_users: members can see the roster; only the owner manages it.
-- (The owner's own membership row is created by the SECURITY DEFINER trigger.)
create policy seller_account_users_select_member on public.seller_account_users
  for select
  to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy seller_account_users_insert_owner on public.seller_account_users
  for insert
  to authenticated
  with check (public.is_seller_account_owner(seller_account_id, auth.uid()));
create policy seller_account_users_delete_owner on public.seller_account_users
  for delete
  to authenticated
  using (public.is_seller_account_owner(seller_account_id, auth.uid()));

-- shops: full CRUD limited to members of the owning seller account.
create policy shops_select_member on public.shops
  for select
  to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy shops_insert_member on public.shops
  for insert
  to authenticated
  with check (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy shops_update_member on public.shops
  for update
  to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()))
  with check (public.is_seller_account_member(seller_account_id, auth.uid()));
create policy shops_delete_member on public.shops
  for delete
  to authenticated
  using (public.is_seller_account_member(seller_account_id, auth.uid()));