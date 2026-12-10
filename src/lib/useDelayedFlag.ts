import { useEffect, useRef, useState } from 'react'

interface DelayedFlagOptions {
  delayMs?: number
  minDurationMs?: number
}

/**
 * True only after `active` has held for `delayMs`; when `active` ends, stays
 * true until the flag has been visible for at least `minDurationMs`.
 */
export function useDelayedFlag(active: boolean, options: DelayedFlagOptions = {}): boolean {
  const { delayMs = 300, minDurationMs = 400 } = options
  const [visible, setVisible] = useState(false)
  const shownAtRef = useRef<number | null>(null)

  useEffect(() => {
    if (!active) {
      if (shownAtRef.current === null) return undefined
      const elapsed = Date.now() - shownAtRef.current
      const remaining = Math.max(0, minDurationMs - elapsed)
      const timer = setTimeout(() => {
        shownAtRef.current = null
        setVisible(false)
      }, remaining)
      return () => clearTimeout(timer)
    }
    const timer = setTimeout(() => {
      shownAtRef.current = Date.now()
      setVisible(true)
    }, delayMs)
    return () => clearTimeout(timer)
  }, [active, delayMs, minDurationMs])

  return visible
}
