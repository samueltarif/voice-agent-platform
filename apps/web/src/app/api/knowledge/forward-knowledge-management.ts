import { NextResponse, type NextRequest } from 'next/server';
import { getServerOrganizationContext } from '../../../lib/organization/server-organization-context.js';
import { getInternalApiClient } from '../../../lib/api/api-client-factory.js';
import { TenantApiClient } from '../../../lib/api/tenant-api-client.js';
import type { ActiveOrganizationContext } from '../../../lib/organization/active-organization-context.js';
import { isSameOriginRequest } from '../../../lib/http/same-origin-request.js';
import { mapKnowledgeBffError } from './knowledge-error-response.js';
import { checkKnowledgeOrgConsistency } from './knowledge-org-consistency.js';
import { readBoundedJsonBody } from './read-bounded-json-body.js';
import { DEFAULT_OPERATION_BODY_BYTES } from '../bounded-body.js';
import {
  BFF_EXPENSIVE_RATE_LIMIT,
  BFF_MUTATION_RATE_LIMIT,
  bffRateLimiter,
} from '../../../lib/http/fixed-window-rate-limiter.js';

/** Forma mínima de um schema do contrato (sem acoplar o app a uma biblioteca). */
interface BodySchema {
  safeParse(value: unknown): { success: boolean; data?: unknown };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface KnowledgeManagementForward {
  readonly req: NextRequest;
  /** Ausente em operações sem documento (ex.: pré-visualização da busca). */
  readonly documentId?: string | undefined;
  /** Espelho de UX do RBAC; a autorização real é revalidada na API. */
  readonly allowedRoles: readonly string[];
  readonly method: 'PATCH' | 'PUT' | 'POST' | 'DELETE';
  readonly apiPath: string;
  /** Schema do contrato; corpo inválido nunca chega à API. */
  readonly bodySchema?: BodySchema | undefined;
  readonly fallbackMessage: string;
  /** Formato da resposta de sucesso; padrão `{ document }` (ou `{ deleted }`). */
  readonly wrapResult?: ((result: unknown) => unknown) | undefined;
  /**
   * Corpos grandes (envio de arquivo): o acesso é verificado ANTES de ler o
   * corpo, e a leitura para ao passar deste teto (413).
   */
  readonly maxBodyBytes?: number | undefined;
  /** Prazo da chamada à API; padrão o do cliente interno. */
  readonly timeoutMs?: number | undefined;
  /** Operação cara (extração, conversa simulada, prévias de busca): limite menor (AUD-08). */
  readonly expensive?: boolean | undefined;
}

function json(status: number, error: string, code: string): NextResponse {
  return NextResponse.json({ error, code }, { status });
}

type BodyRead = { readonly body: unknown } | NextResponse;

/** AGY-08: todo corpo é limitado (padrão 64 KiB); nunca `req.json()` sem teto. */
async function readRawJson(options: KnowledgeManagementForward) {
  return readBoundedJsonBody(options.req, options.maxBodyBytes ?? DEFAULT_OPERATION_BODY_BYTES);
}

async function readBody(options: KnowledgeManagementForward): Promise<BodyRead> {
  if (!options.bodySchema) return { body: undefined };
  const raw = await readRawJson(options);
  if (raw.kind === 'TOO_LARGE') return json(413, 'Arquivo grande demais.', 'PAYLOAD_TOO_LARGE');
  const parsed = raw.kind === 'OK' ? options.bodySchema.safeParse(raw.value) : null;
  if (!parsed?.success) return json(400, 'Dados do documento inválidos.', 'VALIDATION_ERROR');
  return { body: parsed.data ?? null };
}

function checkRateLimit(
  options: KnowledgeManagementForward,
  organizationId: string,
  userId: string,
): NextResponse | null {
  const rule = options.expensive ? BFF_EXPENSIVE_RATE_LIMIT : BFF_MUTATION_RATE_LIMIT;
  const scope = options.expensive ? 'knowledge-expensive' : 'knowledge';
  const decision = bffRateLimiter.consume(`${scope}:${organizationId}:${userId}`, rule);
  if (decision.allowed) return null;
  return NextResponse.json(
    {
      error: 'Muitas solicitações em pouco tempo. Aguarde e tente novamente.',
      code: 'RATE_LIMITED',
    },
    { status: 429, headers: { 'retry-after': String(decision.retryAfterSeconds) } },
  );
}

async function resolveAccess(options: KnowledgeManagementForward, requestId?: string) {
  const result = await getServerOrganizationContext(requestId ? { requestId } : {});
  if (result.status === 'UNAUTHENTICATED') {
    return { blocked: json(401, 'Sessão expirada. Entre novamente.', 'UNAUTHENTICATED') };
  }
  if (result.status !== 'RESOLVED' || !result.context || !result.user) {
    return { blocked: json(403, 'Acesso não autorizado.', 'FORBIDDEN') };
  }
  const blocked = checkTenantGuards(options, result.context, result.user.id);
  if (blocked) return { blocked };
  return { context: result.context, userId: result.user.id };
}

/** Papel, organização da tela e limite de uso, nesta ordem. */
function checkTenantGuards(
  options: KnowledgeManagementForward,
  context: ActiveOrganizationContext,
  userId: string,
): NextResponse | null {
  if (!options.allowedRoles.includes(context.role)) {
    return json(403, 'Seu papel não permite esta operação.', 'FORBIDDEN');
  }
  return (
    checkKnowledgeOrgConsistency(options.req, context.slug) ??
    checkRateLimit(options, context.organizationId, userId)
  );
}

function rejectRequestShape(options: KnowledgeManagementForward): NextResponse | null {
  if (!isSameOriginRequest(options.req)) {
    return json(403, 'Origem da requisição não autorizada.', 'FORBIDDEN');
  }
  if (options.documentId !== undefined && !UUID.test(options.documentId)) {
    return json(400, 'Identificador inválido.', 'VALIDATION_ERROR');
  }
  return null;
}

/**
 * BFF das operações de gestão (DEC-054): mesma origem, ID válido, sessão,
 * papel, organização da tela = organização ativa e corpo validado pelo contrato.
 * O corpo só é lido depois do acesso comprovado e sempre com teto de bytes
 * (DEC-065; AGY-08 estendeu a todas as operações).
 */
export async function forwardKnowledgeManagement(
  options: KnowledgeManagementForward,
): Promise<NextResponse> {
  const rejected = rejectRequestShape(options);
  if (rejected) return rejected;
  const requestId = options.req.headers.get('x-request-id') ?? undefined;
  const access = await resolveAccess(options, requestId);
  if ('blocked' in access) return access.blocked!;
  const read = await readBody(options);
  if (read instanceof NextResponse) return read;
  return callTenantApi({ options, access, body: read.body, requestId });
}

interface TenantCall {
  readonly options: KnowledgeManagementForward;
  readonly access: { readonly context: ActiveOrganizationContext; readonly userId: string };
  readonly body: unknown;
  readonly requestId: string | undefined;
}

async function callTenantApi({ options, access, body, requestId }: TenantCall) {
  try {
    const tenant = new TenantApiClient(getInternalApiClient(), access.context, access.userId);
    const result = await tenant.request({
      method: options.method,
      path: options.apiPath,
      ...(body !== undefined ? { body } : {}),
      ...(requestId ? { requestId } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
    if (options.wrapResult) return NextResponse.json(options.wrapResult(result));
    return NextResponse.json(
      options.method === 'DELETE' ? { deleted: true } : { document: result },
    );
  } catch (error) {
    return mapKnowledgeBffError(error, options.fallbackMessage);
  }
}
