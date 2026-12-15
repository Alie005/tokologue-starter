-- Phase 10 fix: create_order now reports the exact owner-approved message
-- for subscription-expired shops (body carried forward from
-- 202612150002 with only the expired-branch message changed).

create or replace function public.create_order(
  p_idempotency_key text,
  p_shop_slug text,
  p_customer_name text,
  p_customer_whatsapp text,
  p_fulfillment_method text,
  p_delivery_details jsonb,
  p_items jsonb,
  p_price_acknowledged boolean
)
returns table (
  order_id uuid,
  order_reference text,
  total_minor bigint,
  status text,
  tracking_token text
)
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_shop_id uuid;
  v_seller_account_id uuid;
  v_shop_status text;
  v_shop_fulfillment jsonb;
  v_shop_is_expired boolean;
  v_item jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_expected_price bigint;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_inventory public.inventory_items%rowtype;
  v_price_minor bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_delivery_fee bigint := 0;
  v_total bigint;
  v_customer_name text;
  v_customer_whatsapp text;
  v_delivery_details jsonb := p_delivery_details;
  v_order_id uuid;
  v_order_reference text;
  v_tracking_token text;
  v_existing_order_id uuid;
  v_existing_total_minor bigint;
  v_existing_status text;
  v_existing_order_reference text;
  v_attempt integer;
  v_price_mismatches jsonb := '[]'::jsonb;
  v_has_variant_inventory boolean := false;
begin
  if p_idempotency_key is null or btrim(p_idempotency_key) = '' then
    raise exception 'Idempotency key is required' using errcode = '22023';
  end if;

  v_customer_name := btrim(p_customer_name);
  if v_customer_name = '' or v_customer_name is null then
    raise exception 'Customer name is required' using errcode = '22023';
  end if;

  v_customer_whatsapp := public.normalize_whatsapp_number(p_customer_whatsapp);
  if v_customer_whatsapp is null then
    raise exception 'Valid WhatsApp number is required' using errcode = '22023';
  end if;

  if p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Fulfillment method must be delivery or collection' using errcode = '22023';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item' using errcode = '22023';
  end if;

  select
    s.id,
    s.seller_account_id,
    s.status,
    coalesce(s.fulfillment_methods, '{}'::jsonb),
    (not public.shop_is_covered(s.id))
  into
    v_shop_id,
    v_seller_account_id,
    v_shop_status,
    v_shop_fulfillment,
    v_shop_is_expired
  from public.shops as s
  join public.seller_accounts as sa
    on sa.id = s.seller_account_id
  where s.slug = p_shop_slug;

  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;

  if v_shop_status not in ('published', 'unlisted') then
    raise exception 'Shop is not accepting orders' using errcode = 'P0001';
  end if;

  if v_shop_is_expired then
    raise exception 'This shop is temporarily unavailable and cannot accept orders.' using errcode = 'P0001';
  end if;

  if p_fulfillment_method = 'delivery' then
    if coalesce((v_shop_fulfillment ->> 'delivery')::boolean, false) is not true then
      raise exception 'This shop does not offer delivery' using errcode = '22023';
    end if;
    if p_delivery_details is null or jsonb_typeof(p_delivery_details) <> 'object' then
      raise exception 'Delivery details are required for delivery orders' using errcode = '22023';
    end if;
  elsif p_fulfillment_method = 'collection' then
    if coalesce((v_shop_fulfillment ->> 'collection')::boolean, false) is not true then
      raise exception 'This shop does not offer collection' using errcode = '22023';
    end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) as t(value)
  loop
    v_product_id := nullif(btrim(v_item ->> 'product_id'), '')::uuid;
    v_variant_id := nullif(btrim(v_item ->> 'variant_id'), '')::uuid;
    v_quantity := case
      when btrim(coalesce(v_item ->> 'quantity', '')) ~ '^[0-9]+$'
        then (v_item ->> 'quantity')::integer
      else null
    end;
    v_expected_price := case
      when btrim(coalesce(v_item ->> 'expected_unit_price_minor', '')) ~ '^-?[0-9]+$'
        then (v_item ->> 'expected_unit_price_minor')::bigint
      else null
    end;

    if v_product_id is null then
      raise exception 'Product is required' using errcode = '22023';
    end if;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Invalid quantity for product' using errcode = '22023';
    end if;

    select p.*
    into v_product
    from public.products as p
    where p.id = v_product_id;

    if not found then
      raise exception 'Product not found' using errcode = 'P0002';
    end if;

    if v_product.shop_id <> v_shop_id then
      raise exception 'Product does not belong to this shop' using errcode = 'P0001';
    end if;

    if v_product.status <> 'published' or v_product.deleted_at is not null then
      raise exception 'Product is not available' using errcode = 'P0001';
    end if;

    if v_variant_id is not null then
      select pv.*
      into v_variant
      from public.product_variants as pv
      where pv.id = v_variant_id;

      if not found then
        raise exception 'Variant not found' using errcode = 'P0002';
      end if;

      if v_variant.product_id <> v_product.id then
        raise exception 'Variant does not belong to this product' using errcode = 'P0001';
      end if;

      if v_variant.is_active is not true then
        raise exception 'Variant is not available' using errcode = 'P0001';
      end if;

      v_price_minor := coalesce(v_variant.price_minor, v_product.price_minor);
    else
      select exists (
        select 1
        from public.product_variants as pv
        where pv.product_id = v_product.id
          and pv.is_active = true
      ) into v_has_variant_inventory;

      if v_has_variant_inventory then
        raise exception 'Select an option for this product' using errcode = '22023';
      end if;

      v_price_minor := v_product.price_minor;
    end if;

    if v_expected_price is not null and v_expected_price <> v_price_minor then
      v_price_mismatches := v_price_mismatches || jsonb_build_array(
        jsonb_build_object(
          'product_id', v_product.id,
          'variant_id', v_variant_id,
          'expected_unit_price_minor', v_expected_price,
          'actual_unit_price_minor', v_price_minor
        )
      );
    end if;

    select ii.*
    into v_inventory
    from public.inventory_items as ii
    where ii.product_id = v_product.id
      and (
        (v_variant_id is null and ii.variant_id is null)
        or (v_variant_id is not null and ii.variant_id = v_variant_id)
      )
    for update;

    if not found and v_variant_id is not null then
      select ii.*
      into v_inventory
      from public.inventory_items as ii
      where ii.product_id = v_product.id
        and ii.variant_id is null
      for update;
    end if;

    if found and v_inventory.is_tracked and coalesce(v_inventory.quantity_on_hand, 0) < v_quantity then
      raise exception 'Insufficient stock' using
        errcode = 'P0001',
        detail = jsonb_build_object(
          'product_id', v_product.id,
          'variant_id', v_variant_id,
          'requested_quantity', v_quantity,
          'available_quantity', coalesce(v_inventory.quantity_on_hand, 0)
        )::text;
    end if;

    v_line_total := v_price_minor * v_quantity;
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  if jsonb_array_length(v_price_mismatches) > 0 and coalesce(p_price_acknowledged, false) is not true then
    raise exception 'PRICE_CHANGED' using errcode = 'P0001', detail = v_price_mismatches::text;
  end if;

  v_delivery_fee := 0;
  v_total := v_subtotal + v_delivery_fee;

  for v_attempt in 1..10 loop
    v_order_reference := 'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
    exit when not exists (
      select 1 from public.orders as existing_order
      where existing_order.order_reference = v_order_reference
    );
  end loop;

  insert into public.orders as o (
    idempotency_key,
    order_reference,
    shop_id,
    seller_account_id,
    customer_name,
    customer_whatsapp,
    fulfillment_method,
    delivery_details,
    subtotal_minor,
    delivery_fee_minor,
    total_minor
  ) values (
    p_idempotency_key,
    v_order_reference,
    v_shop_id,
    v_seller_account_id,
    v_customer_name,
    v_customer_whatsapp,
    p_fulfillment_method,
    case when p_fulfillment_method = 'delivery' then v_delivery_details else null end,
    v_subtotal,
    v_delivery_fee,
    v_total
  )
  returning o.id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) as t(value)
  loop
    v_product_id := nullif(btrim(v_item ->> 'product_id'), '')::uuid;
    v_variant_id := nullif(btrim(v_item ->> 'variant_id'), '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    select p.*
    into v_product
    from public.products as p
    where p.id = v_product_id;

    if v_variant_id is not null then
      select pv.*
      into v_variant
      from public.product_variants as pv
      where pv.id = v_variant_id;

      v_price_minor := coalesce(v_variant.price_minor, v_product.price_minor);

      insert into public.order_items as oi (
        order_id,
        product_id,
        variant_id,
        product_title,
        variant_name,
        variant_attributes,
        quantity,
        unit_price_minor,
        line_total_minor
      ) values (
        v_order_id,
        v_product.id,
        v_variant.id,
        v_product.title,
        v_variant.name,
        v_variant.attributes,
        v_quantity,
        v_price_minor,
        v_price_minor * v_quantity
      );
    else
      v_price_minor := v_product.price_minor;

      insert into public.order_items as oi (
        order_id,
        product_id,
        product_title,
        quantity,
        unit_price_minor,
        line_total_minor
      ) values (
        v_order_id,
        v_product.id,
        v_product.title,
        v_quantity,
        v_price_minor,
        v_price_minor * v_quantity
      );
    end if;
  end loop;

  -- v_order_reference was generated above and stored on the order row.

  -- Issue the tracking credential in the same transaction (hash only is
  -- stored; the raw token is returned once below).
  v_tracking_token := public.insert_tracking_token(v_order_id, 'system', null);

  return query
  select
    v_order_id as order_id,
    v_order_reference as order_reference,
    v_total as total_minor,
    'pending'::text as status,
    v_tracking_token as tracking_token;

exception
  when unique_violation then
    select o.id, o.total_minor, o.status, o.order_reference
    into v_existing_order_id, v_existing_total_minor, v_existing_status, v_existing_order_reference
    from public.orders as o
    where o.idempotency_key = p_idempotency_key;

    if found then
      return query
      select
        v_existing_order_id as order_id,
        v_existing_order_reference as order_reference,
        v_existing_total_minor as total_minor,
        v_existing_status as status,
        null::text as tracking_token;
    else
      raise;
    end if;
end;
$function$;

revoke execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) from public;
grant execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) to anon;
grant execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) to authenticated;
