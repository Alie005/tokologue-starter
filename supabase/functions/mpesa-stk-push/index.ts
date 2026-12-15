// Initiates a Daraja STK Push for an existing, unpaid payment attempt.
// The attempt row must be created first via create_subscription_payment RPC;
// this function never creates coverage — only apply_verified_payment does,
// after server-side STK Query verification of the callback.
import { getMpesaConfig, stkPush } from '../_shared/daraja.ts'
import { handleOptions, jsonResponse, serviceClient, userClient } from '../_shared/http.ts'

interface PaymentAttemptRow {
  id: string
  seller_account_id: string
  kind: string
  arrangement: string
  amount_minor: number
  currency: string
  status: string
  phone_number: string | null
  checkout_request_id: string | null
}

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  let attemptId = ''
  try {
    const body = await request.json() as { payment_attempt_id?: string }
    attemptId = body.payment_attempt_id ?? ''
  } catch {
    return jsonResponse({ error: 'A payment_attempt_id is required.' }, 400)
  }
  if (!attemptId) return jsonResponse({ error: 'A payment_attempt_id is required.' }, 400)

  // The caller’s own JWT scopes the read via RLS (seller-account membership).
  const userSupabase = userClient(request)
  const { data: attempt, error: attemptError } = await userSupabase
    .from('payment_attempts')
    .select('id, seller_account_id, kind, arrangement, amount_minor, currency, status, phone_number, checkout_request_id')
    .eq('id', attemptId)
    .maybeSingle<PaymentAttemptRow>()

  if (attemptError) return jsonResponse({ error: 'Could not load the payment attempt.' }, 500)
  if (!attempt) return jsonResponse({ error: 'Payment attempt not found.' }, 404)

  if (attempt.status === 'initiated' && attempt.checkout_request_id) {
    return jsonResponse({
      status: 'initiated',
      checkout_request_id: attempt.checkout_request_id,
      message: 'An M-Pesa prompt was already sent for this payment.',
    })
  }
  if (attempt.status !== 'created' && attempt.status !== 'pending') {
    return jsonResponse({ error: `This payment attempt cannot be paid (status: ${attempt.status}).` }, 409)
  }
  if (!attempt.phone_number) {
    return jsonResponse({ error: 'This payment attempt has no phone number.' }, 400)
  }

  const config = getMpesaConfig()
  if (!config) {
    return jsonResponse(
      { error: 'M-Pesa billing is not configured yet. Please contact Tokologue support.' },
      503,
    )
  }

  const accountReference = `TOK${attempt.id.replace(/-/g, '').slice(0, 9).toUpperCase()}`
  let result: Awaited<ReturnType<typeof stkPush>>
  try {
    result = await stkPush(config, {
      phoneNumber: attempt.phone_number,
      amountMinor: Number(attempt.amount_minor),
      accountReference,
      transactionDesc: 'Tokologue plan',
    })
  } catch (error) {
    // A rejected push (provider responded) fails the attempt; coverage is
    // never affected. Network failures leave the attempt payable for retry.
    const message = error instanceof Error ? error.message : 'STK Push failed.'
    const isProviderRejection = /Daraja|failed|rejected|invalid|insufficient/i.test(message)
    if (isProviderRejection) {
      await serviceClient().rpc('fail_payment_attempt', {
        p_attempt_id: attempt.id,
        p_reason: message,
      }).then(() => undefined, () => undefined)
    }
    return jsonResponse({ error: message }, 502)
  }

  const { error: recordError } = await serviceClient().rpc('record_stk_push_initiated', {
    p_attempt_id: attempt.id,
    p_checkout_request_id: result.checkoutRequestId,
    p_merchant_request_id: result.merchantRequestId,
  })
  if (recordError) {
    return jsonResponse({ error: 'The M-Pesa prompt was sent but could not be recorded.' }, 500)
  }

  return jsonResponse({
    status: 'initiated',
    checkout_request_id: result.checkoutRequestId,
    message: result.customerMessage || 'Check your phone and enter your M-Pesa PIN.',
  })
})
