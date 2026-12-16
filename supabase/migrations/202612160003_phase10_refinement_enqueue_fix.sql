-- Phase 10 refinement fix: the 8-parameter enqueue_seller_notification
-- overload (202612160001) makes existing 6-argument calls ambiguous.
-- Drop the 6-argument overload; the 8-argument form defaults p_shop_id and
-- p_order_id to null, so every existing call site keeps working unchanged.

drop function public.enqueue_seller_notification(uuid, text, text, text, text, text);

revoke execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.enqueue_seller_notification(uuid, text, text, text, text, text, uuid, uuid) to service_role;
