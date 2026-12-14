-- Phase 9: Guest tracking security, lifecycle, and customer-action tests.
--
-- Run the whole script in one execution from the staging administrative
-- connection. Test data is rolled back at the end. No schema changes, no
-- COMMIT. Concurrent reissue behaviour is covered separately by
-- phase9_concurrency.ps1 (parallel CLI sessions).
--
-- Requires migrations through 202612140002_phase9_tracking_resolution.sql.

begin;

create or replace function pg_temp.make_order9(
  p_key text, p_slug text, p_name text, p_phone text,
  p_method text, p_details jsonb, p_items jsonb, p_ack boolean default false
)
returns table (
  order_id uuid, order_reference text, total_minor bigint,
  status text, tracking_token text
)
language plpgsql
as $$
begin
  set local role anon;
  return query select * from public.create_order(
    p_key, p_slug, p_name, p_phone, p_method, p_details, p_items, p_ack
  );
  reset role;
end;
$$;

create or replace function pg_temp.sign_in(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end;
$$;

create or replace function pg_temp.sign_out()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
end;
$$;

do $phase9$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_account_a uuid;
  v_account_b uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_shop_a uuid := gen_random_uuid();
  v_slug_a text;
  v_shop_b uuid := gen_random_uuid();
  v_slug_b text;
  v_p_tracked uuid := gen_random_uuid();
  v_p_untracked uuid := gen_random_uuid();
  v_o1 uuid; v_o1_ref text; v_o1_token text; v_total bigint; v_status text;
  v_o2 uuid; v_o2_ref text; v_o2_token text;
  v_o3 uuid; v_o3_ref text; v_o3_token text;
  v_o4 uuid; v_o4_ref text; v_o4_token text;
  v_hash text;
  v_count bigint;
  v_qty integer;
  v_err text;
  v_tracking jsonb;
  v_result jsonb;
  v_detail jsonb;
  v_new_token text;
  v_replay_token text;
  v_replay_ref text;
  v_dummy bigint;
  v_report_id uuid;
  v_status2 text;
  v_i integer;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_a := 'phase9-a-' || v_token;
  v_slug_b := 'phase9-b-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p9-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p9-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  if v_account_a is null or v_account_b is null then
    raise exception 'Phase 2 did not create isolated seller accounts.';
  end if;

  update public.seller_accounts
  set trial_started_at = pg_catalog.now()
  where id in (v_account_a, v_account_b);

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Phase9 Category ' || v_token, 'phase9-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_shop_a, v_account_a, 'Phase9 Shop A ' || v_token, v_slug_a, 'published', 'Shop A', '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_b, v_account_b, 'Phase9 Shop B ' || v_token, v_slug_b, 'published', 'Shop B', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p_tracked, v_shop_a, 'Phase9 Tracked ' || v_token, 'Tracked', 2000, v_category, 'published'),
    (v_p_untracked, v_shop_a, 'Phase9 Untracked ' || v_token, 'Untracked', 3000, null, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_a, v_p_tracked, null, true, 20, true),
    (gen_random_uuid(), v_shop_a, v_p_untracked, null, false, null, false);

  -- =========================================================================
  -- 1. Issuance at creation: format, hash-only storage, one active token
  -- =========================================================================
  select * into v_o1, v_o1_ref, v_total, v_status, v_o1_token
  from pg_temp.make_order9(
    'phase9-o1-' || v_token, v_slug_a, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 2)), false
  );
  if v_status <> 'pending' then raise exception 'Expected pending order, got %.', v_status; end if;
  if v_o1_token is null or v_o1_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Tracking token must be 64 lowercase hex chars, got %.', v_o1_token;
  end if;

  v_hash := encode(sha256(convert_to(v_o1_token, 'UTF8')), 'hex');
  select count(*) into v_count from public.order_tracking_tokens
  where order_id = v_o1 and token_hash = v_hash and revoked_at is null;
  if v_count <> 1 then raise exception 'Expected exactly one active token stored as sha256 hash, got %.', v_count; end if;

  select count(*) into v_count from public.order_tracking_tokens where token_hash = v_o1_token;
  if v_count <> 0 then raise exception 'Raw token must never be stored.'; end if;

  if exists (
    select 1 from public.order_tracking_tokens
    where order_id = v_o1 and row_to_json(order_tracking_tokens)::text like '%' || v_o1_token || '%'
  ) then
    raise exception 'Raw token leaked into a token row.';
  end if;

  -- Idempotent replay: same order/reference, tracking_token null (never re-derived).
  select tracking_token, order_reference into v_replay_token, v_replay_ref
  from pg_temp.make_order9(
    'phase9-o1-' || v_token, v_slug_a, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 2)), false
  );
  if v_replay_ref <> v_o1_ref then raise exception 'Replay must return the same order reference.'; end if;
  if v_replay_token is not null then raise exception 'Replay must not re-issue a raw token.'; end if;

  -- Orders used below.
  select * into v_o2, v_o2_ref, v_dummy, v_status2, v_o2_token
  from pg_temp.make_order9(
    'phase9-o2-' || v_token, v_slug_a, 'Peter Otieno', '0722000111', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 3)), false
  );
  select * into v_o3, v_o3_ref, v_dummy, v_status2, v_o3_token
  from pg_temp.make_order9(
    'phase9-o3-' || v_token, v_slug_a, 'Mary Wanjiku', '0733000222', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false
  );
  select * into v_o4, v_o4_ref, v_dummy, v_status2, v_o4_token
  from pg_temp.make_order9(
    'phase9-o4-' || v_token, v_slug_a, 'David Kamau', '0744000333', 'delivery',
    '{"area":"Nairobi CBD","notes":"Call on arrival"}'::jsonb,
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 1)), false
  );

  -- =========================================================================
  -- 2. Public tracking view as anon: permitted fields only, no ids/hashes
  -- =========================================================================
  perform pg_temp.sign_out();
  v_tracking := public.get_tracking_order(v_o1_token);
  if v_tracking ->> 'order_reference' <> v_o1_ref then raise exception 'Tracking view returned wrong reference.'; end if;
  if v_tracking ->> 'status' <> 'pending' then raise exception 'Tracking view status must be pending.'; end if;
  if v_tracking ->> 'customer_name' <> 'Jane Muthoni' then raise exception 'Tracking view must include customer name.'; end if;
  if v_tracking ? 'order_id' or v_tracking ? 'shop_id' or v_tracking ? 'customer_whatsapp' then
    raise exception 'Tracking view must not expose internal ids or WhatsApp number.';
  end if;
  if v_tracking::text like '%' || v_hash || '%' then
    raise exception 'Tracking view must not expose the token hash.';
  end if;
  if v_tracking::text like '%' || v_o1_token || '%' then
    raise exception 'Tracking view must not echo the raw token.';
  end if;
  if (v_tracking -> 'items' -> 0 ->> 'product_title') is null
     or (v_tracking -> 'items' -> 0 ->> 'quantity')::integer <> 2 then
    raise exception 'Tracking view must include item snapshots.';
  end if;
  if not (v_tracking ->> 'can_request_cancellation')::boolean then
    raise exception 'Pending order must allow cancellation request.';
  end if;
  if (v_tracking ->> 'can_confirm_receipt')::boolean then
    raise exception 'Pending order must not allow receipt confirmation.';
  end if;

  -- Token for order 1 must never resolve order 2 (checked by reference above
  -- and here with a lookup that would differ if tokens were mis-bound).
  v_tracking := public.get_tracking_order(v_o2_token);
  if v_tracking ->> 'order_reference' <> v_o2_ref then
    raise exception 'Order 2 token resolved to the wrong order.';
  end if;

  -- =========================================================================
  -- 3. Invalid tokens: malformed and random valid-format both return null
  --    (no error detail, so nothing about order existence is revealed)
  -- =========================================================================
  perform pg_temp.sign_out();
  v_tracking := public.get_tracking_order('not-a-token');
  if v_tracking is not null then
    raise exception 'Malformed token must resolve to null, got %.', v_tracking;
  end if;
  v_tracking := public.get_tracking_order(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
  if v_tracking is not null then
    raise exception 'Random token must resolve to null, got %.', v_tracking;
  end if;

  -- Repeated failures for one hash are counted and eventually refused
  -- (still null, same generic outcome).
  for v_i in 1..32 loop
    v_tracking := public.get_tracking_order('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
    if v_tracking is not null then raise exception 'Repeated invalid token must stay null.'; end if;
  end loop;
  reset role;
  select coalesce(sum(attempts), 0) into v_count
  from public.tracking_attempt_limits
  where bucket_key = 'fail:' || encode(sha256(convert_to('ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'UTF8')), 'hex');
  if v_count < 30 then raise exception 'Failed attempts must be recorded for rate limiting, got %.', v_count; end if;
  perform pg_temp.sign_out();

  -- =========================================================================
  -- 4. Anonymous users cannot read tables directly
  -- =========================================================================
  v_err := null;
  begin
    perform pg_temp.sign_out();
    select count(*) from public.order_tracking_tokens;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Anon must not select order_tracking_tokens.'; end if;

  v_err := null;
  begin
    select count(*) from public.orders;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Anon must not select orders.'; end if;

  v_err := null;
  begin
    select count(*) from public.order_issue_reports;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Anon must not select order_issue_reports.'; end if;

  v_err := null;
  begin
    select count(*) from public.order_status_history;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Anon must not select order_status_history.'; end if;

  -- =========================================================================
  -- 5. Receipt confirmation: eligibility, transition, idempotency
  -- =========================================================================
  -- Pending order: cannot confirm receipt.
  v_err := null;
  begin
    perform public.confirm_tracking_receipt(v_o1_token);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Pending order must not confirm receipt.'; end if;

  -- Seller advances order 1 to ready_for_collection (stock 20 -> 18).
  perform pg_temp.sign_in(v_user_a);
  perform public.accept_order(v_o1);
  perform public.transition_order_status(v_o1, 'processing');
  perform public.transition_order_status(v_o1, 'ready_for_collection');
  perform pg_temp.sign_out();

  v_result := public.confirm_tracking_receipt(v_o1_token);
  if v_result ->> 'status' <> 'completed' or (v_result ->> 'already_completed')::boolean then
    raise exception 'Receipt confirmation must complete the order once, got %.', v_result;
  end if;

  reset role;
  select status into v_status from public.orders where id = v_o1;
  if v_status <> 'completed' then raise exception 'Order 1 must be completed after receipt confirmation.'; end if;

  select count(*) into v_count from public.order_status_history
  where order_id = v_o1 and actor_kind = 'customer' and new_status = 'completed';
  if v_count <> 1 then raise exception 'Expected one customer completion history row, got %.', v_count; end if;
  perform pg_temp.sign_out();

  -- Repeat: idempotent success, no duplicate history, no stock change.
  v_result := public.confirm_tracking_receipt(v_o1_token);
  if not (v_result ->> 'already_completed')::boolean then
    raise exception 'Repeated receipt confirmation must be an idempotent no-op.';
  end if;
  reset role;
  select count(*) into v_count from public.order_status_history
  where order_id = v_o1 and actor_kind = 'customer' and new_status = 'completed';
  if v_count <> 1 then raise exception 'Repeated confirmation duplicated history.'; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  perform pg_temp.sign_out();
  if v_qty <> 18 then raise exception 'Receipt confirmation must not change stock, got %.', v_qty; end if;

  -- =========================================================================
  -- 6. Customer cancellation: no early restore; seller approves (restore)
  -- =========================================================================
  perform pg_temp.sign_in(v_user_a);
  perform public.accept_order(v_o2); -- stock 18 -> 15
  perform pg_temp.sign_out();

  v_result := public.request_tracking_cancellation(v_o2_token, 'Customer changed their mind');
  if v_result ->> 'status' <> 'cancellation_requested' then
    raise exception 'Customer cancellation request must pend, got %.', v_result;
  end if;
  reset role;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  perform pg_temp.sign_out();
  if v_qty <> 15 then raise exception 'Customer request must not restore stock early, got %.', v_qty; end if;

  -- Repeat request: idempotent, single customer history row.
  v_result := public.request_tracking_cancellation(v_o2_token, 'Again please');
  if not (v_result ->> 'already_requested')::boolean then
    raise exception 'Repeated cancellation request must be idempotent.';
  end if;
  reset role;
  select count(*) into v_count from public.order_status_history
  where order_id = v_o2 and actor_kind = 'customer' and new_status = 'cancellation_requested';
  perform pg_temp.sign_out();
  if v_count <> 1 then raise exception 'Expected one customer cancellation history row, got %.', v_count; end if;

  -- Wrong-shop seller cannot approve.
  perform pg_temp.sign_in(v_user_b);
  v_err := null;
  begin
    perform public.approve_order_cancellation(v_o2);
  exception when others then v_err := sqlerrm;
  end;
  perform pg_temp.sign_out();
  if v_err is null then raise exception 'Cross-seller cancellation approval must be denied.'; end if;

  -- Owning seller approves via the Phase 8 workflow: stock restored once.
  perform pg_temp.sign_in(v_user_a);
  perform public.approve_order_cancellation(v_o2);
  perform pg_temp.sign_out();
  reset role;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  perform pg_temp.sign_out();
  if v_qty <> 18 then raise exception 'Approval must restore exactly the deducted 3 units, got %.', v_qty; end if;

  -- =========================================================================
  -- 7. Customer cancellation: seller rejection returns prior status
  -- =========================================================================
  perform pg_temp.sign_in(v_user_a);
  perform public.accept_order(v_o3);
  perform public.transition_order_status(v_o3, 'processing');
  perform pg_temp.sign_out();

  v_result := public.request_tracking_cancellation(v_o3_token, null);
  if v_result ->> 'status' <> 'cancellation_requested' then
    raise exception 'Order 3 cancellation request must pend.';
  end if;

  perform pg_temp.sign_in(v_user_a);
  perform public.reject_order_cancellation(v_o3, 'Seller spoke to customer; proceeding.');
  perform pg_temp.sign_out();

  reset role;
  select status into v_status from public.orders where id = v_o3;
  perform pg_temp.sign_out();
  if v_status <> 'processing' then raise exception 'Rejected request must return processing, got %.', v_status; end if;

  -- =========================================================================
  -- 8. Issue reports: submit, dedupe, validate, caps, seller handling
  -- =========================================================================
  perform pg_temp.sign_out();
  v_result := public.submit_tracking_issue(
    v_o4_token, 'damaged', 'The bag arrived torn.', 'phase9-issue-' || v_token || '-1'
  );
  if not (v_result ->> 'received')::boolean or (v_result ->> 'duplicate')::boolean then
    raise exception 'First issue report must be received as new, got %.', v_result;
  end if;

  v_result := public.submit_tracking_issue(
    v_o4_token, 'damaged', 'The bag arrived torn.', 'phase9-issue-' || v_token || '-1'
  );
  if not (v_result ->> 'duplicate')::boolean then
    raise exception 'Same submission key must dedupe, got %.', v_result;
  end if;
  reset role;
  select count(*) into v_count from public.order_issue_reports where order_id = v_o4;
  perform pg_temp.sign_out();
  if v_count <> 1 then raise exception 'Expected one issue report row, got %.', v_count; end if;

  v_err := null;
  begin
    perform public.submit_tracking_issue(v_o4_token, 'bogus', 'x', 'phase9-issue-' || v_token || '-2');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Invalid issue category must be rejected.'; end if;

  v_err := null;
  begin
    perform public.submit_tracking_issue(v_o4_token, 'other', repeat('x', 1001), 'phase9-issue-' || v_token || '-3');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Oversized issue description must be rejected.'; end if;

  v_err := null;
  begin
    perform public.submit_tracking_issue(v_o4_token, 'other', '   ', 'phase9-issue-' || v_token || '-4');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Empty issue description must be rejected.'; end if;

  -- Hourly cap: 4 more distinct reports succeed (total 5), the 6th new one fails.
  for v_i in 2..5 loop
    v_result := public.submit_tracking_issue(
      v_o4_token, 'other', 'Additional report ' || v_i || '.', 'phase9-issue-' || v_token || '-' || v_i
    );
    if not (v_result ->> 'received')::boolean then
      raise exception 'Issue report % within cap must be received.', v_i;
    end if;
  end loop;
  v_err := null;
  begin
    perform public.submit_tracking_issue(v_o4_token, 'other', 'One too many.', 'phase9-issue-' || v_token || '-6');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Issue reports beyond 5/hour must be refused.'; end if;

  -- Issue reporting must not change order status.
  reset role;
  select status into v_status from public.orders where id = v_o4;
  perform pg_temp.sign_out();
  if v_status <> 'pending' then raise exception 'Issue reports must not change status, got %.', v_status; end if;

  -- Public caller cannot change seller-only report status (no EXECUTE grant).
  reset role;
  select id into v_report_id from public.order_issue_reports where order_id = v_o4 order by created_at, id limit 1;
  perform pg_temp.sign_out();
  v_err := null;
  begin
    perform public.set_order_issue_report_status(v_report_id, 'resolved', 'x');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Anon must not update issue-report status.'; end if;

  -- Seller visibility: wrong-shop seller denied; owning seller sees reports
  -- and the tracking summary (without token material) in order detail.
  perform pg_temp.sign_in(v_user_b);
  v_err := null;
  begin
    perform public.get_seller_order_detail(v_o4);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Wrong-shop seller must not read order detail/issue reports.'; end if;
  perform pg_temp.sign_out();

  perform pg_temp.sign_in(v_user_a);
  v_detail := public.get_seller_order_detail(v_o4);
  perform pg_temp.sign_out();
  if pg_catalog.jsonb_array_length(v_detail -> 'issue_reports') <> 5 then
    raise exception 'Seller detail must list the 5 issue reports.';
  end if;
  if (v_detail -> 'tracking' ->> 'is_active')::boolean is not true then
    raise exception 'Seller detail tracking summary must show an active link.';
  end if;
  if v_detail::text like '%' || v_hash || '%' or v_detail::text like '%' || v_o4_token || '%' then
    raise exception 'Seller detail must never contain token hashes or raw tokens.';
  end if;

  -- Seller resolves the first report.
  perform pg_temp.sign_in(v_user_a);
  v_result := public.set_order_issue_report_status(
    (select id from public.order_issue_reports where order_id = v_o4 order by created_at, id limit 1),
    'resolved', 'Seller replaced the damaged bag.'
  );
  perform pg_temp.sign_out();
  if v_result ->> 'status' <> 'resolved' then raise exception 'Seller issue update must succeed.'; end if;

  -- =========================================================================
  -- 9. Token lifecycle: revoke, issue, reissue, authorization
  -- =========================================================================
  -- Issue while active is refused.
  perform pg_temp.sign_in(v_user_a);
  v_err := null;
  begin
    perform public.issue_order_tracking_token(v_o4);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Issuing while a link is active must be refused.'; end if;

  -- Wrong-shop seller cannot revoke or reissue.
  perform pg_temp.sign_in(v_user_b);
  v_err := null;
  begin
    perform public.revoke_order_tracking_token(v_o4);
  exception when others then v_err := sqlerrm;
  end;
  perform pg_temp.sign_out();
  if v_err is null then raise exception 'Wrong-shop revoke must be denied.'; end if;

  perform pg_temp.sign_in(v_user_b);
  v_err := null;
  begin
    perform public.reissue_order_tracking_token(v_o4);
  exception when others then v_err := sqlerrm;
  end;
  perform pg_temp.sign_out();
  if v_err is null then raise exception 'Wrong-shop reissue must be denied.'; end if;

  -- Revoke by owning seller: token stops working immediately.
  perform pg_temp.sign_in(v_user_a);
  v_result := public.revoke_order_tracking_token(v_o4);
  perform pg_temp.sign_out();
  if not (v_result ->> 'revoked')::boolean then raise exception 'Seller revoke must report revoked=true.'; end if;

  perform pg_temp.sign_out();
  v_tracking := public.get_tracking_order(v_o4_token);
  if v_tracking is not null then raise exception 'Revoked token must be rejected.'; end if;

  -- Issue a fresh link: works; the revoked one stays dead.
  perform pg_temp.sign_in(v_user_a);
  v_new_token := public.issue_order_tracking_token(v_o4);
  perform pg_temp.sign_out();
  if v_new_token is null or v_new_token !~ '^[0-9a-f]{64}$' or v_new_token = v_o4_token then
    raise exception 'Issued token must be a fresh 64-hex token.';
  end if;
  v_tracking := public.get_tracking_order(v_new_token);
  if v_tracking ->> 'order_reference' <> v_o4_ref then
    raise exception 'Freshly issued token must resolve order 4.';
  end if;
  v_tracking := public.get_tracking_order(v_o4_token);
  if v_tracking is not null then
    raise exception 'Previously revoked token must stay rejected after reissue.';
  end if;

  -- Reissue: previous active token dies, new one works, exactly one active.
  perform pg_temp.sign_in(v_user_a);
  v_o4_token := public.reissue_order_tracking_token(v_o4);
  perform pg_temp.sign_out();
  v_tracking := public.get_tracking_order(v_new_token);
  if v_tracking is not null then raise exception 'Token replaced by reissue must be rejected.'; end if;
  v_tracking := public.get_tracking_order(v_o4_token);
  if v_tracking ->> 'order_reference' <> v_o4_ref then
    raise exception 'Reissued token must resolve order 4.';
  end if;
  reset role;
  select count(*) into v_count from public.order_tracking_tokens
  where order_id = v_o4 and revoked_at is null;
  perform pg_temp.sign_out();
  if v_count <> 1 then raise exception 'Exactly one active token must exist after reissue, got %.', v_count; end if;

  -- Seller status RPC agrees and carries no token material.
  perform pg_temp.sign_in(v_user_a);
  v_result := public.get_order_tracking_status(v_o4);
  perform pg_temp.sign_out();
  if not (v_result ->> 'is_active')::boolean then raise exception 'Tracking status must report active.'; end if;
  if (v_result ->> 'tokens_issued')::integer <> 3 then
    raise exception 'Expected 3 issued tokens for order 4, got %.', v_result ->> 'tokens_issued';
  end if;

  raise notice 'PHASE9_OK';
end;
$phase9$;

rollback;
