-- Phase 7 fix: Add fulfillment_methods column to shops table.
--
-- The create_order RPC references fulfillment_methods column on shops
-- to validate delivery/collection availability.

alter table public.shops
  add column if not exists fulfillment_methods jsonb not null default '{"delivery": false, "collection": false}'::jsonb;

-- Immutable validator for fulfillment_methods CHECK constraint.
create or replace function public.validate_fulfillment_methods(p_methods jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    jsonb_typeof(p_methods) = 'object'
    and (p_methods = '{}'::jsonb
      or not exists (
        select 1
        from jsonb_object_keys(p_methods) as k(key)
        where k.key not in ('delivery', 'collection')
      )
    );
$$;

alter table public.shops
  add constraint shops_fulfillment_methods_valid
  check (public.validate_fulfillment_methods(fulfillment_methods));

-- Update existing published shops to have delivery and collection enabled by default
update public.shops
set fulfillment_methods = '{"delivery": true, "collection": true}'::jsonb
where status = 'published' and fulfillment_methods = '{"delivery": false, "collection": false}'::jsonb;