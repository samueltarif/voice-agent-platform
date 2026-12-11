import type {
  ConversationAgentProviderPort,
  PstnCallProviderPort,
  TelephonyOriginationPort,
  TelephonyOriginationRequest,
  TelephonyOriginationResult,
  TelephonyReconciliationPort,
  TelephonyReconciliationRequest,
  TelephonyReconciliationResult,
} from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { revokeToolCredential } from './native-attempt-credentials.js';
import { closeNativeReconciliationWithoutCall } from './native-reconciliation-flags.js';
import { advanceNativeSession } from './native-session-lifecycle.js';
import {
  NATIVE_PATHS,
  nativeUrl,
  prepareNativeOrigination,
  type NativeTelephonyConfig,
} from './native-origination-prepare.js';
import {
  nativeResourceOf,
  updateNativeResource,
  type NativeResourceKey,
} from './native-resource-store.js';

/**
 * B2-3 — originação nativa Twilio + Millis (porta única de originação do
 * runner durável, chamada DEPOIS do `SEND_STARTED`):
 * 1. sessão + recursos + hashes gravados (transação);
 * 2. agente temporário criado no fornecedor; id gravado;
 * 3. chamada criada na Twilio; `CallSid` gravado e devolvido com a sessão.
 * Sem resposta conclusiva da Twilio ⇒ `UNKNOWN` (a tentativa vai para
 * `OUTCOME_UNKNOWN`, sem rediscagem). Falha antes da Twilio ⇒ `REJECTED`:
 * nenhuma ligação existiu (o agente, se houver, é limpo pela manutenção).
 */
export interface NativeTelephonyDependencies {
  readonly db: DatabaseInstance;
  readonly agents: ConversationAgentProviderPort;
  readonly pstn: PstnCallProviderPort;
  readonly config: NativeTelephonyConfig;
  readonly clock: () => Date;
}

const REFUSED: TelephonyOriginationResult = { kind: 'REJECTED', reasonCode: 'PROVIDER_REFUSED' };

export class NativeTelephonyOriginator
  implements TelephonyOriginationPort, TelephonyReconciliationPort
{
  readonly providerName = 'native';

  constructor(private readonly deps: NativeTelephonyDependencies) {}

  async originate(request: TelephonyOriginationRequest): Promise<TelephonyOriginationResult> {
    const { db, config, clock } = this.deps;
    const prepared = await prepareNativeOrigination(db, {
      request,
      config,
      provider: this.deps.agents.providerName,
      now: clock(),
    });
    if (prepared.kind !== 'PREPARED') return REFUSED;
    const key = { organizationId: request.organizationId, attemptId: request.attemptId };
    const created = await this.deps.agents.createAgent(prepared.spec);
    if (created.kind !== 'CREATED') {
      const status = created.kind === 'UNKNOWN' ? 'AGENT_UNKNOWN' : 'NO_CALL';
      await this.close(key, { status, lastError: `AGENT_${created.kind}:${created.reason}` });
      return REFUSED;
    }
    await this.mark(key, { agentRef: created.agentRef, status: 'AGENT_CREATED' });
    const placed = await this.deps.pstn.placeCall({
      to: request.destination,
      from: config.callerNumber,
      agentRef: created.agentRef,
      statusCallbackUrl: nativeUrl(config, NATIVE_PATHS.status, prepared.secrets.status),
      ringTimeoutSeconds: config.ringTimeoutSeconds,
      timeLimitSeconds: config.deployment.maxDurationSeconds,
    });
    if (placed.kind === 'ACCEPTED') {
      await this.mark(key, { callRef: placed.callRef, status: 'CALL_PLACED' });
      const session = { organizationId: key.organizationId, sessionId: prepared.sessionId };
      await advanceNativeSession(db, { ...session, target: 'CONNECTING', now: clock() });
      return {
        kind: 'ACCEPTED',
        providerReference: placed.callRef,
        callSessionId: prepared.sessionId,
      };
    }
    if (placed.kind === 'REJECTED') {
      await this.close(key, {
        status: 'DELETE_PENDING',
        lastError: `CALL_REJECTED:${placed.reason}`,
      });
      return REFUSED;
    }
    await this.mark(key, { lastError: `CALL_UNKNOWN:${placed.reason}` });
    return { kind: 'UNKNOWN', reasonCode: 'AMBIGUOUS_RESPONSE' };
  }

  /** Nada foi discado: credencial das ferramentas revogada; agente (se houver) a excluir. */
  private async close(
    key: NativeResourceKey,
    changes: { readonly status: string; readonly lastError: string },
  ): Promise<void> {
    const now = this.deps.clock();
    await this.deps.db.transaction(async (tx) => {
      await updateNativeResource(tx, key, { changes: { ...changes, deleteAfter: now }, now });
      await revokeToolCredential(tx, key, now);
      await closeNativeReconciliationWithoutCall(tx, key, now);
    });
  }

  private mark(
    key: NativeResourceKey,
    changes: Parameters<typeof updateNativeResource>[2]['changes'],
  ) {
    return updateNativeResource(this.deps.db, key, { changes, now: this.deps.clock() });
  }

  /**
   * Desfecho de tentativa incerta. Só a prova vale: chamada existente na
   * Twilio (ou sessão no histórico do agente) ⇒ originada; Twilio nunca
   * chamada (sem agente) ou `CallSid` inexistente ⇒ não originada; o resto é
   * inconclusivo (a tentativa continua bloqueando o destino).
   */
  async reconcile(request: TelephonyReconciliationRequest): Promise<TelephonyReconciliationResult> {
    const key = { organizationId: request.organizationId, attemptId: request.attemptId };
    const resource = await nativeResourceOf(this.deps.db, key);
    if (!resource) return { kind: 'INCONCLUSIVE' };
    if (resource.callRef) {
      const call = await this.deps.pstn.lookupCall(resource.callRef);
      if (call.kind === 'NOT_FOUND') return this.notOriginated(key);
      if (call.kind === 'UNAVAILABLE') return { kind: 'INCONCLUSIVE' };
      return {
        kind: 'CONFIRMED_ORIGINATED',
        providerReference: resource.callRef,
        callSessionId: resource.sessionId,
      };
    }
    if (!resource.agentRef) return this.notOriginated(key);
    const history = await this.deps.agents.fetchSessionHistory(resource.agentRef);
    return history.kind === 'FOUND'
      ? { kind: 'CONFIRMED_ORIGINATED', callSessionId: resource.sessionId }
      : { kind: 'INCONCLUSIVE' };
  }

  private async notOriginated(key: NativeResourceKey): Promise<TelephonyReconciliationResult> {
    const now = this.deps.clock();
    await this.deps.db.transaction((tx) => closeNativeReconciliationWithoutCall(tx, key, now));
    return { kind: 'CONFIRMED_NOT_ORIGINATED' };
  }
}
