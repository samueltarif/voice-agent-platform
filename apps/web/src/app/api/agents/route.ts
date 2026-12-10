import { NextResponse, type NextRequest } from 'next/server';
import { createAgentHttpBodySchema } from '@voice-agent/contracts';
import { canCreateAgent } from '../../../features/agents/agent-permissions.js';
import { mapCreateAgentError } from './agent-error-response.js';
import { readAgentStudioJson, resolveAgentStudioTenant } from './agent-studio-guard.js';

/** Leitura: qualquer papel ativo da organização (o RBAC fino é da API). */
const LIST_ACCESS = {
  canAccess: () => true,
  forbiddenMessage: 'Acesso não autorizado.',
};

const CREATE_ACCESS = {
  canAccess: canCreateAgent,
  forbiddenMessage: 'Permissão insuficiente para criar agentes na organização.',
};

/**
 * GET também é usado pelo painel (sem organização na URL): a organização
 * declarada é conferida quando enviada. Falhas viram mensagem genérica, nunca
 * o texto interno do erro (AGY-06).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, LIST_ACCESS);
  if (tenant instanceof NextResponse) return tenant;

  try {
    const agents = await tenant.tenantClient.request({
      method: 'GET',
      path: '/v1/agents',
      ...(tenant.requestId !== undefined ? { requestId: tenant.requestId } : {}),
    });
    return NextResponse.json({
      organization: { slug: tenant.context.slug, name: tenant.context.name },
      agents,
    });
  } catch {
    return NextResponse.json(
      { error: 'Falha ao buscar agentes da organização.', code: 'API_ERROR' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, CREATE_ACCESS);
  if (tenant instanceof NextResponse) return tenant;

  const raw = await readAgentStudioJson(req);
  if (!raw.ok) return raw.response;
  const parsed = createAgentHttpBodySchema.safeParse(raw.value);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    return NextResponse.json(
      { error: message || 'Dados do agente inválidos.', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const created = await tenant.tenantClient.request({
      method: 'POST',
      path: '/v1/agents',
      body: parsed.data,
      ...(tenant.requestId !== undefined ? { requestId: tenant.requestId } : {}),
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return mapCreateAgentError(error);
  }
}
