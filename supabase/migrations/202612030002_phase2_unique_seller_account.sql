-- Phase 2 (T5): enforce one seller account per seller profile.
--
-- Product rule: each registered seller profile has exactly one seller account.
-- A seller account may own unlimited shops (shops are not constrained here).
--
-- IMPORTANT: this migration fails if existing data already contains duplicate
-- owner_profile_id values. Check first, e.g.:
--   select owner_profile_id, count(*) from public.seller_accounts
--   group by owner_profile_id having count(*) > 1;
-- Resolve any duplicates before applying (staging verification step).

alter table public.seller_accounts
  add constraint seller_accounts_owner_profile_id_key unique (owner_profile_id);