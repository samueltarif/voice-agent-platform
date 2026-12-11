import { randomUUID } from 'node:crypto';
import {
  postCallReportSchema,
  type ConversationAgentProviderPort,
  type CreateAgentResult,
  type PlaceCallRequest,
  type PlaceCallResult,
  type PostCallReport,
  type PstnCallProviderPort,
  type SessionHistoryResult,
  type SessionReportCodec,
  type TemporaryAgentSpec,
} from '@voice-agent/contracts';
import type { NativeTelephonyConfig } from '../repositories/native-origination-prepare.js';

/**
 * B2-2/B2-3 — fornecedores SIMULADOS no nível das portas neutras (o pacote de
 * banco não importa integrações): registram cada operação e permitem
 * injetar respostas. O codec de teste usa o relatório canônico embutido.
 */
export const NATIVE_TEST_CONFIG: NativeTelephonyConfig = {
  publicBaseUrl: 'https://vap.example.test',
  callerNumber: '+5511333330000',
  deployment: {
    voice: { provider: 'synthetic', voiceId: 'v1' },
    maxDurationSeconds: 300,
    maxIdleSeconds: 20,
  },
  ringTimeoutSeconds: 25,
  toolCredentialTtlMs: 10 * 60_000,
  reportWindowMs: 24 * 3_600_000,
};

export interface AgentProviderSim extends ConversationAgentProviderPort {
  readonly created: TemporaryAgentSpec[];
  readonly deleted: string[];
  readonly alive: Map<string, string>;
  readonly history: Map<string, SessionHistoryResult>;
  readonly createResults: CreateAgentResult[];
  findUnavailable: boolean;
}

export function createAgentProviderSim(): AgentProviderSim {
  let n = 0;
  const prefix = randomUUID().slice(0, 8);
  const sim: AgentProviderSim = {
    providerName: 'agent-sim',
    created: [],
    deleted: [],
    alive: new Map(),
    history: new Map(),
    createResults: [],
    findUnavailable: false,
    async createAgent(spec) {
      sim.created.push(spec);
      const forced = sim.createResults.shift();
      const ref = `agent-${prefix}-${(n += 1)}`;
      // UNKNOWN simula agente criado sem resposta conclusiva (existe no fornecedor).
      if (!forced || forced.kind !== 'REJECTED') sim.alive.set(ref, spec.name);
      return forced ?? { kind: 'CREATED', agentRef: ref };
    },
    async deleteAgent(ref) {
      if (!sim.alive.delete(ref)) return 'NOT_FOUND';
      sim.deleted.push(ref);
      return 'DELETED';
    },
    async findAgentsByName(name) {
      if (sim.findUnavailable) return { kind: 'UNAVAILABLE' };
      return {
        kind: 'FOUND',
        agentRefs: [...sim.alive].filter(([, v]) => v === name).map(([k]) => k),
      };
    },
    async fetchSessionHistory(ref) {
      return sim.history.get(ref) ?? { kind: 'NONE' };
    },
  };
  return sim;
}

export interface PstnSim extends PstnCallProviderPort {
  readonly placed: PlaceCallRequest[];
  readonly results: PlaceCallResult[];
  readonly finished: Map<string, boolean>;
}

export function createPstnSim(): PstnSim {
  const sim: PstnSim = {
    providerName: 'pstn-sim',
    placed: [],
    results: [],
    finished: new Map(),
    async placeCall(request) {
      sim.placed.push(request);
      const forced = sim.results.shift();
      if (forced) return forced;
      const callRef = `CA${randomUUID().replace(/-/g, '')}`;
      sim.finished.set(callRef, false);
      return { kind: 'ACCEPTED', callRef };
    },
    async lookupCall(ref) {
      const finished = sim.finished.get(ref);
      return finished === undefined ? { kind: 'NOT_FOUND' } : { kind: 'EXISTS', finished };
    },
  };
  return sim;
}

/** Corpo bruto de teste: `{ session_id, agent_id, report }` (o relatório já canônico). */
export function rawTestReport(input: {
  readonly sessionRef: string;
  readonly agentRef: string | null;
  readonly report: PostCallReport;
}): string {
  return JSON.stringify({
    session_id: input.sessionRef,
    agent_id: input.agentRef,
    report: input.report,
  });
}

export const TEST_REPORT_CODEC: SessionReportCodec = {
  minimize(rawBody) {
    try {
      const body = JSON.parse(rawBody) as Record<string, unknown>;
      return typeof body.session_id === 'string' ? body : null;
    } catch {
      return null;
    }
  },
  identity(body) {
    if (typeof body.session_id !== 'string') return null;
    return {
      sessionRef: body.session_id,
      agentRef: typeof body.agent_id === 'string' ? body.agent_id : null,
    };
  },
  normalize(body) {
    const parsed = postCallReportSchema.safeParse(body.report);
    return parsed.success ? parsed.data : null;
  },
};
