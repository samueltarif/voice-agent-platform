import { NextResponse } from 'next/server';
import { bffRateLimiter, type RateLimitRule } from './fixed-window-rate-limiter.js';

/**
 * Consome o limite da chave (sempre resolvida no servidor: escopo,
 * organização e usuário) e devolve 429 com `Retry-After` quando excedido.
 */
export function rejectIfRateLimited(key: string, rule: RateLimitRule): NextResponse | null {
  const decision = bffRateLimiter.consume(key, rule);
  if (decision.allowed) return null;
  return NextResponse.json(
    {
      error: 'Muitas solicitações em pouco tempo. Aguarde e tente novamente.',
      code: 'RATE_LIMITED',
    },
    { status: 429, headers: { 'retry-after': String(decision.retryAfterSeconds) } },
  );
}
