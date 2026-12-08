-- Phase 3: Shop information fields and trial eligibility foundation.
--
-- This migration adds columns to support shop public identity and the
-- seller-account-level trial mechanism.
--
-- Dependencies:
--   - Phase 1: 202612020001_phase1_identity_shops.sql (shops table)
--   - Phase 2: 202612030002_phase2_unique_seller_account.sql (unique owner_profile_id)

-- ---------------------------------------------------------------------------
-- shops: add description, social_links, and published_at
-- ---------------------------------------------------------------------------

-- Shop description: optional, customer-facing text.
alter table public.shops
  add column if not exists description text;

-- Social media links: structured JSON object, default empty.
-- Example: {"instagram": "https://instagram.com/shop", "whatsapp": "2547xxxxxxxx"}
alter table public.shops
  add column if not exists social_links jsonb not null default '{}'::jsonb;

-- Immutable validator for social_links CHECK constraint.
-- PostgreSQL does not allow subqueries in CHECK constraints, so we use a function.
create or replace function public.validate_social_links(p_links jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    jsonb_typeof(p_links) = 'object'
    and (
      p_links = '{}'::jsonb
      or not exists (
        select 1
        from jsonb_object_keys(p_links) as k(key)
        where k.key not in ('instagram','whatsapp','twitter','facebook','tiktok','website')
      )
    );
$$;

-- Validate social_links structure: must be object with allowed keys only.
-- Allowed keys: instagram, whatsapp, twitter, facebook, tiktok, website.
alter table public.shops
  add constraint shops_social_links_valid
  check (public.validate_social_links(social_links));

-- Publication timestamp: set when a shop transitions to 'published' for the first time.
-- Used to determine trial eligibility at the seller account level.
-- Null means the shop has never been published.
alter table public.shops
  add column if not exists published_at timestamptz;

-- Index for finding published shops (for discovery/public catalogue).
create index if not exists shops_published_at_idx
  on public.shops (published_at)
  where published_at is not null;

-- ---------------------------------------------------------------------------
-- seller_accounts: add trial_started_at for account-level trial tracking
-- ---------------------------------------------------------------------------

-- Trial start timestamp: set when the seller's FIRST shop is published.
-- Null means the trial has not started.
-- This is account-level, not shop-level, per PRD: "A one-time 30-day trial
-- begins when the seller explicitly publishes their first shop."
alter table public.seller_accounts
  add column if not exists trial_started_at timestamptz;

-- Index for finding accounts with active trials.
create index if not exists seller_accounts_trial_started_at_idx
  on public.seller_accounts (trial_started_at)
  where trial_started_at is not null;

-- ---------------------------------------------------------------------------
-- Helper: determine if a seller account's trial is active.
-- ---------------------------------------------------------------------------
-- Returns true if the calling user is a member of the account and the account
-- has a trial_started_at within the last 30 days.
-- This is a SECURITY DEFINER function so RLS policies can call it; it enforces
-- that the caller must be a member of the seller account.
create or replace function public.is_seller_account_trial_active(p_account uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.seller_accounts a
    join public.seller_account_users u on u.seller_account_id = a.id
    where a.id = p_account
      and u.profile_id = auth.uid()
      and a.trial_started_at is not null
      and a.trial_started_at + interval '30 days' > now()
  );
$$;

-- Policies invoke it with the caller's privileges; authenticated must have EXECUTE.
-- Revoke from public/anon to prevent unauthenticated probing.
revoke execute on function public.is_seller_account_trial_active(uuid) from public;
revoke execute on function public.is_seller_account_trial_active(uuid) from anon;
grant execute on function public.is_seller_account_trial_active(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Trigger: auto-set published_at when a shop is created or transitions to 'published'
-- ---------------------------------------------------------------------------
-- Only sets published_at if it was previously null (first publication).
-- Does not change published_at on subsequent status changes.
-- Fires on both INSERT and UPDATE to catch direct INSERT with status='published'.
create or replace function public.shops_set_published_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- On INSERT: if status is published, set published_at
  if TG_OP = 'INSERT' and new.status = 'published' then
    new.published_at := now();
  end if;
  -- On UPDATE: if transitioning TO 'published' from a non-published state
  if TG_OP = 'UPDATE' and new.status = 'published' and old.status <> 'published' then
    if new.published_at is null then
      new.published_at := now();
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.shops_set_published_at() from public;
revoke execute on function public.shops_set_published_at() from anon;
revoke execute on function public.shops_set_published_at() from authenticated;

create trigger shops_set_published_at
  before insert or update on public.shops
  for each row execute function public.shops_set_published_at();

-- ---------------------------------------------------------------------------
-- Trigger: prevent sellers from setting administrative lifecycle states
-- ---------------------------------------------------------------------------
-- 'suspended' and 'deleted' are platform moderation actions (PRD §12).
-- Until admin/moderator roles are implemented, no seller role (owner, admin, member)
-- may transition a shop TO these states.
-- Sellers may use 'temporarily_closed' for voluntary pause and 'unlisted' for
-- direct-link-only access. Transition FROM suspended/deleted is also blocked
-- until the moderation workflow is implemented.
create or replace function public.shops_prevent_admin_state_misuse()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Block transitions TO suspended/deleted by any seller
  if new.status in ('suspended', 'deleted')
     and old.status not in ('suspended', 'deleted') then
    raise exception 'Suspended and deleted are platform moderation states; sellers cannot set them'
      using errcode = 'P0001';
  end if;
  -- Block transitions FROM suspended/deleted until moderation workflow exists
  if old.status in ('suspended', 'deleted')
     and new.status not in ('suspended', 'deleted') then
    raise exception 'Cannot transition from suspended or deleted without platform moderation action'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.shops_prevent_admin_state_misuse() from public;
revoke execute on function public.shops_prevent_admin_state_misuse() from anon;
revoke execute on function public.shops_prevent_admin_state_misuse() from authenticated;

create trigger shops_prevent_admin_state_misuse
  before update on public.shops
  for each row execute function public.shops_prevent_admin_state_misuse();

-- ---------------------------------------------------------------------------
-- Trigger: auto-set trial_started_at on seller_account when first shop publishes
-- ---------------------------------------------------------------------------
-- Fires after a shop's published_at is set. Checks if this is the account's
-- first published shop and sets trial_started_at if so.
-- SECURITY DEFINER so it can update seller_accounts regardless of the caller's
-- role (owner, admin, or member). The update is guarded by WHERE trial_started_at IS NULL.
-- The function owner (migration user) has BYPASSRLS, so RLS on seller_accounts is bypassed.
create or replace function public.seller_accounts_maybe_start_trial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only act when a shop is newly published (published_at just set)
  if new.published_at is not null and old.published_at is null then
    update public.seller_accounts
    set trial_started_at = coalesce(trial_started_at, new.published_at)
    where id = new.seller_account_id
      and trial_started_at is null;
  end if;
  return new;
end;
$$;

revoke execute on function public.seller_accounts_maybe_start_trial() from public;
revoke execute on function public.seller_accounts_maybe_start_trial() from anon;
revoke execute on function public.seller_accounts_maybe_start_trial() from authenticated;

create trigger seller_accounts_maybe_start_trial
  after update on public.shops
  for each row execute function public.seller_accounts_maybe_start_trial();

-- Also fire on INSERT when a shop is created directly as 'published'
create trigger seller_accounts_maybe_start_trial_on_insert
  after insert on public.shops
  for each row execute function public.seller_accounts_maybe_start_trial();