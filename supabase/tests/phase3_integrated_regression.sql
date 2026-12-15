-- Phase 3 integrated regression: slugs, public lookup, RLS, lifecycle,
-- publication timestamps, trial activation, and protected system fields.
--
-- Run the whole script in one execution from the staging SQL Editor's
-- administrative connection. The test data is rolled back at the end.
-- This script contains no schema changes and no COMMIT.
--
-- Requires the Phase 1/2 identity and RLS migrations and the Phase 3 slug,
-- trial, public lookup, publication-guard, and lifecycle/trial-status
-- migrations to be applied.

begin;

do $phase3_integrated$
declare
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_user_c uuid := gen_random_uuid();
  v_user_d uuid := gen_random_uuid();
  v_user_e uuid := gen_random_uuid();

  v_account_a uuid;
  v_account_b uuid;
  v_account_c uuid;
  v_account_d uuid;
  v_account_e uuid;

  v_shop_primary uuid;
  v_shop_additional uuid;
  v_shop_lifecycle uuid;
  v_shop_b uuid;
  v_shop_admin_published uuid;
  v_shop_existing_fields uuid;
  v_shop_mod_target uuid;
  v_shop_suspended uuid;
  v_shop_deleted uuid;
  v_shop_unlisted uuid;
  v_shop_temporary uuid;
  v_shop_draft uuid;
  v_mod_state_shop_id uuid;

  v_primary_slug text;
  v_custom_slug text;
  v_expected_slug text;
  v_slug_1 text;
  v_slug_2 text;
  v_slug_3 text;
  v_draft_slug text;
  v_unlisted_slug text;
  v_temporary_slug text;
  v_suspended_slug text;
  v_deleted_slug text;

  v_published_at timestamptz;
  v_trial_started_at timestamptz;
  v_trial_a timestamptz;
  v_trial_b timestamptz;
  v_trial_c timestamptz;
  v_trial_status text;
  v_trial_ends_at timestamptz;
  v_days_remaining integer;
  v_status text;
  v_name text;
  v_description text;
  v_social_links jsonb;
  v_seller_id text;
  v_seller_id_after text;

  v_count bigint;
  v_distinct_count bigint;
  v_changed integer;
  v_blocked boolean;
  v_public_count bigint;
  v_helper_active boolean;
  v_direct_select_denied boolean;
  v_helper_execute_denied boolean;
  v_found boolean;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  -- Random auth identities invoke the normal Phase 2 signup trigger chain.
  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p3-' || v_token || '-a@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p3-' || v_token || '-b@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_c, 'p3-' || v_token || '-c@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_d, 'p3-' || v_token || '-d@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_e, 'p3-' || v_token || '-e@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  select id into v_account_c from public.seller_accounts where owner_profile_id = v_user_c;
  select id into v_account_d from public.seller_accounts where owner_profile_id = v_user_d;
  select id into v_account_e from public.seller_accounts where owner_profile_id = v_user_e;

  if v_account_a is null or v_account_b is null or v_account_c is null
     or v_account_d is null or v_account_e is null then
    raise exception 'FAIL: Phase 2 did not create all isolated seller accounts';
  end if;

  if exists (
    select 1
    from public.seller_accounts
    where id in (v_account_a, v_account_b, v_account_c, v_account_d, v_account_e)
      and (seller_id is null or seller_id !~ '^SEL-[0-9A-F]{16}$')
  ) then
    raise exception 'FAIL: an isolated seller account has an invalid Seller ID';
  end if;

  select count(*), count(distinct seller_id)
  into v_count, v_distinct_count
  from public.seller_accounts
  where id in (v_account_a, v_account_b, v_account_c, v_account_d, v_account_e);

  if v_count <> 5 or v_distinct_count <> 5 then
    raise exception 'FAIL: isolated seller accounts do not have distinct Seller IDs';
  end if;

  raise notice 'PASS: isolated users, seller accounts, owner memberships, and Seller IDs';

  -- Draft defaults, nullable description, social-link default, and slug
  -- generation/normalization. Run as the authenticated owner.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  insert into public.shops (seller_account_id, name)
  values (v_account_a, 'Phase3 ' || v_token || ' Hello, World!')
  returning id, slug, status, published_at, social_links
  into v_shop_primary, v_primary_slug, v_status, v_published_at, v_social_links;

  v_expected_slug := 'phase3-' || v_token || '-hello-world';
  if v_primary_slug is distinct from v_expected_slug then
    raise exception 'FAIL: slug normalization expected %, got %', v_expected_slug, v_primary_slug;
  end if;
  if v_status is distinct from 'draft' or v_published_at is not null then
    raise exception 'FAIL: a newly created shop must be a private Draft without published_at';
  end if;
  if v_social_links is distinct from '{}'::jsonb then
    raise exception 'FAIL: social_links did not default to an empty object';
  end if;

  select description into v_description
  from public.shops where id = v_shop_primary;
  if v_description is not null then
    raise exception 'FAIL: description should be nullable and null by default';
  end if;

  select count(*) into v_count
  from public.shops where id = v_shop_primary;
  if v_count <> 1 then
    raise exception 'FAIL: seller could not read its own shop';
  end if;

  update public.shops
  set description = 'Integrated public description',
      social_links = jsonb_build_object(
        'instagram', 'https://instagram.com/' || v_token,
        'website', 'https://example.com'
      )
  where id = v_shop_primary;

  select description into v_description
  from public.shops where id = v_shop_primary;
  if v_description is distinct from 'Integrated public description' then
    raise exception 'FAIL: seller could not update the shop description';
  end if;

  select trial_status.status, trial_status.started_at, trial_status.ends_at,
         trial_status.days_remaining
  into v_trial_status, v_trial_started_at, v_trial_ends_at, v_days_remaining
  from public.get_seller_account_trial_status(v_account_a) as trial_status;
  if v_trial_status is distinct from 'not_started'
     or v_trial_started_at is not null
     or v_trial_ends_at is not null
     or v_days_remaining is not null then
    raise exception 'FAIL: new account trial should be Not started before publication';
  end if;

  -- Invalid keys, values, protocols, and WhatsApp numbers are rejected by the
  -- database validators without changing the existing valid links.
  v_blocked := false;
  begin
    update public.shops
    set social_links = jsonb_build_object(
      'linkedin', 'https://linkedin.com/' || v_token
    )
    where id = v_shop_primary;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: unsupported social-link key was not rejected';
  end if;

  v_blocked := false;
  begin
    update public.shops
    set social_links = '["not", "an", "object"]'::jsonb
    where id = v_shop_primary;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: non-object social_links was not rejected';
  end if;

  v_blocked := false;
  begin
    update public.shops
    set social_links = jsonb_build_object('instagram', 'javascript:alert(1)')
    where id = v_shop_primary;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: unsafe social-link protocol was not rejected';
  end if;

  v_blocked := false;
  begin
    update public.shops
    set social_links = jsonb_build_object('website', 'https://seller:secret@example.com')
    where id = v_shop_primary;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: social-link URL with embedded credentials was accepted';
  end if;

  v_blocked := false;
  begin
    update public.shops
    set social_links = jsonb_build_object('whatsapp', '123')
    where id = v_shop_primary;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: invalid WhatsApp number was not rejected by CHECK';
  end if;

  select social_links into v_social_links
  from public.shops where id = v_shop_primary;
  if v_social_links->>'instagram' is distinct from 'https://instagram.com/' || v_token
     or v_social_links->>'website' is distinct from 'https://example.com' then
    raise exception 'FAIL: rejected social-link updates changed the valid links';
  end if;

  -- Generated duplicate slugs receive numeric suffixes.
  insert into public.shops (seller_account_id, name)
  values (v_account_a, 'Phase3 ' || v_token || ' Duplicate Name')
  returning slug into v_slug_1;

  insert into public.shops (seller_account_id, name)
  values (v_account_a, 'Phase3 ' || v_token || ' Duplicate Name')
  returning slug into v_slug_2;

  insert into public.shops (seller_account_id, name)
  values (v_account_a, 'Phase3 ' || v_token || ' Duplicate Name')
  returning slug into v_slug_3;

  v_expected_slug := 'phase3-' || v_token || '-duplicate-name';
  if v_slug_1 is distinct from v_expected_slug
     or v_slug_2 is distinct from v_expected_slug || '-2'
     or v_slug_3 is distinct from v_expected_slug || '-3'
     or v_slug_1 = v_slug_2
     or v_slug_2 = v_slug_3 then
    raise exception 'FAIL: generated duplicate slugs are not unique and suffixed as expected';
  end if;

  -- Explicit slugs are preserved, unique, and stable after rename.
  v_custom_slug := 'phase3-' || v_token || '-custom';
  insert into public.shops (seller_account_id, name, slug)
  values (v_account_a, 'Custom Name ' || v_token, v_custom_slug);

  update public.shops
  set name = 'Renamed Custom Shop ' || v_token
  where seller_account_id = v_account_a
    and slug = v_custom_slug
  returning slug into v_primary_slug;

  if v_primary_slug is distinct from v_custom_slug then
    raise exception 'FAIL: renaming changed an explicitly supplied slug';
  end if;

  v_blocked := false;
  begin
    insert into public.shops (seller_account_id, name, slug)
    values (v_account_a, 'Duplicate Explicit ' || v_token, v_custom_slug);
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: duplicate explicit slug was not rejected by unique constraint';
  end if;

  update public.shops
  set name = 'Renamed Draft ' || v_token,
      description = 'Edited while still private'
  where id = v_shop_primary
  returning slug, status, published_at
  into v_primary_slug, v_status, v_published_at;

  if v_primary_slug is distinct from 'phase3-' || v_token || '-hello-world'
     or v_status is distinct from 'draft'
     or v_published_at is not null then
    raise exception 'FAIL: Draft edit changed slug, status, or publication timestamp';
  end if;

  v_blocked := false;
  begin
    update public.shops
    set slug = 'phase3-' || v_token || '-illegal-change'
    where id = v_shop_primary;
  exception when sqlstate 'P0001' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: changing an existing shop slug was not rejected';
  end if;

  -- Multiple independent shops can belong to one seller account.
  insert into public.shops (seller_account_id, name)
  values
    (v_account_a, 'Phase3 ' || v_token || ' Volume One'),
    (v_account_a, 'Phase3 ' || v_token || ' Volume Two'),
    (v_account_a, 'Phase3 ' || v_token || ' Volume Three'),
    (v_account_a, 'Phase3 ' || v_token || ' Volume Four'),
    (v_account_a, 'Phase3 ' || v_token || ' Volume Five');

  select count(*) into v_count
  from public.shops
  where seller_account_id = v_account_a
    and name like 'Phase3 ' || v_token || ' Volume %';

  if v_count <> 5 then
    raise exception 'FAIL: one seller account could not own multiple shops';
  end if;

  -- Account display-name changes do not change Seller ID; Seller ID itself
  -- remains immutable.
  select seller_id into v_seller_id
  from public.seller_accounts where id = v_account_a;

  update public.seller_accounts
  set name = 'Renamed Account ' || v_token
  where id = v_account_a;

  v_blocked := false;
  begin
    update public.seller_accounts
    set seller_id = case
      when v_seller_id = 'SEL-0000000000000000' then 'SEL-0000000000000001'
      else 'SEL-0000000000000000'
    end
    where id = v_account_a;
  exception when sqlstate 'P0001' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller was able to change the account Seller ID';
  end if;

  select seller_id into v_seller_id_after
  from public.seller_accounts where id = v_account_a;
  if v_seller_id_after is distinct from v_seller_id then
    raise exception 'FAIL: account display-name editing changed Seller ID';
  end if;

  reset role;
  raise notice 'PASS: slug rules, shop fields, Draft editing, and multiple shops';

  -- Admin-created fixtures for all lifecycle states and the second account.
  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Draft ' || v_token, 'phase3-' || v_token || '-draft', 'draft')
  returning id, slug into v_shop_draft, v_draft_slug;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Unlisted ' || v_token, 'phase3-' || v_token || '-unlisted', 'unlisted')
  returning id, slug into v_shop_unlisted, v_unlisted_slug;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Temporary ' || v_token, 'phase3-' || v_token || '-temporary', 'temporarily_closed')
  returning id, slug into v_shop_temporary, v_temporary_slug;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Moderation Target ' || v_token, 'phase3-' || v_token || '-moderation-target', 'draft')
  returning id into v_shop_mod_target;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Suspended ' || v_token, 'phase3-' || v_token || '-suspended', 'suspended')
  returning id, slug into v_shop_suspended, v_suspended_slug;

  insert into public.shops (seller_account_id, name, slug, status, deleted_at)
  values (
    v_account_a,
    'Deleted ' || v_token,
    'phase3-' || v_token || '-deleted',
    'deleted',
    now()
  )
  returning id, slug into v_shop_deleted, v_deleted_slug;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Lifecycle ' || v_token, 'phase3-' || v_token || '-lifecycle', 'draft')
  returning id into v_shop_lifecycle;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_a, 'Additional ' || v_token, 'phase3-' || v_token || '-additional', 'draft')
  returning id into v_shop_additional;

  insert into public.shops (seller_account_id, name, slug, status)
  values (v_account_b, 'Member Publish ' || v_token, 'phase3-' || v_token || '-member-publish', 'draft')
  returning id into v_shop_b;

  -- Seller-allowed lifecycle transitions work; invalid values fail through
  -- the status CHECK constraint.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  update public.shops set status = 'unlisted' where id = v_shop_lifecycle;
  update public.shops set status = 'temporarily_closed' where id = v_shop_lifecycle;
  update public.shops set status = 'draft' where id = v_shop_lifecycle;

  v_blocked := false;
  begin
    update public.shops set status = 'invalid_state' where id = v_shop_lifecycle;
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: an invalid lifecycle state was not rejected by CHECK';
  end if;

  -- Sellers cannot set Suspended or Deleted.
  foreach v_status in array array['suspended', 'deleted'] loop
    v_blocked := false;
    begin
      update public.shops set status = v_status where id = v_shop_mod_target;
    exception when sqlstate 'P0001' then
      v_blocked := true;
    end;
    if not v_blocked then
      raise exception 'FAIL: seller could set moderation state %', v_status;
    end if;
  end loop;

  -- Sellers cannot transition from either moderation state.
  foreach v_mod_state_shop_id in array array[v_shop_suspended, v_shop_deleted] loop
    v_blocked := false;
    begin
      update public.shops set status = 'draft' where id = v_mod_state_shop_id;
    exception when sqlstate 'P0001' then
      v_blocked := true;
    end;
    if not v_blocked then
      raise exception 'FAIL: seller could remove a moderation state';
    end if;
  end loop;

  reset role;

  if (select status from public.shops where id = v_shop_mod_target) is distinct from 'draft'
     or (select status from public.shops where id = v_shop_suspended) is distinct from 'suspended'
     or (select status from public.shops where id = v_shop_deleted) is distinct from 'deleted' then
    raise exception 'FAIL: a blocked seller moderation attempt changed a shop state';
  end if;

  raise notice 'PASS: sellers cannot set or remove Suspended/Deleted states';

  -- The moderator RPC rejects ordinary authenticated sellers, but permits
  -- the trusted Auth app_metadata moderator claim and restores prior status.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  v_blocked := false;
  begin
    perform public.moderate_shop(v_shop_mod_target, 'suspend', 'Unauthorized regression attempt');
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: ordinary authenticated seller invoked shop moderation';
  end if;
  reset role;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object(
      'sub', v_user_a::text,
      'role', 'authenticated',
      'app_metadata', jsonb_build_object('platform_role', 'platform_moderator')
    )::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  perform public.moderate_shop(v_shop_mod_target, 'suspend', 'Integrated moderator regression');
  select count(*) into v_count
  from public.list_moderation_shops()
  where id = v_shop_mod_target and status = 'suspended';
  if v_count <> 1 then
    raise exception 'FAIL: moderator suspension did not make the shop visible in moderator listing';
  end if;

  perform public.moderate_shop(v_shop_mod_target, 'restore', 'Integrated restore regression');
  reset role;

  if (select status from public.shops where id = v_shop_mod_target) is distinct from 'draft'
     or (
       select count(*) from private.shop_lifecycle_audit
       where shop_id = v_shop_mod_target
         and old_status = 'draft'
         and new_status = 'suspended'
         and reason = 'Integrated moderator regression'
     ) <> 1 then
    raise exception 'FAIL: moderator restore did not restore prior status and retain its audit event';
  end if;

  raise notice 'PASS: moderator-only suspension, restoration, and audit';

  -- Account isolation: B cannot read/update A's shops or account, nor insert
  -- into A's account. B can read its own shop. Owner B adds E as a member.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;

  select count(*) into v_count from public.shops where id = v_shop_primary;
  if v_count <> 0 then
    raise exception 'FAIL: Seller B could read Seller A shop';
  end if;

  select count(*) into v_count from public.seller_accounts where id = v_account_a;
  if v_count <> 0 then
    raise exception 'FAIL: Seller B could read Seller A account';
  end if;

  v_blocked := false;
  begin
    perform public.get_seller_account_trial_status(v_account_a);
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Seller B could inspect Seller A trial status';
  end if;

  update public.shops set name = 'Cross-account modification' where id = v_shop_primary;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then
    raise exception 'FAIL: Seller B could update Seller A shop';
  end if;

  update public.seller_accounts set name = 'Cross-account modification'
  where id = v_account_a;
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then
    raise exception 'FAIL: Seller B could update Seller A account';
  end if;

  v_blocked := false;
  begin
    insert into public.shops (seller_account_id, name)
    values (v_account_a, 'Cross-account insert ' || v_token);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: Seller B could insert a shop into Seller A account';
  end if;

  select count(*) into v_count from public.shops where id = v_shop_b;
  if v_count <> 1 then
    raise exception 'FAIL: Seller B could not read its own shop';
  end if;

  insert into public.seller_account_users (seller_account_id, profile_id, role)
  values (v_account_b, v_user_e, 'member');

  reset role;
  raise notice 'PASS: seller account isolation and owner-managed membership';

  -- Draft editing and attempted system-field forgery do not activate or
  -- manipulate a trial.
  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_a;
  if v_trial_started_at is not null then
    raise exception 'FAIL: fixture setup unexpectedly started Seller A trial';
  end if;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  update public.shops
  set name = 'Edited before publication ' || v_token,
      description = 'Private draft description'
  where id = v_shop_primary
  returning status, published_at into v_status, v_published_at;

  if v_status is distinct from 'draft' or v_published_at is not null then
    raise exception 'FAIL: editing a Draft published it or set published_at';
  end if;

  select public.is_seller_account_trial_active(v_account_a) into v_helper_active;
  if v_helper_active then
    raise exception 'FAIL: Draft creation/editing activated the account trial';
  end if;

  v_blocked := false;
  begin
    update public.shops set published_at = now() where id = v_shop_primary;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller directly changed published_at';
  end if;

  v_blocked := false;
  begin
    insert into public.shops (seller_account_id, name, status, published_at)
    values (v_account_a, 'Forged timestamp ' || v_token, 'draft', now());
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller inserted a forged published_at value';
  end if;

  v_blocked := false;
  begin
    insert into public.shops (seller_account_id, name, status)
    values (v_account_a, 'Direct Published insert ' || v_token, 'published');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller directly inserted a Published shop';
  end if;

  v_blocked := false;
  begin
    update public.seller_accounts
    set trial_started_at = now()
    where id = v_account_a;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller forged trial_started_at before publication';
  end if;

  v_blocked := false;
  begin
    insert into public.seller_accounts (owner_profile_id, name, trial_started_at)
    values (v_user_a, 'Forged trial account ' || v_token, now());
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller inserted a forged trial_started_at value';
  end if;

  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_a;
  if v_trial_started_at is not null then
    raise exception 'FAIL: rejected trial forgery changed the account trial';
  end if;

  -- Pre-trial account deletion is allowed for its authorized owner.
  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_d;
  if v_trial_started_at is not null then
    raise exception 'FAIL: pre-trial deletion fixture already has a trial';
  end if;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_d::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_d::text, true);
  set local role authenticated;

  delete from public.seller_accounts where id = v_account_d;
  get diagnostics v_changed = row_count;
  reset role;

  if v_changed <> 1 or exists (
    select 1 from public.seller_accounts where id = v_account_d
  ) then
    raise exception 'FAIL: owner could not delete an account before trial activation';
  end if;

  raise notice 'PASS: Draft privacy, protected system fields, and pre-trial account deletion';

  -- First authorized Draft-to-Published transition starts published_at and
  -- the account-level trial once, without changing the stable slug.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = v_shop_primary and status = 'draft'
  returning published_at, slug into v_published_at, v_primary_slug;
  get diagnostics v_changed = row_count;
  reset role;

  select trial_started_at into v_trial_a
  from public.seller_accounts where id = v_account_a;

  if v_changed <> 1 or v_published_at is null or v_trial_a is null then
    raise exception 'FAIL: first publication did not set published_at and start trial';
  end if;
  if v_trial_a is distinct from v_published_at then
    raise exception 'FAIL: first account trial timestamp does not match first publication';
  end if;
  if v_primary_slug is distinct from 'phase3-' || v_token || '-hello-world' then
    raise exception 'FAIL: publication changed the stable slug';
  end if;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  select trial_status.status, trial_status.started_at, trial_status.ends_at,
         trial_status.days_remaining
  into v_trial_status, v_trial_started_at, v_trial_ends_at, v_days_remaining
  from public.get_seller_account_trial_status(v_account_a) as trial_status;

  if v_trial_status is distinct from 'active'
     or v_trial_started_at is distinct from v_trial_a
     or v_trial_ends_at is distinct from v_trial_a + interval '28 days'
     or v_days_remaining is null
     or v_days_remaining < 1
     or v_days_remaining > 28 then
    reset role;
    raise exception 'FAIL: trial status, exact 28-day end, or remaining days are incorrect';
  end if;
  reset role;

  -- Once published, sellers cannot clear the now-non-null timestamp.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  v_blocked := false;
  begin
    update public.shops set published_at = null where id = v_shop_primary;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller cleared a non-null published_at value';
  end if;

  reset role;

  -- Repeated publication is a conditional no-op; unlisting, temporary closure,
  -- and republishing preserve publication/trial timestamps.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = v_shop_primary and status = 'draft';
  get diagnostics v_changed = row_count;
  if v_changed <> 0 then
    raise exception 'FAIL: repeated publication was not a no-op';
  end if;

  update public.shops set status = 'unlisted' where id = v_shop_primary;
  update public.shops set status = 'temporarily_closed' where id = v_shop_primary;
  update public.shops set status = 'published' where id = v_shop_primary;
  update public.shops
  set name = 'Published renamed ' || v_token
  where id = v_shop_primary
  returning published_at, slug into v_published_at, v_primary_slug;

  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_a;

  if v_published_at is distinct from v_trial_a
     or v_trial_started_at is distinct from v_trial_a
     or v_primary_slug is distinct from 'phase3-' || v_token || '-hello-world' then
    raise exception 'FAIL: republishing or renaming reset timestamps or slug';
  end if;

  -- Phase 10: under the 28-day trial rules only the first published shop is
  -- trial-covered, so the additional shop carries a paid subscription.
  insert into public.shop_subscriptions (
    shop_id, seller_account_id, arrangement, billing_period_months, status,
    coverage_start, coverage_end, grace_end
  ) values (
    v_shop_additional, v_account_a, 'individual', 1, 'active',
    pg_catalog.now() - interval '1 day',
    pg_catalog.now() + interval '29 days',
    pg_catalog.now() + interval '32 days'
  );

  -- A second shop under the same account does not restart the trial.
  -- Renaming/deleting it also leaves account trial eligibility unchanged.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = v_shop_additional and status = 'draft'
  returning published_at into v_published_at;
  get diagnostics v_changed = row_count;

  update public.shops
  set name = 'Additional renamed ' || v_token
  where id = v_shop_additional;

  v_blocked := false;
  begin
    delete from public.shops where id = v_shop_additional;
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller directly deleted a shop instead of using the soft-delete workflow';
  end if;

  v_blocked := false;
  begin
    update public.shops set status = 'deleted' where id = v_shop_additional;
  exception when sqlstate 'P0001' then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller directly transitioned a shop to Deleted';
  end if;

  perform public.seller_delete_shop(v_shop_additional);
  reset role;

  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_a;

  if v_changed <> 1 or v_published_at is null
     or v_trial_started_at is distinct from v_trial_a
     or not exists (
       select 1 from public.shops
       where id = v_shop_additional
         and status = 'deleted'
         and deleted_at is not null
         and slug = 'phase3-' || v_token || '-additional'
     ) then
    raise exception 'FAIL: additional publication/rename/delete restarted the account trial';
  end if;

  -- A separate account receives its own first trial. Non-owner member E
  -- publishes its Draft shop using the authorized UPDATE workflow.
  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_b;
  if v_trial_started_at is not null then
    raise exception 'FAIL: second account trial started before its first publication';
  end if;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_e::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_e::text, true);
  set local role authenticated;

  update public.shops
  set status = 'published'
  where id = v_shop_b and status = 'draft'
  returning published_at into v_published_at;
  get diagnostics v_changed = row_count;
  reset role;

  select trial_started_at into v_trial_b
  from public.seller_accounts where id = v_account_b;
  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_e;
  select trial_started_at into v_trial_a
  from public.seller_accounts where id = v_account_a;

  if v_changed <> 1 or v_published_at is null
     or v_trial_b is distinct from v_published_at then
    raise exception 'FAIL: member publication did not start the owning account trial';
  end if;
  if v_trial_started_at is not null then
    raise exception 'FAIL: publication started the member''s unrelated account trial';
  end if;
  if v_trial_a is null then
    raise exception 'FAIL: publication under another account changed the first account trial';
  end if;

  raise notice 'PASS: first publication, timestamps, account isolation, and one-time trials';

  -- Privileged/admin direct Published insertion remains a separate path. The
  -- authenticated guard forbids sellers from using this path.
  insert into public.shops (seller_account_id, name, slug, status)
  values (
    v_account_c,
    'Admin published ' || v_token,
    'phase3-' || v_token || '-admin-published',
    'published'
  )
  returning id, published_at into v_shop_admin_published, v_published_at;

  select trial_started_at into v_trial_c
  from public.seller_accounts where id = v_account_c;

  if v_published_at is null or v_trial_c is distinct from v_published_at then
    raise exception 'FAIL: privileged Published insert did not set timestamp and account trial';
  end if;

  -- Existing-record fields remain present. The BEFORE INSERT publication
  -- trigger may replace the supplied timestamp with now(); this test asserts
  -- non-nullity, as the original regression did.
  insert into public.shops (
    seller_account_id, name, slug, status, description, social_links, published_at
  )
  values (
    v_account_a,
    'Existing fields ' || v_token,
    'phase3-' || v_token || '-existing-fields',
    'published',
    'Existing description',
    jsonb_build_object('twitter', 'https://twitter.com/' || v_token),
    now() - interval '1 day'
  )
  returning id, name, slug, status, description, social_links, published_at
  into v_shop_existing_fields, v_name, v_primary_slug, v_status,
       v_description, v_social_links, v_published_at;

  if v_name is distinct from 'Existing fields ' || v_token
     or v_primary_slug is distinct from 'phase3-' || v_token || '-existing-fields'
     or v_status is distinct from 'published'
     or v_description is distinct from 'Existing description'
     or v_social_links->>'twitter' is distinct from 'https://twitter.com/' || v_token
     or v_published_at is null then
    raise exception 'FAIL: existing shop fields or non-null publication timestamp were not retained';
  end if;

  -- Trial helper active/expired behavior and EXECUTE grants.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  select public.is_seller_account_trial_active(v_account_a) into v_helper_active;
  if not v_helper_active then
    raise exception 'FAIL: trial should be active within 30 days of first publication';
  end if;

  if not has_function_privilege(
    'authenticated', 'public.is_seller_account_trial_active(uuid)', 'EXECUTE'
  ) then
    raise exception 'FAIL: authenticated is missing trial-helper EXECUTE';
  end if;
  if has_function_privilege(
    'anon', 'public.is_seller_account_trial_active(uuid)', 'EXECUTE'
  ) then
    raise exception 'FAIL: anon has trial-helper EXECUTE';
  end if;

  reset role;

  update public.seller_accounts
  set trial_started_at = now() - interval '31 days',
      trial_ends_at = null,
      trial_shop_id = null
  where id = v_account_a;

  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  select public.is_seller_account_trial_active(v_account_a) into v_helper_active;
  if v_helper_active then
    raise exception 'FAIL: trial should be inactive after 30 days';
  end if;

  select trial_status.status, trial_status.started_at, trial_status.ends_at,
         trial_status.days_remaining
  into v_trial_status, v_trial_started_at, v_trial_ends_at, v_days_remaining
  from public.get_seller_account_trial_status(v_account_a) as trial_status;
  if v_trial_status is distinct from 'expired'
     or v_trial_started_at is null
     or v_trial_ends_at is distinct from v_trial_started_at + interval '30 days'
     or v_days_remaining is distinct from 0 then
    reset role;
    raise exception 'FAIL: expired trial status or end boundary is incorrect';
  end if;

  reset role;

  update public.seller_accounts
  set trial_started_at = v_trial_a
  where id = v_account_a;

  -- Phase 10 fixture cleanup: remove the paid subscription inserted above
  -- so the privileged account DELETE below is not blocked by its FK.
  delete from public.shop_subscriptions where shop_id = v_shop_additional;

  -- Privileged/admin DELETE is allowed by the trigger. A sentinel exception
  -- rolls back this test DELETE within its PL/pgSQL subtransaction.
  select trial_started_at into v_trial_started_at
  from public.seller_accounts where id = v_account_a;

  v_blocked := false;
  begin
    delete from public.seller_accounts where id = v_account_a;
    get diagnostics v_changed = row_count;

    if v_changed = 1 then
      raise exception 'Expected rollback of administrative test delete'
        using errcode = 'P0002';
    end if;

    raise exception 'FAIL: administrative account DELETE affected no row'
      using errcode = 'P0001';
  exception
    when sqlstate 'P0002' then
      v_blocked := true;
  end;

  if not v_blocked or not exists (
    select 1 from public.seller_accounts
    where id = v_account_a and trial_started_at = v_trial_started_at
  ) then
    raise exception 'FAIL: privileged account deletion was blocked or test rollback failed';
  end if;

  raise notice 'PASS: privileged publication path, trial helper, and administrative deletion';

  -- Exact public API shape: no account ID, Seller ID, status, trial, or other
  -- private columns can be returned by this function.
  if pg_get_function_result(
       'public.get_published_shop_by_slug(text)'::regprocedure
     ) is distinct from
       'TABLE(name text, slug text, description text, social_links jsonb)' then
    raise exception 'FAIL: public lookup result does not contain exactly the approved fields';
  end if;

  if not has_function_privilege(
       'anon', 'public.get_published_shop_by_slug(text)', 'EXECUTE'
     ) then
    raise exception 'FAIL: anon cannot execute the public shop lookup';
  end if;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', 'anonymous', true);
  set local role anon;

  v_direct_select_denied := false;
  begin
    perform 1 from public.shops limit 1;
  exception when sqlstate '42501' then
    v_direct_select_denied := true;
  end;
  if not v_direct_select_denied then
    raise exception 'FAIL: anon can directly SELECT from public.shops';
  end if;

  v_direct_select_denied := false;
  begin
    perform 1 from public.seller_accounts limit 1;
  exception when sqlstate '42501' then
    v_direct_select_denied := true;
  end;
  if not v_direct_select_denied then
    raise exception 'FAIL: anon can directly SELECT from public.seller_accounts';
  end if;

  v_direct_select_denied := false;
  begin
    perform 1 from private.shop_lifecycle_audit limit 1;
  exception when sqlstate '42501' then
    v_direct_select_denied := true;
  end;
  if not v_direct_select_denied then
    raise exception 'FAIL: anon can directly SELECT from private.shop_lifecycle_audit';
  end if;

  v_direct_select_denied := false;
  begin
    perform 1 from private.shop_moderation_state limit 1;
  exception when sqlstate '42501' then
    v_direct_select_denied := true;
  end;
  if not v_direct_select_denied then
    raise exception 'FAIL: anon can directly SELECT from private.shop_moderation_state';
  end if;

  select p.name, p.slug, p.description, p.social_links
  into v_name, v_primary_slug, v_description, v_social_links
  from public.get_published_shop_by_slug(
    'phase3-' || v_token || '-hello-world'
  ) as p;
  v_found := found;

  if not v_found
     or v_name is distinct from 'Published renamed ' || v_token
     or v_primary_slug is distinct from 'phase3-' || v_token || '-hello-world'
     or v_description is distinct from 'Private draft description'
     or v_social_links->>'instagram' is distinct from 'https://instagram.com/' || v_token
     or v_social_links->>'website' is distinct from 'https://example.com' then
    raise exception 'FAIL: anonymous lookup returned incorrect approved shop fields';
  end if;

  -- Public visibility checks use only the public RPC while current_user is anon.
  select count(*) into v_public_count
  from public.get_published_shop_by_slug(v_draft_slug);
  if v_public_count <> 0 then
    raise exception 'FAIL: existing Draft fixture was publicly accessible';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(v_unlisted_slug);
  if v_public_count <> 0 then
    raise exception 'FAIL: existing Unlisted fixture was publicly accessible';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(v_temporary_slug);
  if v_public_count <> 0 then
    raise exception 'FAIL: existing Temporarily closed fixture was publicly accessible';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(v_suspended_slug);
  if v_public_count <> 0 then
    raise exception 'FAIL: existing Suspended fixture was publicly accessible';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(v_deleted_slug);
  if v_public_count <> 0 then
    raise exception 'FAIL: existing Deleted fixture was publicly accessible';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug('phase3-' || v_token || '-does-not-exist');
  if v_public_count <> 0 then
    raise exception 'FAIL: lookup returned a nonexistent shop';
  end if;

  select count(*) into v_public_count
  from public.get_published_shop_by_slug(upper('phase3-' || v_token || '-hello-world'));
  if v_public_count <> 0 then
    raise exception 'FAIL: public lookup did not use exact slug matching';
  end if;

  v_helper_execute_denied := false;
  begin
    perform public.is_seller_account_trial_active(v_account_a);
  exception when insufficient_privilege then
    v_helper_execute_denied := true;
  end;
  if not v_helper_execute_denied then
    raise exception 'FAIL: anon can execute the account trial helper';
  end if;

  reset role;

  if current_user <> session_user then
    raise exception 'FAIL: RESET ROLE did not restore the administrative connection';
  end if;

  -- Inspect internal fixture states only after leaving the anon role.
  if (select status from public.shops where id = v_shop_draft) is distinct from 'draft'
     or (select status from public.shops where id = v_shop_unlisted) is distinct from 'unlisted'
     or (select status from public.shops where id = v_shop_temporary) is distinct from 'temporarily_closed'
     or (select status from public.shops where id = v_shop_suspended) is distinct from 'suspended'
     or (select status from public.shops where id = v_shop_deleted) is distinct from 'deleted' then
    raise exception 'FAIL: a non-Published lookup fixture has an unexpected lifecycle state';
  end if;

  raise notice 'PASS: anon direct SELECT denied; public lookup returns only exact Published-shop fields';

  -- Authenticated owner cannot reset a started trial or delete its account.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text,
    true
  );
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  v_blocked := false;
  begin
    update public.seller_accounts
    set trial_started_at = null
    where id = v_account_a;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller reset a started trial';
  end if;

  v_blocked := false;
  begin
    delete from public.seller_accounts where id = v_account_a;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller deleted an account after its trial started';
  end if;

  v_blocked := false;
  begin
    perform 1 from private.shop_lifecycle_audit limit 1;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: authenticated seller can directly read private.shop_lifecycle_audit';
  end if;

  v_blocked := false;
  begin
    perform 1 from private.shop_moderation_state limit 1;
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: authenticated seller can directly read private.shop_moderation_state';
  end if;

  reset role;

  if not exists (
    select 1 from public.seller_accounts
    where id = v_account_a and trial_started_at = v_trial_a
  ) then
    raise exception 'FAIL: blocked trial reset/deletion changed the account';
  end if;

  raise notice 'PASS: started trial cannot be reset or removed by its seller';
  raise notice 'PASS: integrated Phase 3 SQL regression completed; fixture changes will be rolled back';
end;
$phase3_integrated$;

rollback;
