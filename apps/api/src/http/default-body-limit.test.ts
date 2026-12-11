import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_BODY_MAX_BYTES,
  KNOWLEDGE_INGEST_API_MAX_BODY_BYTES,
  resolveApiBodyLimit,
} from './default-body-limit.js';

describe('resolveApiBodyLimit (AGY-08)', () => {
  it('métodos seguros não têm corpo a limitar', () => {
    expect(resolveApiBodyLimit('GET', '/v1/agents')).toBeNull();
  });

  it('rotas com teto próprio mantêm o delas', () => {
    expect(resolveApiBodyLimit('POST', '/v1/knowledge/extractions')).toBeNull();
    expect(resolveApiBodyLimit('POST', '/v1/contact-lists/abc/imports')).toBeNull();
  });

  it('ingestão de texto usa teto maior; o resto, o padrão', () => {
    expect(resolveApiBodyLimit('POST', '/v1/knowledge/documents')).toBe(
      KNOWLEDGE_INGEST_API_MAX_BODY_BYTES,
    );
    expect(resolveApiBodyLimit('PATCH', '/v1/knowledge/documents/1')).toBe(
      KNOWLEDGE_INGEST_API_MAX_BODY_BYTES,
    );
    expect(resolveApiBodyLimit('PUT', '/v1/knowledge/documents/1/agent')).toBe(
      DEFAULT_API_BODY_MAX_BYTES,
    );
    expect(resolveApiBodyLimit('POST', '/v1/knowledge/documents/1/archive')).toBe(
      DEFAULT_API_BODY_MAX_BYTES,
    );
    expect(resolveApiBodyLimit('post', '/v1/agents')).toBe(DEFAULT_API_BODY_MAX_BYTES);
  });
});
