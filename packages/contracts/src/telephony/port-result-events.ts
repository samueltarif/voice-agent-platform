import type { OutboundAttemptEventType } from './outbound-attempt-event.js';
import type {
  TelephonyOriginationResult,
  TelephonyReconciliationResult,
} from './telephony-origination-port.js';

/** Referência do fornecedor e sessão durável (B2-3), quando conhecidas. */
function bindingExtra(result: {
  readonly providerReference?: string | undefined;
  readonly callSessionId?: string | undefined;
}): Record<string, unknown> {
  return {
    ...(result.providerReference ? { providerReference: result.providerReference } : {}),
    ...(result.callSessionId ? { callSessionId: result.callSessionId } : {}),
  };
}

/** Traduz resultados neutros de porta em eventos internos (sem payload de provedor). */
export function originationEventOf(result: TelephonyOriginationResult) {
  const map = {
    ACCEPTED: { type: 'ORIGINATION_ACCEPTED' as const, extra: {} },
    REJECTED: { type: 'ORIGINATION_REJECTED' as const, extra: {} },
    UNKNOWN: { type: 'ORIGINATION_RESULT_UNKNOWN' as const, extra: {} },
  };
  const base = map[result.kind];
  if (result.kind === 'ACCEPTED') {
    return { type: base.type, extra: bindingExtra(result) };
  }
  return { type: base.type, extra: { reasonCode: result.reasonCode } };
}

export function reconciliationEventOf(result: TelephonyReconciliationResult): {
  type: OutboundAttemptEventType;
  extra: Record<string, unknown>;
} {
  if (result.kind === 'CONFIRMED_ORIGINATED') {
    return { type: 'RECONCILIATION_CONFIRMED_ORIGINATED', extra: bindingExtra(result) };
  }
  if (result.kind === 'CONFIRMED_NOT_ORIGINATED') {
    return { type: 'RECONCILIATION_CONFIRMED_NOT_ORIGINATED', extra: {} };
  }
  return { type: 'RECONCILIATION_INCONCLUSIVE', extra: {} };
}
