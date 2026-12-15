// Daraja callback receiver (public; JWT verification disabled in config).
// Callbacks have no signature, so nothing is applied from the callback
// alone: every event is written to the idempotent provider-event log, then
// the result is verified server-to-server via the STK Query API, and only a
// verified success calls apply_verified_payment(). Daraja receives a 200
// acknowledgement once the event is durably recorded.
import { getMpesaConfig, stkQuery } from '../_shared/daraja.ts'
import { handleOptions, jsonResponse, serviceClient } from '../_shared/http.ts'

interface CallbackItem {
  Name?: string
  Value?: unknown
}

function metadataValue(items: CallbackItem[] | undefined, name: string): unknown {
  if (!Array.isArray(items)) return null
  for (const item of items) {
    if (String(item.Name ?? '') === name) return item.Value ?? null
  }
  return null
}

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  let payload: Record<string, unknown>
  try {
    payload = await request.json() as Record<string, unknown>
  } catch {
    return jsonResponse({ Result: { ResultCode: 1, ResultDesc: 'Invalid JSON.' } }, 400)
  }

  const body = (payload.Body ?? {}) as Record<string, unknown>
  const callback = (body.stkCallback ?? {}) as Record<string, unknown>
  const checkoutRequestId = String(callback.CheckoutRequestID ?? '')
  const merchantRequestId = String(callback.MerchantRequestID ?? '')
  const resultCode = callback.ResultCode == null ? '' : String(callback.ResultCode)
  const resultDesc = String(callback.ResultDesc ?? '')
  const items = callback.CallbackMetadata && typeof callback.CallbackMetadata === 'object'
    ? ((callback.CallbackMetadata as Record<string, unknown>).Item as CallbackItem[] | undefined)
    : undefined

  const amountValue = metadataValue(items, 'Amount')
  const phoneValue = metadataValue(items, 'PhoneNumber')
  const receipt = (metadataValue(items, 'MpesaReceiptNumber') as string | null) ?? null

  const supabase = serviceClient()

  if (!checkoutRequestId) {
    return jsonResponse({ Result: { ResultCode: 0, ResultDesc: 'Accepted.' } })
  }

  const providerEventId = `${checkoutRequestId}:${resultCode}:${receipt ?? ''}`
  const { data: recorded, error: recordError } = await supabase.rpc('record_payment_provider_event', {
    p_provider_event_id: providerEventId,
    p_checkout_request_id: checkoutRequestId,
    p_result_code: resultCode,
    p_receipt_number: receipt,
    p_amount_minor: amountValue == null ? null : Math.round(Number(amountValue) * 100),
    p_phone_number: phoneValue == null ? null : String(phoneValue),
    p_raw_payload: payload,
    p_outcome: 'received',
    p_error_message: merchantRequestId ? null : 'Missing MerchantRequestID.',
  })

  if (recordError) {
    // Return 500 so Daraja retries delivery of an unrecorded event.
    return jsonResponse({ Result: { ResultCode: 1, ResultDesc: 'Recording failed.' } }, 500)
  }

  const recordedRow = Array.isArray(recorded) ? recorded[0] : recorded
  const attemptId = (recordedRow?.attempt_id as string | null) ?? null
  const attemptStatus = (recordedRow?.attempt_status as string | null) ?? null

  if (!attemptId || attemptStatus === 'succeeded') {
    return jsonResponse({ Result: { ResultCode: 0, ResultDesc: 'Accepted.' } })
  }

  const config = getMpesaConfig()
  if (!config) {
    return jsonResponse({ Result: { ResultCode: 0, ResultDesc: 'Accepted.' } })
  }

  let query: Awaited<ReturnType<typeof stkQuery>>
  try {
    query = await stkQuery(config, checkoutRequestId)
  } catch {
    // Verification unavailable right now: the recorded event plus the
    // reconcile function will resolve this attempt later.
    return jsonResponse({ Result: { ResultCode: 0, ResultDesc: 'Accepted.' } })
  }

  if (query.resultCode === '0' && query.receiptNumber) {
    const { error } = await supabase.rpc('apply_verified_payment', {
      p_attempt_id: attemptId,
      p_receipt_number: query.receiptNumber,
      p_amount_minor: query.amountMinor ?? (amountValue == null ? null : Math.round(Number(amountValue) * 100)),
      p_phone_number: query.phoneNumber,
    })
    if (error) {
      console.error('mpesa-callback apply failed', checkoutRequestId, error.message)
    }
  } else if (query.resultCode) {
    await supabase.rpc('fail_payment_attempt', {
      p_attempt_id: attemptId,
      p_reason: query.resultDescription || resultDesc || 'Payment was not completed at M-Pesa.',
    }).then(() => undefined, () => undefined)
  }

  return jsonResponse({ Result: { ResultCode: 0, ResultDesc: 'Accepted.' } })
})
