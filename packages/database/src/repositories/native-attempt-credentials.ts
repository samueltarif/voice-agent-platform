import { createHash, randomBytes } from 'node:crypto';
import { and, eq, type SQL } from 'drizzle-orm';
import { generateCallbackToken } from '@voice-agent/contracts';
import type { DatabaseExecutor } from './database-executor.js';
import {
  telephonyAttemptResources,
  type TelephonyAttemptResourceEntity,
} from '../schema/telephony-attempt-resources.js';

/**
 * B2-3 — credenciais POR TENTATIVA (256 bits, base64url). Três segredos
 * distintos, só os hashes no banco:
 * - ferramentas: no cabeçalho de cada ferramenta do agente temporário;
 *   revogada no fim da chamada;
 * - relatório: na URL do relatório; vale até o fim da janela de relatório
 *   tardio (a revogação das ferramentas não a afeta);
 * - status: na URL do status da Twilio (junto com `X-Twilio-Signature`).
 * Credencial desconhecida, expirada ou revogada ⇒ recusa uniforme.
 */
export type NativeCredentialKind = 'TOOL' | 'REPORT' | 'STATUS';

export interface NativeAttemptSecrets {
  readonly tool: string;
  readonly report: string;
  readonly status: string;
}

const entropy = { randomBytes: (length: number) => new Uint8Array(randomBytes(length)) };

export const hashNativeCredential = (value: string): string =>
  createHash('sha256').update(value, 'utf8').digest('hex');

export function issueNativeAttemptSecrets(): NativeAttemptSecrets {
  const next = () => generateCallbackToken(entropy).reveal();
  return { tool: next(), report: next(), status: next() };
}

const CREDENTIAL_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function lookupCondition(kind: NativeCredentialKind, hash: string): SQL {
  const t = telephonyAttemptResources;
  if (kind === 'TOOL') return eq(t.toolCredentialHash, hash);
  if (kind === 'REPORT') return eq(t.reportCredentialHash, hash);
  return eq(t.statusCredentialHash, hash);
}

function isUsable(
  kind: NativeCredentialKind,
  row: TelephonyAttemptResourceEntity,
  now: Date,
): boolean {
  if (kind === 'TOOL') {
    return row.toolCredentialRevokedAt === null && row.toolCredentialExpiresAt > now;
  }
  if (kind === 'REPORT') return row.reportCredentialExpiresAt > now;
  return row.statusCredentialExpiresAt > now;
}

/** Resolve a tentativa SÓ pela credencial (nunca por campos do payload). */
export async function resolveNativeCredential(
  executor: DatabaseExecutor,
  input: {
    readonly kind: NativeCredentialKind;
    readonly token: string | undefined;
    readonly now: Date;
  },
): Promise<TelephonyAttemptResourceEntity | null> {
  if (!input.token || !CREDENTIAL_SHAPE.test(input.token)) return null;
  const condition = lookupCondition(input.kind, hashNativeCredential(input.token));
  const [row] = await executor.select().from(telephonyAttemptResources).where(condition).limit(1);
  return row && isUsable(input.kind, row, input.now) ? row : null;
}

/** Revoga a credencial das ferramentas (idempotente); a do relatório continua valendo. */
export async function revokeToolCredential(
  executor: DatabaseExecutor,
  key: { readonly organizationId: string; readonly attemptId: string },
  now: Date,
): Promise<void> {
  const t = telephonyAttemptResources;
  const [row] = await executor
    .select({ revokedAt: t.toolCredentialRevokedAt })
    .from(t)
    .where(and(eq(t.organizationId, key.organizationId), eq(t.attemptId, key.attemptId)));
  if (!row || row.revokedAt) return;
  await executor
    .update(t)
    .set({ toolCredentialRevokedAt: now, updatedAt: now })
    .where(and(eq(t.organizationId, key.organizationId), eq(t.attemptId, key.attemptId)));
}
