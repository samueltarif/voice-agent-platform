import { NextResponse, type NextRequest } from 'next/server';
import { canReadAgentConfig } from '../../../../../../../features/agents/agent-permissions.js';
import { mapDraftApiError } from '../../../draft/draft-error-response.js';
import {
  internalApiPath,
  uuidRouteSegment,
} from '../../../../../../../lib/api/internal-api-path.js';
import { resolveAgentStudioTenant } from '../../../../agent-studio-guard.js';

interface RouteContext {
  params: Promise<{ agentId: string; versionId: string }>;
}

export async function GET(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, {
    canAccess: canReadAgentConfig,
    forbiddenMessage: 'Permissão insuficiente para visualizar configurações de versão.',
  });
  if (tenant instanceof NextResponse) return tenant;

  const { agentId, versionId } = await params;
  try {
    const configSnapshot = await tenant.tenantClient.request({
      method: 'GET',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/versions/${uuidRouteSegment(versionId)}/configuration`,
      ...(tenant.requestId ? { requestId: tenant.requestId } : {}),
    });
    return NextResponse.json(configSnapshot, { status: 200 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}
