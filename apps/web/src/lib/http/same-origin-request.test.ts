import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { isSameOriginRequest } from './same-origin-request.js';

describe('isSameOriginRequest', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('Legitimate same-origin requests', () => {
    it('accepts direct request matching host header', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });

    it('accepts https direct request matching host header', () => {
      const req = new NextRequest('https://app.example.com/api/agents', {
        headers: { host: 'app.example.com', origin: 'https://app.example.com' },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });
  });

  describe('Cross-origin rejection', () => {
    it('rejects cross-origin request with mismatched host', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', origin: 'http://attacker.com' },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });

    it('rejects request with sec-fetch-site cross-site even if origin is present', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'cross-site',
        },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });
  });

  describe('Spoofed forwarded-host protection (Fail-Closed)', () => {
    it('rejects spoofed x-forwarded-host matching attacker origin', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: {
          host: 'localhost:3000',
          origin: 'http://attacker.com',
          'x-forwarded-host': 'attacker.com',
        },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });

    it('rejects spoofed x-forwarded-host matching trusted host when origin is attacker', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: {
          host: 'localhost:3000',
          origin: 'http://attacker.com',
          'x-forwarded-host': 'localhost:3000',
        },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });

    it('accepts x-forwarded-host when configured in trusted hosts and matching origin', () => {
      process.env.TRUSTED_HOSTS = 'proxy.trusted.com';
      const req = new NextRequest('http://internal-cluster:3000/api/agents', {
        headers: {
          host: 'internal-cluster:3000',
          origin: 'https://proxy.trusted.com',
          'x-forwarded-host': 'proxy.trusted.com',
        },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });

    it('accepts x-forwarded-host when matching BETTER_AUTH_URL', () => {
      process.env.BETTER_AUTH_URL = 'https://auth.company.com';
      const req = new NextRequest('http://internal:3000/api/agents', {
        headers: {
          host: 'internal:3000',
          origin: 'https://auth.company.com',
          'x-forwarded-host': 'auth.company.com',
        },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });

    it('handles comma-separated x-forwarded-host using client host if trusted', () => {
      process.env.TRUSTED_HOSTS = 'client.example.com';
      const req = new NextRequest('http://internal:3000/api/agents', {
        headers: {
          host: 'internal:3000',
          origin: 'https://client.example.com',
          'x-forwarded-host': 'client.example.com, intermediate-proxy',
        },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });
  });

  describe('Malformed Origin and protocol handling', () => {
    it('rejects malformed origin string', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', origin: 'not-a-valid-url' },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });

    it('rejects non-http/https protocol origin', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', origin: 'javascript:alert(1)' },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });
  });

  describe('Missing Origin behavior', () => {
    it('accepts request without origin when sec-fetch-site is same-origin', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', 'sec-fetch-site': 'same-origin' },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });

    it('accepts request without origin when sec-fetch-site is missing', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000' },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });

    it('rejects request without origin when sec-fetch-site is cross-site', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        headers: { host: 'localhost:3000', 'sec-fetch-site': 'cross-site' },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });
  });

  describe('AGY-05: mutações exigem Origin', () => {
    it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('recusa %s sem Origin', (method) => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        method,
        headers: { host: 'localhost:3000', 'sec-fetch-site': 'same-origin' },
      });
      expect(isSameOriginRequest(req)).toBe(false);
    });

    it('aceita POST com Origin igual ao Host', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      });
      expect(isSameOriginRequest(req)).toBe(true);
    });
  });

  describe('AGY-05: produção usa só a lista configurada (Host e X-Forwarded-Host ignorados)', () => {
    const prod = {
      NODE_ENV: 'production',
      BETTER_AUTH_URL: 'https://app.vap.example.com.br',
    } as NodeJS.ProcessEnv;

    it('aceita a origem configurada mesmo atrás de proxy com Host interno', () => {
      const req = new NextRequest('http://10.0.0.5:3000/api/agents', {
        method: 'POST',
        headers: { host: '10.0.0.5:3000', origin: 'https://app.vap.example.com.br' },
      });
      expect(isSameOriginRequest(req, prod)).toBe(true);
    });

    it('recusa origem forjada que coincide com Host e X-Forwarded-Host forjados', () => {
      const req = new NextRequest('https://attacker.example/api/agents', {
        method: 'POST',
        headers: {
          host: 'attacker.example',
          'x-forwarded-host': 'attacker.example',
          origin: 'https://attacker.example',
        },
      });
      expect(isSameOriginRequest(req, prod)).toBe(false);
    });

    it('não aceita loopback em produção sem configuração explícita', () => {
      const req = new NextRequest('http://localhost:3000/api/agents', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      });
      expect(isSameOriginRequest(req, prod)).toBe(false);
    });
  });
});
