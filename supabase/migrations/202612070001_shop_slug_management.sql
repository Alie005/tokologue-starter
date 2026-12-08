-- Phase 3: Shop slug generation and immutability.
--
-- This migration adds two triggers to public.shops:
-- 1. BEFORE INSERT: auto-generate a unique slug from name when slug is not supplied.
-- 2. BEFORE UPDATE: reject any attempt to change an existing slug.
--
-- The unique constraint on slug remains the authoritative source for uniqueness.
-- The trigger uses a loop with the unique constraint to handle concurrent collisions safely.

-- ---------------------------------------------------------------------------
-- Helper: generate a base slug from a shop name.
-- ---------------------------------------------------------------------------
create or replace function public.generate_shop_slug_base(p_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select regexp_replace(
           trim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')),
           '^-+|-+$',
           '',
           'g'
         );
$$;

-- ---------------------------------------------------------------------------
-- BEFORE INSERT trigger: assign a unique slug when one is not provided.
-- ---------------------------------------------------------------------------
create or replace function public.shops_assign_slug_on_insert()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_base_slug text;
  v_slug text;
  v_counter int := 1;
  v_constraint_name text;
begin
  -- If a non-empty slug was explicitly provided, keep it.
  if new.slug is not null and trim(new.slug) <> '' then
    return new;
  end if;

  -- Generate base slug from name.
  v_base_slug := public.generate_shop_slug_base(new.name);

  -- Fallback if name produces an empty slug (e.g., only punctuation).
  if v_base_slug = '' then
    v_base_slug := 'shop';
  end if;

  v_slug := v_base_slug;

  -- Loop to find a unique slug. The unique constraint is the authority;
  -- we catch unique_violation and retry with a numeric suffix.
  loop
    begin
      new.slug := v_slug;
      return new;
    exception when unique_violation then
      -- Only retry for the slug unique constraint; re-raise others.
      get stacked diagnostics v_constraint_name = constraint_name;
      if v_constraint_name <> 'shops_slug_key' then
        raise;
      end if;
      -- Another concurrent insert took this slug; try next suffix.
      v_counter := v_counter + 1;
      v_slug := v_base_slug || '-' || v_counter;
      -- Continue loop to retry.
    end;
  end loop;
end;
$$;

-- No SECURITY DEFINER needed: trigger runs as the authenticated caller.
-- Revoke direct execution to prevent misuse.
revoke execute on function public.shops_assign_slug_on_insert() from public;
revoke execute on function public.shops_assign_slug_on_insert() from anon;
revoke execute on function public.shops_assign_slug_on_insert() from authenticated;

create trigger shops_assign_slug_on_insert
  before insert on public.shops
  for each row execute function public.shops_assign_slug_on_insert();

-- ---------------------------------------------------------------------------
-- BEFORE UPDATE trigger: prevent slug changes.
-- ---------------------------------------------------------------------------
create or replace function public.shops_prevent_slug_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.slug is distinct from new.slug then
    raise exception 'Shop slug cannot be changed once assigned.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.shops_prevent_slug_change() from public;
revoke execute on function public.shops_prevent_slug_change() from anon;
revoke execute on function public.shops_prevent_slug_change() from authenticated;

create trigger shops_prevent_slug_change
  before update on public.shops
  for each row execute function public.shops_prevent_slug_change();