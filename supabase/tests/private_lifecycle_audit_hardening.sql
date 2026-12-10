-- Read-only verification for migration 202612100002_harden_private_lifecycle_audit.sql
-- Run with the staging administrative connection. It does not change objects or data.

do $verify_private_hardening$
declare
  v_relation record;
  v_privilege text;
  v_owner text;
  v_owner_bypass boolean;
  v_function record;
  v_blocked boolean;
begin
  for v_relation in
    select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity,
           pg_get_userbyid(c.relowner) as owner
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'private'
      and c.relname in ('shop_lifecycle_audit', 'shop_moderation_state')
  loop
    if not v_relation.relrowsecurity or not v_relation.relforcerowsecurity then
      raise exception 'FAIL: private.% must have RLS and FORCE RLS',
        v_relation.relname;
    end if;

    if has_table_privilege('anon', v_relation.oid, 'SELECT, INSERT, UPDATE, DELETE')
       or has_table_privilege('authenticated', v_relation.oid, 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'FAIL: anon or authenticated retains direct privileges on private.%',
        v_relation.relname;
    end if;

    if exists (
      select 1
      from pg_class c
      cross join lateral aclexplode(c.relacl) acl
      where c.oid = v_relation.oid
        and acl.grantee = 0
    ) then
      raise exception 'FAIL: PUBLIC retains direct privileges on private.%',
        v_relation.relname;
    end if;

    foreach v_privilege in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE',
                                       'REFERENCES', 'TRIGGER', 'MAINTAIN'] loop
      if has_table_privilege('anon', v_relation.oid, v_privilege)
         or has_table_privilege('authenticated', v_relation.oid, v_privilege) then
        raise exception 'FAIL: % privilege remains on private.% for anon/authenticated',
          v_privilege, v_relation.relname;
      end if;
    end loop;
  end loop;

  if has_schema_privilege('anon', 'private', 'USAGE')
     or has_schema_privilege('authenticated', 'private', 'USAGE') then
    raise exception 'FAIL: application role retains private schema usage';
  end if;

  for v_function in
    select p.oid, p.oid::regprocedure as function_name,
           pg_get_userbyid(p.proowner) as owner,
           p.prosecdef,
           p.proconfig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'record_shop_lifecycle_change',
        'seller_delete_shop',
        'moderate_shop',
        'list_moderation_shops',
        'get_seller_account_trial_status'
      )
  loop
    if not v_function.prosecdef then
      raise exception 'FAIL: function % is not SECURITY DEFINER', v_function.function_name;
    end if;

    if exists (
      select 1
      from pg_proc p
      cross join lateral aclexplode(p.proacl) acl
      where p.oid = v_function.oid
        and acl.grantee = 0
        and acl.privilege_type = 'EXECUTE'
    ) then
      raise exception 'FAIL: PUBLIC retains EXECUTE on function %', v_function.function_name;
    end if;

    select r.rolname, r.rolbypassrls
    into v_owner, v_owner_bypass
    from pg_roles r
    where r.rolname = v_function.owner;

    if not coalesce(v_owner_bypass, false) then
      raise exception 'FAIL: SECURITY DEFINER owner % for % lacks BYPASSRLS',
        v_owner, v_function.function_name;
    end if;

    if not coalesce(v_function.proconfig::text like '%search_path=%', false) then
      raise exception 'FAIL: function % does not pin a search_path',
        v_function.function_name;
    end if;

    if v_function.owner = pg_get_userbyid(
      (select relowner from pg_class where oid = 'private.shop_lifecycle_audit'::regclass)
    ) then
      null;
    elsif v_function.function_name::text like '%record_shop_lifecycle_change%'
       or v_function.function_name::text like '%moderate_shop%' then
      if not has_table_privilege(v_owner, 'private.shop_lifecycle_audit', 'SELECT, INSERT, UPDATE, DELETE')
         or not has_table_privilege(v_owner, 'private.shop_moderation_state', 'SELECT, INSERT, UPDATE, DELETE') then
        raise exception 'FAIL: SECURITY DEFINER owner % lacks private-table privileges for %',
          v_owner, v_function.function_name;
      end if;
    end if;
  end loop;

  if has_function_privilege('anon', 'public.moderate_shop(uuid,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.seller_delete_shop(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.get_seller_account_trial_status(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.list_moderation_shops()', 'EXECUTE') then
    raise exception 'FAIL: anon retains application RPC EXECUTE';
  end if;

  if not has_function_privilege('authenticated', 'public.moderate_shop(uuid,text,text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.seller_delete_shop(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.get_seller_account_trial_status(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.list_moderation_shops()', 'EXECUTE') then
    raise exception 'FAIL: authenticated is missing a required lifecycle/trial RPC grant';
  end if;

  v_blocked := false;
  begin
    set local role anon;
    perform 1 from private.shop_lifecycle_audit limit 1;
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  reset role;
  if not v_blocked then
    raise exception 'FAIL: anon could directly read private.shop_lifecycle_audit';
  end if;

  v_blocked := false;
  begin
    set local role anon;
    perform 1 from private.shop_moderation_state limit 1;
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  reset role;
  if not v_blocked then
    raise exception 'FAIL: anon could directly read private.shop_moderation_state';
  end if;

  v_blocked := false;
  begin
    set local role authenticated;
    perform 1 from private.shop_lifecycle_audit limit 1;
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  reset role;
  if not v_blocked then
    raise exception 'FAIL: authenticated could directly read private.shop_lifecycle_audit';
  end if;

  v_blocked := false;
  begin
    set local role authenticated;
    perform 1 from private.shop_moderation_state limit 1;
  exception when sqlstate '42501' then
    v_blocked := true;
  end;
  reset role;
  if not v_blocked then
    raise exception 'FAIL: authenticated could directly read private.shop_moderation_state';
  end if;

  raise notice 'PASS: private lifecycle and moderation records are protected';
end;
$verify_private_hardening$;
