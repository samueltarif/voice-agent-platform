import { and, eq } from 'drizzle-orm';
import { evaluateDialingWindow, type DialingWindowPolicy } from '@voice-agent/contracts';
import { outboundCampaigns } from '../schema/outbound.js';
import type { CallAttemptEntity } from '../schema/call-attempts.js';
import type { DialingGateOptions } from './call-attempt-claims.js';
import type { DatabaseExecutor } from './database-executor.js';

/**
 * B2-3 (AUD-03) — janela de discagem no claim de envio. Política da campanha
 * (quando configurada) ou padrão da composição; ausente quando exigida,
 * inválida ou fora do horário ⇒ recusa TEMPORÁRIA (a tentativa continua
 * pendente; nada é cancelado nem liberado).
 */
export type DialingRefusal = 'DIALING_WINDOW_CLOSED' | 'DIALING_POLICY_INVALID';

async function campaignPolicy(
  executor: DatabaseExecutor,
  row: CallAttemptEntity,
): Promise<unknown> {
  if (!row.campaignId) return null;
  const [campaign] = await executor
    .select({ window: outboundCampaigns.dialingWindow })
    .from(outboundCampaigns)
    .where(
      and(
        eq(outboundCampaigns.id, row.campaignId),
        eq(outboundCampaigns.organizationId, row.organizationId),
      ),
    );
  return campaign?.window ?? null;
}

async function effectivePolicy(
  executor: DatabaseExecutor,
  row: CallAttemptEntity,
  dialing: DialingGateOptions | undefined,
): Promise<DialingWindowPolicy | null> {
  const own = await campaignPolicy(executor, row);
  return (own ?? dialing?.defaultPolicy ?? null) as DialingWindowPolicy | null;
}

export async function dialingWindowRefusal(
  executor: DatabaseExecutor,
  row: CallAttemptEntity,
  input: { readonly now: Date; readonly dialing?: DialingGateOptions | undefined },
): Promise<DialingRefusal | null> {
  const policy = await effectivePolicy(executor, row, input.dialing);
  if (!policy && !input.dialing?.required) return null;
  const decision = evaluateDialingWindow(policy, input.now);
  if (decision.kind === 'OPEN') return null;
  return decision.kind === 'CLOSED' ? 'DIALING_WINDOW_CLOSED' : 'DIALING_POLICY_INVALID';
}
