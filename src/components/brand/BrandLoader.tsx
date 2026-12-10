import { TokologueMark } from './TokologueMark'

export function BrandLoader({ inline = false }: { inline?: boolean }) {
  if (inline) {
    return (
      <div className="grid place-items-center py-16" role="status" aria-label="Loading Tokologue">
        <TokologueMark size="lg" className="tk-mark" />
        <span className="sr-only">Loading Tokologue…</span>
      </div>
    )
  }

  return (
    <div className="tk-boot" role="status" aria-label="Loading Tokologue">
      <TokologueMark size="lg" className="tk-mark" />
      <span className="sr-only">Loading Tokologue…</span>
    </div>
  )
}
