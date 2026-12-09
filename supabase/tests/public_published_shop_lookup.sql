-- Phase 3 (Task 5): public published-shop lookup tests.
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires 202612090002_public_published_shop_lookup.sql.
-- Single transaction, rolled back.

begin;

insert into auth.users (id, email, aud, role)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'public-shop-test@tokologue-test.invalid', 'authenticated', 'authenticated');

do $setup$
declare
  v_account uuid;
begin
  select id into v_account
  from public.seller_accounts
  where owner_profile_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  insert into public.shops (
    seller_account_id,
    name,
    slug,
    status,
    description,
    social_links
  )
  values (
    v_account,
    'Published Corner',
    'published-corner',
    'published',
    'A public shop',
    '{"instagram":"https://instagram.com/published-corner","website":"https://example.com"}'::jsonb
  );

  insert into public.shops (seller_account_id, name, slug, status)
  select v_account, 'Draft Shop', 'draft-shop', 'draft'
  union all select v_account, 'Unlisted Shop', 'unlisted-shop', 'unlisted'
  union all select v_account, 'Temporary Shop', 'temporarily-closed-shop', 'temporarily_closed'
  union all select v_account, 'Suspended Shop', 'suspended-shop', 'suspended'
  union all select v_account, 'Deleted Shop', 'deleted-shop', 'deleted';
end;
$setup$;

do $published_lookup$
declare
  v_row record;
begin
  select * into v_row
  from public.get_published_shop_by_slug('published-corner');

  if v_row.name <> 'Published Corner'
     or v_row.slug <> 'published-corner'
     or v_row.description <> 'A public shop'
     or v_row.social_links->>'instagram' <> 'https://instagram.com/published-corner'
  then
    raise exception 'FAIL: published lookup returned incorrect public fields';
  end if;

  raise notice 'PASS: published shop returned approved public fields';
end;
$published_lookup$;

do $states$
declare
  v_count bigint;
begin
  select count(*) into v_count
  from public.get_published_shop_by_slug('draft-shop');
  if v_count <> 0 then raise exception 'FAIL: draft shop was publicly accessible'; end if;

  select count(*) into v_count
  from public.get_published_shop_by_slug('unlisted-shop');
  if v_count <> 0 then raise exception 'FAIL: unlisted shop was publicly accessible'; end if;

  select count(*) into v_count
  from public.get_published_shop_by_slug('temporarily-closed-shop');
  if v_count <> 0 then raise exception 'FAIL: temporarily closed shop was publicly accessible'; end if;

  select count(*) into v_count
  from public.get_published_shop_by_slug('suspended-shop');
  if v_count <> 0 then raise exception 'FAIL: suspended shop was publicly accessible'; end if;

  select count(*) into v_count
  from public.get_published_shop_by_slug('deleted-shop');
  if v_count <> 0 then raise exception 'FAIL: deleted shop was publicly accessible'; end if;

  raise notice 'PASS: all non-published states are inaccessible';
end;
$states$;

do $anonymous$
declare
  v_name text;
  v_social_links jsonb;
  v_direct_select_denied boolean := false;
  v_unpublished_slug text;
  v_result_count bigint;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', 'anonymous', true);
  set local role anon;

  begin
    perform 1 from public.shops limit 1;
  exception
    when insufficient_privilege then
      v_direct_select_denied := true;
  end;

  if not v_direct_select_denied then
    raise exception 'FAIL: anon can directly SELECT from public.shops';
  end if;

  foreach v_unpublished_slug in array array[
    'draft-shop',
    'unlisted-shop',
    'temporarily-closed-shop',
    'suspended-shop',
    'deleted-shop',
    'nonexistent-shop'
  ] loop
    select count(*) into v_result_count
    from public.get_published_shop_by_slug(v_unpublished_slug);
    if v_result_count <> 0 then
      raise exception 'FAIL: anon lookup returned non-published slug "%"', v_unpublished_slug;
    end if;
  end loop;

  select name, social_links
  into v_name, v_social_links
  from public.get_published_shop_by_slug('published-corner');

  if v_name <> 'Published Corner'
     or v_social_links->>'website' <> 'https://example.com'
  then
    raise exception 'FAIL: anonymous public lookup did not return the published shop';
  end if;

  reset role;
  raise notice 'PASS: anon cannot SELECT public.shops directly but can execute the public lookup';
end;
$anonymous$;

do $fields$
begin
  if pg_get_function_result(
       'public.get_published_shop_by_slug(text)'::pg_catalog.regprocedure
     ) <> 'TABLE(name text, slug text, description text, social_links jsonb)'
  then
    raise exception 'FAIL: public lookup result shape is not exactly the approved fields';
  end if;

  raise notice 'PASS: public lookup exposes exactly name, slug, description, and social_links';
end;
$fields$;

do $unknown$
declare
  v_count bigint;
begin
  select count(*) into v_count
  from public.get_published_shop_by_slug('unknown-Published-Exact');
  if v_count <> 0 then
    raise exception 'FAIL: exact slug lookup returned an unknown shop';
  end if;
  raise notice 'PASS: unknown slug and exact matching are safe';
end;
$unknown$;

rollback;
