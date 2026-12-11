import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '../../../../lib/auth/auth.js';
import { getBootstrapApiClient } from '../../../../lib/api/api-client-factory.js';
import {
  ACTIVE_ORGANIZATION_COOKIE_NAME,
  ACTIVE_ORGANIZATION_COOKIE_OPTIONS,
} from '../../../../lib/organization/active-organization-cookie.js';
import { switchOrganizationService } from '../../../../lib/organization/switch-organization-service.js';
import { isSameOriginRequest } from '../../../../lib/http/same-origin-request.js';
import { readBoundedBody } from '../../bounded-body.js';
import { rejectIfRateLimited } from '../../../../lib/http/rate-limit-response.js';
import { ORG_SWITCH_RATE_LIMIT } from '../../../../lib/http/fixed-window-rate-limiter.js';

/** Corpo mínimo ({ slug }); acima disso → 413 sem bufferizar (AGY-08). */
const SWITCH_BODY_MAX_BYTES = 1024;

async function extractJsonBody(
  req: NextRequest,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const body = await readBoundedBody(req, SWITCH_BODY_MAX_BYTES);
  if (body.kind === 'TOO_LARGE') {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Corpo da requisição grande demais.' },
        { status: 413 },
      ),
    };
  }
  try {
    const data = JSON.parse(body.text) as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not object');
    return { ok: true, data: data as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Corpo da requisição JSON inválido.' },
        { status: 400 },
      ),
    };
  }
}

function buildSuccessResponse(organization: { slug: string; name: string }): NextResponse {
  const response = NextResponse.json({
    success: true,
    organization,
  });

  response.cookies.set(
    ACTIVE_ORGANIZATION_COOKIE_NAME,
    organization.slug,
    ACTIVE_ORGANIZATION_COOKIE_OPTIONS,
  );

  return response;
}

async function executeSwitch(
  userId: string,
  slug: unknown,
  requestId?: string,
): Promise<NextResponse> {
  const bootstrapClient = getBootstrapApiClient();
  const result = await switchOrganizationService.switchOrganization({
    userId,
    slug,
    bootstrapClient,
    requestId,
  });

  if (!result.success || !result.organization) {
    const errorMsg = result.error || 'Falha ao trocar organização.';
    return NextResponse.json({ success: false, error: errorMsg }, { status: 404 });
  }

  return buildSuccessResponse(result.organization);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { success: false, error: 'Origem da requisição não autorizada.' },
      { status: 403 },
    );
  }

  const session = await auth.api.getSession({ headers: req.headers });
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json(
      { success: false, error: 'Sessão de usuário não autenticada.' },
      { status: 401 },
    );
  }

  // Por usuário (não há organização ativa confiável durante a troca).
  const limited = rejectIfRateLimited(`org-switch:${userId}`, ORG_SWITCH_RATE_LIMIT);
  if (limited) return limited;

  const bodyResult = await extractJsonBody(req);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const requestId = req.headers.get('x-request-id') || undefined;
  return executeSwitch(userId, bodyResult.data.slug, requestId);
}
