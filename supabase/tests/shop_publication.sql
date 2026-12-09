-- Phase 3 (Task 9): authorized shop publication regression tests.
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires the existing shop, publication-trigger, trial, and public-lookup migrations,
-- plus 202612090003_guard_shop_publication_and_trial.sql.
-- Run with a staging administrative connection. All test data is rolled back.

begin;

insert into auth.users (id, email, aud, role)
values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'publication-owner@tokologue-test.invalid', 'authenticated', 'authenticated'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'publication-other@tokologue-test.invalid', 'authenticated', 'authenticated'),
  ('11111111-1111-4111-8111-111111111111', 'publication-no-trial@tokologue-test.invalid', 'authenticated', 'authenticated');

do $fixtures$
declare
  v_owner_account uuid;
  v_other_account uuid;
  v_no_trial_account uuid;
  v_primary_shop uuid;
  v_additional_shop uuid;
  v_unauthorized_shop uuid;
  v_suspended_shop uuid;
  v_deleted_shop uuid;
  v_primary_slug text;
  v_trial_started_at timestamptz;
begin
  select id into v_owner_account
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  select id into v_other_account
  from public.seller_accounts
  where owner_profile_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

  select id into v_no_trial_account
  from public.seller_accounts
  where owner_profile_id = '11111111-1111-4111-8111-111111111111';

  if v_owner_account is null or v_other_account is null or v_no_trial_account is null then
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

  insert into public.shops (seller_account_id, name, status)
  values (v_owner_account, 'Publication Suspended Shop', 'suspended')
  returning id into v_suspended_shop;

  insert into public.shops (seller_account_id, name, status)
  values (v_owner_account, 'Publication Deleted Shop', 'deleted')
  returning id into v_deleted_shop;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts
  where id = v_owner_account;
  if v_trial_started_at is not null then
    raise exception 'FAIL: draft creation must not start the seller trial';
  end if;

  perform set_config('tokologue.primary_shop_id', v_primary_shop::text, true);
  perform set_config('tokologue.additional_shop_id', v_additional_shop::text, true);
  perform set_config('tokologue.unauthorized_shop_id', v_unauthorized_shop::text, true);
  perform set_config('tokologue.suspended_shop_id', v_suspended_shop::text, true);
  perform set_config('tokologue.deleted_shop_id', v_deleted_shop::text, true);
  perform set_config('tokologue.primary_shop_slug', v_primary_slug, true);
  perform set_config('tokologue.no_trial_account_id', v_no_trial_account::text, true);

  if exists (
    select 1
    from public.get_published_shop_by_slug(v_primary_slug)
  ) then
    raise exception 'FAIL: a newly created draft shop was publicly accessible';
  end if;

  raise notice 'PASS: fixtures created as drafts; public lookup hides the draft';
end;
$fixtures$;

do $pre_trial_account_delete$
declare
  v_deleted integer;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  set local role authenticated;

  delete from public.seller_accounts
  where id = current_setting('tokologue.no_trial_account_id')::uuid;
  get diagnostics v_deleted = row_count;

  reset role;

  if v_deleted <> 1 then
    raise exception 'FAIL: account deletion before trial start was unexpectedly blocked';
  end if;

  raise notice 'PASS: owner may delete an account before its trial starts';
end;
$pre_trial_account_delete$;

do $draft_edit$
declare
  v_trial_started_at timestamptz;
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
  set name = 'Edited Publication Primary Shop',
      description = 'Still a private draft'
  where id = current_setting('tokologue.primary_shop_id')::uuid
  returning status into v_status;

  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_status <> 'draft' or v_trial_started_at is not null then
    raise exception 'FAIL: editing a draft must not publish it or start the trial';
  end if;

  raise notice 'PASS: editing a draft preserves draft status and does not start the trial';
end;
$draft_edit$;

do $system_fields$
declare
  v_blocked boolean;
  v_account uuid;
begin
  select id into v_account
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  v_blocked := false;
  begin
    update public.shops
    set published_at = now()
    where id = current_setting('tokologue.primary_shop_id')::uuid;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller directly changed published_at';
  end if;

  v_blocked := false;
  begin
    insert into public.shops (seller_account_id, name, status)
    values (v_account, 'Direct Published Insert Must Fail', 'published');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller created a published shop directly';
  end if;

  v_blocked := false;
  begin
    update public.seller_accounts
    set trial_started_at = now()
    where id = v_account;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller directly set trial_started_at';
  end if;

  v_blocked := false;
  begin
    insert into public.seller_accounts (owner_profile_id, name, trial_started_at)
    values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Forged Trial Account', now());
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller inserted a trial timestamp';
  end if;

  reset role;
  raise notice 'PASS: sellers cannot forge publication timestamps or trial state';
end;
$system_fields$;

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

  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;
  if not public.is_seller_account_trial_active(
    (select id from public.seller_accounts where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')
  ) then
    reset role;
    raise exception 'FAIL: first publication did not activate account-level trial eligibility';
  end if;
  reset role;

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
  v_trial_reset_blocked boolean := false;
  v_account_delete_blocked boolean := false;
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

  begin
    update public.seller_accounts
    set trial_started_at = null
    where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  exception when insufficient_privilege then
    v_trial_reset_blocked := true;
  end;
  if not v_trial_reset_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller reset an existing trial';
  end if;

  begin
    delete from public.seller_accounts
    where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

    if found then
      raise exception 'Test-only exception: account deletion unexpectedly succeeded'
        using errcode = 'P0002';
    end if;
  exception
    when insufficient_privilege then
      v_account_delete_blocked := true;
    when sqlstate 'P0002' then
      null;
  end;
  if not v_account_delete_blocked then
    reset role;
    raise exception 'FAIL: authenticated seller deleted an account with a started trial';
  end if;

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

do $public_unlist$
declare
  v_changed integer;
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
  set status = 'unlisted'
  where id = current_setting('tokologue.primary_shop_id')::uuid
    and status = 'published';
  get diagnostics v_changed = row_count;

  reset role;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(current_setting('tokologue.primary_shop_slug'));

  if v_changed <> 1 or v_public_count <> 0 then
    raise exception 'FAIL: a shop changed from published to unlisted remained public';
  end if;

  raise notice 'PASS: a permitted transition from published to unlisted removes public access';
end;
$public_unlist$;

do $separate_account_trial$
declare
  v_changed integer;
  v_second_published_at timestamptz;
  v_second_trial_started_at timestamptz;
  v_first_trial_started_at timestamptz;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"ffffffff-ffff-ffff-ffff-ffffffffffff","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'ffffffff-ffff-ffff-ffff-ffffffffffff', true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = current_setting('tokologue.unauthorized_shop_id')::uuid
    and status = 'draft'
  returning published_at into v_second_published_at;
  get diagnostics v_changed = row_count;

  reset role;

  select trial_started_at into v_second_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  select trial_started_at into v_first_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_changed <> 1
     or v_second_published_at is null
     or v_second_trial_started_at <> v_second_published_at
     or v_first_trial_started_at <> current_setting('tokologue.first_trial_started_at')::timestamptz
  then
    raise exception 'FAIL: publication did not start an independent trial for the second account';
  end if;

  raise notice 'PASS: publishing under another seller account starts only that account trial';
end;
$separate_account_trial$;

do $moderation_states$
declare
  v_status text;
  v_blocked boolean;
  v_target_status text;
  v_shop_id uuid;
begin
  perform set_config(
    'request.jwt.claims',
    '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated"}',
    true
  );
  perform set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
  set local role authenticated;

  foreach v_target_status in array array['suspended', 'deleted'] loop
    v_blocked := false;
    begin
      update public.shops
      set status = v_target_status
      where id = current_setting('tokologue.additional_shop_id')::uuid;
    exception when sqlstate 'P0001' then
      v_blocked := true;
    end;
    if not v_blocked then
      reset role;
      raise exception 'FAIL: seller could set shop status to %', v_target_status;
    end if;
  end loop;

  foreach v_shop_id in array array[
    current_setting('tokologue.suspended_shop_id')::uuid,
    current_setting('tokologue.deleted_shop_id')::uuid
  ] loop
    v_blocked := false;
    begin
      update public.shops
      set status = 'draft'
      where id = v_shop_id;
    exception when sqlstate 'P0001' then
      v_blocked := true;
    end;
    if not v_blocked then
      reset role;
      raise exception 'FAIL: seller could transition a moderation-state shop back to draft';
    end if;
  end loop;

  reset role;

  select status into v_status
  from public.shops
  where id = current_setting('tokologue.suspended_shop_id')::uuid;
  if v_status <> 'suspended' then
    raise exception 'FAIL: suspended state changed after seller transition attempt';
  end if;

  select status into v_status
  from public.shops
  where id = current_setting('tokologue.deleted_shop_id')::uuid;
  if v_status <> 'deleted' then
    raise exception 'FAIL: deleted state changed after seller transition attempt';
  end if;

  raise notice 'PASS: seller cannot set or remove suspended/deleted states';
end;
$moderation_states$;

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

do $administrative_delete$
declare
  v_account uuid;
  v_trial_started_at timestamptz;
  v_deleted_rows integer;
begin
  select id, trial_started_at
  into v_account, v_trial_started_at
  from public.seller_accounts
  where owner_profile_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

  if v_trial_started_at is null then
    raise exception 'FAIL: expected the first seller account trial to remain started';
  end if;

  begin
    delete from public.seller_accounts
    where id = v_account;
    get diagnostics v_deleted_rows = row_count;

    if v_deleted_rows = 1 then
      raise exception 'Test-only exception: administrative deletion was allowed'
        using errcode = 'P0002';
    else
      raise exception 'FAIL: administrative account deletion was unexpectedly blocked';
    end if;
  exception
    when sqlstate 'P0002' then
      null;
  end;

  if not exists (
    select 1
    from public.seller_accounts
    where id = v_account
      and trial_started_at = v_trial_started_at
  ) then
    raise exception 'FAIL: privileged administrative deletion was blocked or trial changed';
  end if;

  raise notice 'PASS: administrative account deletion remains permitted';
end;
$administrative_delete$;

rollback;
