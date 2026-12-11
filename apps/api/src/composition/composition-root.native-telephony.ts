import type { Hono } from 'hono';
import type { DialingWindowPolicy } from '@voice-agent/contracts';
import {
  DrizzleSchedulingAgentService,
  NativeTelephonyMaintenance,
  NativeTelephonyOriginator,
  type DatabaseInstance,
  type NativeMaintenanceConfig,
  type NativeTelephonyConfig,
} from '@voice-agent/database';
import {
  createMillisAgentProvider,
  createTwilioPstnProvider,
  millisSessionReportCodec,
  MILLIS_TOOL_CREDENTIAL_HEADER,
  parseMillisToolRequest,
  parseTwilioStatusCallback,
  type FetchLike,
} from '@voice-agent/integrations';
import type { Logger } from '@voice-agent/logger';
import {
  registerNativeTelephonyRoutes,
  type NativeTelephonyRouteDeps,
} from '../webhooks/native-telephony-routes.js';

/**
 * B2-2/B2-3 — RAIZ DE COMPOSIÇÃO da telefonia nativa (Twilio + Millis). Liga
 * os clientes dos fornecedores (pacote de integrações) às portas neutras do
 * banco e à borda HTTP. NÃO é chamada pelo servidor: montar endpoints
 * públicos, agendar a manutenção e ligar o runner a uma fila são da
 * montagem autorizada (B2-7). Testada de ponta a ponta com fornecedores
 * SIMULADOS (`fetch` injetado): nenhuma rede, nenhuma ligação real.
 */
export interface NativeTelephonyCompositionInput {
  readonly db: DatabaseInstance;
  readonly fetchImpl: FetchLike;
  readonly logger: Logger;
  readonly clock: () => Date;
  readonly millis: {
    readonly apiBase: string;
    readonly privateKey: string;
    readonly publicKey: string;
    readonly streamBase: string;
  };
  readonly twilio: {
    readonly accountSid: string;
    readonly authToken: string;
    readonly apiBase?: string;
  };
  readonly telephony: NativeTelephonyConfig;
  readonly maintenance: NativeMaintenanceConfig;
  readonly defaultDialingWindow: DialingWindowPolicy | null;
  readonly reportGraceMs: number;
  readonly toolTimeoutMs: number;
}

export interface NativeTelephonyComposition {
  readonly originator: NativeTelephonyOriginator;
  readonly maintenance: NativeTelephonyMaintenance;
  /** Opções da janela de discagem para o runner durável (sempre exigida aqui). */
  readonly dialing: { readonly required: true; readonly defaultPolicy: DialingWindowPolicy | null };
  registerRoutes(app: Hono): void;
}

function routeDependencies(
  input: NativeTelephonyCompositionInput,
  scheduling: DrizzleSchedulingAgentService,
): NativeTelephonyRouteDeps {
  return {
    db: input.db,
    scheduling,
    codec: millisSessionReportCodec,
    parsers: {
      parseTool: parseMillisToolRequest,
      parseStatus: (status) =>
        parseTwilioStatusCallback({ ...status, authToken: input.twilio.authToken }),
    },
    publicBaseUrl: input.telephony.publicBaseUrl,
    toolCredentialHeader: MILLIS_TOOL_CREDENTIAL_HEADER,
    statusSignatureHeader: 'x-twilio-signature',
    telephonyProvider: 'twilio',
    reportGraceMs: input.reportGraceMs,
    toolTimeoutMs: input.toolTimeoutMs,
    logger: input.logger,
    now: input.clock,
  };
}

export function composeNativeTelephony(
  input: NativeTelephonyCompositionInput,
): NativeTelephonyComposition {
  const agents = createMillisAgentProvider({
    apiBase: input.millis.apiBase,
    privateKey: input.millis.privateKey,
    fetchImpl: input.fetchImpl,
  });
  const pstn = createTwilioPstnProvider({
    accountSid: input.twilio.accountSid,
    authToken: input.twilio.authToken,
    millisStreamBase: input.millis.streamBase,
    millisPublicKey: input.millis.publicKey,
    fetchImpl: input.fetchImpl,
    ...(input.twilio.apiBase ? { apiBase: input.twilio.apiBase } : {}),
  });
  const { db, clock } = input;
  const scheduling = new DrizzleSchedulingAgentService(db, { clock });
  return {
    originator: new NativeTelephonyOriginator({ db, agents, pstn, config: input.telephony, clock }),
    maintenance: new NativeTelephonyMaintenance({
      db,
      agents,
      pstn,
      codec: millisSessionReportCodec,
      clock,
      config: input.maintenance,
    }),
    dialing: { required: true, defaultPolicy: input.defaultDialingWindow },
    registerRoutes(app) {
      registerNativeTelephonyRoutes(app, routeDependencies(input, scheduling));
    },
  };
}
