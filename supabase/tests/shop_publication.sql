-- Phase 3 (Task 9): authorized shop publication regression tests.
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires the existing shop, publication-trigger, trial, and public-lookup migrations.
-- Run with a staging administrative connection. All test data is rolled back.

begin;

insert into auth.users (id, email, aud, role)
values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'publication-owner@tokologue-test.invalid', 'authenticated', 'authenticated'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'publication-other@tokologue-test.invalid', 'authenticated', 'authenticated');

do $fixtures$
declare
  v_owner_account uuid;
  v_other_account uuid;
  v_primary_shop uuid;
  v_additional_shop uuid;
  v_unauthorized_shop uuid;
  v_primary_slug text;
begin
  select id into v_owner_account
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  select id into v_other_account
  from public.seller_accounts
  where owner_profile_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

  if v_owner_account is null or v_other_account is null then
    raise exception 'FAIL: test seller accounts were not created';
  end if;

  update public.seller_accounts
  set trial_started_at = null
  where id = v_owner_account;

  insert into public.shops (seller_account_id, name, status)
  values (v_owner_account, 'Publication Primary Shop', 'draft')
  returning id, slug into v_primary_shop, v_primary_slug;

  insert into public.shops (seller_account_id, name, status)
  values (v_owner_account, 'Publication Additional Shop', 'draft')
  returning id into v_additional_shop;

  insert into public.shops (seller_account_id, name, status)
  values (v_other_account, 'Publication Unauthorized Shop', 'draft')
  returning id into v_unauthorized_shop;

  perform set_config('tokologue.primary_shop_id', v_primary_shop::text, true);
  perform set_config('tokologue.additional_shop_id', v_additional_shop::text, true);
  perform set_config('tokologue.unauthorized_shop_id', v_unauthorized_shop::text, true);
  perform set_config('tokologue.primary_shop_slug', v_primary_slug, true);

  if exists (
    select 1
    from public.get_published_shop_by_slug(v_primary_slug)
  ) then
    raise exception 'FAIL: a newly created draft shop was publicly accessible';
  end if;

  raise notice 'PASS: fixtures created as drafts; public lookup hides the draft';
end;
$fixtures$;

do $unauthorized$
declare
  v_changed integer;
  v_status text;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = current_setting('tokologue.unauthorized_shop_id')::uuid;
  get diagnostics v_changed = row_count;

  reset role;

  select status into v_status
  from public.shops
  where id = current_setting('tokologue.unauthorized_shop_id')::uuid;

  if v_changed <> 0 or v_status <> 'draft' then
    raise exception 'FAIL: a non-member published a shop belonging to another account';
  end if;

  raise notice 'PASS: RLS rejects publication by a non-member';
end;
$unauthorized$;

do $first_publication$
declare
  v_changed integer;
  v_published_at timestamptz;
  v_trial_started_at timestamptz;
  v_slug text;
  v_public_count bigint;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = current_setting('tokologue.primary_shop_id')::uuid
    and status = 'draft'
  returning published_at, slug into v_published_at, v_slug;
  get diagnostics v_changed = row_count;

  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_changed <> 1 or v_published_at is null or v_trial_started_at is null then
    raise exception 'FAIL: first authorized publication did not set its timestamp and trial';
  end if;
  if v_trial_started_at <> v_published_at then
    raise exception 'FAIL: the seller trial did not begin at first publication time';
  end if;
  if v_slug <> current_setting('tokologue.primary_shop_slug') then
    raise exception 'FAIL: publication changed the stable shop slug';
  end if;

  perform set_config('tokologue.first_published_at', v_published_at::text, true);
  perform set_config('tokologue.first_trial_started_at', v_trial_started_at::text, true);

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', 'anonymous', true);
  set local role anon;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(current_setting('tokologue.primary_shop_slug'));

  reset role;

  if v_public_count <> 1 then
    raise exception 'FAIL: published shop is not accessible through the anonymous public lookup';
  end if;

  raise notice 'PASS: authorized publication sets published_at, starts the first trial, and exposes the stable slug publicly';
end;
$first_publication$;

do $repeat_publication$
declare
  v_changed integer;
  v_published_at timestamptz;
  v_trial_started_at timestamptz;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = current_setting('tokologue.primary_shop_id')::uuid
    and status = 'draft';
  get diagnostics v_changed = row_count;

  reset role;

  select published_at into v_published_at
  from public.shops
  where id = current_setting('tokologue.primary_shop_id')::uuid;
  select trial_started_at into v_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_changed <> 0
     or v_published_at <> current_setting('tokologue.first_published_at')::timestamptz
     or v_trial_started_at <> current_setting('tokologue.first_trial_started_at')::timestamptz
  then
    raise exception 'FAIL: repeated publication changed the published timestamp or trial';
  end if;

  raise notice 'PASS: repeated publication is a no-op';
end;
$repeat_publication$;

do $additional_publication$
declare
  v_changed integer;
  v_published_at timestamptz;
  v_trial_started_at timestamptz;
  v_trial_after_rename timestamptz;
  v_slug_before text;
  v_slug_after text;
  v_published_at_before_rename timestamptz;
  v_published_at_after_rename timestamptz;
begin
  select slug into v_slug_before
  from public.shops
  where id = current_setting('tokologue.additional_shop_id')::uuid;

  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = current_setting('tokologue.additional_shop_id')::uuid
    and status = 'draft'
  returning published_at, slug into v_published_at, v_slug_after;
  get diagnostics v_changed = row_count;

  update public.shops
  set name = 'Renamed Publication Additional Shop'
  where id = current_setting('tokologue.additional_shop_id')::uuid
  returning slug, published_at into v_slug_after, v_published_at_after_rename;

  select trial_started_at into v_trial_after_rename
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  v_published_at_before_rename := v_published_at;

  delete from public.shops
  where id = current_setting('tokologue.additional_shop_id')::uuid;

  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_changed <> 1
     or v_published_at is null
     or v_slug_after <> v_slug_before
     or v_published_at_after_rename <> v_published_at_before_rename
     or v_trial_after_rename <> current_setting('tokologue.first_trial_started_at')::timestamptz
  then
    raise exception 'FAIL: the additional shop was not published with its stable slug';
  end if;
  if v_trial_started_at <> current_setting('tokologue.first_trial_started_at')::timestamptz then
    raise exception 'FAIL: publishing or deleting another shop reset the seller trial';
  end if;

  raise notice 'PASS: additional publication, rename, and deletion do not restart the trial or change the slug';
end;
$additional_publication$;

rollback;
