import { useIsFetching } from '@tanstack/react-query'
import { useDelayedFlag } from '../../lib/useDelayedFlag'

export function RouteProgress() {
  const fetchingCount = useIsFetching()
  const visible = useDelayedFlag(fetchingCount > 0)

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-x-0 top-0 z-40 h-0.5 overflow-hidden transition-opacity duration-150 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="h-full w-1/3 animate-tk-slide bg-brand motion-reduce:animate-none" />
    </div>
  )
}
