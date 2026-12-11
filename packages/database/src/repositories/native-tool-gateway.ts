import { and, eq } from 'drizzle-orm';
import {
  agentConfigurationSnapshotV1Schema,
  LEAD_RECORD_OPT_OUT_TOOL,
  LEAD_RECORD_OUTCOME_TOOL,
  SCHEDULING_FIND_SLOTS_TOOL,
  SCHEDULING_REQUEST_BOOKING_TOOL,
  type SchedulingAgentScope,
} from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { agentVersions } from '../schema/agents.js';
import { callAttempts } from '../schema/call-attempts.js';
import { resolveNativeCredential } from './native-attempt-credentials.js';
import { advanceNativeSession } from './native-session-lifecycle.js';
import type { DrizzleSchedulingAgentService } from './scheduling-agent-service.js';

/**
 * B2-3 — execução das ferramentas do agente temporário. Toda a autoridade
 * vem do servidor: a credencial por tentativa (cabeçalho) resolve tentativa,
 * tenant, agente, versão e a SESSÃO durável (AGY-07: `callId` = sessão, não a
 * tentativa). Revogada, expirada, chamada fora do ar ou ferramenta não
 * publicada na versão ⇒ recusa. Os argumentos não têm autoridade.
 */
export type NativeToolOutcome =
  | { readonly kind: 'RESULT'; readonly result: unknown }
  | { readonly kind: 'UNAUTHENTICATED' | 'UNAVAILABLE' | 'INVALID_ARGUMENTS' };

type ToolRunner = (
  service: DrizzleSchedulingAgentService,
  scope: SchedulingAgentScope,
  args: Record<string, unknown>,
) => Promise<unknown>;

const RUNNERS: Readonly<Record<string, ToolRunner>> = {
  [SCHEDULING_FIND_SLOTS_TOOL]: (s, scope, a) => s.findSlots(scope, a as never),
  [SCHEDULING_REQUEST_BOOKING_TOOL]: (s, scope, a) => s.requestBooking(scope, a as never),
  [LEAD_RECORD_OPT_OUT_TOOL]: (s, scope, a) => s.recordOptOut(scope, a as never),
  [LEAD_RECORD_OUTCOME_TOOL]: (s, scope, a) => s.recordOutcome(scope, a as never),
};

const UNAVAILABLE: NativeToolOutcome = { kind: 'UNAVAILABLE' };

async function scopeFor(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly attemptId: string;
    readonly sessionId: string;
  },
  toolName: string,
): Promise<SchedulingAgentScope | null> {
  const [row] = await db
    .select({
      state: callAttempts.state,
      agentId: callAttempts.agentId,
      agentVersionId: callAttempts.agentVersionId,
      configuration: agentVersions.configuration,
    })
    .from(callAttempts)
    .innerJoin(
      agentVersions,
      and(
        eq(agentVersions.id, callAttempts.agentVersionId),
        eq(agentVersions.organizationId, callAttempts.organizationId),
      ),
    )
    .where(
      and(
        eq(callAttempts.id, input.attemptId),
        eq(callAttempts.organizationId, input.organizationId),
      ),
    );
  if (row?.state !== 'ORIGINATION_ACCEPTED') return null;
  const snapshot = agentConfigurationSnapshotV1Schema.safeParse(row.configuration);
  if (!snapshot.success || !(snapshot.data.tools ?? []).includes(toolName as never)) return null;
  return {
    organizationId: input.organizationId,
    sessionId: input.sessionId,
    agentId: row.agentId,
    agentVersionId: row.agentVersionId,
    grantCalendarId: snapshot.data.scheduling?.calendarId ?? null,
  };
}

export async function executeNativeTool(
  deps: { readonly db: DatabaseInstance; readonly service: DrizzleSchedulingAgentService },
  input: {
    readonly token: string | undefined;
    readonly toolName: string;
    readonly arguments: Record<string, unknown>;
    readonly now: Date;
  },
): Promise<NativeToolOutcome> {
  const resource = await resolveNativeCredential(deps.db, {
    kind: 'TOOL',
    token: input.token,
    now: input.now,
  });
  if (!resource) return { kind: 'UNAUTHENTICATED' };
  const runner = RUNNERS[input.toolName];
  if (!runner) return UNAVAILABLE;
  const scope = await scopeFor(deps.db, resource, input.toolName);
  if (!scope) return UNAVAILABLE;
  // Ferramenta autenticada pela credencial da tentativa = conversa em curso (atendida).
  const session = { organizationId: scope.organizationId, sessionId: scope.sessionId };
  await advanceNativeSession(deps.db, { ...session, target: 'ACTIVE', now: input.now });
  try {
    return { kind: 'RESULT', result: await runner(deps.service, scope, input.arguments) };
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') return { kind: 'INVALID_ARGUMENTS' };
    throw error;
  }
}
