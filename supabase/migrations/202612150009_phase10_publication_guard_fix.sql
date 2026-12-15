-- Phase 10 fix: the publication-coverage guard is an invoker trigger, so
-- current_user (not session_user) identifies the caller. The previous
-- version also bypassed when session_user = 'postgres', which wrongly
-- allowed SET ROLE authenticated sessions on the admin connection to
-- publish uncovered shops. (Forward fix for 202612150002.)

create or replace function public.guard_shop_publication_coverage()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_trial_started_at timestamptz;
  v_trial_shop_id uuid;
begin
  if current_user = 'postgres'
     or current_user = 'service_role'
     or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  if public.is_platform_moderator() then
    return new;
  end if;

  if TG_OP = 'UPDATE'
     and new.status = 'published'
     and old.status <> 'published' then
    if public.shop_is_covered(new.id) then
      return new;
    end if;

    select a.trial_started_at, a.trial_shop_id
      into v_trial_started_at, v_trial_shop_id
    from public.seller_accounts as a
    where a.id = new.seller_account_id;

    -- First-ever publication starts the trial (handled by the existing
    -- after-update trial trigger).
    if v_trial_started_at is null and v_trial_shop_id is null then
      return new;
    end if;

    raise exception 'This shop does not have an active subscription. Add a plan in Billing before publishing.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_shop_publication_coverage() from public;
revoke execute on function public.guard_shop_publication_coverage() from anon;
revoke execute on function public.guard_shop_publication_coverage() from authenticated;
