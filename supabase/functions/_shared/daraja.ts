// Shared Safaricom Daraja (M-Pesa) helpers for Tokologue Edge Functions.
//
// Till STK Push: TransactionType "CustomerBuyGoodsOnline", PartyB is the
// Till Number, BusinessShortCode is the store shortcode issued at go-live.
// Callbacks carry no signature, so callers must verify results server-side
// with the STK Query API before applying any billing change (see
// mpesa-callback / mpesa-reconcile).

export interface MpesaConfig {
  baseUrl: string
  consumerKey: string
  consumerSecret: string
  shortcode: string
  passkey: string
  tillNumber: string
  transactionType: string
  callbackUrl: string
}

export function getMpesaConfig(): MpesaConfig | null {
  const consumerKey = Deno.env.get('MPESA_CONSUMER_KEY') ?? ''
  const consumerSecret = Deno.env.get('MPESA_CONSUMER_SECRET') ?? ''
  const shortcode = Deno.env.get('MPESA_SHORTCODE') ?? ''
  const passkey = Deno.env.get('MPESA_PASSKEY') ?? ''
  const tillNumber = Deno.env.get('MPESA_TILL_NUMBER') ?? ''
  if (!consumerKey || !consumerSecret || !shortcode || !passkey || !tillNumber) {
    return null
  }

  const environment = (Deno.env.get('MPESA_ENV') ?? 'sandbox').toLowerCase()
  const baseUrl = environment === 'production'
    ? 'https://api.safaricom.co.ke'
    : 'https://sandbox.safaricom.co.ke'

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')
  const callbackUrl = Deno.env.get('MPESA_CALLBACK_URL')
    ?? (supabaseUrl ? `${supabaseUrl}/functions/v1/mpesa-callback` : '')

  return {
    baseUrl,
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    tillNumber,
    transactionType: Deno.env.get('MPESA_TRANSACTION_TYPE') ?? 'CustomerBuyGoodsOnline',
    callbackUrl,
  }
}

function eastAfricaTimestamp(date: Date): string {
  // Daraja expects yyyyMMddHHmmss in East Africa Time (UTC+3, no DST).
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${eat.getUTCFullYear()}${pad(eat.getUTCMonth() + 1)}${pad(eat.getUTCDate())}${pad(eat.getUTCHours())}${pad(eat.getUTCMinutes())}${pad(eat.getUTCSeconds())}`
}

function stkPassword(config: MpesaConfig, timestamp: string): string {
  return btoa(`${config.shortcode}${config.passkey}${timestamp}`)
}

export function normalizeMpesaPhone(phoneNumber: string): string {
  const digits = phoneNumber.replace(/[^0-9]/g, '')
  if (digits.startsWith('254')) return digits
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`
  return digits
}

export async function getAccessToken(config: MpesaConfig): Promise<string> {
  const basic = btoa(`${config.consumerKey}:${config.consumerSecret}`)
  const response = await fetch(`${config.baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${basic}` },
  })
  if (!response.ok) {
    throw new Error(`Daraja token request failed with HTTP ${response.status}.`)
  }
  const payload = await response.json() as { access_token?: string }
  if (!payload.access_token) {
    throw new Error('Daraja token response did not include an access token.')
  }
  return payload.access_token
}

export interface StkPushInput {
  phoneNumber: string
  amountMinor: number
  accountReference: string
  transactionDesc: string
}

export interface StkPushResult {
  merchantRequestId: string
  checkoutRequestId: string
  responseCode: string
  responseDescription: string
  customerMessage: string
}

function sanitizeProviderText(value: unknown, max = 160): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function darajaErrorMessage(payload: Record<string, unknown>, httpStatus: number): string {
  const responseDescription = sanitizeProviderText(payload.ResponseDescription)
  const customerMessage = sanitizeProviderText(payload.CustomerMessage)
  const errorCode = sanitizeProviderText(payload.errorCode ?? payload.error_code)
  const errorMessage = sanitizeProviderText(payload.errorMessage ?? payload.error_description)
  const parts = [responseDescription, customerMessage, errorMessage].filter(Boolean)
  const detail = parts[0] ?? ''
  if (errorCode && detail) return `Daraja STK Push failed (HTTP ${httpStatus}, ${errorCode}): ${detail}`
  if (errorCode) return `Daraja STK Push failed (HTTP ${httpStatus}, ${errorCode}).`
  if (detail) return `Daraja STK Push failed (HTTP ${httpStatus}): ${detail}`
  return `Daraja STK Push failed with HTTP ${httpStatus}.`
}

export async function stkPush(config: MpesaConfig, input: StkPushInput): Promise<StkPushResult> {
  if (input.amountMinor % 100 !== 0) {
    throw new Error('M-Pesa amount must be a whole KES amount.')
  }
  const token = await getAccessToken(config)
  const timestamp = eastAfricaTimestamp(new Date())
  const phone = normalizeMpesaPhone(input.phoneNumber)

  const response = await fetch(`${config.baseUrl}/mpesa/stkpush/v1/processrequest`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: config.shortcode,
      Password: stkPassword(config, timestamp),
      Timestamp: timestamp,
      TransactionType: config.transactionType,
      Amount: input.amountMinor / 100,
      PartyA: phone,
      PartyB: config.tillNumber,
      PhoneNumber: phone,
      CallBackURL: config.callbackUrl,
      AccountReference: input.accountReference.slice(0, 12),
      TransactionDesc: input.transactionDesc.slice(0, 13),
    }),
  })

  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  const result: StkPushResult = {
    merchantRequestId: String(payload.MerchantRequestID ?? ''),
    checkoutRequestId: String(payload.CheckoutRequestID ?? ''),
    responseCode: String(payload.ResponseCode ?? ''),
    responseDescription: String(payload.ResponseDescription ?? ''),
    customerMessage: String(payload.CustomerMessage ?? ''),
  }
  if (!response.ok || result.responseCode !== '0' || !result.checkoutRequestId) {
    throw new Error(darajaErrorMessage(payload, response.status))
  }
  return result
}

export interface StkQueryResult {
  responseCode: string
  responseDescription: string
  merchantRequestId: string
  checkoutRequestId: string
  resultCode: string
  resultDescription: string
  amountMinor: number | null
  receiptNumber: string | null
  phoneNumber: string | null
}

function metadataValue(items: unknown, name: string): unknown {
  if (!Array.isArray(items)) return null
  for (const item of items as Array<Record<string, unknown>>) {
    if (String(item.Name ?? '') === name) return item.Value ?? null
  }
  return null
}

export async function stkQuery(config: MpesaConfig, checkoutRequestId: string): Promise<StkQueryResult> {
  const token = await getAccessToken(config)
  const timestamp = eastAfricaTimestamp(new Date())

  const response = await fetch(`${config.baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      BusinessShortCode: config.shortcode,
      Password: stkPassword(config, timestamp),
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
  })

  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  const items = payload.CallbackMetadata && typeof payload.CallbackMetadata === 'object'
    ? (payload.CallbackMetadata as Record<string, unknown>).Item
    : null
  const amount = metadataValue(items, 'Amount')
  const phone = metadataValue(items, 'PhoneNumber')

  return {
    responseCode: String(payload.ResponseCode ?? ''),
    responseDescription: String(payload.ResponseDescription ?? ''),
    merchantRequestId: String(payload.MerchantRequestID ?? ''),
    checkoutRequestId: String(payload.CheckoutRequestID ?? checkoutRequestId),
    resultCode: String(payload.ResultCode ?? ''),
    resultDescription: String(payload.ResultDesc ?? ''),
    amountMinor: amount == null ? null : Math.round(Number(amount) * 100),
    receiptNumber: (metadataValue(items, 'MpesaReceiptNumber') as string | null) ?? null,
    phoneNumber: phone == null ? null : normalizeMpesaPhone(String(phone)),
  }
}
