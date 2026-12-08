-- Phase 3 correction: Fix shop slug generation to handle concurrency and RLS correctly.
--
-- The original BEFORE INSERT trigger (shops_assign_slug_on_insert) attempted to
-- catch unique_violation exceptions, but PostgreSQL checks unique constraints
-- AFTER the trigger returns, so the exception never occurs inside the trigger.
--
-- This migration replaces the trigger function with a SECURITY DEFINER version
-- that pre-computes a unique slug using a SECURITY DEFINER helper. The helper
-- uses a SINGLE transaction-scoped global advisory lock to serialize ALL
-- automatic slug assignments, preventing races between overlapping candidates
-- (e.g., base "foo" generating "foo-2" while base "foo-2" generates "foo-2").
-- Explicit slugs also acquire the same lock before checking uniqueness, so
-- concurrent explicit inserts cannot race with generated candidates. The
-- database unique constraint (shops_slug_key) remains the final authority.
--
-- Both functions are SECURITY DEFINER so they can see all shop rows regardless
-- of RLS (the shops table has ENABLE ROW LEVEL SECURITY but not FORCE RLS,
-- and the functions are owned by the migration runner / superuser).
--
-- The trigger itself is not recreated; CREATE OR REPLACE FUNCTION updates the
-- existing trigger's function body in place.

-- ---------------------------------------------------------------------------
-- Helper: generate a unique slug (SECURITY DEFINER to bypass RLS for global check).
-- Acquires transaction-scoped global advisory lock for concurrency safety.
-- ---------------------------------------------------------------------------
create or replace function public.generate_unique_shop_slug(p_base_slug text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
  v_counter int := 1;
begin
  -- Serialize ALL automatic slug assignments with a single global lock.
  -- pg_advisory_xact_lock is transaction-scoped: auto-released on commit/rollback.
  perform pg_advisory_xact_lock(8734912056);

  -- Loop to find the first available slug: base, base-2, base-3, ...
  loop
    if v_counter = 1 then
      v_slug := p_base_slug;
    else
      v_slug := p_base_slug || '-' || v_counter;
    end if;

    -- Check if this slug already exists (SECURITY DEFINER sees all rows).
    if not exists (
      select 1 from public.shops where slug = v_slug
    ) then
      return v_slug;
    end if;

    v_counter := v_counter + 1;
  end loop;
end;
$$;

revoke execute on function public.generate_unique_shop_slug(text) from public;
revoke execute on function public.generate_unique_shop_slug(text) from anon;
revoke execute on function public.generate_unique_shop_slug(text) from authenticated;

-- ---------------------------------------------------------------------------
-- Replace the existing BEFORE INSERT trigger function with SECURITY DEFINER version.
-- The trigger (shops_assign_slug_on_insert) already exists and is not recreated.
-- ---------------------------------------------------------------------------
create or replace function public.shops_assign_slug_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base_slug text;
begin
  -- If a non-empty slug was explicitly provided, keep it.
  -- Acquire the global lock to serialize with concurrent generated candidates.
  if new.slug is not null and trim(new.slug) <> '' then
    perform pg_advisory_xact_lock(8734912056);
    return new;
  end if;

  -- Generate base slug from name.
  v_base_slug := public.generate_shop_slug_base(new.name);

  -- Fallback if name produces an empty slug (e.g., only punctuation).
  if v_base_slug = '' then
    v_base_slug := 'shop';
  end if;

  -- Get a unique slug (handles concurrency + RLS via SECURITY DEFINER helper).
  new.slug := public.generate_unique_shop_slug(v_base_slug);

  return new;
end;
$$;

-- EXECUTE already revoked from public/anon/authenticated by original migration.
-- No grant needed: trigger fires automatically with function owner's privileges.