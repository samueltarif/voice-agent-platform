import { NextResponse, type NextRequest } from 'next/server';
import { getServerOrganizationContext } from '../../../lib/organization/server-organization-context.js';
import {
  isValidOrganizationSlug,
  type ActiveOrganizationContext,
} from '../../../lib/organization/active-organization-context.js';
import { getInternalApiClient } from '../../../lib/api/api-client-factory.js';
import { TenantApiClient } from '../../../lib/api/tenant-api-client.js';
import { isSameOriginRequest } from '../../../lib/http/same-origin-request.js';
import { AGENT_STUDIO_ORG_HEADER } from '../../../lib/agents/agent-studio-org-header.js';
import {
  BFF_MUTATION_RATE_LIMIT,
  bffRateLimiter,
} from '../../../lib/http/fixed-window-rate-limiter.js';
import { readBoundedJson, type BoundedJson } from '../bounded-body.js';

/**
 * Pipeline único das rotas do Agent Studio (AGY-05, AGY-08, AUD-08):
 * mesma origem → sessão e organização ativa → papel → organização declarada
 * pela tela (obrigatória em mutação) → limite por usuário. O corpo só é lido
 * DEPOIS disso, com teto de bytes e profundidade.
 */

/** Configuração do agente (prompt, ferramentas): 256 KiB cobre o contrato com folga. */
export const AGENT_STUDIO_BODY_MAX_BYTES = 256 * 1024;

export interface AgentStudioAccess {
  readonly canAccess: (role: string) => boolean;
  readonly forbiddenMessage: string;
}

export interface AgentStudioTenant {
  readonly tenantClient: TenantApiClient;
  readonly context: ActiveOrganizationContext;
  readonly userId: string;
  readonly requestId: string | undefined;
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

interface Denial {
  readonly status: number;
  readonly error: string;
  readonly code: string;
  readonly retryAfterSeconds?: number;
}

function deny({ status, error, code, retryAfterSeconds }: Denial): NextResponse {
  const headers = retryAfterSeconds ? { 'retry-after': String(retryAfterSeconds) } : undefined;
  return NextResponse.json({ error, code }, { status, ...(headers ? { headers } : {}) });
}

const ORG_REQUIRED: Denial = {
  status: 400,
  error: 'Organização da tela não informada.',
  code: 'ORG_CONTEXT_REQUIRED',
};

function checkDeclaredOrg(req: NextRequest, activeSlug: string): NextResponse | null {
  const declared = req.headers.get(AGENT_STUDIO_ORG_HEADER);
  const isMutation = MUTATION_METHODS.has(req.method.toUpperCase());
  if (!declared) return isMutation ? deny(ORG_REQUIRED) : null;
  if (!isValidOrganizationSlug(declared)) return deny(ORG_REQUIRED);
  return declared === activeSlug
    ? null
    : deny({
        status: 409,
        error: 'A organização ativa mudou. Recarregue a página para continuar.',
        code: 'ORG_CONTEXT_MISMATCH',
      });
}

function checkRateLimit(req: NextRequest, context: ActiveOrganizationContext, userId: string) {
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) return null;
  const decision = bffRateLimiter.consume(
    `agent-studio:${context.organizationId}:${userId}`,
    BFF_MUTATION_RATE_LIMIT,
  );
  return decision.allowed
    ? null
    : deny({
        status: 429,
        error: 'Muitas alterações em pouco tempo. Aguarde e tente novamente.',
        code: 'RATE_LIMITED',
        retryAfterSeconds: decision.retryAfterSeconds,
      });
}

type ResolvedSession = { readonly context: ActiveOrganizationContext; readonly userId: string };

async function resolveSession(
  requestId: string | undefined,
  access: AgentStudioAccess,
): Promise<ResolvedSession | NextResponse> {
  const result = await getServerOrganizationContext(requestId !== undefined ? { requestId } : {});
  if (result.status === 'UNAUTHENTICATED') {
    return deny({ status: 401, error: 'Sessão não autenticada.', code: 'UNAUTHENTICATED' });
  }
  if (result.status !== 'RESOLVED' || !result.context || !result.user) {
    return deny({ status: 403, error: 'Acesso não autorizado.', code: 'FORBIDDEN' });
  }
  if (!access.canAccess(result.context.role)) {
    return deny({ status: 403, error: access.forbiddenMessage, code: 'FORBIDDEN' });
  }
  return { context: result.context, userId: result.user.id };
}

export async function resolveAgentStudioTenant(
  req: NextRequest,
  access: AgentStudioAccess,
): Promise<AgentStudioTenant | NextResponse> {
  if (!isSameOriginRequest(req)) {
    return deny({
      status: 403,
      error: 'Origem da requisição não autorizada.',
      code: 'ORIGIN_NOT_ALLOWED',
    });
  }
  const requestId = req.headers.get('x-request-id') ?? undefined;
  const session = await resolveSession(requestId, access);
  if (session instanceof NextResponse) return session;
  const blocked =
    checkDeclaredOrg(req, session.context.slug) ??
    checkRateLimit(req, session.context, session.userId);
  if (blocked) return blocked;
  return {
    tenantClient: new TenantApiClient(getInternalApiClient(), session.context, session.userId),
    context: session.context,
    userId: session.userId,
    requestId,
  };
}

export type AgentStudioJson =
  | { readonly ok: true; readonly value: unknown; readonly empty: boolean }
  | { readonly ok: false; readonly response: NextResponse };

/** Corpo JSON limitado; vazio é permitido e sinalizado (rascunho padrão). */
export async function readAgentStudioJson(req: NextRequest): Promise<AgentStudioJson> {
  const body: BoundedJson = await readBoundedJson(req, AGENT_STUDIO_BODY_MAX_BYTES);
  if (body.kind === 'TOO_LARGE') {
    return {
      ok: false,
      response: deny({
        status: 413,
        error: 'Corpo da requisição grande demais.',
        code: 'PAYLOAD_TOO_LARGE',
      }),
    };
  }
  if (body.kind === 'INVALID') {
    return {
      ok: false,
      response: deny({
        status: 400,
        error: 'Corpo da requisição JSON inválido.',
        code: 'VALIDATION_ERROR',
      }),
    };
  }
  return body.kind === 'EMPTY'
    ? { ok: true, value: undefined, empty: true }
    : { ok: true, value: body.value, empty: false };
}
