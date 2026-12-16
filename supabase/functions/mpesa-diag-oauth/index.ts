// Temporary OAuth-only diagnostic for Daraja sandbox verification.
// Does not initiate STK Push, read/write database, or expose secrets.
import { getMpesaConfig, getAccessToken } from '../_shared/daraja.ts'
import { handleOptions, jsonResponse, isCronAuthorized } from '../_shared/http.ts'

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  const cronSecret = Deno.env.get('CRON_SECRET') ?? ''
  const incomingHeader = request.headers.get('x-cron-secret')
  const hasCronSecret = cronSecret.length > 0
  const hasCronHeader = incomingHeader !== null && incomingHeader !== ''
  const cronHeaderMatches = hasCronSecret && hasCronHeader && incomingHeader === cronSecret

  const config = getMpesaConfig()
  const configPresent = {
    MPESA_CONSUMER_KEY: Boolean(Deno.env.get('MPESA_CONSUMER_KEY')),
    MPESA_CONSUMER_SECRET: Boolean(Deno.env.get('MPESA_CONSUMER_SECRET')),
    MPESA_SHORTCODE: Boolean(Deno.env.get('MPESA_SHORTCODE')),
    MPESA_PASSKEY: Boolean(Deno.env.get('MPESA_PASSKEY')),
    MPESA_TILL_NUMBER: Boolean(Deno.env.get('MPESA_TILL_NUMBER')),
  }

  if (!isCronAuthorized(request)) {
    return jsonResponse({
      error: 'Unauthorized.',
      diagnostics: {
        cronSecretPresent: hasCronSecret,
        cronHeaderPresent: hasCronHeader,
        cronHeaderMatches,
        darajaConfigPresent: configPresent,
      },
    }, 401)
  }

  if (!config) {
    return jsonResponse({
      success: false,
      httpStatus: 503,
      error: 'M-Pesa billing is not configured.',
      diagnostics: { darajaConfigPresent: configPresent },
    }, 503)
  }

  try {
    await getAccessToken(config)
    return jsonResponse({ success: true, httpStatus: 200 })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'OAuth request failed.'
    const statusMatch = message.match(/HTTP (\d+)/)
    const status = statusMatch ? Number(statusMatch[1]) : 502
    const sanitized = message.includes('HTTP')
      ? `Daraja OAuth request failed with HTTP ${status}.`
      : 'Daraja OAuth request failed due to a network or configuration error.'
    return jsonResponse({ success: false, httpStatus: status, error: sanitized }, status)
  }
})

