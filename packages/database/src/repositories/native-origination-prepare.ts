import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import {
  buildNativeAgentSpec,
  type NativeAgentDeployment,
  type TelephonyOriginationRequest,
  type TemporaryAgentSpec,
} from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { agentVersions } from '../schema/agents.js';
import { callSessions } from '../schema/call-sessions.js';
import { telephonyAttemptResources } from '../schema/telephony-attempt-resources.js';
import { lockAttemptRow } from './durable-attempt-event-applier.js';
import { openNativeReconciliation } from './native-reconciliation-flags.js';
import {
  hashNativeCredential,
  issueNativeAttemptSecrets,
  type NativeAttemptSecrets,
} from './native-attempt-credentials.js';

/**
 * B2-3 — passo 1 da originação nativa, em UMA transação e ANTES de qualquer
 * efeito externo: sessão durável apontando para a tentativa + linha de
 * recursos com o nome determinístico do agente e os hashes das credenciais.
 * Só roda com a tentativa em `ORIGINATION_SENT` (claim de envio já gravado).
 */
export interface NativeTelephonyConfig {
  /** Base HTTPS pública da VAP (ferramentas, relatório e status). */
  readonly publicBaseUrl: string;
  readonly callerNumber: string;
  readonly deployment: Omit<NativeAgentDeployment, 'toolEndpointBase'>;
  readonly ringTimeoutSeconds: number;
  /** Validade da credencial das ferramentas (duração máxima + margem). */
  readonly toolCredentialTtlMs: number;
  /** Janela de relatório tardio: credencial do relatório e prazo de recuperação. */
  readonly reportWindowMs: number;
}

export const NATIVE_PATHS = {
  tools: '/v1/native/agent-tools',
  reports: '/v1/native/session-reports',
  status: '/v1/native/call-status',
} as const;

export function nativeUrl(config: NativeTelephonyConfig, path: string, token?: string): string {
  const url = new URL(path, config.publicBaseUrl);
  if (url.protocol !== 'https:') throw new Error('a base pública da VAP deve usar https://');
  if (token) url.searchParams.set('t', token);
  return url.toString();
}

export type PreparedNativeOrigination =
  | {
      readonly kind: 'PREPARED';
      readonly sessionId: string;
      readonly spec: TemporaryAgentSpec;
      readonly secrets: NativeAttemptSecrets;
    }
  | { readonly kind: 'REFUSED'; readonly reason: string };

type Tx = Parameters<Parameters<DatabaseInstance['transaction']>[0]>[0];

async function configurationOf(tx: Tx, request: TelephonyOriginationRequest): Promise<unknown> {
  const [version] = await tx
    .select({ configuration: agentVersions.configuration, status: agentVersions.status })
    .from(agentVersions)
    .where(
      and(
        eq(agentVersions.id, request.agentVersionId),
        eq(agentVersions.organizationId, request.organizationId),
      ),
    );
  return version?.status === 'PUBLISHED' ? version.configuration : null;
}

function specFor(config: NativeTelephonyConfig, request: TelephonyOriginationRequest) {
  return (configuration: unknown, secrets: NativeAttemptSecrets) =>
    buildNativeAgentSpec({
      configuration,
      attemptId: request.attemptId,
      deployment: { ...config.deployment, toolEndpointBase: nativeUrl(config, NATIVE_PATHS.tools) },
      secrets: {
        toolCredential: secrets.tool,
        reportEndpointUrl: nativeUrl(config, NATIVE_PATHS.reports, secrets.report),
      },
    });
}

export function prepareNativeOrigination(
  db: DatabaseInstance,
  input: {
    readonly request: TelephonyOriginationRequest;
    readonly config: NativeTelephonyConfig;
    readonly provider: string;
    readonly now: Date;
  },
): Promise<PreparedNativeOrigination> {
  const { request, config, now } = input;
  return db.transaction(async (tx) => {
    const attempt = await lockAttemptRow(tx, request);
    if (attempt?.state !== 'ORIGINATION_SENT' || attempt.callSessionId) {
      return { kind: 'REFUSED', reason: 'ATTEMPT_NOT_SENDING' };
    }
    const secrets = issueNativeAttemptSecrets();
    const built = specFor(config, request)(await configurationOf(tx, request), secrets);
    if (built.kind === 'REFUSED') return { kind: 'REFUSED', reason: built.reason };
    const sessionId = randomUUID();
    await tx.insert(callSessions).values({
      id: sessionId,
      organizationId: attempt.organizationId,
      agentId: attempt.agentId,
      agentVersionId: attempt.agentVersionId,
      currentAttemptId: attempt.id,
      startedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(telephonyAttemptResources).values({
      organizationId: attempt.organizationId,
      attemptId: attempt.id,
      sessionId,
      provider: input.provider,
      agentName: built.spec.name,
      toolCredentialHash: hashNativeCredential(secrets.tool),
      toolCredentialExpiresAt: new Date(now.getTime() + config.toolCredentialTtlMs),
      reportCredentialHash: hashNativeCredential(secrets.report),
      reportCredentialExpiresAt: new Date(now.getTime() + config.reportWindowMs),
      statusCredentialHash: hashNativeCredential(secrets.status),
      statusCredentialExpiresAt: new Date(now.getTime() + config.reportWindowMs),
      createdAt: now,
      updatedAt: now,
    });
    const key = { organizationId: attempt.organizationId, attemptId: attempt.id };
    await openNativeReconciliation(tx, { ...key, sessionId, phoneE164: request.destination, now });
    return { kind: 'PREPARED', sessionId, spec: built.spec, secrets };
  });
}
