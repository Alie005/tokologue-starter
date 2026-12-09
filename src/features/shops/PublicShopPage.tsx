import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Copy, Share2 } from 'lucide-react'
import { buildPublicShopUrl } from './publicShopUrl'
import { usePublicShop } from './useShops'

const socialLinkLabels: Record<string, string> = {
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  twitter: 'Twitter',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  website: 'Website',
}

function safeSocialLink(key: string, value: string): string | null {
  if (key === 'whatsapp') {
    const phone = value.replace(/[^0-9]/g, '')
    return phone ? `https://wa.me/${phone}` : null
  }
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

export function PublicShopPage() {
  const { slug = '' } = useParams()
  const shopQuery = usePublicShop(slug)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const publicUrl = slug ? buildPublicShopUrl(slug) : ''
  const canShare = 'share' in navigator && typeof navigator.share === 'function'

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  async function shareUrl() {
    if (!navigator.share) {
      setCopyStatus('error')
      return
    }
    try {
      await navigator.share({
        title: shopQuery.data?.name ?? 'Tokologue shop',
        url: publicUrl,
      })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setCopyStatus('error')
      }
    }
  }

  return (
    <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
      <div className="mx-auto max-w-2xl">
        {shopQuery.isLoading ? (
          <section className="rounded-2xl border border-line bg-white p-6 shadow-soft" role="status">
            Loading shop…
          </section>
        ) : shopQuery.isError ? (
          <section className="rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
            <h1 className="text-xl font-semibold">Shop unavailable</h1>
            <p className="mt-2 text-sm text-muted">
              The shop could not be loaded. Please try again.
            </p>
          </section>
        ) : !shopQuery.data ? (
          <section className="rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
            <h1 className="text-xl font-semibold">Shop not found</h1>
            <p className="mt-2 text-sm text-muted">
              This shop is unpublished, unavailable, or does not exist.
            </p>
          </section>
        ) : (
          <article className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
            <div className="border-b border-line bg-brand px-6 py-8 text-white md:px-8">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Tokologue shop</p>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight">{shopQuery.data.name}</h1>
            </div>
            <div className="p-6 md:p-8">
              {shopQuery.data.description ? (
                <p className="whitespace-pre-line text-sm leading-6 text-muted">
                  {shopQuery.data.description}
                </p>
              ) : (
                <p className="text-sm text-muted">No shop description has been added.</p>
              )}

              {Object.entries(shopQuery.data.socialLinks).length > 0 ? (
                <div className="mt-6">
                  <h2 className="mb-3 text-sm font-semibold">Find this shop</h2>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(shopQuery.data.socialLinks).map(([key, value]) => {
                      const href =
                        typeof value === 'string'
                          ? safeSocialLink(key, value)
                          : null
                      return href ? (
                        <a
                          key={key}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-line px-3 py-2 text-sm font-medium text-brand-dark hover:bg-canvas"
                        >
                          {socialLinkLabels[key] ?? key}
                        </a>
                      ) : null
                    })}
                  </div>
                </div>
              ) : null}

              <div className="mt-8 rounded-xl bg-canvas p-4">
                <p className="mb-2 text-xs font-medium text-muted">Public shop URL</p>
                <input
                  aria-label="Public shop URL"
                  readOnly
                  value={publicUrl}
                  className="w-full rounded-lg border border-line bg-white px-3 py-2 text-xs text-ink"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={copyUrl}
                    className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-white/70"
                  >
                    {copyStatus === 'copied' ? <Check size={16} /> : <Copy size={16} />}
                    Copy URL
                  </button>
                  {canShare ? (
                    <button
                      type="button"
                      onClick={shareUrl}
                      className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-white/70"
                    >
                      <Share2 size={16} /> Share
                    </button>
                  ) : null}
                </div>
                {copyStatus === 'copied' ? (
                  <p role="status" className="mt-2 text-xs font-medium text-green-700">Shop URL copied.</p>
                ) : null}
                {copyStatus === 'error' ? (
                  <p role="alert" className="mt-2 text-xs text-red-700">
                    Copy or share is unavailable. Select the URL above to copy it manually.
                  </p>
                ) : null}
              </div>
            </div>
          </article>
        )}
      </div>
    </main>
  )
}
