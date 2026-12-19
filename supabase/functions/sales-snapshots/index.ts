// Sales snapshot generation and seller download links.
//
// Actions:
//   { "action": "generate" }      Cron/service authorized. Creates due jobs,
//                                 builds one CSV artifact per job in the
//                                 private `sales-exports` bucket (periods with
//                                 no eligible orders are skipped — no empty
//                                 artifact is generated), records the artifact,
//                                 notifies the seller in-app, attempts email
//                                 delivery (with one retry on a later pass),
//                                 then runs the guarded purge pass. Once a
//                                 valid artifact is safely stored, purge is
//                                 not blocked by email/download failures.
//   { "action": "download-url" }  Authenticated seller. Returns a 60-second
//                                 signed URL for their own snapshot artifact.
import { handleOptions, isCronAuthorized, jsonResponse, serviceClient, userClient } from '../_shared/http.ts'

interface SnapshotJob {
  id: string
  seller_account_id: string
  shop_id: string
  frequency: string
  period_start: string
  period_end: string
  status: string
  artifact_storage_path: string | null
}

interface OrderRow {
  id: string
  order_reference: string | null
  submitted_at: string
  customer_name: string
  customer_whatsapp: string
  fulfillment_method: string
  status: string
  total_minor: number
}

interface ItemRow {
  order_id: string
  product_title: string
  variant_name: string | null
  quantity: number
  unit_price_minor: number
  line_total_minor: number
}

function csvEscape(value: string | number | null | undefined): string {
  const text = value == null ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const CSV_HEADER =
  'order_reference,submitted_at,shop_name,customer_name,customer_whatsapp,fulfillment_method,status,product_title,variant_name,quantity,unit_price_minor,line_total_minor,order_total_minor'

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

async function sendDeliveryEmail(to: string, job: SnapshotJob): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY') ?? ''
  const from = Deno.env.get('RESEND_FROM') ?? ''
  if (!apiKey || !from) return false
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      subject: 'Your Tokologue sales snapshot is ready',
      text: [
        'A sales snapshot for your records has been generated.',
        `Period: ${job.period_start} to ${job.period_end}`,
        '',
        'Sign in to Tokologue Sales records to download it.',
      ].join('\n'),
    }),
  })
  return response.ok
}

async function fetchOrders(
  supabase: ReturnType<typeof serviceClient>,
  job: SnapshotJob,
): Promise<OrderRow[]> {
  const orders: OrderRow[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('orders')
      .select('id, order_reference, submitted_at, customer_name, customer_whatsapp, fulfillment_method, status, total_minor')
      .eq('shop_id', job.shop_id)
      .gte('submitted_at', job.period_start)
      .lt('submitted_at', job.period_end)
      .order('submitted_at', { ascending: true })
      .range(offset, offset + pageSize - 1)
      .returns<OrderRow[]>()
    if (error) throw new Error(`Could not read orders for snapshot ${job.id}.`)
    orders.push(...(data ?? []))
    if (!data || data.length < pageSize) break
  }
  return orders
}

async function fetchItems(
  supabase: ReturnType<typeof serviceClient>,
  orderIds: string[],
): Promise<Map<string, ItemRow[]>> {
  const byOrder = new Map<string, ItemRow[]>()
  for (let i = 0; i < orderIds.length; i += 200) {
    const chunk = orderIds.slice(i, i + 200)
    const { data, error } = await supabase
      .from('order_items')
      .select('order_id, product_title, variant_name, quantity, unit_price_minor, line_total_minor')
      .in('order_id', chunk)
      .returns<ItemRow[]>()
    if (error) throw new Error('Could not read order items for snapshot.')
    for (const item of data ?? []) {
      const list = byOrder.get(item.order_id) ?? []
      list.push(item)
      byOrder.set(item.order_id, list)
    }
  }
  return byOrder
}

async function generateSnapshots(request: Request): Promise<Response> {
  if (!isCronAuthorized(request)) return jsonResponse({ error: 'Unauthorized.' }, 401)

  const supabase = serviceClient()
  await supabase.rpc('create_due_snapshot_jobs').then(() => undefined, () => undefined)

  const { data: jobs, error } = await supabase
    .from('snapshot_jobs')
    .select('id, seller_account_id, shop_id, frequency, period_start, period_end, status, artifact_storage_path')
    .eq('status', 'pending')
    .order('period_start', { ascending: true })
    .limit(20)
    .returns<SnapshotJob[]>()

  if (error) return jsonResponse({ error: 'Could not load pending snapshot jobs.' }, 500)

  let generated = 0
  let failed = 0
  let skipped = 0

  for (const job of jobs ?? []) {
    try {
      await supabase.from('snapshot_jobs').update({ status: 'generating' }).eq('id', job.id)

      const { data: shop } = await supabase
        .from('shops')
        .select('name')
        .eq('id', job.shop_id)
        .maybeSingle()
      const shopName = (shop?.name as string | undefined) ?? ''

      const orders = await fetchOrders(supabase, job)

      // No eligible records: never generate an empty CSV and never purge.
      if (orders.length === 0) {
        await supabase.from('snapshot_jobs')
          .update({ status: 'skipped_no_records', error_message: null })
          .eq('id', job.id)
        skipped++
        continue
      }

      const itemsByOrder = await fetchItems(supabase, orders.map((order) => order.id))

      const lines: string[] = [CSV_HEADER]
      for (const order of orders) {
        const items = itemsByOrder.get(order.id) ?? []
        const base = [
          csvEscape(order.order_reference),
          csvEscape(order.submitted_at),
          csvEscape(shopName),
          csvEscape(order.customer_name),
          csvEscape(order.customer_whatsapp),
          csvEscape(order.fulfillment_method),
          csvEscape(order.status),
        ]
        if (items.length === 0) {
          lines.push([...base, '', '', '', '', '', csvEscape(order.total_minor)].join(','))
        } else {
          for (const item of items) {
            lines.push([
              ...base,
              csvEscape(item.product_title),
              csvEscape(item.variant_name),
              csvEscape(item.quantity),
              csvEscape(item.unit_price_minor),
              csvEscape(item.line_total_minor),
              csvEscape(order.total_minor),
            ].join(','))
          }
        }
      }

      const csv = lines.join('\n') + '\n'
      const path = `${job.seller_account_id}/${job.id}.csv`
      const { error: uploadError } = await supabase.storage
        .from('sales-exports')
        .upload(path, csv, { contentType: 'text/csv', upsert: true })
      if (uploadError) throw new Error('Snapshot artifact upload failed.')

      const { error: artifactError } = await supabase.rpc('record_snapshot_artifact', {
        p_job_id: job.id,
        p_storage_path: path,
        p_artifact_bytes: new TextEncoder().encode(csv).length,
      })
      if (artifactError) throw new Error('Snapshot artifact could not be recorded.')

      const email = await ownerEmail(supabase, job.seller_account_id)
      const emailConfigured = Boolean(Deno.env.get('RESEND_API_KEY')) && Boolean(Deno.env.get('RESEND_FROM'))
      if (emailConfigured && email) {
        const sent = await sendDeliveryEmail(email, job).catch(() => false)
        await supabase.rpc('record_snapshot_delivery_attempt', {
          p_job_id: job.id,
          p_success: sent,
          p_error_message: sent ? null : 'Email delivery failed.',
        })
      } else {
        await supabase.rpc('record_snapshot_delivery_attempt', {
          p_job_id: job.id,
          p_success: false,
          p_error_message: 'Email provider is not configured.',
        })
      }
      generated++
    } catch (generationError) {
      failed++
      const message = generationError instanceof Error ? generationError.message : 'Snapshot generation failed.'
      await supabase.from('snapshot_jobs')
        .update({ status: 'failed', error_message: message.slice(0, 300) })
        .eq('id', job.id)
        .then(() => undefined, () => undefined)
    }
  }

  // One email retry for artifacts whose first delivery attempt failed and
  // which have not been delivered yet. The artifact already sits safely in
  // the seller workspace with an in-app notification, so purge proceeds
  // regardless of the outcome.
  let retried = 0
  const { data: retryJobs } = await supabase
    .from('snapshot_jobs')
    .select('id, seller_account_id, shop_id, frequency, period_start, period_end, status, artifact_storage_path')
    .eq('status', 'generated')
    .not('artifact_storage_path', 'is', null)
    .lt('delivery_attempts', 2)
    .is('delivered_at', null)
    .order('period_start', { ascending: true })
    .limit(20)
    .returns<SnapshotJob[]>()
  for (const job of retryJobs ?? []) {
    const email = await ownerEmail(supabase, job.seller_account_id)
    const emailConfigured = Boolean(Deno.env.get('RESEND_API_KEY')) && Boolean(Deno.env.get('RESEND_FROM'))
    if (emailConfigured && email) {
      const sent = await sendDeliveryEmail(email, job).catch(() => false)
      await supabase.rpc('record_snapshot_delivery_attempt', {
        p_job_id: job.id,
        p_success: sent,
        p_error_message: sent ? null : 'Email delivery failed.',
      })
    }
    retried++
  }

  const { data: purge } = await supabase.rpc('purge_eligible_records').then(
    (result) => ({ data: result.data }),
    () => ({ data: null }),
  )

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { data: expiredJobs } = await supabase
    .from('snapshot_jobs')
    .select('id, artifact_storage_path')
    .eq('status', 'purged')
    .not('artifact_storage_path', 'is', null)
    .lte('purge_completed_at', thirtyDaysAgo)
    .limit(50)
    .returns<SnapshotJob[]>()

  let cleaned = 0
  for (const job of expiredJobs ?? []) {
    if (!job.artifact_storage_path) continue
    const { error: removeError } = await supabase.storage
      .from('sales-exports')
      .remove([job.artifact_storage_path])
    if (!removeError || removeError.message?.includes('not found')) {
      await supabase.from('snapshot_jobs')
        .update({ artifact_storage_path: null })
        .eq('id', job.id)
        .then(() => undefined, () => undefined)
      cleaned++
    }
  }

  return jsonResponse({ generated, failed, skipped, retried, purge, cleaned })
}

async function downloadUrl(request: Request, jobId: string): Promise<Response> {
  if (!jobId) return jsonResponse({ error: 'A job_id is required.' }, 400)

  const userSupabase = userClient(request)
  const { data: job, error } = await userSupabase
    .from('snapshot_jobs')
    .select('id, artifact_storage_path')
    .eq('id', jobId)
    .maybeSingle()

  if (error) return jsonResponse({ error: 'Could not load the snapshot job.' }, 500)
  if (!job?.artifact_storage_path) return jsonResponse({ error: 'Snapshot artifact not found.' }, 404)

  const { data, error: signError } = await serviceClient().storage
    .from('sales-exports')
    .createSignedUrl(job.artifact_storage_path, 60)

  if (signError || !data?.signedUrl) {
    return jsonResponse({ error: 'Could not create a download link.' }, 500)
  }
  return jsonResponse({ url: data.signedUrl, expires_in_seconds: 60 })
}

Deno.serve(async (request: Request) => {
  const options = handleOptions(request)
  if (options) return options
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  let body: { action?: string; job_id?: string }
  try {
    body = await request.json() as { action?: string; job_id?: string }
  } catch {
    return jsonResponse({ error: 'A JSON body with an action is required.' }, 400)
  }

  if (body.action === 'generate') return generateSnapshots(request)
  if (body.action === 'download-url') return downloadUrl(request, body.job_id ?? '')
  return jsonResponse({ error: 'Unsupported action.' }, 400)
})
