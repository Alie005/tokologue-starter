// Reconciliation: verifies initiated attempts whose callback was missed or
// unverifiable at callback time, using the STK Query API. Verified success
// applies coverage via apply_verified_payment(); a confirmed provider
// failure fails the attempt. Transient query errors leave the attempt for
// the next run. Cron-secret or service-role authorized.
import { getMpesaConfig, stkQuery } from '../_shared/daraja.ts'
import { handleOptions, isCronAuthorized, jsonResponse, serviceClient } from '../_shared/http.ts'

interface AttemptRow {
  id: string
  checkout_request_id: string | null
  created_at: string
}

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  if (!isCronAuthorized(request)) return jsonResponse({ error: 'Unauthorized.' }, 401)

  const config = getMpesaConfig()
  if (!config) return jsonResponse({ error: 'M-Pesa billing is not configured.' }, 503)

  const supabase = serviceClient()
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString()
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const { data, error } = await supabase
    .from('payment_attempts')
    .select('id, checkout_request_id, created_at')
    .eq('status', 'initiated')
    .not('checkout_request_id', 'is', null)
    .lte('created_at', twoMinutesAgo)
    .gte('created_at', oneDayAgo)
    .order('created_at', { ascending: true })
    .limit(50)
    .returns<AttemptRow[]>()

  if (error) return jsonResponse({ error: 'Could not load initiated attempts.' }, 500)

  let applied = 0
  let failed = 0
  let pending = 0

  for (const attempt of data ?? []) {
    if (!attempt.checkout_request_id) continue
    let query: Awaited<ReturnType<typeof stkQuery>>
    try {
      query = await stkQuery(config, attempt.checkout_request_id)
    } catch {
      pending++
      continue
    }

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
    }).then(() => undefined, () => undefined)

    if (query.resultCode === '0' && query.receiptNumber && query.amountMinor != null) {
      const { error: applyError } = await supabase.rpc('apply_verified_payment', {
        p_attempt_id: attempt.id,
        p_receipt_number: query.receiptNumber,
        p_amount_minor: query.amountMinor,
        p_phone_number: query.phoneNumber,
      })
      if (!applyError) applied++
      else pending++
    } else if (query.resultCode) {
      const { error: failError } = await supabase.rpc('fail_payment_attempt', {
        p_attempt_id: attempt.id,
        p_reason: query.resultDescription || 'Payment was not completed at M-Pesa.',
      })
      if (!failError) failed++
      else pending++
    } else {
      pending++
    }
  }

  return jsonResponse({ scanned: (data ?? []).length, applied, failed, pending })
})
