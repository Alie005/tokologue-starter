import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

// Load .env.local manually
const envFile = fs.readFileSync('.env.local', 'utf-8');
const envLines = envFile.split('\n');
const envConfig = {};
envLines.forEach(line => {
  const [key, value] = line.split('=');
  if (key && value) envConfig[key.trim()] = value.trim();
});

const supabaseUrl = envConfig.VITE_SUPABASE_URL;
const supabaseAnonKey = envConfig.VITE_SUPABASE_ANON_KEY;

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function runTests() {
  console.log("Starting A4 Guest Order Protection Tests...");

  // Fetch a valid shop and product
  const { data: shops } = await supabase.from('shops').select('slug, id').limit(1);
  console.log("Shops found:", shops);
  if (!shops || shops.length === 0) { console.error("No shops found."); return; }
  const shop = shops[0];
  const { data: products } = await supabase.from('products').select('id').eq('shop_id', shop.id).limit(1);
  const product = products[0];

  if (!product) { console.error("No product found for shop", shop.id); return; }

  // 1. Valid order
  const idempotencyKey1 = 'test-a4-o1-' + Date.now();
  console.log("Submitting valid order...");
  const { data: order1, error: err1 } = await supabase.rpc('create_order', {
    p_idempotency_key: idempotencyKey1,
    p_shop_slug: shop.slug,
    p_customer_name: 'Guest A',
    p_customer_whatsapp: '0700000000',
    p_fulfillment_method: 'collection',
    p_details: null,
    p_items: [{ product_id: product.id, quantity: 1 }],
    p_price_acknowledged: true
  });
  console.log("Order 1:", order1, "Error:", err1);

  // 2. Duplicate order (idempotency)
  console.log("Submitting duplicate order with same key...");
  const { data: order2, error: err2 } = await supabase.rpc('create_order', {
    p_idempotency_key: idempotencyKey1,
    p_shop_slug: shop.slug,
    p_customer_name: 'Guest A',
    p_customer_whatsapp: '0700000000',
    p_fulfillment_method: 'collection',
    p_details: null,
    p_items: [{ product_id: product.id, quantity: 1 }],
    p_price_acknowledged: true
  });
  console.log("Order 2 (Duplicate):", order2, "Error:", err2);

  // 3. Fast submissions (Rate limiting check)
  console.log("Submitting 5 orders fast...");
  for (let i = 0; i < 5; i++) {
    supabase.rpc('create_order', {
      p_idempotency_key: 'test-a4-fast-' + i + '-' + Date.now(),
      p_shop_slug: shop.slug,
      p_customer_name: 'Guest ' + i,
      p_customer_whatsapp: '0700000000',
      p_fulfillment_method: 'collection',
      p_details: null,
      p_items: [{ product_id: product.id, quantity: 1 }],
      p_price_acknowledged: true
    }).then(({ data, error }) => console.log("Fast Order " + i + ":", data ? "Success" : "Failed", error ? error.message : ""));
  }

  // Cleanup (not strictly necessary but good practice)
  console.log("Tests complete.");
}

runTests();

runTests();
