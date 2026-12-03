-- Phase 1: reproducible table-level grants
--
-- Grants only the table privileges required by the Phase 1 RLS policies, for the
-- `authenticated` role only. RLS remains the row-level gate: these grants let a
-- statement run, but rows are still filtered by the policies in
-- 202612020001_phase1_identity_shops.sql. No privileges are granted to `anon`.
--
-- Grant matrix (aligned to existing policies):
--   profiles            SELECT, INSERT, UPDATE        (select/insert/update own; no delete policy)
--   seller_accounts     SELECT, INSERT, UPDATE, DELETE (select by member; insert/update/delete by owner)
--   seller_account_users SELECT, INSERT, DELETE       (select member; insert/delete owner; no update policy)
--   shops               SELECT, INSERT, UPDATE, DELETE (all member)
--
-- Intentionally NOT granted: TRUNCATE, REFERENCES, TRIGGER, and any privilege to
-- `anon`. No sequence grants are needed (UUID primary keys).

grant select, insert, update on public.profiles to authenticated;

grant select, insert, update, delete on public.seller_accounts to authenticated;

grant select, insert, delete on public.seller_account_users to authenticated;

grant select, insert, update, delete on public.shops to authenticated;