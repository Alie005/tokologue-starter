-- Phase 3 (Task 9): protect publication timestamps and account trial state.
--
-- Authenticated users have table-level INSERT/UPDATE grants, so RLS alone does
-- not protect these system-managed columns. These invoker triggers preserve the
-- existing member RLS policies while preventing sellers from forging publication
-- timestamps, creating published shops directly, resetting account trials, or
-- deleting a trial-started account to create a fresh trial.

create or replace function public.guard_shop_publication_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if TG_OP = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Shops must be created as drafts; publish them explicitly after creation.'
        using errcode = '42501';
    end if;

    if new.published_at is not null then
      raise exception 'Publication timestamps are managed by the publication trigger.'
        using errcode = '42501';
    end if;

    return new;
  end if;

  if new.published_at is distinct from old.published_at then
    raise exception 'Publication timestamps cannot be changed directly.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_shop_publication_fields() from public;
revoke execute on function public.guard_shop_publication_fields() from anon;
revoke execute on function public.guard_shop_publication_fields() from authenticated;

create trigger shops_guard_publication_fields
  before insert or update on public.shops
  for each row execute function public.guard_shop_publication_fields();

create or replace function public.guard_seller_account_trial_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if TG_OP = 'INSERT' and new.trial_started_at is not null then
      raise exception 'Seller trial state is managed by first shop publication.'
        using errcode = '42501';
    elsif TG_OP = 'UPDATE'
       and new.trial_started_at is distinct from old.trial_started_at
    then
      raise exception 'Seller trial state is managed by first shop publication.'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_seller_account_trial_fields() from public;
revoke execute on function public.guard_seller_account_trial_fields() from anon;
revoke execute on function public.guard_seller_account_trial_fields() from authenticated;

create trigger seller_accounts_guard_trial_fields
  before insert or update on public.seller_accounts
  for each row execute function public.guard_seller_account_trial_fields();

create or replace function public.guard_seller_account_trial_deletion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and old.trial_started_at is not null then
    raise exception 'A seller account with a started trial cannot be deleted.'
      using errcode = '42501';
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_seller_account_trial_deletion() from public;
revoke execute on function public.guard_seller_account_trial_deletion() from anon;
revoke execute on function public.guard_seller_account_trial_deletion() from authenticated;

create trigger seller_accounts_guard_trial_deletion
  before delete on public.seller_accounts
  for each row execute function public.guard_seller_account_trial_deletion();
