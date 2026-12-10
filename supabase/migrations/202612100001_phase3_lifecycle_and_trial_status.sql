-- Phase 3 (Tasks 10-17): seller lifecycle workflows, moderator controls,
-- social-link value validation, and account-level trial status.
--
-- Moderators are trusted through the Supabase Auth app_metadata claim
-- platform_role = "platform_moderator". Only trusted Auth administration can
-- set app_metadata; user-editable user_metadata is deliberately not consulted.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.shop_lifecycle_audit (
  id bigint generated always as identity primary key,
  shop_id uuid not null,
  old_status text not null,
  new_status text not null,
  actor_id uuid,
  reason text,
  changed_at timestamptz not null default now()
);

create index shop_lifecycle_audit_shop_id_changed_at_idx
  on private.shop_lifecycle_audit (shop_id, changed_at desc);

create table private.shop_moderation_state (
  shop_id uuid primary key,
  previous_status text not null,
  suspended_at timestamptz not null default now(),
  moderator_id uuid not null,
  reason text
);

create or replace function public.validate_social_links_safe_values(p_links jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.jsonb_typeof(p_links) is distinct from 'object' then false
    else not exists (
        select 1
        from pg_catalog.jsonb_each(p_links) as item(key, value)
        where item.key not in ('instagram', 'whatsapp', 'twitter', 'facebook', 'tiktok', 'website')
           or pg_catalog.jsonb_typeof(item.value) <> 'string'
           or (
             item.value #>> '{}' <> ''
             and case
               when item.key = 'whatsapp' then
                 item.value #>> '{}' ~ '^[+0-9(). -]+$'
                 and pg_catalog.length(
                   pg_catalog.regexp_replace(item.value #>> '{}', '[^0-9]', '', 'g')
                 ) between 7 and 15
               else
                 item.value #>> '{}' ~* '^https?://(\[[0-9a-f:.]+\]|[^@:[:space:]/?#]+)(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
             end is not true
           )
      )
  end;
$$;

revoke execute on function public.validate_social_links_safe_values(jsonb) from public, anon, authenticated;

create or replace function public.shops_guard_social_links_safe_values()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.validate_social_links_safe_values(new.social_links) then
    raise exception 'Social links must contain only approved, safe values.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function public.shops_guard_social_links_safe_values() from public, anon, authenticated;

create trigger shops_guard_social_links_safe_values
  before insert or update of social_links on public.shops
  for each row execute function public.shops_guard_social_links_safe_values();

alter table public.shops
  add column deleted_at timestamptz;

create or replace function public.shops_prevent_admin_state_misuse()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated'
     and new.status is distinct from old.status
     and (
       old.status in ('suspended', 'deleted')
       or new.status in ('suspended', 'deleted')
     )
  then
    raise exception 'Suspended and deleted states require their authorized workflow.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create or replace function public.shops_guard_deleted_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    if current_user = 'authenticated' and new.status <> 'draft' then
      raise exception 'Sellers must create shops as drafts.'
        using errcode = '42501';
    end if;
    if current_user = 'authenticated' and new.deleted_at is not null then
      raise exception 'Shop deletion timestamps are system managed.'
        using errcode = '42501';
    end if;
    if new.status = 'deleted' and new.deleted_at is null then
      raise exception 'Deleted shops require a deletion timestamp.'
        using errcode = '23514';
    end if;
    if new.status <> 'deleted' and new.deleted_at is not null then
      raise exception 'Only deleted shops may have a deletion timestamp.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if current_user = 'authenticated'
     and new.status = 'deleted'
     and old.status is distinct from 'deleted' then
    raise exception 'Use the authorized shop deletion workflow.'
      using errcode = 'P0001';
  end if;

  if current_user = 'authenticated' and new.deleted_at is distinct from old.deleted_at then
    raise exception 'Shop deletion timestamps are system managed.'
      using errcode = '42501';
  end if;

  if old.status = 'deleted' and new.status <> 'deleted' then
    raise exception 'Deleted shops cannot be restored.'
      using errcode = 'P0001';
  end if;

  if new.status = 'deleted'
     and old.status is distinct from 'deleted'
     and new.deleted_at is null then
    raise exception 'Deleted shops require a deletion timestamp.'
      using errcode = '23514';
  end if;

  if new.status <> 'deleted' and new.deleted_at is not null then
    raise exception 'Only deleted shops may have a deletion timestamp.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.shops_guard_deleted_at() from public, anon, authenticated;

create trigger shops_guard_deleted_at
  before insert or update on public.shops
  for each row execute function public.shops_guard_deleted_at();

create or replace function public.record_shop_lifecycle_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
  v_moderator_id uuid;
begin
  if new.status is distinct from old.status then
    select state.reason, state.moderator_id
      into v_reason, v_moderator_id
    from private.shop_moderation_state as state
    where state.shop_id = new.id;

    insert into private.shop_lifecycle_audit (
      shop_id, old_status, new_status, actor_id, reason
    )
    values (
      new.id,
      old.status,
      new.status,
      coalesce(auth.uid(), v_moderator_id),
      coalesce(v_reason, case
        when new.status = 'deleted' then 'seller deletion workflow'
        when new.status = 'suspended' then 'moderation workflow'
        when old.status = 'suspended' then 'moderation restoration'
        else null
      end)
    );
  end if;
  return new;
end;
$$;

revoke execute on function public.record_shop_lifecycle_change() from public, anon, authenticated;

create trigger shops_record_lifecycle_change
  after update of status on public.shops
  for each row execute function public.record_shop_lifecycle_change();

create or replace function public.is_platform_moderator()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.jwt() -> 'app_metadata' ->> 'platform_role' = 'platform_moderator',
    false
  );
$$;

revoke execute on function public.is_platform_moderator() from public, anon;
grant execute on function public.is_platform_moderator() to authenticated;

create or replace function public.seller_delete_shop(p_shop_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account_id uuid;
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  select shop.seller_account_id, shop.status
    into v_account_id, v_status
  from public.shops as shop
  where shop.id = p_shop_id
  for update;

  if not found then
    raise exception 'Shop not found or inaccessible.'
      using errcode = 'P0002';
  end if;

  if not public.is_seller_account_member(v_account_id, auth.uid()) then
    raise exception 'You are not a member of this shop account.'
      using errcode = '42501';
  end if;

  if v_status in ('deleted', 'suspended') then
    raise exception 'This shop cannot be deleted in its current state.'
      using errcode = 'P0001';
  end if;

  update public.shops
  set status = 'deleted',
      deleted_at = pg_catalog.clock_timestamp()
  where id = p_shop_id;
end;
$$;

revoke execute on function public.seller_delete_shop(uuid) from public, anon;
grant execute on function public.seller_delete_shop(uuid) to authenticated;
revoke delete on public.shops from authenticated;

create or replace function public.moderate_shop(
  p_shop_id uuid,
  p_action text,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_previous_status text;
begin
  if not public.is_platform_moderator() then
    raise exception 'Platform moderator access is required.'
      using errcode = '42501';
  end if;

  select shop.status into v_status
  from public.shops as shop
  where shop.id = p_shop_id
  for update;

  if not found then
    raise exception 'Shop not found.'
      using errcode = 'P0002';
  end if;

  if p_action = 'suspend' then
    if v_status in ('suspended', 'deleted') then
      raise exception 'Only a non-moderated shop can be suspended.'
        using errcode = 'P0001';
    end if;

    insert into private.shop_moderation_state (
      shop_id, previous_status, moderator_id, reason
    )
    values (p_shop_id, v_status, auth.uid(), p_reason);

    update public.shops set status = 'suspended' where id = p_shop_id;
    return;
  end if;

  if p_action = 'restore' then
    if v_status <> 'suspended' then
      raise exception 'Only suspended shops can be restored.'
        using errcode = 'P0001';
    end if;

    select state.previous_status into v_previous_status
    from private.shop_moderation_state as state
    where state.shop_id = p_shop_id
    for update;

    if not found then
      raise exception 'Suspension state is missing; manual review is required.'
        using errcode = 'P0001';
    end if;

    update public.shops set status = v_previous_status where id = p_shop_id;
    delete from private.shop_moderation_state where shop_id = p_shop_id;
    return;
  end if;

  raise exception 'Unsupported moderation action.'
    using errcode = '22023';
end;
$$;

revoke execute on function public.moderate_shop(uuid, text, text) from public, anon;
grant execute on function public.moderate_shop(uuid, text, text) to authenticated;

create or replace function public.list_moderation_shops()
returns table (
  id uuid,
  name text,
  slug text,
  status text,
  published_at timestamptz,
  created_at timestamptz,
  deleted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_moderator() then
    raise exception 'Platform moderator access is required.'
      using errcode = '42501';
  end if;

  return query
  select shop.id, shop.name, shop.slug, shop.status,
         shop.published_at, shop.created_at, shop.deleted_at
  from public.shops as shop
  where shop.status in ('draft', 'published', 'unlisted', 'temporarily_closed', 'suspended', 'deleted')
  order by shop.updated_at desc;
end;
$$;

revoke execute on function public.list_moderation_shops() from public, anon;
grant execute on function public.list_moderation_shops() to authenticated;

create or replace function public.get_seller_account_trial_status(p_account_id uuid)
returns table (
  status text,
  started_at timestamptz,
  ends_at timestamptz,
  days_remaining integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_started_at timestamptz;
  v_ends_at timestamptz;
  v_now timestamptz := pg_catalog.now();
begin
  if auth.uid() is null
     or not public.is_seller_account_member(p_account_id, auth.uid()) then
    raise exception 'Seller account membership is required.'
      using errcode = '42501';
  end if;

  select account.trial_started_at into v_started_at
  from public.seller_accounts as account
  where account.id = p_account_id;

  if not found then
    raise exception 'Seller account not found.'
      using errcode = 'P0002';
  end if;

  if v_started_at is null then
    return query select 'not_started'::text, null::timestamptz, null::timestamptz, null::integer;
    return;
  end if;

  v_ends_at := v_started_at + interval '30 days';
  return query
  select
    case when v_ends_at > v_now then 'active' else 'expired' end,
    v_started_at,
    v_ends_at,
    greatest(0, ceil(extract(epoch from (v_ends_at - v_now)) / 86400))::integer;
end;
$$;

revoke execute on function public.get_seller_account_trial_status(uuid) from public, anon;
grant execute on function public.get_seller_account_trial_status(uuid) to authenticated;
