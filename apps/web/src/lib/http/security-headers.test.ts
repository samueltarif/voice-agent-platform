import { describe, expect, it } from 'vitest';
import { buildSecurityHeaders } from './security-headers.mjs';
import nextConfig from '../../../next.config.mjs';

const asMap = (headers: { key: string; value: string }[]) =>
  new Map(headers.map((h) => [h.key.toLowerCase(), h.value]));

describe('cabeçalhos de segurança (AUD-08)', () => {
  it('bloqueia enquadramento, sniffing e define política de referência', () => {
    const map = asMap(buildSecurityHeaders('development'));
    expect(map.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(map.get('x-frame-options')).toBe('DENY');
    expect(map.get('x-content-type-options')).toBe('nosniff');
    expect(map.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(map.has('strict-transport-security')).toBe(false);
  });

  it('HSTS apenas em produção', () => {
    expect(asMap(buildSecurityHeaders('production')).get('strict-transport-security')).toMatch(
      /max-age=\d{7,}/,
    );
  });

  it('o next.config aplica os cabeçalhos a todas as rotas', async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([{ source: '/:path*', headers: expect.any(Array) }]);
    expect(asMap(rules[0]!.headers).get('x-frame-options')).toBe('DENY');
  });
});
