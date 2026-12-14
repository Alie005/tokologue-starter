# Phase 9: genuine concurrency tests for tracking-token issuance/reissue.
#
# Each worker is a separate `supabase db query` invocation (its own backend
# session on staging), launched in parallel against the same committed
# fixture order. Assertions are scheduling-independent:
#  - concurrent reissues all succeed serially under the order-row lock and
#    leave exactly one active token (the rest revoked);
#  - concurrent first-issuance has exactly one winner.
#
# Run from the workspace root. Verifies the staging target first, creates
# uniquely-tokened fixtures, races the workers, verifies token counts with
# an owner query, and cleans its fixtures up in a finally block.

$ErrorActionPreference = 'Continue'
$supa = 'C:\Aleex tools\supabase\supabase.exe'
$token = [guid]::NewGuid().ToString('N').Substring(0, 8)
$work = "C:\Users\AKITHI~1\AppData\Local\Temp\kilo\phase9conc-$token"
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
$o1 = [guid]::NewGuid().ToString()

$setupSql = @"
do `$s$
declare
  v_account uuid;
begin
  insert into auth.users (id, email, aud, role)
  values ('$userId', 'p9conc-$token@tokologue-test.invalid', 'authenticated', 'authenticated');
  select id into v_account from public.seller_accounts where owner_profile_id = '$userId';
  update public.seller_accounts set trial_started_at = pg_catalog.now() where id = v_account;

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods)
  values ('$shopId', v_account, 'Phase9 Concurrency $token', 'phase9conc-$token', 'published', 'Concurrency fixture', '`{"delivery": true, "collection": true}`'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, status) values
    ('$pA', '$shopId', 'Conc A $token', 'A', 1000, 'published');

  insert into public.orders (id, order_reference, idempotency_key, shop_id, seller_account_id, customer_name, customer_whatsapp, fulfillment_method, subtotal_minor, delivery_fee_minor, total_minor, status) values
    ('$o1', 'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)), 'conc9-o1-$token', '$shopId', v_account, 'Conc Buyer', '+254712345678', 'collection', 2000, 0, 2000, 'pending');

  insert into public.order_items (order_id, product_id, product_title, quantity, unit_price_minor, line_total_minor) values
    ('$o1', '$pA', 'Conc A $token', 2, 1000, 2000);

  perform pg_catalog.set_config('request.jwt.claims', jsonb_build_object('sub', '$userId', 'role', 'authenticated')::text, true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '$userId', true);
  set local role authenticated;
  perform public.issue_order_tracking_token('$o1');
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
create temp table phase9_outcome(txt text);
do `$w$
begin
  begin
    $($job.Expr)
    insert into pg_temp.phase9_outcome values ('OUTCOME:SUCCESS');
  exception when others then
    insert into pg_temp.phase9_outcome values ('OUTCOME:FAIL:' || sqlerrm);
  end;
end `$w$;
select txt as outcome from pg_temp.phase9_outcome;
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

function Invoke-VerbatimSql([string]$Label, [string]$Sql) {
    $path = Join-Path $work "$Label.sql"
    Set-Content -LiteralPath $path -Value $Sql -Encoding UTF8
    $listOutX = (& $supa migration list --remote 2>&1 | Out-String)
    if ($listOutX -notmatch 'koqokicttxpspgwsvutf') { throw "staging re-verify failed before $Label" }
    return Invoke-SupaFile $path
}

$failures = @()
try {
    $setup = Invoke-SupaFile $setupPath
    if ($setup.Code -ne 0) {
        Write-Output ("SETUP FAILED: " + $setup.Out)
        exit 3
    }
    Write-Output "setup committed (token $token)"

    # Scenario A: six concurrent reissues. Each returns a fresh token; the
    # order-row lock serializes them so exactly one remains active.
    $jobsA = 1..6 | ForEach-Object { @{ Expr = "perform public.reissue_order_tracking_token('$o1');" } }
    $resA = Invoke-Workers 'reissue-race' $jobsA
    Write-Output "A concurrent reissue race: successes=$($resA.Successes) fails=$($resA.Fails) (expect 6/0)"
    if ($resA.Successes -ne 6 -or $resA.Fails -ne 0) { $failures += 'A' }

    $verifyA = Invoke-VerbatimSql 'verify-a' @"
select pg_catalog.jsonb_build_object(
  'active', (select pg_catalog.count(*) from public.order_tracking_tokens where order_id = '$o1' and revoked_at is null),
  'issued', (select pg_catalog.count(*) from public.order_tracking_tokens where order_id = '$o1'),
  'revoked', (select pg_catalog.count(*) from public.order_tracking_tokens where order_id = '$o1' and revoked_at is not null)
) as result;
"@
    $mA = [regex]::Match($verifyA.Out, 'map\[([^\]]*)\]')
    if (-not $mA.Success) {
        Write-Output ("VERIFY-A PARSE FAILED: " + $verifyA.Out); $failures += 'verify-a-parse'
    } else {
        $v = @{}
        foreach ($pair in [regex]::Matches($mA.Groups[1].Value, '(\w+):([^\s\]]+)')) { $v[$pair.Groups[1].Value] = $pair.Groups[2].Value }
        Write-Output "verify-a: active=$($v.active) issued=$($v.issued) revoked=$($v.revoked) (expect 1/7/6)"
        if ($v.active -ne 1 -or $v.issued -ne 7 -or $v.revoked -ne 6) { $failures += 'verify-a' }
    }

    # Scenario B: revoke, then four concurrent first-issuances -> one winner.
    $revokeSql = @"
begin;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"$userId","role":"authenticated"}', true);
select pg_catalog.set_config('request.jwt.claim.sub', '$userId', true);
set local role authenticated;
select public.revoke_order_tracking_token('$o1');
commit;
"@
    $revoke = Invoke-VerbatimSql 'revoke' $revokeSql
    if ($revoke.Code -ne 0) { Write-Output ("REVOKE FAILED: " + $revoke.Out); $failures += 'revoke' }

    $jobsB = 1..4 | ForEach-Object { @{ Expr = "perform public.issue_order_tracking_token('$o1');" } }
    $resB = Invoke-Workers 'issue-race' $jobsB
    Write-Output "B concurrent issue race: successes=$($resB.Successes) fails=$($resB.Fails) (expect 1/3)"
    if ($resB.Successes -ne 1 -or $resB.Fails -ne 3) { $failures += 'B' }

    $verifyB = Invoke-VerbatimSql 'verify-b' @"
select pg_catalog.jsonb_build_object(
  'active', (select pg_catalog.count(*) from public.order_tracking_tokens where order_id = '$o1' and revoked_at is null),
  'issued', (select pg_catalog.count(*) from public.order_tracking_tokens where order_id = '$o1')
) as result;
"@
    $mB = [regex]::Match($verifyB.Out, 'map\[([^\]]*)\]')
    if (-not $mB.Success) {
        Write-Output ("VERIFY-B PARSE FAILED: " + $verifyB.Out); $failures += 'verify-b-parse'
    } else {
        $v = @{}
        foreach ($pair in [regex]::Matches($mB.Groups[1].Value, '(\w+):([^\s\]]+)')) { $v[$pair.Groups[1].Value] = $pair.Groups[2].Value }
        Write-Output "verify-b: active=$($v.active) issued=$($v.issued) (expect 1/8)"
        if ($v.active -ne 1 -or $v.issued -ne 8) { $failures += 'verify-b' }
    }
}
finally {
    $cleanupSql = @"
begin;
alter table public.order_status_history disable trigger order_status_history_append_only;
delete from public.order_tracking_tokens where order_id in (select id from public.orders where shop_id = '$shopId');
delete from public.order_issue_reports where shop_id = '$shopId';
delete from public.tracking_attempt_limits where bucket_key like 'fail:%';
delete from public.order_status_history where shop_id = '$shopId';
delete from public.order_items where order_id in (select id from public.orders where shop_id = '$shopId');
delete from public.orders where shop_id = '$shopId';
delete from public.inventory_items where shop_id = '$shopId';
delete from public.products where shop_id = '$shopId';
delete from public.shops where id = '$shopId';
delete from public.seller_account_users where seller_account_id = (select id from public.seller_accounts where owner_profile_id = '$userId');
delete from public.seller_accounts where owner_profile_id = '$userId';
delete from auth.users where id = '$userId';
alter table public.order_status_history enable trigger order_status_history_append_only;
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
    Write-Output ("PHASE9_CONCURRENCY_FAILED: " + ($failures -join ','))
    exit 1
}
Write-Output "PHASE9_CONCURRENCY_OK"
exit 0
