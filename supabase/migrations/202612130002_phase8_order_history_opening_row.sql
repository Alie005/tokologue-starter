-- Phase 8 follow-up: opening status-history row for newly created orders.
--
-- 202612130001 backfilled opening rows for pre-existing orders. This trigger
-- gives every order created afterwards (via create_order) the same opening
-- 'pending' history record in the same transaction as the order insert.
-- Idempotent create_order retries insert no new row, so no duplicate can
-- be recorded. The append-only guard from 202612130001 still prevents any
-- later modification of history rows.

create or replace function public.record_order_created_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_status_history (
    order_id, shop_id, previous_status, new_status,
    actor_kind, actor_profile_id, note, created_at
  ) values (
    new.id, new.shop_id, null, new.status, 'system', null, null, new.submitted_at
  );
  return new;
end;
$$;

revoke execute on function public.record_order_created_history() from public;
revoke execute on function public.record_order_created_history() from anon;
revoke execute on function public.record_order_created_history() from authenticated;

create trigger orders_record_created_history
  after insert on public.orders
  for each row execute function public.record_order_created_history();
