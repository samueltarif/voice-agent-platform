import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAttemptRegistry } from '../src/correlation.mjs';
import { hashSecret, issueAttemptSecrets, sameHash } from '../src/credentials.mjs';

const T0 = Date.parse('2026-12-08T13:00:00Z');

function setup() {
  let now = T0;
  const registry = createAttemptRegistry({ clock: () => now });
  const make = (attemptId, ttlSeconds = 600) => {
    const { plain, registration } = issueAttemptSecrets({ ttlSeconds, now });
    registry.register({ attemptId, ...registration });
    return plain;
  };
  return { registry, make, advance: (ms) => (now += ms) };
}

test('credenciais: hash, comparação e segredo curto', () => {
  const { plain, registration } = issueAttemptSecrets({ ttlSeconds: 60, now: T0 });
  assert.ok(plain.tool.length >= 32);
  assert.notEqual(plain.tool, plain.report);
  assert.equal(registration.toolHash, hashSecret(plain.tool));
  assert.ok(sameHash(plain.tool, registration.toolHash));
  assert.equal(sameHash(plain.report, registration.toolHash), false);
  assert.equal(sameHash('curto', hashSecret('curto')), false);
  assert.equal(sameHash(undefined, registration.toolHash), false);
});

test('credencial inválida, ausente, expirada e revogada são recusadas', () => {
  const { registry, make, advance } = setup();
  const a = make('a', 60);
  assert.equal(registry.admitToolCall('x'.repeat(43), 's1').outcome, 'UNKNOWN_CREDENTIAL');
  assert.equal(registry.admitToolCall(undefined, 's1').outcome, 'UNKNOWN_CREDENTIAL');
  assert.equal(registry.admitToolCall(a.report, 's1').outcome, 'UNKNOWN_CREDENTIAL');
  assert.equal(registry.admitToolCall(a.tool, 's1').outcome, 'ADMITTED');
  advance(61_000);
  assert.equal(registry.admitToolCall(a.tool, 's1').outcome, 'EXPIRED');
  const b = make('b');
  registry.revoke('b');
  assert.equal(registry.admitToolCall(b.tool, 's2').outcome, 'REVOKED');
});

test('várias chamadas na mesma sessão; sessão ausente é recusada', () => {
  const { registry, make } = setup();
  const a = make('a');
  assert.equal(registry.admitToolCall(a.tool, '').outcome, 'SESSION_MISSING');
  for (let i = 0; i < 3; i += 1)
    assert.equal(registry.admitToolCall(a.tool, 's1').outcome, 'ADMITTED');
});

test('cruzamento entre sessões: credencial da tentativa A com outra sessão', () => {
  const { registry, make } = setup();
  const a = make('a');
  const b = make('b');
  assert.equal(registry.admitToolCall(a.tool, 'sA').outcome, 'ADMITTED');
  assert.equal(registry.admitToolCall(b.tool, 'sB').outcome, 'ADMITTED');
  assert.deepEqual(registry.admitToolCall(a.tool, 'sB'), {
    outcome: 'SESSION_MISMATCH',
    attemptId: 'a',
  });
  assert.equal(registry.attempts.get('a').sessionId, 'sA');
});

test('correlação ambígua: a mesma sessão em duas tentativas põe ambas em quarentena', () => {
  const { registry, make } = setup();
  const a = make('a');
  const b = make('b');
  assert.equal(registry.admitToolCall(a.tool, 'sX').outcome, 'ADMITTED');
  assert.equal(registry.admitToolCall(b.tool, 'sX').outcome, 'AMBIGUOUS');
  assert.equal(registry.admitToolCall(a.tool, 'sX').outcome, 'AMBIGUOUS');
  assert.equal(registry.admitToolCall(b.tool, 'sX').outcome, 'AMBIGUOUS');
});

test('relatório: resolvido pelos campos do próprio relatório, token só confere', () => {
  const { registry, make } = setup();
  const a = make('a');
  const b = make('b');
  registry.admitToolCall(a.tool, 'sA');
  registry.update('a', { agentId: 'agA', callSid: `CA${'1'.repeat(32)}` });
  registry.update('b', { agentId: 'agB' });
  const bySession = registry.resolveReport({ session_id: 'sA' }, a.report);
  assert.equal(bySession.outcome, 'MATCHED');
  assert.deepEqual(bySession.via, ['session_id']);
  const byAll = registry.resolveReport(
    {
      session_id: 'sA',
      agent_id: 'agA',
      metadata: { vap_attempt: 'a' },
      carrier_call_log: { sid: `CA${'1'.repeat(32)}` },
    },
    a.report,
  );
  assert.deepEqual(byAll.via, [
    'session_id',
    'agent_id',
    'metadata.vap_attempt',
    'carrier_call_log.CallSid',
  ]);
  assert.equal(registry.resolveReport({ agent_id: 'agB' }, a.report).outcome, 'TOKEN_DISAGREES');
  assert.equal(
    registry.resolveReport({ session_id: 'sA', agent_id: 'agB' }, a.report).outcome,
    'AMBIGUOUS',
  );
  assert.equal(
    registry.resolveReport({ session_id: 'desconhecida' }, b.report).outcome,
    'UNRESOLVED',
  );
  assert.equal(
    registry.resolveReport({ metadata: { vap_attempt: 'b' } }, b.report).outcome,
    'MATCHED',
  );
});
