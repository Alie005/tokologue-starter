-- Phase 7 fix: rename v_status to v_order_status in create_order function.
--
-- The variable name v_status conflicted with the shops.status column.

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
  status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop_id uuid;
  v_seller_account_id uuid;
  v_shop_status text;
  v_shop_fulfillment jsonb;
  v_item jsonb;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_price_minor bigint;
  v_line_total bigint;
  v_subtotal bigint := 0;
  v_delivery_fee bigint := 0;
  v_total bigint;
  v_customer_name text := trim(p_customer_name);
  v_customer_whatsapp text;
  v_delivery_details jsonb := p_delivery_details;
  v_order_id uuid;
  v_order_reference text;
  v_total_minor bigint;
  v_order_status text;
begin
  -- Validate idempotency key
  if p_idempotency_key is null or trim(p_idempotency_key) = '' then
    raise exception 'Idempotency key is required' using errcode = '22023';
  end if;

  -- Validate customer name
  v_customer_name := trim(p_customer_name);
  if v_customer_name = '' then
    raise exception 'Customer name is required' using errcode = '22023';
  end if;

  -- Validate and normalize WhatsApp number
  v_customer_whatsapp := public.normalize_whatsapp_number(p_customer_whatsapp);
  if v_customer_whatsapp is null then
    raise exception 'Valid WhatsApp number is required' using errcode = '22023';
  end if;

  -- Validate fulfillment method
  if p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Fulfillment method must be delivery or collection' using errcode = '22023';
  end if;

  -- Get shop details
  select id, seller_account_id, status, coalesce(fulfillment_methods, '{}'::jsonb)
  into v_shop_id, v_seller_account_id, v_shop_status, v_shop_fulfillment
  from public.shops
  where slug = p_shop_slug;

  if not found then
    raise exception 'Shop not found' using errcode = 'P0002';
  end if;

  -- Shop must be published and not deleted/suspended
  if v_shop_status not in ('published', 'unlisted', 'temporarily_closed') then
    raise exception 'Shop is not accepting orders' using errcode = 'P0001';
  end if;

  -- Validate fulfillment method is supported by shop
  if p_fulfillment_method = 'delivery' then
    if not (v_shop_fulfillment ->> 'delivery')::boolean then
      raise exception 'This shop does not offer delivery' using errcode = '22023';
    end if;
    if p_delivery_details is null then
      raise exception 'Delivery details are required for delivery orders' using errcode = '22023';
    end if;
  end if;

  -- Process items and calculate totals
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Invalid quantity for product' using errcode = '22023';
    end if;

    -- Get product
    select id, shop_id, title, price_minor, status, deleted_at, platform_category_id, shop_category_id
    into v_product
    from public.products
    where id = v_product_id;

    if not found then
      raise exception 'Product not found' using errcode = 'P0002';
    end if;

    -- Product must belong to the shop
    if v_product.shop_id <> v_shop_id then
      raise exception 'Product does not belong to this shop' using errcode = 'P0001';
    end if;

    -- Product must be published and not deleted
    if v_product.status <> 'published' or v_product.deleted_at is not null then
      raise exception 'Product is not available' using errcode = 'P0001';
    end if;

    -- Get variant if specified
    if v_variant_id is not null then
      select id, product_id, name, attributes, price_minor, is_active
      into v_variant
      from public.product_variants
      where id = v_variant_id;

      if not found then
        raise exception 'Variant not found' using errcode = 'P0002';
      end if;

      if v_variant.product_id <> v_product_id then
        raise exception 'Variant does not belong to this product' using errcode = 'P0001';
      end if;

      if not v_variant.is_active then
        raise exception 'Variant is not available' using errcode = 'P0001';
      end if;
    end if;

    -- Check inventory availability for tracked items
    if exists (
      select 1
      from public.inventory_items
      where product_id = v_product_id
        and (v_variant_id is null and variant_id is null
             or variant_id = v_variant_id)
        and is_tracked
        and quantity_on_hand < v_quantity
    ) then
      raise exception 'Insufficient stock' using errcode = 'P0001';
    end if;

    -- Determine price: variant price override or product base price
    if v_variant_id is not null then
      select price_minor into v_price_minor
      from public.product_variants
      where id = v_variant_id;
      v_price_minor := coalesce(v_price_minor, (select price_minor from public.products where id = v_product_id));
    else
      v_price_minor := v_product.price_minor;
    end if;

    v_line_total := v_price_minor * v_quantity;
    v_subtotal := v_subtotal + v_line_total;
  end loop;

  -- Calculate delivery fee (for now, 0 - to be expanded with shop config)
  v_delivery_fee := 0;
  v_total := v_subtotal + v_delivery_fee;

  -- Create order (idempotency enforced by unique constraint)
  insert into public.orders (
    idempotency_key,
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
    v_shop_id,
    v_seller_account_id,
    v_customer_name,
    v_customer_whatsapp,
    p_fulfillment_method,
    v_delivery_details,
    v_subtotal,
    v_delivery_fee,
    v_total
  ) returning id into strict v_order_id;

  -- Insert order items
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    select id, shop_id, title, price_minor
    into v_product
    from public.products
    where id = v_product_id;

    v_variant_id := nullif(v_item ->> 'variant_id', '')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;

    if v_variant_id is not null then
      select id, name, attributes, price_minor
      into v_variant
      from public.product_variants
      where id = v_variant_id;

      v_price_minor := coalesce(v_variant.price_minor, v_product.price_minor);
      insert into public.order_items (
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
        v_product_id,
        v_variant_id,
        v_product.title,
        v_variant.name,
        v_variant.attributes,
        v_quantity,
        v_price_minor,
        v_price_minor * v_quantity
      );
    else
      insert into public.order_items (
        order_id,
        product_id,
        product_title,
        quantity,
        unit_price_minor,
        line_total_minor
      ) values (
        v_order_id,
        v_product_id,
        v_product.title,
        v_quantity,
        v_product.price_minor,
        v_product.price_minor * v_quantity
      );
    end if;
  end loop.

  v_total := v_subtotal + v_delivery_fee;
  v_order_reference := 'ORD-' || substr(v_order_id::text, 1, 8);

  return query select v_order_id as order_id,
    'ORD-' || substr(v_order_id::text, 1, 8) as order_reference,
    v_total as total_minor,
    v_order_status as status;

exception
  when unique_violation then
    -- Idempotency key conflict - return existing order
    select id, total_minor, status
    into v_order_id, v_total_minor, v_order_status
    from public.orders
    where idempotency_key = p_idempotency_key;

    return query select v_order_id as order_id,
      'ORD-' || substr(v_order_id::text, 1, 8) as order_reference,
      v_total_minor as total_minor,
      v_order_status as status;
end;
$$;

revoke execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) from public;
grant execute on function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean) to authenticated;