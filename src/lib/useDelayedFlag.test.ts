import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDelayedFlag } from './useDelayedFlag'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useDelayedFlag', () => {
  it('stays false during a brief flicker shorter than the delay', () => {
    const { result, rerender } = renderHook(({ active }) => useDelayedFlag(active), {
      initialProps: { active: true },
    })
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(result.current).toBe(false)

    rerender({ active: false })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current).toBe(false)
  })

  it('turns true after the delay and honours the minimum visible duration', () => {
    const { result, rerender } = renderHook(({ active }) => useDelayedFlag(active), {
      initialProps: { active: true },
    })
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(result.current).toBe(false)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(true)

    rerender({ active: false })
    act(() => {
      vi.advanceTimersByTime(399)
    })
    expect(result.current).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(false)
  })

  it('accepts custom timings', () => {
    const { result } = renderHook(() =>
      useDelayedFlag(true, { delayMs: 50, minDurationMs: 0 }),
    )
    act(() => {
      vi.advanceTimersByTime(49)
    })
    expect(result.current).toBe(false)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toBe(true)
  })
})
