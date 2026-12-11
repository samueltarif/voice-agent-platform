import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { SessionReportCodec } from '@voice-agent/contracts';
import {
  applyNativeCallStatus,
  executeNativeTool,
  NATIVE_PATHS,
  receiveNativeReport,
  type DrizzleSchedulingAgentService,
} from '@voice-agent/database';
import type { DatabaseInstance } from '@voice-agent/database';
import type { Logger } from '@voice-agent/logger';

/**
 * B2-2/B2-3 — borda HTTP da telefonia nativa. NÃO é montada em `createApp`:
 * expor endpoints públicos é da montagem autorizada (B2-7). Leitura dos
 * formatos de fornecedor é INJETADA (pacote de integrações, raiz de
 * composição); aqui só há autenticação por tentativa e respostas uniformes.
 */
export interface NativeInboundParsers {
  parseTool(
    pathToolName: string,
    rawBody: string,
  ): { readonly canonicalName: string; readonly arguments: Record<string, unknown> } | null;
  parseStatus(input: {
    readonly url: string;
    readonly rawBody: string;
    readonly signature: string | undefined;
  }):
    | { readonly kind: 'INVALID_SIGNATURE' | 'INVALID_PAYLOAD' }
    | {
        readonly kind: 'STATUS';
        readonly callRef: string;
        readonly status: string;
        readonly finished: boolean;
        readonly answered: boolean;
      };
}

export interface NativeTelephonyRouteDeps {
  readonly db: DatabaseInstance;
  readonly scheduling: DrizzleSchedulingAgentService;
  readonly codec: SessionReportCodec;
  readonly parsers: NativeInboundParsers;
  /** Base pública EXATA configurada no fornecedor (assinatura do status). */
  readonly publicBaseUrl: string;
  readonly toolCredentialHeader: string;
  readonly statusSignatureHeader: string;
  readonly telephonyProvider: string;
  readonly reportGraceMs: number;
  readonly toolTimeoutMs: number;
  readonly logger: Logger;
  readonly now: () => Date;
}

export const NATIVE_TOOL_MAX_BODY_BYTES = 64 * 1024;
export const NATIVE_REPORT_MAX_BODY_BYTES = 512 * 1024;
export const NATIVE_STATUS_MAX_BODY_BYTES = 16 * 1024;

const limit = (maxSize: number) =>
  bodyLimit({ maxSize, onError: (c) => c.json({ error: 'PAYLOAD_TOO_LARGE' }, 413) });

export function registerNativeTelephonyRoutes(app: Hono, deps: NativeTelephonyRouteDeps): void {
  app.post(`${NATIVE_PATHS.tools}/:tool`, limit(NATIVE_TOOL_MAX_BODY_BYTES), async (c) => {
    const response = await handleNativeTool(deps, {
      pathToolName: c.req.param('tool'),
      token: c.req.header(deps.toolCredentialHeader),
      rawBody: await c.req.text(),
    });
    return c.json(response, 200);
  });
  app.post(NATIVE_PATHS.reports, limit(NATIVE_REPORT_MAX_BODY_BYTES), async (c) => {
    const tokens = c.req.queries('t') ?? [];
    const result = await receiveNativeReport(deps.db, {
      token: tokens.length === 1 ? tokens[0] : undefined,
      rawBody: await c.req.text(),
      codec: deps.codec,
      now: deps.now(),
    });
    if (result.kind === 'UNAUTHENTICATED') return c.json({ error: 'UNAUTHENTICATED' }, 401);
    if (result.kind === 'INVALID_PAYLOAD') return c.json({ error: 'INVALID_PAYLOAD' }, 400);
    deps.logger.info('native.report_received', { result: result.kind });
    return c.json({ status: 'RECEIVED' }, 200);
  });
  app.post(NATIVE_PATHS.status, limit(NATIVE_STATUS_MAX_BODY_BYTES), async (c) => {
    const requestUrl = new URL(c.req.url);
    const status = await handleNativeStatus(deps, {
      url: `${deps.publicBaseUrl.replace(/\/$/, '')}${requestUrl.pathname}${requestUrl.search}`,
      token:
        requestUrl.searchParams.getAll('t').length === 1
          ? requestUrl.searchParams.get('t')!
          : undefined,
      rawBody: await c.req.text(),
      signature: c.req.header(deps.statusSignatureHeader),
    });
    return status === 401 ? c.json({ error: 'UNAUTHENTICATED' }, 401) : c.body(null, 204);
  });
}

const TOOL_UNAVAILABLE = { status: 'REJECTED', reason: 'TOOL_UNAVAILABLE' } as const;

async function handleNativeTool(
  deps: NativeTelephonyRouteDeps,
  input: {
    readonly pathToolName: string;
    readonly token: string | undefined;
    readonly rawBody: string;
  },
): Promise<Record<string, unknown>> {
  const parsed = deps.parsers.parseTool(input.pathToolName, input.rawBody);
  if (!parsed) return TOOL_UNAVAILABLE;
  const execution = executeNativeTool(
    { db: deps.db, service: deps.scheduling },
    {
      token: input.token,
      toolName: parsed.canonicalName,
      arguments: parsed.arguments,
      now: deps.now(),
    },
  ).catch((error: unknown) => {
    deps.logger.error('native.tool_failed', {
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return { kind: 'FAILED' as const };
  });
  // O efeito pode terminar depois do limite: as ferramentas são idempotentes e a reconciliação decide.
  const timeout = new Promise<{ kind: 'TIMEOUT' }>((resolve) =>
    setTimeout(() => resolve({ kind: 'TIMEOUT' }), deps.toolTimeoutMs).unref?.(),
  );
  const outcome = await Promise.race([execution, timeout]);
  if (outcome.kind === 'RESULT') return { status: 'OK', result: outcome.result };
  if (outcome.kind === 'INVALID_ARGUMENTS') return { status: 'INVALID_ARGUMENTS' };
  if (outcome.kind === 'FAILED' || outcome.kind === 'TIMEOUT') return { status: 'TECHNICAL_ERROR' };
  return TOOL_UNAVAILABLE;
}

async function handleNativeStatus(
  deps: NativeTelephonyRouteDeps,
  input: {
    readonly url: string;
    readonly token: string | undefined;
    readonly rawBody: string;
    readonly signature: string | undefined;
  },
): Promise<204 | 401> {
  const parsed = deps.parsers.parseStatus(input);
  if (parsed.kind === 'INVALID_SIGNATURE') return 401;
  if (parsed.kind !== 'STATUS') return 204;
  const result = await applyNativeCallStatus(deps.db, {
    ...parsed,
    token: input.token,
    rawBody: input.rawBody,
    now: deps.now(),
    reportGraceMs: deps.reportGraceMs,
    provider: deps.telephonyProvider,
  });
  if (result === 'MISMATCH') deps.logger.warn('native.status_mismatch', {});
  return result === 'UNAUTHENTICATED' ? 401 : 204;
}
