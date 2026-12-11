/**
 * AUD-08 (DEC-082): limite de requisições por chave em janela fixa, em
 * memória do processo. Protege o BFF contra consumo abusivo por um usuário
 * autenticado (a chave é sempre o usuário e a organização resolvidos pelo
 * servidor, nunca um cabeçalho do cliente). Com mais de uma instância, cada
 * uma aplica o próprio limite; o limite distribuído fica para a exposição
 * pública (SECURITY.md §11).
 */
export interface RateLimitRule {
  readonly windowMs: number;
  readonly max: number;
}

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

interface WindowState {
  windowStart: number;
  count: number;
}

const MAX_TRACKED_KEYS = 10_000;

export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, WindowState>();

  constructor(private readonly now: () => number = Date.now) {}

  consume(key: string, rule: RateLimitRule): RateLimitDecision {
    const now = this.now();
    const state = this.windows.get(key);
    if (!state || now - state.windowStart >= rule.windowMs) {
      this.evictIfFull(now, rule.windowMs);
      this.windows.set(key, { windowStart: now, count: 1 });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (state.count >= rule.max) {
      const remainingMs = state.windowStart + rule.windowMs - now;
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
    }
    state.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Esquece todas as janelas (testes e reinício controlado). */
  clear(): void {
    this.windows.clear();
  }

  private evictIfFull(now: number, windowMs: number): void {
    if (this.windows.size < MAX_TRACKED_KEYS) return;
    for (const [key, state] of this.windows) {
      if (now - state.windowStart >= windowMs) this.windows.delete(key);
    }
    if (this.windows.size >= MAX_TRACKED_KEYS) {
      const oldest = this.windows.keys().next().value;
      if (oldest !== undefined) this.windows.delete(oldest);
    }
  }
}

/** Mutações comuns do BFF (rascunho, campanha, lista, organização). */
export const BFF_MUTATION_RATE_LIMIT: RateLimitRule = { windowMs: 60_000, max: 60 };
/** Operações caras (envio de arquivo, extração, conversa simulada, buscas de prévia). */
export const BFF_EXPENSIVE_RATE_LIMIT: RateLimitRule = { windowMs: 60_000, max: 10 };

/** Troca de organização: barata, mas sem motivo legítimo para rajadas. */
export const ORG_SWITCH_RATE_LIMIT: RateLimitRule = { windowMs: 60_000, max: 20 };

export const bffRateLimiter = new FixedWindowRateLimiter();
