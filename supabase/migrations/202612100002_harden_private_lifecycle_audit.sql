-- Forward-only hardening for Phase 3 private lifecycle records.
-- The original 202612100001 migration is already applied and is not changed.

alter table private.shop_lifecycle_audit enable row level security;
alter table private.shop_lifecycle_audit force row level security;

alter table private.shop_moderation_state enable row level security;
alter table private.shop_moderation_state force row level security;

revoke all on table private.shop_lifecycle_audit
  from public, anon, authenticated;
revoke all on table private.shop_moderation_state
  from public, anon, authenticated;
