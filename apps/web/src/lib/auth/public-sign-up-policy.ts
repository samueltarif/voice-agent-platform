import { APIError, createAuthMiddleware } from 'better-auth/api';

/**
 * AUD-07 / D-10 (DEC-082): cadastro público bloqueado até existir onboarding.
 *
 * Qualquer requisição HTTP a `/sign-up/*` é recusada. O provisionamento
 * controlado (comando local de conta e futuro onboarding) chama
 * `auth.api.signUpEmail` no servidor, sem requisição HTTP, e continua válido.
 * Login, sessões e saída não são afetados.
 */
export const PUBLIC_SIGN_UP_DISABLED_CODE = 'PUBLIC_SIGN_UP_DISABLED';

export function isPublicSignUpAttempt(path: string, hasHttpRequest: boolean): boolean {
  if (!hasHttpRequest) return false;
  // Normalização defensiva: caixa, barras repetidas e barra final.
  const normalized = path
    .toLowerCase()
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  return normalized === '/sign-up' || normalized.startsWith('/sign-up/');
}

export const blockPublicSignUp = createAuthMiddleware(async (ctx) => {
  if (!isPublicSignUpAttempt(ctx.path, Boolean(ctx.request))) return;
  throw new APIError('FORBIDDEN', {
    code: PUBLIC_SIGN_UP_DISABLED_CODE,
    message: 'Cadastro público desativado.',
  });
});

/**
 * Limites do Better Auth (AUD-08), sempre ativos (inclusive fora de produção,
 * onde o padrão da biblioteca os desliga). Janela em segundos.
 */
export const AUTH_RATE_LIMIT = {
  enabled: true,
  window: 60,
  max: 100,
  customRules: {
    '/sign-in/email': { window: 60, max: 5 },
    '/sign-up/email': { window: 60, max: 3 },
    '/request-password-reset': { window: 300, max: 3 },
  },
} as const;
