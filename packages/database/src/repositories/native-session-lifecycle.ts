import type { CallSessionState } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { DrizzleCallSessionRepository } from './call-session-repository.js';

/**
 * B2-3 — ciclo de vida da sessão durável na telefonia nativa (a mídia não
 * passa pela VAP, então os marcos vêm do fornecedor e das ferramentas):
 * chamada criada ⇒ CONNECTING; atendida (status assinado ou primeira
 * ferramenta autenticada) ⇒ ACTIVE; encerrada ⇒ ENDING → ENDED; não
 * atendida ⇒ FAILED. Só transições válidas da FSM; idempotente.
 */
const FORWARD: readonly CallSessionState[] = ['CREATED', 'CONNECTING', 'ACTIVE', 'ENDING', 'ENDED'];

export type NativeSessionTarget = 'CONNECTING' | 'ACTIVE' | 'ENDED' | 'FAILED';

function nextStep(current: CallSessionState, target: NativeSessionTarget): CallSessionState | null {
  if (current === 'ENDED' || current === 'FAILED' || current === target) return null;
  if (target === 'FAILED') return 'FAILED';
  const from = FORWARD.indexOf(current);
  return from < FORWARD.indexOf(target) ? FORWARD[from + 1]! : null;
}

export async function advanceNativeSession(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly sessionId: string;
    readonly target: NativeSessionTarget;
    readonly now: Date;
  },
): Promise<void> {
  const sessions = new DrizzleCallSessionRepository(db);
  for (let guard = 0; guard < FORWARD.length; guard += 1) {
    const session = await sessions.getById(input);
    const step = session ? nextStep(session.runtimeState, input.target) : null;
    if (!session || !step) return;
    await sessions.transition({
      organizationId: input.organizationId,
      sessionId: input.sessionId,
      expectedStateVersion: session.stateVersion,
      toState: step,
      now: input.now,
    });
  }
}
