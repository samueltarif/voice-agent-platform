import { NextResponse } from 'next/server';

interface ApiErrorDetails {
  readonly code?: string;
  readonly message?: string;
  readonly requestId?: string;
}

interface ApiErrorWithDetails extends Error {
  readonly status?: number;
  readonly data?: {
    readonly error?: ApiErrorDetails;
  };
}

const ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ENTITLEMENT_EXCEEDED: 'Limite de agentes atingido para esta organização.',
  CONFLICT: 'Já existe um agente com este slug nesta organização.',
  FORBIDDEN: 'Permissão insuficiente para criar agentes na organização.',
};

function resolveHttpStatus(status: unknown): number {
  if (typeof status === 'number' && status >= 400 && status < 600) {
    return status;
  }
  return 500;
}

function resolveErrorCode(data: unknown): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const errorObj = (data as { readonly error?: { readonly code?: string } }).error;
    if (errorObj?.code) return errorObj.code;
  }
  return 'API_ERROR';
}

/** AGY-06: só erros 4xx da API repassam mensagem; 5xx e falhas de rede viram texto genérico. */
function resolveErrorMessage(data: unknown, code: string, status: number): string {
  const customMessage = ERROR_MESSAGES[code];
  if (customMessage) return customMessage;

  if (status < 500 && data && typeof data === 'object' && 'error' in data) {
    const errorObj = (data as { readonly error?: { readonly message?: string } }).error;
    if (errorObj?.message) return errorObj.message;
  }
  return 'Falha ao criar o agente.';
}

export function mapCreateAgentError(error: unknown): NextResponse {
  const err = error as ApiErrorWithDetails;
  const status = resolveHttpStatus(err?.status);
  const code = status >= 500 ? 'API_ERROR' : resolveErrorCode(err?.data);
  const message = resolveErrorMessage(err?.data, code, status);

  return NextResponse.json({ error: message, code }, { status });
}
