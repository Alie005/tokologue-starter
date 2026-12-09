-- Phase 3 (Task 5): secure public lookup for published shops.
--
-- This function is an explicitly narrow public API. It does not grant SELECT
-- on public.shops and does not return account, owner, membership, trial, or
-- lifecycle audit fields.

create or replace function public.get_published_shop_by_slug(p_slug text)
returns table (
  name text,
  slug text,
  description text,
  social_links jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    shop.name,
    shop.slug,
    shop.description,
    shop.social_links
  from public.shops as shop
  where shop.slug = p_slug
    and shop.status = 'published'
  limit 1;
$$;

revoke execute on function public.get_published_shop_by_slug(text) from public;
revoke execute on function public.get_published_shop_by_slug(text) from anon;
revoke execute on function public.get_published_shop_by_slug(text) from authenticated;

grant execute on function public.get_published_shop_by_slug(text) to anon;
grant execute on function public.get_published_shop_by_slug(text) to authenticated;

