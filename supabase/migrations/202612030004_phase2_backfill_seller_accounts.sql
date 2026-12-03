-- Phase 2 (T5 follow-up): backfill seller accounts for pre-existing profiles.
--
-- New profiles receive a seller account automatically via the
-- profiles_create_seller_account trigger. Profiles created before that trigger
-- was installed were not backfilled. This migration creates exactly one seller
-- account for every profile that does not already own one.
--
-- The existing AFTER INSERT trigger on public.seller_accounts
-- (add_seller_account_owner_member) creates the owner membership for each
-- backfilled account. The unique constraint on owner_profile_id plus
-- ON CONFLICT make the backfill idempotent and duplicate-safe.
--
-- Runs once through the migration system; the logic itself is safe to re-run.

insert into public.seller_accounts (owner_profile_id, name)
select p.id, 'My Seller Account'
from public.profiles p
where not exists (
  select 1 from public.seller_accounts a
  where a.owner_profile_id = p.id
)
on conflict (owner_profile_id) do nothing;