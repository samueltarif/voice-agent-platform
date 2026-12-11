import { NextResponse, type NextRequest } from 'next/server';
import { canArchiveAgent } from '../../../../../features/agents/agent-permissions.js';
import { mapDraftApiError } from '../draft/draft-error-response.js';
import { internalApiPath, uuidRouteSegment } from '../../../../../lib/api/internal-api-path.js';
import { resolveAgentStudioTenant } from '../../agent-studio-guard.js';

interface RouteContext {
  params: Promise<{ agentId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, {
    canAccess: canArchiveAgent,
    forbiddenMessage: 'Permissão insuficiente para arquivar agentes.',
  });
  if (tenant instanceof NextResponse) return tenant;

  const { agentId } = await params;
  try {
    const archived = await tenant.tenantClient.request({
      method: 'POST',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/archive`,
      ...(tenant.requestId ? { requestId: tenant.requestId } : {}),
    });
    return NextResponse.json(archived, { status: 200 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}
