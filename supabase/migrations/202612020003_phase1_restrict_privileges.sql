-- Phase 1: explicit table-level privilege restrictions
--
-- The PostgreSQL/Supabase default table ACLs grant extra privileges (REFERENCES,
-- TRIGGER, TRUNCATE, MAINTAIN) to `anon` and `authenticated`. This migration
-- removes everything from `anon` and removes only the unintended privileges from
-- `authenticated`, preserving the intended application grants from
-- 202612020002_phase1_grants.sql. RLS is unchanged and still enforces row access.
--
-- Project-wide default privileges are intentionally NOT altered.
-- Requires PostgreSQL 17+ (MAINTAIN privilege).

-- 1. Revoke all privileges from anon on the four Phase 1 tables.
revoke all privileges on
  public.profiles,
  public.seller_accounts,
  public.seller_account_users,
  public.shops
from anon;

-- 2. Revoke only the unintended privileges from authenticated.
--    (SELECT/INSERT/UPDATE/DELETE grants are left intact.)
revoke truncate, references, trigger, maintain on
  public.profiles,
  public.seller_accounts,
  public.seller_account_users,
  public.shops
from authenticated;