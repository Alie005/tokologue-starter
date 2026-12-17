// Reconciliation: verifies initiated attempts whose callback was missed or
// unverifiable at callback time, using the STK Query API. Verified success
// applies coverage via apply_verified_payment(); a confirmed provider
// failure fails the attempt. Transient/unknown outcomes leave the attempt for
// the next run. After a bounded window, a final query may mark an attempt as
// unresolved-abandoned (never as failed) so the UI does not wait forever;
// a later verified success can still be applied by apply_verified_payment().
// Cron-secret or service-role authorized.
import { getMpesaConfig, stkQuery } from '../_shared/daraja.ts'
import { handleOptions, isCronAuthorized, jsonResponse, serviceClient } from '../_shared/http.ts'
import { classifyStkResult, sanitizeProviderReason } from '../_shared/mpesaOutcome.ts'

interface AttemptRow {
  id: string
  checkout_request_id: string | null
  created_at: string
  last_reconciled_at: string | null
  reconcile_attempts: number | null
  status?: string
}

const MIN_AGE_MS = 2 * 60 * 1000
const MAX_RECONCILE_AGE_MS = 24 * 60 * 60 * 1000
// After this age we still perform one final query; if still unresolved we mark
// the attempt as unresolved-abandoned (distinct from provider-confirmed failure).
const FINAL_QUERY_AGE_MS = 2 * 60 * 60 * 1000

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  if (!isCronAuthorized(request)) return jsonResponse({ error: 'Unauthorized.' }, 401)

  const config = getMpesaConfig()
  if (!config) return jsonResponse({ error: 'M-Pesa billing is not configured.' }, 503)

  const supabase = serviceClient()
  const now = Date.now()
  const twoMinutesAgo = new Date(now - MIN_AGE_MS).toISOString()
  const oneDayAgo = new Date(now - MAX_RECONCILE_AGE_MS).toISOString()

  const { data, error } = await supabase
    .from('payment_attempts')
    .select('id, checkout_request_id, created_at, last_reconciled_at, reconcile_attempts, status')
    .in('status', ['initiated', 'abandoned'])
    .not('checkout_request_id', 'is', null)
    .lte('created_at', twoMinutesAgo)
    .gte('created_at', oneDayAgo)
    .order('created_at', { ascending: true })
    .limit(50)
    .returns<(AttemptRow & { status: string })[]>()

  if (error) return jsonResponse({ error: 'Could not load initiated attempts.' }, 500)

  let applied = 0
  let failed = 0
  let pending = 0
  let abandonedUnresolved = 0

  for (const attempt of data ?? []) {
    if (!attempt.checkout_request_id) continue

    const ageMs = now - new Date(attempt.created_at).getTime()
    const isFinalWindow = ageMs >= FINAL_QUERY_AGE_MS

    let query: Awaited<ReturnType<typeof stkQuery>>
    try {
      query = await stkQuery(config, attempt.checkout_request_id)
    } catch {
      // Transient provider/network error: never fail the payment.
      // Record a check attempt for observability.
      await supabase.rpc('record_reconcile_check', {
        p_attempt_id: attempt.id,
        p_result_code: '',
        p_result_desc: 'Reconciliation query failed (transient).',
      }).catch((err) => console.error('record_reconcile_check (transient) failed:', err))
      pending++
      continue
    }

    await supabase.rpc('record_reconcile_check', {
      p_attempt_id: attempt.id,
      p_result_code: query.resultCode,
      p_result_desc: query.resultDescription,
    }).catch((err) => console.error('record_reconcile_check failed:', err))

    const providerEventId = `reconcile:${attempt.checkout_request_id}:${query.resultCode}:${query.receiptNumber ?? ''}`
    await supabase.rpc('record_payment_provider_event', {
      p_provider_event_id: providerEventId,
      p_checkout_request_id: attempt.checkout_request_id,
      p_result_code: query.resultCode,
      p_receipt_number: query.receiptNumber,
      p_amount_minor: query.amountMinor,
      p_phone_number: query.phoneNumber,
      p_raw_payload: { source: 'mpesa-reconcile', query },
      p_outcome: 'reconciled',
      p_error_message: null,
    }).catch((err) => console.error('record_payment_provider_event failed:', err))

    // Defensive: never apply a result for a different checkout request.
    if (query.checkoutRequestId && query.checkoutRequestId !== attempt.checkout_request_id) {
      pending++
      continue
    }

    const outcome = classifyStkResult(query.resultCode, query.resultDescription)

    if (outcome.kind === 'success') {
      if (!query.receiptNumber || query.amountMinor == null) {
        pending++
        continue
      }
      const { error: applyError } = await supabase.rpc('apply_verified_payment', {
        p_attempt_id: attempt.id,
        p_receipt_number: query.receiptNumber,
        p_amount_minor: query.amountMinor,
        p_phone_number: query.phoneNumber,
      })
      if (!applyError) applied++
      else pending++
    } else if (outcome.kind === 'definitive_failure') {
      const { error: failError } = await supabase.rpc('fail_payment_attempt', {
        p_attempt_id: attempt.id,
        p_reason: sanitizeProviderReason(query.resultDescription || outcome.reason),
      })
      if (!failError) failed++
      else pending++
    } else {
      // 1037 / still processing / unknown / transiently ambiguous.
      // Keep pending within the normal window. After the final-query window,
      // record an unresolved outcome (not a provider-confirmed failure) so the
      // customer is not left waiting forever. Late verified success remains
      // applicable because apply_verified_payment() accepts abandoned-unresolved.
      if (isFinalWindow) {
        if (attempt.status === 'abandoned') {
          pending++
          continue
        }
        const { error: abandonError } = await supabase.rpc('abandon_unresolved_payment_attempt', {
          p_attempt_id: attempt.id,
          p_reason: 'M-Pesa did not return a final payment result after repeated checks. If money was deducted, contact support with your M-Pesa message.',
        })
        if (!abandonError) abandonedUnresolved++
        else pending++
      } else {
        pending++
      }
    }
  }

  return jsonResponse({
    scanned: (data ?? []).length,
    applied,
    failed,
    pending,
    abandoned_unresolved: abandonedUnresolved,
  })
})



