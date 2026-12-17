import { describe, expect, it } from 'vitest'
import {
  classifyStkResult,
  sanitizeProviderReason,
} from '../../../supabase/functions/_shared/mpesaOutcome'

describe('classifyStkResult', () => {
  it('treats ResultCode 0 as success', () => {
    const out = classifyStkResult('0', 'Success')
    expect(out.kind).toBe('success')
  })

  it('treats definitive cancellations as terminal failure', () => {
    expect(classifyStkResult('1032', 'Cancelled').kind).toBe('definitive_failure')
    expect(classifyStkResult('1', 'Insufficient funds').kind).toBe('definitive_failure')
    expect(classifyStkResult('2001', 'Wrong PIN').kind).toBe('definitive_failure')
    expect(classifyStkResult('1019', 'Expired').kind).toBe('definitive_failure')
  })

  it('keeps 1037 still-processing as pending', () => {
    expect(classifyStkResult('1037', 'still processing').kind).toBe('pending')
  })

  it('keeps unknown/empty/non-final results as pending, never failure', () => {
    expect(classifyStkResult('', '').kind).toBe('pending')
    expect(classifyStkResult('999999', 'weird').kind).toBe('pending')
    expect(classifyStkResult('SOME_NEW', 'x').kind).toBe('pending')
  })

  it('sanitizes provider reasons without leaking secrets', () => {
    expect(sanitizeProviderReason(undefined)).toBe('Payment was not completed.')
    expect(sanitizeProviderReason('  spaced   ')).toBe('spaced')
    expect(sanitizeProviderReason('a'.repeat(500)).length).toBeLessThanOrEqual(300)
  })
})
