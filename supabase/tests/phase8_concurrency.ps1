# Phase 8: genuine concurrency tests for order acceptance / cancellation.
#
# Each worker is a separate `supabase db query` invocation (its own backend
# session on staging), launched in parallel against the same committed
# fixture rows. Assertions are scheduling-independent: exactly one
# acceptance (and one cancellation approval) may succeed; losers must fail
# without duplicate deductions, events, or history.
#
# Run from the workspace root. Verifies the staging target first, creates
# uniquely-tokened fixtures, races the workers, verifies stock/events/
# statuses with an owner query, and cleans its fixtures up in a finally
# block. Exit code 0 only when every assertion holds.

$ErrorActionPreference = 'Continue'
$supa = 'C:\Aleex tools\supabase\supabase.exe'
$token = [guid]::NewGuid().ToString('N').Substring(0, 8)
$work = "C:\Users\AKITHI~1\AppData\Local\Temp\kilo\phase8conc-$token"
New-Item -ItemType Directory -Path $work -Force | Out-Null

function Invoke-SupaFile([string]$Path) {
    $out = & $supa db query --remote --yes -f $Path 2>&1
    return @{ Out = ($out -join "`n"); Code = $LASTEXITCODE }
}

# --- Verify staging target before every remote operation -------------------
$listOut = (& $supa migration list --remote 2>&1 | Out-String)
if ($listOut -notmatch 'koqokicttxpspgwsvutf') {
    Write-Output "ABORT: staging project ref koqokicttxpspgwsvutf not confirmed"
    exit 2
}

$userId = [guid]::NewGuid().ToString()
$shopId = [guid]::NewGuid().ToString()
$pA = [guid]::NewGuid().ToString()
$pB = [guid]::NewGuid().ToString()
$pF = [guid]::NewGuid().ToString()
$o1 = [guid]::NewGuid().ToString()
$o2 = [guid]::NewGuid().ToString()
$o3 = [guid]::NewGuid().ToString()
$o4 = [guid]::NewGuid().ToString()
$o5 = [guid]::NewGuid().ToString()
$o6 = [guid]::NewGuid().ToString()

$setupSql = @"
do `$s$
declare
  v_account uuid;
begin
  insert into auth.users (id, email, aud, role)
  values ('$userId', 'p8conc-$token@tokologue-test.invalid', 'authenticated', 'authenticated');
  select id into v_account from public.seller_accounts where owner_profile_id = '$userId';
  update public.seller_accounts set trial_started_at = pg_catalog.now() where id = v_account;

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods)
  values ('$shopId', v_account, 'Phase8 Concurrency $token', 'phase8conc-$token', 'published', 'Concurrency fixture', '`{"delivery": true, "collection": true}`'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, status) values
    ('$pA', '$shopId', 'Conc A $token', 'A', 1000, 'published'),
    ('$pB', '$shopId', 'Conc B $token', 'B', 1000, 'published'),
    ('$pF', '$shopId', 'Conc F $token', 'F', 1000, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), '$shopId', '$pA', null, true, 10, true),
    (gen_random_uuid(), '$shopId', '$pB', null, true, 5, true),
    (gen_random_uuid(), '$shopId', '$pF', null, true, 1, true);

  insert into public.orders (id, order_reference, idempotency_key, shop_id, seller_account_id, customer_name, customer_whatsapp, fulfillment_method, subtotal_minor, delivery_fee_minor, total_minor, status) values
    ('$o1', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o1-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 2000, 0, 2000, 'pending'),
    ('$o2', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o2-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 4000, 0, 4000, 'pending'),
    ('$o3', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o3-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 4000, 0, 4000, 'pending'),
    ('$o4', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o4-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 2000, 0, 2000, 'pending'),
    ('$o5', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o5-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 1000, 0, 1000, 'pending'),
    ('$o6', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc-o6-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 1000, 0, 1000, 'pending');

  insert into public.order_items (order_id, product_id, product_title, quantity, unit_price_minor, line_total_minor) values
    ('$o1', '$pA', 'Conc A $token', 2, 1000, 2000),
    ('$o2', '$pB', 'Conc B $token', 4, 1000, 4000),
    ('$o3', '$pB', 'Conc B $token', 4, 1000, 4000),
    ('$o4', '$pA', 'Conc A $token', 2, 1000, 2000),
    ('$o5', '$pF', 'Conc F $token', 1, 1000, 1000),
    ('$o6', '$pF', 'Conc F $token', 1, 1000, 1000);

  perform pg_catalog.set_config('request.jwt.claims', jsonb_build_object('sub', '$userId', 'role', 'authenticated')::text, true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '$userId', true);
  set local role authenticated;
  perform public.accept_order('$o4');
  perform public.request_order_cancellation('$o4', 'please cancel');
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
end `$s$;
"@
$setupPath = Join-Path $work 'setup.sql'
Set-Content -LiteralPath $setupPath -Value $setupSql -Encoding UTF8

function Invoke-Workers([string]$Label, [array]$Jobs) {
    $procs = @()
    $i = 0
    foreach ($job in $Jobs) {
        $i++
        $sql = @"
begin;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"$userId","role":"authenticated"}', true);
select pg_catalog.set_config('request.jwt.claim.sub', '$userId', true);
set local role authenticated;
create temp table phase8_outcome(txt text);
do `$w$
begin
  begin
    $($job.Expr)
    insert into pg_temp.phase8_outcome values ('OUTCOME:SUCCESS');
  exception when others then
    insert into pg_temp.phase8_outcome values ('OUTCOME:FAIL:' || sqlerrm);
  end;
end `$w$;
select txt as outcome from pg_temp.phase8_outcome;
commit;
"@
        $file = Join-Path $work ("worker-{0}-{1}.sql" -f $Label, $i)
        $outFile = Join-Path $work ("worker-{0}-{1}.out" -f $Label, $i)
        $errFile = Join-Path $work ("worker-{0}-{1}.err" -f $Label, $i)
        Set-Content -LiteralPath $file -Value $sql -Encoding UTF8
        $proc = Start-Process -FilePath $supa -ArgumentList @('db', 'query', '--remote', '--yes', '-f', $file) -RedirectStandardOutput $outFile -RedirectStandardError $errFile -NoNewWindow -PassThru
        $procs += @{ Proc = $proc; Out = $outFile; Err = $errFile }
    }
    $successes = 0
    $fails = 0
    foreach ($p in $procs) {
        try { $p.Proc.WaitForExit(300000) | Out-Null } catch { }
        $text = Get-Content -LiteralPath $p.Out -Raw -ErrorAction SilentlyContinue
        if ($text -match 'OUTCOME:SUCCESS') { $successes++ }
        elseif ($text -match 'OUTCOME:FAIL:') { $fails++ }
        else {
            $errText = Get-Content -LiteralPath $p.Err -Raw -ErrorAction SilentlyContinue
            Write-Output ("worker without outcome; stderr: " + ($errText -replace '\s+', ' ').Substring(0, [Math]::Min(300, ($errText -replace '\s+', ' ').Length)))
        }
    }
    return @{ Successes = $successes; Fails = $fails }
}

$failures = @()
try {
    $setup = Invoke-SupaFile $setupPath
    if ($setup.Code -ne 0) {
        Write-Output ("SETUP FAILED: " + $setup.Out)
        exit 3
    }
    Write-Output "setup committed (token $token)"

    # Scenario A: six concurrent accepts of the same order.
    $jobsA = 1..6 | ForEach-Object { @{ Expr = "perform public.accept_order('$o1');" } }
    $resA = Invoke-Workers 'accept-same' $jobsA
    Write-Output "A same-order accept race: successes=$($resA.Successes) fails=$($resA.Fails) (expect 1/5)"
    if ($resA.Successes -ne 1 -or $resA.Fails -ne 5) { $failures += 'A' }

    # Scenario B: two orders competing for one tracked item (stock 5, need 4+4).
    $jobsB = @()
    1..3 | ForEach-Object { $jobsB += @{ Expr = "perform public.accept_order('$o2');" } }
    1..3 | ForEach-Object { $jobsB += @{ Expr = "perform public.accept_order('$o3');" } }
    $resB = Invoke-Workers 'accept-compete' $jobsB
    Write-Output "B competing accept race: successes=$($resB.Successes) fails=$($resB.Fails) (expect 1/5)"
    if ($resB.Successes -ne 1 -or $resB.Fails -ne 5) { $failures += 'B' }

    # Scenario C: four concurrent cancellation approvals.
    $jobsC = 1..4 | ForEach-Object { @{ Expr = "perform public.approve_order_cancellation('$o4', null);" } }
    $resC = Invoke-Workers 'cancel-race' $jobsC
    Write-Output "C cancellation approval race: successes=$($resC.Successes) fails=$($resC.Fails) (expect 1/3)"
    if ($resC.Successes -ne 1 -or $resC.Fails -ne 3) { $failures += 'C' }

    # Scenario F: two distinct orders competing for 1 unit of tracked stock (stock 1, need 1+1).
    $jobsF = @(
        @{ Expr = "perform public.accept_order('$o5');" },
        @{ Expr = "perform public.accept_order('$o6');" }
    )
    $resF = Invoke-Workers 'accept-exact-stock-1' $jobsF
    Write-Output "F exact stock 1 accept race: successes=$($resF.Successes) fails=$($resF.Fails) (expect 1/1)"
    if ($resF.Successes -ne 1 -or $resF.Fails -ne 1) { $failures += 'F' }

    # Owner verification of committed state.
    $verifySql = @"
select pg_catalog.jsonb_build_object(
  'pa_stock', (select quantity_on_hand from public.inventory_items where product_id = '$pA' and variant_id is null),
  'pb_stock', (select quantity_on_hand from public.inventory_items where product_id = '$pB' and variant_id is null),
  'pf_stock', (select quantity_on_hand from public.inventory_items where product_id = '$pF' and variant_id is null),
  'o1_status', (select status from public.orders where id = '$o1'),
  'o2_status', (select status from public.orders where id = '$o2'),
  'o3_status', (select status from public.orders where id = '$o3'),
  'o4_status', (select status from public.orders where id = '$o4'),
  'o5_status', (select status from public.orders where id = '$o5'),
  'o6_status', (select status from public.orders where id = '$o6'),
  'deduct_pa', (select pg_catalog.count(*) from public.inventory_events where product_id = '$pA' and event_kind = 'order_deduction'),
  'deduct_pb', (select pg_catalog.count(*) from public.inventory_events where product_id = '$pB' and event_kind = 'order_deduction'),
  'deduct_pf', (select pg_catalog.count(*) from public.inventory_events where product_id = '$pF' and event_kind = 'order_deduction'),
  'restore_pa', (select pg_catalog.count(*) from public.inventory_events where product_id = '$pA' and event_kind = 'stock_restoration'),
  'o1_accepted_history', (select pg_catalog.count(*) from public.order_status_history where order_id = '$o1' and new_status = 'accepted'),
  'o4_cancelled_history', (select pg_catalog.count(*) from public.order_status_history where order_id = '$o4' and new_status = 'cancelled')
) as result;
"@
    $verifyPath = Join-Path $work 'verify.sql'
    Set-Content -LiteralPath $verifyPath -Value $verifySql -Encoding UTF8
    $listOut2 = (& $supa migration list --remote 2>&1 | Out-String)
    if ($listOut2 -notmatch 'koqokicttxpspgwsvutf') { throw 'staging re-verify failed before verify query' }
    $verify = Invoke-SupaFile $verifyPath
    $m = [regex]::Match($verify.Out, 'map\[([^\]]*)\]')
    if (-not $m.Success) {
        Write-Output ("VERIFY PARSE FAILED: " + $verify.Out)
        $failures += 'verify-parse'
    } else {
        $v = @{}
        foreach ($pair in [regex]::Matches($m.Groups[1].Value, '(\w+):([^\s\]]+)')) {
            $v[$pair.Groups[1].Value] = $pair.Groups[2].Value
        }
        Write-Output ("verify: pa_stock=$($v.pa_stock) pb_stock=$($v.pb_stock) pf_stock=$($v.pf_stock) o1=$($v.o1_status) o2=$($v.o2_status) o3=$($v.o3_status) o4=$($v.o4_status) o5=$($v.o5_status) o6=$($v.o6_status)")
        if ($v.pa_stock -ne 8) { $failures += 'pa_stock' }
        if ($v.pb_stock -ne 1) { $failures += 'pb_stock' }
        if ($v.pf_stock -ne 0) { $failures += 'pf_stock' }
        if ($v.o1_status -ne 'accepted') { $failures += 'o1_status' }
        $acceptedCount = @($v.o2_status, $v.o3_status | Where-Object { $_ -eq 'accepted' }).Count
        $pendingCount = @($v.o2_status, $v.o3_status | Where-Object { $_ -eq 'pending' }).Count
        if ($acceptedCount -ne 1 -or $pendingCount -ne 1) { $failures += 'competing_statuses' }
        $acceptedCountF = @($v.o5_status, $v.o6_status | Where-Object { $_ -eq 'accepted' }).Count
        $pendingCountF = @($v.o5_status, $v.o6_status | Where-Object { $_ -eq 'pending' }).Count
        if ($acceptedCountF -ne 1 -or $pendingCountF -ne 1) { $failures += 'competing_statuses_f' }
        if ($v.o4_status -ne 'cancelled') { $failures += 'o4_status' }
        if ($v.deduct_pa -ne 2) { $failures += 'deduct_pa' }
        if ($v.deduct_pb -ne 1) { $failures += 'deduct_pb' }
        if ($v.deduct_pf -ne 1) { $failures += 'deduct_pf' }
        if ($v.restore_pa -ne 1) { $failures += 'restore_pa' }
        if ($v.o1_accepted_history -ne 1) { $failures += 'o1_history' }
        if ($v.o4_cancelled_history -ne 1) { $failures += 'o4_history' }
    }
}
finally {
    $cleanupSql = @"
begin;
alter table public.order_status_history disable trigger order_status_history_append_only;
alter table public.inventory_events disable trigger inventory_events_append_only;
delete from public.order_status_history where shop_id = '$shopId';
delete from public.inventory_events where shop_id = '$shopId';
delete from public.order_items where order_id in (select id from public.orders where shop_id = '$shopId');
delete from public.orders where shop_id = '$shopId';
delete from public.inventory_items where shop_id = '$shopId';
delete from public.products where shop_id = '$shopId';
delete from public.shops where id = '$shopId';
delete from public.seller_account_users where seller_account_id = (select id from public.seller_accounts where owner_profile_id = '$userId');
delete from public.seller_accounts where owner_profile_id = '$userId';
delete from auth.users where id = '$userId';
alter table public.order_status_history enable trigger order_status_history_append_only;
alter table public.inventory_events enable trigger inventory_events_append_only;
commit;
"@
    $cleanupPath = Join-Path $work 'cleanup.sql'
    Set-Content -LiteralPath $cleanupPath -Value $cleanupSql -Encoding UTF8
    $listOut3 = (& $supa migration list --remote 2>&1 | Out-String)
    if ($listOut3 -match 'koqokicttxpspgwsvutf') {
        $cleanup = Invoke-SupaFile $cleanupPath
        Write-Output "cleanup exit=$($cleanup.Code)"
    } else {
        Write-Output "cleanup skipped: staging re-verify failed (fixtures left for manual cleanup, shop=$shopId)"
    }
}

if ($failures.Count -gt 0) {
    Write-Output ("PHASE8_CONCURRENCY_FAILED: " + ($failures -join ','))
    exit 1
}
Write-Output "PHASE8_CONCURRENCY_OK"
exit 0
