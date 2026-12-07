/**
 * E2-V2 / B2-0 — bateria ADVERSARIAL sintética da revisão 2 do anonimizador
 * (achados 1–6 de 07/12/2026). Nenhum dado real; nada acessa rede.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ALLOWED_STRINGS,
  AnonymizationError,
  KNOWN_TOOLS,
  MAX_DEPTH,
  createAnonymizer,
} from '../src/anonymizer.mjs';
import {
  argumentSignature,
  leakPaths,
  patternFindings,
  unexpectedNumbers,
  unexpectedStrings,
} from '../src/fixture-checks.mjs';
import { promoteOrReject, sweepQuarantine } from '../src/fixture-promotion.mjs';
import { syntheticReport } from './anonymizer-synthetic.mjs';

const EMAIL = 'ana.souza@cliente-ficticio.exemplo.com.br';
const PHONE = 11955550123;
const anonymize = (report) => createAnonymizer().anonymize(report);
const text = (value) => JSON.stringify(value);
const fullCheck = (raw, fixture) => ({
  leaks: leakPaths(raw, text(fixture), ALLOWED_STRINGS),
  patterns: patternFindings(fixture),
  strings: unexpectedStrings(fixture, ALLOWED_STRINGS),
  numbers: unexpectedNumbers(fixture),
});
const clean = (check) => Object.values(check).every((list) => list.length === 0);

/** Pares (origem, saída) de todas as folhas e chaves, na mesma posição. */
function pairs(raw, out, acc = []) {
  if (Array.isArray(raw)) raw.forEach((item, i) => pairs(item, out[i], acc));
  else if (raw && typeof raw === 'object') {
    const a = Object.entries(raw);
    const b = Object.entries(out);
    assert.equal(a.length, b.length);
    a.forEach(([k, v], i) => {
      acc.push([`k:${k}`, `k:${b[i][0]}`]);
      pairs(v, b[i][1], acc);
    });
  } else acc.push([`${typeof raw}:${raw}`, `${typeof out}:${out}`]);
  return acc;
}

test('achado 1: chaves arbitrárias são substituídas, inclusive em subárvores sensíveis', () => {
  const raw = {
    session_id: 's-1',
    agent_config: { tools: [{ header: { [EMAIL]: 'Bearer abc', 'X-Cliente-Roberto': 'v' } }] },
    call_analysis: { [EMAIL]: { 'Rua das Flores 123': 'sim' }, 'Roberto Lima': 1 },
    chat: [{ role: 'user', content: 'oi', [EMAIL]: 'x' }],
  };
  const fixture = anonymize(raw);
  const out = text(fixture);
  for (const planted of [EMAIL, 'Roberto', 'Flores', 'Bearer'])
    assert.equal(out.includes(planted), false, planted);
  assert.ok(clean(fullCheck(raw, fixture)), text(fullCheck(raw, fixture)));
  assert.deepEqual(Object.keys(fixture), ['session_id', 'agent_config', 'call_analysis', 'chat']);
});

test('achado 1/6: e-mail usado como chave numa fixture adulterada é reprovado sem ser impresso', () => {
  const raw = { chat: [{ role: 'user', content: 'oi' }], call_analysis: { [EMAIL]: 'x' } };
  const tampered = structuredClone(anonymize(raw));
  tampered.call_analysis = { [EMAIL]: 'txt-1' };
  tampered.chat[0].content = JSON.stringify({ [EMAIL]: { nome: 'Ana' } });
  const check = fullCheck(raw, tampered);
  assert.equal(clean(check), false);
  assert.ok(check.leaks.length > 0);
  assert.ok(check.patterns.some((f) => f.kind === 'EMAIL' && f.path.endsWith('<chave>')));
  assert.ok(
    check.strings.some((p) => p.includes('<json>')),
    'chave dentro de JSON serializado',
  );
  assert.equal(text(check).includes('ana.souza'), false, 'nenhum caminho imprime a chave real');
});

test('achado 2: chave numérica por correspondência EXATA (cost_center não preserva telefone)', () => {
  const raw = {
    duration: 12.5,
    cost_breakdown: [
      { credit: 3.25, cost_center: PHONE, max_cost_ref: 1234567, latency_ref: 955550123 },
    ],
    call_analysis: { discount_count: 4567890 },
  };
  const fixture = anonymize(raw);
  const values = pairs(raw, fixture).filter(([a]) => a.startsWith('number:'));
  const out = Object.fromEntries(values);
  assert.equal(out['number:12.5'], 'number:12.5');
  assert.equal(out['number:3.25'], 'number:3.25');
  for (const n of [PHONE, 1234567, 955550123, 4567890])
    assert.notEqual(out[`number:${n}`], `number:${n}`, n);
  assert.ok(clean(fullCheck(raw, fixture)), text(fullCheck(raw, fixture)));
  const tampered = structuredClone(fixture);
  tampered.cost_breakdown[0][Object.keys(tampered.cost_breakdown[0])[1]] = PHONE;
  assert.ok(unexpectedNumbers(tampered).length > 0 && leakPaths(raw, text(tampered)).length > 0);
});

test('achado 3: mesmo valor ⇒ mesmo tratamento em qualquer contexto; mapa injetivo global', () => {
  const raw = {
    session_id: 'Valor Repetido',
    agent_config: { session_data_webhook: 'Valor Repetido', header: { k: 4500.25 } },
    duration: 4500.25,
    chat: [
      { role: 'user', content: 'Valor Repetido' },
      { role: 'assistant', content: 'user' },
      { role: 'user', content: 'txt-1' },
      { role: 'user', content: 'redigido-1' },
      { role: 'user', content: 'chave-1' },
    ],
    call_analysis: { a: 7000001, b: 7000002, c: 1.5, d: 2.5, 'txt-2': 'x', e: 99999999 },
  };
  const fixture = anonymize(raw);
  const all = pairs(raw, fixture);
  const forward = new Map();
  const backward = new Map();
  for (const [from, to] of all) {
    const v = (s) => s.replace(/^k:/, 'string:');
    if (forward.has(v(from))) assert.equal(forward.get(v(from)), v(to), `função: ${from}`);
    if (backward.has(v(to))) assert.equal(backward.get(v(to)), v(from), 'injetivo (colisão)');
    forward.set(v(from), v(to));
    backward.set(v(to), v(from));
  }
  const map = Object.fromEntries(all.map(([a, b]) => [a.replace(/^k:/, 'string:'), b]));
  assert.equal(map['string:user'], 'string:user', 'valor estrutural mantido em qualquer contexto');
  assert.notEqual(
    map['number:4500.25'],
    'number:4500.25',
    'sensível em um lugar ⇒ substituído em todos',
  );
  for (const literal of ['txt-1', 'redigido-1', 'chave-1', 'txt-2'])
    assert.notEqual(
      map[`string:${literal}`],
      `string:${literal}`,
      'substituto não colide com valor do bruto',
    );
  for (const n of [7000001, 7000002, 1.5, 2.5]) assert.notEqual(map[`number:${n}`], `number:${n}`);
  const outputs = all.map(([, to]) => to.replace(/^k:/, 'string:'));
  assert.equal(outputs.includes('number:7000001'), false, 'alias numérico evita valores do bruto');
});

test('achado 3: JSON igual em conteúdo e diferente na formatação gera saídas distintas e equivalentes', () => {
  const raw = {
    chat: [
      { role: 'tool', content: '{"a":"Ana"}' },
      { role: 'tool', content: '{ "a" : "Ana" }' },
    ],
  };
  const fixture = anonymize(raw);
  assert.notEqual(fixture.chat[0].content, fixture.chat[1].content);
  assert.deepEqual(JSON.parse(fixture.chat[0].content), JSON.parse(fixture.chat[1].content));
});

test('achado 4: chave __proto__ (e constructor) não altera protótipo nem estrutura', () => {
  const raw = JSON.parse(
    '{"call_analysis":{"__proto__":{"polluted":"Roberto"},"constructor":"x","toString":1},"function_calls":[{"name":"vap_request_booking","params":{"constructor":"a","__proto__":"b"}}],"chat":[{"role":"assistant","tool_calls":[{"function":{"name":"vap_request_booking","arguments":"{\\"__proto__\\":\\"b\\"}"}}]}]}',
  );
  const fixture = anonymize(raw);
  const analysis = fixture.call_analysis;
  assert.equal(Object.getPrototypeOf(analysis), Object.prototype);
  assert.equal(Object.keys(analysis).length, 3);
  assert.equal({}.polluted, undefined);
  assert.equal(text(fixture).includes('Roberto'), false);
  assert.ok(clean(fullCheck(raw, fixture)), text(fullCheck(raw, fixture)));
  const sig = argumentSignature(raw, KNOWN_TOOLS).pairs[0].keys;
  assert.deepEqual(
    sig.map((k) => k.side),
    ['ambos', 'function_calls'],
    'hasOwn: "constructor" herdado não conta como presente no chat',
  );
  assert.deepEqual(argumentSignature(fixture, KNOWN_TOOLS), argumentSignature(raw, KNOWN_TOOLS));
});

test('achado 6: estrutura que não se pode garantir ⇒ erro (profundidade) e nada é gerado', () => {
  let deep = { content: 'fim' };
  for (let i = 0; i < MAX_DEPTH + 2; i += 1) deep = { content: deep };
  assert.throws(() => anonymize({ chat: [deep] }), AnonymizationError);
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-deep-'));
  const input = join(dir, 'bruto.json');
  writeFileSync(input, text({ chat: [deep] }));
  const out = join(dir, 'fixtures', 'quarentena', 'L2.json');
  const run = spawnSync(process.execPath, ['tools/anonymize-report.mjs', input, out], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.equal(existsSync(out) || existsSync(`${out}.parcial`), false);
  assert.equal(run.stderr.includes('fim'), false);
});

test('achado 6: bruto inválido falha sem imprimir trecho do conteúdo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-bad-'));
  const input = join(dir, 'bruto.json');
  writeFileSync(input, '{"chat": "Roberto Lima segredo');
  const out = join(dir, 'fixtures', 'quarentena', 'L2.json');
  const run = spawnSync(process.execPath, ['tools/anonymize-report.mjs', input, out], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.equal(`${run.stdout}${run.stderr}`.includes('Roberto'), false);
  assert.equal(existsSync(out), false);
});

test('achado 6: número desconhecido numa fixture adulterada é reprovado', () => {
  const fixture = anonymize(syntheticReport());
  assert.deepEqual(unexpectedNumbers(fixture), []);
  fixture.chat[0].extra = 123456;
  assert.ok(unexpectedNumbers(fixture).length === 1);
  assert.ok(
    unexpectedStrings(fixture).some((p) => p.endsWith('<chave>')),
    'chave desconhecida',
  );
});

function quarantineFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-prom-'));
  const q = join(dir, 'fixtures', 'quarentena');
  mkdirSync(q, { recursive: true });
  const file = join(q, 'L2.json');
  writeFileSync(file, '{}');
  return {
    dir,
    file,
    dest: join(dir, 'fixtures', 'L2.json'),
    rejected: join(dir, 'fixtures', 'reprovadas'),
  };
}

test('achado 5: promoção só depois de APROVADA; reprovação e exceção vão para reprovadas', () => {
  const ok = quarantineFixture();
  assert.equal(
    promoteOrReject({
      fixturePath: ok.file,
      destPath: ok.dest,
      verify: () => ({ status: 'APROVADA' }),
    }).status,
    'APROVADA',
  );
  assert.equal(existsSync(ok.dest) && !existsSync(ok.file), true);

  const bad = quarantineFixture();
  const r = promoteOrReject({
    fixturePath: bad.file,
    destPath: bad.dest,
    verify: () => ({ status: 'REPROVADA' }),
  });
  assert.equal(r.status, 'REPROVADA');
  assert.equal(existsSync(bad.dest) || existsSync(bad.file), false);
  assert.equal(readdirSync(bad.rejected).length, 1);

  const boom = quarantineFixture();
  const e = promoteOrReject({
    fixturePath: boom.file,
    destPath: boom.dest,
    verify: () => JSON.parse('{"x": "Roberto Lima'),
  });
  assert.equal(e.status, 'ERRO');
  assert.equal(e.error, 'SyntaxError', 'só o tipo do erro, nunca a mensagem com trecho');
  assert.equal(existsSync(boom.dest) || existsSync(boom.file), false);

  const weird = quarantineFixture();
  assert.equal(
    promoteOrReject({ fixturePath: weird.file, destPath: weird.dest, verify: () => undefined })
      .status,
    'REPROVADA',
  );
});

test('achado 5: pré-condições e sobras de interrupção', () => {
  const t = quarantineFixture();
  assert.throws(() =>
    promoteOrReject({
      fixturePath: t.file,
      destPath: join(t.dir, 'L2.json'),
      verify: () => ({ status: 'APROVADA' }),
    }),
  );
  writeFileSync(t.dest, '{}');
  assert.throws(
    () =>
      promoteOrReject({
        fixturePath: t.file,
        destPath: t.dest,
        verify: () => ({ status: 'APROVADA' }),
      }),
    'não sobrescreve',
  );
  assert.equal(existsSync(t.file), true, 'recusa por pré-condição não move nada');
  const moved = sweepQuarantine(join(t.dir, 'fixtures', 'quarentena'));
  assert.equal(moved.length, 1);
  assert.equal(readdirSync(join(t.dir, 'fixtures', 'quarentena')).length, 0);
  const sweep = spawnSync(
    process.execPath,
    ['tools/fixture-quarantine-sweep.mjs', join(t.dir, 'outra')],
    { encoding: 'utf8' },
  );
  assert.equal(sweep.status, 2, 'varredura só aceita .../fixtures/quarentena');
});

const REPRO = {
  agent_config: {
    headers: { authorization: '123', password: 417, secret: '!?$%&*!', token: 'assistant' },
  },
  chat: [],
};
const headersOf = (report) => Object.values(Object.values(report.agent_config)[0]);

test('revisão 3: os quatro valores do caso reproduzido são substituídos (contexto sensível prevalece)', () => {
  const fixture = anonymize(REPRO);
  const values = headersOf(fixture);
  for (const kept of ['123', 417, '!?$%&*!', 'assistant'])
    assert.equal(values.includes(kept), false, String(kept));
  assert.ok(values.filter((v) => typeof v === 'string').every((v) => /^redigido-\d+$/.test(v)));
  assert.equal(typeof values[1], 'number', 'tipo preservado');
  assert.ok(Number.isInteger(values[1]) && values[1] !== 417);
  assert.deepEqual(Object.keys(fixture), ['agent_config', 'chat'], 'chaves estruturais mantidas');
  assert.ok(clean(fullCheck(REPRO, fixture)), text(fullCheck(REPRO, fixture)));
});

test('revisão 3: o verificador detecta cada um dos quatro valores se permanecer', () => {
  const fixture = anonymize(REPRO);
  const headerKey = Object.keys(fixture.agent_config)[0];
  const keys = Object.keys(fixture.agent_config[headerKey]);
  const originals = ['123', 417, '!?$%&*!', 'assistant'];
  originals.forEach((original, i) => {
    const tampered = structuredClone(fixture);
    tampered.agent_config[headerKey][keys[i]] = original;
    const leaks = leakPaths(REPRO, text(tampered));
    assert.ok(
      leaks.some((p) => p.endsWith('<sensivel>')),
      `valor ${i} não detectado: ${text(leaks)}`,
    );
    assert.equal(text(leaks).includes(String(original)), false, 'o caminho não imprime o valor');
  });
  // O mesmo valor sensível aparecendo em OUTRO lugar da fixture também é detectado.
  const elsewhere = structuredClone(fixture);
  elsewhere.chat.push({ role: 'user', content: '!?$%&*!' });
  assert.ok(leakPaths(REPRO, text(elsewhere)).some((p) => p.endsWith('<sensivel>')));
});

test('revisão 3: valor sensível em um ponto é substituído em todo o arquivo (injetividade global)', () => {
  const raw = {
    agent_config: { headers: { token: 'assistant', password: 417 } },
    chat: [
      { role: 'assistant', content: 'oi' },
      { role: 'user', content: '' },
    ],
    call_analysis: { count: 417, x: 5 },
    recording: { url: '' },
  };
  const fixture = anonymize(raw);
  const all = pairs(raw, fixture);
  const forward = new Map();
  const backward = new Map();
  for (const [from, to] of all.filter(([a]) => !a.startsWith('k:'))) {
    if (forward.has(from)) assert.equal(forward.get(from), to, `função: ${from}`);
    if (backward.has(to)) assert.equal(backward.get(to), from, 'injetivo');
    forward.set(from, to);
    backward.set(to, from);
  }
  assert.notEqual(fixture.chat[0].role, 'assistant', 'mesmo valor ⇒ mesmo tratamento');
  assert.equal(fixture.call_analysis.count === 417, false);
  assert.equal(
    fixture.call_analysis[Object.keys(fixture.call_analysis)[1]],
    5,
    'não sensível mantido',
  );
  assert.equal(fixture.chat[1].content, '', 'string vazia não carrega informação');
  assert.equal(Object.values(fixture.recording)[0], '');
  assert.deepEqual(
    Object.keys(fixture.chat[0]),
    ['role', 'content'],
    'chaves estruturais mantidas',
  );
  assert.ok(clean(fullCheck(raw, fixture)), text(fullCheck(raw, fixture)));
});

test('revisão 3: JSON em contexto sensível é substituído inteiro, e o verificador o detecta', () => {
  const raw = { voip: { meta: '{"a":1}' }, chat: [] };
  const fixture = anonymize(raw);
  assert.match(Object.values(fixture.voip)[0], /^redigido-\d+$/);
  const tampered = structuredClone(fixture);
  tampered.voip[Object.keys(tampered.voip)[0]] = '{"a":1}';
  assert.ok(leakPaths(raw, text(tampered)).some((p) => p.endsWith('<sensivel>')));
});
