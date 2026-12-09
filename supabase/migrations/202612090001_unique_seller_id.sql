-- Phase 3 (Task 4): one immutable, public Seller ID per seller account.
--
-- The internal seller_accounts.id remains the primary key and all existing
-- account, membership, and shop relationships remain unchanged.
-- Apply this file through the migration runner as one transaction; its
-- temporary snapshot and trigger handling are not safe as separate commits.

-- Keep account creation and the backfill from racing while the new column and
-- its insert trigger are installed.
lock table public.seller_accounts in access exclusive mode;

create temporary table seller_accounts_before_seller_id_migration
on commit drop
as
select id, to_jsonb(account) as row_data
from public.seller_accounts as account;

alter table public.seller_accounts
  add column seller_id text;

-- A UNIQUE constraint permits multiple NULLs and creates the index used by
-- candidate checks during the backfill.
alter table public.seller_accounts
  add constraint seller_accounts_seller_id_key unique (seller_id);

-- The advisory transaction lock makes candidate checking and assignment
-- sequential across concurrent account inserts. The unique constraint added
-- above remains the final authority.
create or replace function public.generate_seller_id()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seller_id text;
  v_attempt integer;
  v_max_attempts constant integer := 10;
begin
  perform pg_catalog.pg_advisory_xact_lock(172903441, 4);

  for v_attempt in 1..v_max_attempts
  loop
    v_seller_id := 'SEL-' || pg_catalog.upper(
      pg_catalog.substr(
        pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
        1,
        16
      )
    );

    if not exists (
      select 1
      from public.seller_accounts as account
      where account.seller_id = v_seller_id
    ) then
      return v_seller_id;
    end if;
  end loop;

  raise exception 'Could not generate a unique Seller ID after % attempts.', v_max_attempts
    using errcode = 'P0001';
end;
$$;

revoke execute on function public.generate_seller_id() from public;
revoke execute on function public.generate_seller_id() from anon;
revoke execute on function public.generate_seller_id() from authenticated;

create or replace function public.seller_accounts_assign_seller_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.seller_id := public.generate_seller_id();
  return new;
end;
$$;

revoke execute on function public.seller_accounts_assign_seller_id() from public;
revoke execute on function public.seller_accounts_assign_seller_id() from anon;
revoke execute on function public.seller_accounts_assign_seller_id() from authenticated;

create trigger seller_accounts_assign_seller_id
  before insert on public.seller_accounts
  for each row execute function public.seller_accounts_assign_seller_id();

-- Backfill only seller_id. Suppress the existing timestamp trigger so the
-- backfill does not rewrite updated_at for existing seller accounts.
alter table public.seller_accounts
  disable trigger seller_accounts_set_updated_at;

do $$
declare
  v_account record;
begin
  for v_account in
    select id
    from public.seller_accounts
    where seller_id is null
    order by id
  loop
    update public.seller_accounts
    set seller_id = public.generate_seller_id()
    where id = v_account.id
      and seller_id is null;
  end loop;
end;
$$;

alter table public.seller_accounts
  enable trigger seller_accounts_set_updated_at;

-- Verify the backfill changed no pre-existing account fields other than the
-- newly added seller_id column.
do $$
begin
  if exists (
    select 1
    from seller_accounts_before_seller_id_migration as before_migration
    full outer join public.seller_accounts as account
      on account.id = before_migration.id
    where before_migration.id is null
       or account.id is null
       or (to_jsonb(account) - 'seller_id') is distinct from before_migration.row_data
  ) then
    raise exception 'Seller ID backfill changed pre-existing seller account data.';
  end if;

  if exists (
    select 1
    from public.seller_accounts
    where seller_id is null
       or seller_id !~ '^SEL-[0-9A-F]{16}$'
  ) then
    raise exception 'Seller ID backfill produced a missing or invalid Seller ID.';
  end if;
end;
$$;

alter table public.seller_accounts
  alter column seller_id set not null;

alter table public.seller_accounts
  add constraint seller_accounts_seller_id_format_check
  check (seller_id ~ '^SEL-[0-9A-F]{16}$');

create or replace function public.seller_accounts_prevent_seller_id_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.seller_id is distinct from old.seller_id then
    raise exception 'Seller ID cannot be changed once assigned.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.seller_accounts_prevent_seller_id_change() from public;
revoke execute on function public.seller_accounts_prevent_seller_id_change() from anon;
revoke execute on function public.seller_accounts_prevent_seller_id_change() from authenticated;

create trigger seller_accounts_prevent_seller_id_change
  before update on public.seller_accounts
  for each row execute function public.seller_accounts_prevent_seller_id_change();
