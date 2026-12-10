import { describe, expect, it } from 'vitest';
import { readBoundedJsonBody } from './read-bounded-json-body.js';

const post = (body: string) => new Request('http://localhost/x', { method: 'POST', body });
const nested = (depth: number) => '['.repeat(depth) + ']'.repeat(depth);

describe('readBoundedJsonBody — profundidade (P2 da revisão da #188)', () => {
  it('aceita JSON legítimo, inclusive aninhado até o limite', async () => {
    expect(await readBoundedJsonBody(post('{"a":{"b":[1,2]}}'), 1024)).toEqual({
      kind: 'OK',
      value: { a: { b: [1, 2] } },
    });
    expect((await readBoundedJsonBody(post(nested(32)), 1024)).kind).toBe('OK');
  });

  it('recusa aninhamento excessivo como INVALID, antes de qualquer schema', async () => {
    expect(await readBoundedJsonBody(post(nested(33)), 1024)).toEqual({ kind: 'INVALID' });
    expect(await readBoundedJsonBody(post(nested(4000)), 64 * 1024)).toEqual({ kind: 'INVALID' });
  });

  it('corpo inválido continua INVALID e corpo grande, TOO_LARGE', async () => {
    expect(await readBoundedJsonBody(post('{"a":'), 1024)).toEqual({ kind: 'INVALID' });
    expect(await readBoundedJsonBody(post(`"${'x'.repeat(100)}"`), 16)).toEqual({
      kind: 'TOO_LARGE',
    });
  });
});
