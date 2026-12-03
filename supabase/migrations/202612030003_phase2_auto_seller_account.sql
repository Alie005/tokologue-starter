-- Phase 2 (T5 correction): automatic seller-account creation.
--
-- Product rule: each registered seller profile has exactly one seller account,
-- created automatically (no manual registration step). A seller account may own
-- unlimited shops.
--
-- Trigger chain:
--   auth.users insert
--     -> handle_new_user (profiles insert)
--       -> create_default_seller_account (seller_accounts insert)
--         -> add_seller_account_owner_member (owner membership)
--
-- SECURITY DEFINER with a pinned, empty search_path; all objects are fully
-- qualified. Execution is revoked from PUBLIC/anon/authenticated (trigger
-- functions run with the owner's privileges regardless of the caller).
-- The unique constraint on owner_profile_id (202612030002) plus ON CONFLICT
-- make repeated/concurrent creation safe.

create or replace function public.create_default_seller_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.seller_accounts (owner_profile_id, name)
  values (new.id, 'My Seller Account')
  on conflict (owner_profile_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.create_default_seller_account() from public;
revoke execute on function public.create_default_seller_account() from anon;
revoke execute on function public.create_default_seller_account() from authenticated;

create trigger profiles_create_seller_account
  after insert on public.profiles
  for each row execute function public.create_default_seller_account();