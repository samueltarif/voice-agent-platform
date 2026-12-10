import { NextResponse, type NextRequest } from 'next/server';
import { createDraftHttpBodySchema, updateDraftHttpBodySchema } from '@voice-agent/contracts';
import { canEditAgent } from '../../../../../features/agents/agent-permissions.js';
import { DEFAULT_AGENT_CONFIGURATION_V1 } from '../../../../../features/agents/agent-default-configuration.js';
import { mapDraftApiError } from './draft-error-response.js';
import { internalApiPath, uuidRouteSegment } from '../../../../../lib/api/internal-api-path.js';
import {
  readAgentStudioJson,
  resolveAgentStudioTenant,
  type AgentStudioTenant,
} from '../../agent-studio-guard.js';

interface RouteContext {
  params: Promise<{ agentId: string }>;
}

const DRAFT_ACCESS = {
  canAccess: canEditAgent,
  forbiddenMessage: 'Permissão insuficiente para gerenciar rascunhos.',
};

function validationError(message: string | undefined): NextResponse {
  return NextResponse.json(
    { error: message ?? 'Dados inválidos.', code: 'VALIDATION_ERROR' },
    { status: 400 },
  );
}

function requireVersionId(req: NextRequest): string | NextResponse {
  const versionId = req.nextUrl.searchParams.get('versionId');
  return versionId ?? validationError('Parâmetro versionId é obrigatório na query string.');
}

async function parseCreateDraftBody(req: NextRequest) {
  const raw = await readAgentStudioJson(req);
  if (!raw.ok) return { error: raw.response };
  if (raw.empty) return { data: { configuration: DEFAULT_AGENT_CONFIGURATION_V1 } };
  const body = (raw.value ?? {}) as Record<string, unknown>;
  const validated = createDraftHttpBodySchema.safeParse({
    ...body,
    configuration: body['configuration'] ?? DEFAULT_AGENT_CONFIGURATION_V1,
  });
  if (!validated.success) return { error: validationError(validated.error.issues[0]?.message) };
  return { data: validated.data };
}

function withRequestId(tenant: AgentStudioTenant) {
  return tenant.requestId ? { requestId: tenant.requestId } : {};
}

export async function POST(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, DRAFT_ACCESS);
  if (tenant instanceof NextResponse) return tenant;

  const parsedBody = await parseCreateDraftBody(req);
  if ('error' in parsedBody) return parsedBody.error;

  const { agentId } = await params;
  try {
    const draft = await tenant.tenantClient.request({
      method: 'POST',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/drafts`,
      body: parsedBody.data,
      ...withRequestId(tenant),
    });
    return NextResponse.json(draft, { status: 201 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, DRAFT_ACCESS);
  if (tenant instanceof NextResponse) return tenant;

  const versionId = requireVersionId(req);
  if (versionId instanceof NextResponse) return versionId;

  const raw = await readAgentStudioJson(req);
  if (!raw.ok) return raw.response;
  const validated = updateDraftHttpBodySchema.safeParse(raw.value);
  if (!validated.success) return validationError(validated.error.issues[0]?.message);

  const { agentId } = await params;
  try {
    const updated = await tenant.tenantClient.request({
      method: 'PATCH',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/drafts/${uuidRouteSegment(versionId)}`,
      body: validated.data,
      ...withRequestId(tenant),
    });
    return NextResponse.json(updated, { status: 200 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, DRAFT_ACCESS);
  if (tenant instanceof NextResponse) return tenant;

  const versionId = requireVersionId(req);
  if (versionId instanceof NextResponse) return versionId;

  const { agentId } = await params;
  try {
    const result = await tenant.tenantClient.request({
      method: 'DELETE',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/drafts/${uuidRouteSegment(versionId)}`,
      ...withRequestId(tenant),
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}
