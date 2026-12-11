import { NextResponse, type NextRequest } from 'next/server';
import { canPublishAgent } from '../../../../../../features/agents/agent-permissions.js';
import { mapDraftApiError } from '../draft-error-response.js';
import { internalApiPath, uuidRouteSegment } from '../../../../../../lib/api/internal-api-path.js';
import { resolveAgentStudioTenant } from '../../../agent-studio-guard.js';

interface RouteContext {
  params: Promise<{ agentId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteContext): Promise<NextResponse> {
  const tenant = await resolveAgentStudioTenant(req, {
    canAccess: canPublishAgent,
    forbiddenMessage: 'Permissão insuficiente para publicar versões deste agente.',
  });
  if (tenant instanceof NextResponse) return tenant;

  const { agentId } = await params;
  const versionId = req.nextUrl.searchParams.get('versionId');
  if (!versionId) {
    return NextResponse.json(
      { error: 'Parâmetro versionId é obrigatório na query string.', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    const published = await tenant.tenantClient.request({
      method: 'POST',
      path: internalApiPath`/v1/agents/${uuidRouteSegment(agentId)}/drafts/${uuidRouteSegment(versionId)}/publish`,
      ...(tenant.requestId ? { requestId: tenant.requestId } : {}),
    });
    return NextResponse.json(published, { status: 200 });
  } catch (error) {
    return mapDraftApiError(error);
  }
}
