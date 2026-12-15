// Scheduled subscription lifecycle pass. Runs run_subscription_lifecycle()
// (transitions, notifications, due snapshot jobs, aggregates, safe purge),
// then makes one best-effort email pass for notifications created in the
// last 15 minutes when an email provider (Resend) is configured. In-app
// notifications in seller_notifications are the durable record.
import { handleOptions, isCronAuthorized, jsonResponse, serviceClient } from '../_shared/http.ts'

interface NotificationRow {
  id: string
  seller_account_id: string
  title: string
  body: string
  link_path: string | null
}

async function ownerEmail(supabase: ReturnType<typeof serviceClient>, accountId: string): Promise<string | null> {
  const { data: account } = await supabase
    .from('seller_accounts')
    .select('owner_profile_id')
    .eq('id', accountId)
    .maybeSingle()
  const ownerId = (account?.owner_profile_id as string | undefined) ?? null
  if (!ownerId) return null
  const { data } = await supabase.auth.admin.getUserById(ownerId)
  return data.user?.email ?? null
}

async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? ''
  const from = Deno.env.get('RESEND_FROM') ?? ''
  if (!apiKey || !from) return false
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to, subject, text }),
  })
  return response.ok
}

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  if (!isCronAuthorized(request)) return jsonResponse({ error: 'Unauthorized.' }, 401)

  const supabase = serviceClient()
  const { data, error } = await supabase.rpc('run_subscription_lifecycle')
  if (error) return jsonResponse({ error: 'Lifecycle run failed.', detail: error.message }, 500)

  let emailsSent = 0
  const resendConfigured = Boolean(Deno.env.get('RESEND_API_KEY')) && Boolean(Deno.env.get('RESEND_FROM'))
  if (resendConfigured) {
    const since = new Date(Date.now() - 15 * 60 * 1000).toISOString()
    const { data: notifications } = await supabase
      .from('seller_notifications')
      .select('id, seller_account_id, title, body, link_path')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(100)
      .returns<NotificationRow[]>()

    const emailByAccount = new Map<string, string | null>()
    for (const notification of notifications ?? []) {
      if (!emailByAccount.has(notification.seller_account_id)) {
        emailByAccount.set(
          notification.seller_account_id,
          await ownerEmail(supabase, notification.seller_account_id),
        )
      }
      const email = emailByAccount.get(notification.seller_account_id)
      if (!email) continue
      const sent = await sendEmail(
        email,
        `Tokologue: ${notification.title}`,
        `${notification.body}\n`,
      ).catch(() => false)
      if (sent) emailsSent++
    }
  }

  return jsonResponse({ lifecycle: data, emails_sent: emailsSent, email_configured: resendConfigured })
})
