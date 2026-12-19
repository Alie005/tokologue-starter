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

// Use environment variables for test account credentials
const sellerACreds = { email: process.env.TEST_SELLER_A_EMAIL, password: process.env.TEST_SELLER_A_PASSWORD };
const sellerBCreds = { email: process.env.TEST_SELLER_B_EMAIL, password: process.env.TEST_SELLER_B_PASSWORD };

if (!sellerACreds.email || !sellerACreds.password || !sellerBCreds.email || !sellerBCreds.password) {
  console.error("Missing required environment variables for test accounts (TEST_SELLER_A_EMAIL, TEST_SELLER_A_PASSWORD, TEST_SELLER_B_EMAIL, TEST_SELLER_B_PASSWORD).");
  process.exit(1);
}

// Function to create independent, non-persistent client
function createIsolatedClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

const supabaseA = createIsolatedClient();
const supabaseB = createIsolatedClient();

async function runTests() {
  console.log("Starting A2 Authentication and Isolation Tests (Remediated)...");

  // 1. Authenticate Seller A
  const { error: errA } = await supabaseA.auth.signInWithPassword(sellerACreds);
  if (errA) { console.error("Seller A login failed:", errA); return; }
  console.log("Seller A authenticated.");
  
  // Verify identity
  const { data: userA } = await supabaseA.auth.getUser();
  console.log("Seller A ID verified:", userA.user?.id);

  // Get Seller A's shop for integrity check
  const { data: accountsA } = await supabaseA.from('seller_accounts').select('id').eq('owner_profile_id', userA.user?.id);
  const { data: shopsA } = await supabaseA.from('shops').select('id, name').eq('seller_account_id', accountsA[0].id);
  const shopA = shopsA[0];
  const originalName = shopA.name;
  console.log("Seller A shop found (integrity baseline):", shopA.id, "Name:", originalName);

  // 2. Authenticate Seller B
  const { error: errB } = await supabaseB.auth.signInWithPassword(sellerBCreds);
  if (errB) { console.error("Seller B login failed:", errB); return; }
  console.log("Seller B authenticated.");

  // Verify identity
  const { data: userB } = await supabaseB.auth.getUser();
  console.log("Seller B ID verified:", userB.user?.id);

  // 3. Test Seller B against Seller A's data
  console.log("Attempting to access Seller A's shop (ID: " + shopA.id + ") as Seller B...");
  const { data: shopAccess, error: errAccess } = await supabaseB.from('shops').select('name').eq('id', shopA.id);
  
  if (errAccess) {
    console.log("Access rejected (expected):", errAccess.message);
  } else {
    console.log("Access resulted in:", shopAccess?.length, "rows returned");
  }

  // 4. Test unauthorized mutation safely (and verify integrity)
  console.log("Attempting to update Seller A's shop (ID: " + shopA.id + ") as Seller B...");
  const { data: updateData, error: errUpdate } = await supabaseB.from('shops').update({ name: 'Hacked Shop' }).eq('id', shopA.id);
  
  if (errUpdate) {
    console.log("Mutation rejected (expected):", errUpdate.message);
  } else {
    console.log("Mutation resulted in:", updateData, "rows updated (this should be empty)");
  }

  // Verify Seller A's shop integrity
  const { data: checkShopA } = await supabaseA.from('shops').select('name').eq('id', shopA.id);
  if (checkShopA[0].name === originalName) {
    console.log("Integrity Check Passed: Seller A's shop name remains unchanged.");
  } else {
    console.error("Integrity Check Failed: Seller A's shop name was changed!");
  }

  // 5. Positive control (Seller B access own data)
  console.log("Positive control: Seller B accessing own profile data...");
  const { data: profileB } = await supabaseB.from('profiles').select('id').eq('id', userB.user?.id);
  console.log("Seller B profile access:", profileB?.length > 0 ? "Success" : "Failed");

  console.log("Tests complete.");
}

runTests();
