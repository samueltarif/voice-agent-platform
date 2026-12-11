import { describe, expect, it } from 'vitest';
import { FixedWindowRateLimiter } from './fixed-window-rate-limiter.js';

describe('FixedWindowRateLimiter (AUD-08)', () => {
  const rule = { windowMs: 60_000, max: 3 };

  it('permite até o máximo e recusa o excedente com Retry-After', () => {
    let now = 1_000;
    const limiter = new FixedWindowRateLimiter(() => now);
    expect([1, 2, 3].map(() => limiter.consume('u1', rule).allowed)).toEqual([true, true, true]);
    now += 15_000;
    expect(limiter.consume('u1', rule)).toEqual({ allowed: false, retryAfterSeconds: 45 });
  });

  it('isola chaves e reinicia ao virar a janela', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(() => now);
    for (let i = 0; i < 3; i += 1) limiter.consume('u1', rule);
    expect(limiter.consume('u2', rule).allowed).toBe(true);
    now = 60_000;
    expect(limiter.consume('u1', rule).allowed).toBe(true);
  });

  it('mantém a memória limitada com muitas chaves', () => {
    const limiter = new FixedWindowRateLimiter(() => 0);
    for (let i = 0; i < 10_050; i += 1) limiter.consume(`k${i}`, rule);
    const size = (limiter as unknown as { windows: Map<string, unknown> }).windows.size;
    expect(size).toBeLessThanOrEqual(10_000);
  });
});
