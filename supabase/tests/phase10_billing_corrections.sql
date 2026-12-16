-- Phase 10 billing corrections: status-based rates (Published KES 250,
-- Unlisted KES 300 per shop/month), partial bundle tiers with unused slots
-- charged at KES 250/month, prospective-only status repricing, and
-- get_billing_shops last_paid_at.
--
-- Run in one execution from the staging administrative connection.
-- Requires migrations through 202612170001_phase10_billing_corrections.sql.
-- All test data is rolled back.

begin;

create or replace function pg_temp.sign_in_p10c(p_user uuid)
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

create or replace function pg_temp.sign_out_p10c()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

do $p10c$
declare
  v_user uuid := gen_random_uuid();
  v_account uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_p1 uuid := gen_random_uuid();
  v_p2 uuid := gen_random_uuid();
  v_p3 uuid := gen_random_uuid();
  v_p4 uuid := gen_random_uuid();
  v_p5 uuid := gen_random_uuid();
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_rate bigint;
  v_base bigint;
  v_total bigint;
  v_disc bigint;
  v_pub integer;
  v_unl integer;
  v_unused integer;
  v_sel_monthly bigint;
  v_cap integer;
  v_attempt uuid;
  v_attempt2 uuid;
  v_amount bigint;
  v_result jsonb;
  v_err text;
  v_bundle uuid;
  v_count bigint;
  v_last_paid timestamptz;
  v_hist_amount bigint;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  insert into auth.users (id, email, aud, role)
  values (v_user, 'p10c-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account from public.seller_accounts where owner_profile_id = v_user;

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_p1, v_account, 'P10C Pub1 ' || v_token, 'p10c-p1-' || v_token, 'published', 'P1', '{"delivery": true, "collection": true}'::jsonb),
    (v_p2, v_account, 'P10C Pub2 ' || v_token, 'p10c-p2-' || v_token, 'published', 'P2', '{"delivery": true, "collection": true}'::jsonb),
    (v_p3, v_account, 'P10C Pub3 ' || v_token, 'p10c-p3-' || v_token, 'published', 'P3', '{"delivery": true, "collection": true}'::jsonb),
    (v_p4, v_account, 'P10C Pub4 ' || v_token, 'p10c-p4-' || v_token, 'published', 'P4', '{"delivery": true, "collection": true}'::jsonb),
    (v_p5, v_account, 'P10C Pub5 ' || v_token, 'p10c-p5-' || v_token, 'published', 'P5', '{"delivery": true, "collection": true}'::jsonb),
    (v_u1, v_account, 'P10C Unl1 ' || v_token, 'p10c-u1-' || v_token, 'unlisted', 'U1', '{"delivery": true, "collection": true}'::jsonb),
    (v_u2, v_account, 'P10C Unl2 ' || v_token, 'p10c-u2-' || v_token, 'unlisted', 'U2', '{"delivery": true, "collection": true}'::jsonb);

  -- =========================================================================
  -- 1. Status-based monthly rate helper
  -- =========================================================================
  v_rate := public.shop_monthly_rate_minor(v_p1);
  if v_rate <> 25000 then raise exception 'Rate: published must be 25000, got %.', v_rate; end if;
  v_rate := public.shop_monthly_rate_minor(v_u1);
  if v_rate <> 30000 then raise exception 'Rate: unlisted must be 30000, got %.', v_rate; end if;

  perform pg_temp.sign_in_p10c(v_user);

  -- =========================================================================
  -- 2. Individual quotes use the shop's actual status rate
  -- =========================================================================
  select q.base_minor, q.total_minor, q.published_count, q.unlisted_count, q.unused_slots, q.selected_monthly_minor
    into v_base, v_total, v_pub, v_unl, v_unused, v_sel_monthly
  from public.quote_subscription(array[v_p1], 1, null) as q;
  if v_base <> 25000 or v_total <> 25000 or v_pub <> 1 or v_unl <> 0 or v_unused <> 0 or v_sel_monthly <> 25000 then
    raise exception 'Quote: published individual must be 25000/1/0/0/25000, got %/%/%/%/%/%.', v_base, v_total, v_pub, v_unl, v_unused, v_sel_monthly;
  end if;

  select q.base_minor, q.total_minor, q.published_count, q.unlisted_count, q.selected_monthly_minor
    into v_base, v_total, v_pub, v_unl, v_sel_monthly
  from public.quote_subscription(array[v_u1], 1, null) as q;
  if v_base <> 30000 or v_total <> 30000 or v_pub <> 0 or v_unl <> 1 or v_sel_monthly <> 30000 then
    raise exception 'Quote: unlisted individual must be 30000/30000/0/1/30000, got %/%/%/%/%.', v_base, v_total, v_pub, v_unl, v_sel_monthly;
  end if;

  -- =========================================================================
  -- 3. Partial bundle tiers: unused slots charged at KES 250/month
  -- =========================================================================
  -- 3 Published, Tier 1: (3 + 2 unused) x 25000 = 125000.
  select q.base_minor, q.bundle_capacity, q.unused_slots, q.published_count
    into v_base, v_cap, v_unused, v_pub
  from public.quote_subscription(array[v_p1, v_p2, v_p3], 1, 5) as q;
  if v_base <> 125000 or v_cap <> 5 or v_unused <> 2 or v_pub <> 3 then
    raise exception 'Quote: 3 published tier1 must be 125000/cap5/unused2/pub3, got %/%/%/%.', v_base, v_cap, v_unused, v_pub;
  end if;

  -- 3 Published + 1 Unlisted, Tier 1: (105000 + 25000) = 130000.
  select q.base_minor, q.unlisted_count, q.unused_slots
    into v_base, v_unl, v_unused
  from public.quote_subscription(array[v_p1, v_p2, v_p3, v_u1], 1, 5) as q;
  if v_base <> 130000 or v_unl <> 1 or v_unused <> 1 then
    raise exception 'Quote: mixed tier1 must be 130000/unl1/unused1, got %/%/%.', v_base, v_unl, v_unused;
  end if;

  -- 5 Published + 1 Unlisted, Tier 2: (155000 + 4 x 25000) = 255000.
  select q.base_minor, q.bundle_capacity, q.unused_slots
    into v_base, v_cap, v_unused
  from public.quote_subscription(array[v_p1, v_p2, v_p3, v_p4, v_p5, v_u1], 1, 10) as q;
  if v_base <> 255000 or v_cap <> 10 or v_unused <> 4 then
    raise exception 'Quote: mixed tier2 must be 255000/cap10/unused4, got %/%/%.', v_base, v_cap, v_unused;
  end if;

  -- Server derives the tier: passing capacity 10 for 3 shops still prices Tier 1.
  select q.base_minor, q.bundle_capacity
    into v_base, v_cap
  from public.quote_subscription(array[v_p1, v_p2, v_p3], 1, 10) as q;
  if v_base <> 125000 or v_cap <> 5 then
    raise exception 'Quote: server tier derivation must price cap5=125000, got %/%.', v_base, v_cap;
  end if;

  -- Duration discount applies to the status-priced base (6 months, -15%).
  select q.base_minor, q.discount_minor, q.total_minor
    into v_base, v_disc, v_total
  from public.quote_subscription(array[v_p1, v_p2, v_p3], 6, 5) as q;
  if v_base <> 750000 or v_disc <> 112500 or v_total <> 637500 then
    raise exception 'Quote: 6mo discount must be 750000/112500/637500, got %/%/%.', v_base, v_disc, v_total;
  end if;

  -- More shops than the passed capacity is refused.
  v_err := null;
  begin
    perform public.quote_subscription(array[v_p1, v_p2, v_p3, v_p4, v_p5, v_u1], 1, 5);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null or v_err not like '%exceed bundle capacity%' then
    raise exception 'Quote: count above capacity must be refused, got %.', coalesce(v_err, '(no error)');
  end if;

  -- quote_purchase passes the same breakdown through.
  select q.total_minor, q.unused_slots
    into v_total, v_unused
  from public.quote_purchase(array[v_p1, v_p2, v_p3, v_u1], 1, 5, null) as q;
  if v_total <> 130000 or v_unused <> 1 then
    raise exception 'Quote purchase: mixed tier1 total must be 130000/unused1, got %/%.', v_total, v_unused;
  end if;

  perform pg_temp.sign_out_p10c();

  -- =========================================================================
  -- 4. Bundle purchase charges unused slots; payment applies at Tier 1
  --    capacity with only the selected shops as members
  -- =========================================================================
  perform pg_temp.sign_in_p10c(v_user);
  select a.attempt_id, a.amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('purchase', array[v_p1, v_p2, v_p3], 1, '0712345678', null, 5) as a;
  if v_amount <> 125000 then raise exception 'Purchase: 3 published tier1 must cost 125000, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10c();

  v_result := public.apply_verified_payment(v_attempt, 'P10CRECEIPT1', 125000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Purchase: verified payment must apply.'; end if;

  select bundle_id into v_bundle from public.shop_subscriptions where shop_id = v_p1;
  if v_bundle is null then raise exception 'Purchase: bundle must be created.'; end if;

  select pg_catalog.count(*) into v_count from public.bundle_shops where bundle_id = v_bundle;
  if v_count <> 3 then raise exception 'Purchase: bundle must contain exactly the 3 selected shops, got %.', v_count; end if;

  select capacity into v_cap from public.subscription_bundles where id = v_bundle;
  if v_cap <> 5 then raise exception 'Purchase: bundle capacity must be tier 5, got %.', v_cap; end if;

  -- get_billing_shops exposes the verified payment date for covered shops.
  perform pg_temp.sign_in_p10c(v_user);
  select last_paid_at into v_last_paid
  from public.get_billing_shops(v_account) where shop_id = v_p1;
  if v_last_paid is null then raise exception 'Billing shops: last_paid_at must be set after verified payment.'; end if;
  select last_paid_at into v_last_paid
  from public.get_billing_shops(v_account) where shop_id = v_u2;
  if v_last_paid is not null then raise exception 'Billing shops: unpaid shop must have null last_paid_at.'; end if;
  perform pg_temp.sign_out_p10c();

  -- =========================================================================
  -- 5. Status changes reprice prospectively only; history is unchanged
  -- =========================================================================
  update public.shops set status = 'unlisted' where id = v_p1;

  select amount_minor into v_hist_amount from public.payment_attempts where id = v_attempt;
  if v_hist_amount <> 125000 then raise exception 'History: verified amount must stay 125000, got %.', v_hist_amount; end if;

  v_rate := public.shop_monthly_rate_minor(v_p1);
  if v_rate <> 30000 then raise exception 'Rate: after unlisting must be 30000, got %.', v_rate; end if;

  -- Renewal of the same bundle now prices P1 as Unlisted:
  -- (30000 + 25000 + 25000) + 2 unused x 25000 = 130000 for 1 month.
  perform pg_temp.sign_in_p10c(v_user);
  select a.attempt_id, a.amount_minor into v_attempt2, v_amount
  from public.create_subscription_payment('renewal', array[v_p1, v_p2, v_p3], 1, '0712345678', v_bundle, null) as a;
  if v_amount <> 130000 then raise exception 'Renewal: repriced bundle must cost 130000, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10c();

  update public.shops set status = 'published' where id = v_p1;

  -- =========================================================================
  -- 6. Unlisted individual purchase costs KES 300 for the month
  -- =========================================================================
  perform pg_temp.sign_in_p10c(v_user);
  select a.attempt_id, a.amount_minor into v_attempt2, v_amount
  from public.create_subscription_payment('purchase', array[v_u1], 1, '0712345678', null, null) as a;
  if v_amount <> 30000 then raise exception 'Purchase: unlisted individual must cost 30000, got %.', v_amount; end if;

  -- Bundle purchase above a passed capacity is refused at creation too.
  v_err := null;
  begin
    perform public.create_subscription_payment('purchase', array[v_p4, v_p5, v_u2], 1, '0712345678', null, 5);
  exception when others then v_err := sqlerrm;
  end;
  -- (3 shops in capacity 5 is valid and must NOT error; this attempt is a
  -- control — discard it by leaving it unpaid.)
  if v_err is not null then raise exception 'Purchase: partial tier control must succeed, got %.', v_err; end if;
  perform pg_temp.sign_out_p10c();

  raise notice 'PHASE10_BILLING_CORRECTIONS_OK';
end;
$p10c$;
