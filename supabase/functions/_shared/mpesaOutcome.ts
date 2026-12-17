export type StkOutcome =
  | { kind: 'success' }
  | { kind: 'definitive_failure'; reason: string }
  | { kind: 'pending'; reason: string }

// Definitive terminal failures from Daraja STK Query/Callback result codes.
// Only codes whose semantics establish the transaction definitively failed
// are listed. Unknown/ambiguous/nonzero codes are treated as pending so
// reconciliation can establish the final outcome (never assume failure).
const DEFINITIVE_FAILURES: Record<string, string> = {
  '1': 'Insufficient M-Pesa balance.',
  '1032': 'The M-Pesa payment was cancelled.',
  '2001': 'The M-Pesa PIN was incorrect.',
  '1019': 'The M-Pesa transaction expired before it was completed.',
  '1025': 'A system error prevented the M-Pesa payment from completing.',
  '1024': 'A system error prevented the M-Pesa payment from completing.',
  '1050': 'Too many M-Pesa payment attempts were made for this request.',
  '1001': 'The M-Pesa payment could not be completed at this time.',
}

export function classifyStkResult(resultCode: string, resultDescription: string): StkOutcome {
  const code = String(resultCode ?? '').trim()
  const description = String(resultDescription ?? '').trim()

  if (code === '0') {
    return { kind: 'success' }
  }

  if (!code) {
    return {
      kind: 'pending',
      reason: description || 'M-Pesa has not reported a final payment result yet.',
    }
  }

  const definitiveReason = DEFINITIVE_FAILURES[code]
  if (definitiveReason) {
    // Keep provider description only as a safe suffix for known codes when useful,
    // but never trust it for classification.
    return { kind: 'definitive_failure', reason: definitiveReason }
  }

  // 1037 is explicitly ambiguous/processing-timeout in observed Daraja behavior
  // and must remain pending. Any other unknown/nonzero result is also kept
  // pending to avoid converting an unresolved payment into a false failure.
  if (code === '1037') {
    return {
      kind: 'pending',
      reason: 'M-Pesa is still processing this payment, or the result is not final yet.',
    }
  }

  return {
    kind: 'pending',
    reason: 'M-Pesa returned a non-final or unrecognized result. The payment is still being reconciled.',
  }
}

export function sanitizeProviderReason(value: unknown, max = 300): string {
  if (typeof value !== 'string') return 'Payment was not completed.'
  const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, max)
  return cleaned || 'Payment was not completed.'
}
