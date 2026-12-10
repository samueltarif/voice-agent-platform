/**
 * E2-V2 — regressão dos riscos CONFIRMADOS de AGY-15 (10/12/2026), cada um
 * reproduzido antes da correção. Só dados sintéticos; nada acessa rede.
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createAnonymizer } from '../src/anonymizer.mjs';
import { issueAttemptSecrets, REPORT_CREDENTIAL_HEADER } from '../src/credentials.mjs';
import { EXPERIMENTS } from '../src/experiments.mjs';
import {
  leakPaths,
  patternFindings,
  unexpectedNumbers,
  unexpectedStrings,
} from '../src/fixture-checks.mjs';
import {
  isPromotedPath,
  isQuarantinePath,
  promoteOrReject,
  reject,
  sweepQuarantine,
} from '../src/fixture-promotion.mjs';
import { PathRefused, isInside, resolveFixturePaths, samePath } from '../src/local-paths.mjs';
import { redact } from '../src/redaction.mjs';
import { createControlServer } from '../webhook/control.mjs';
import { createLabServer } from '../webhook/lab-server.mjs';
import { createLabState } from '../webhook/lab-state.mjs';
import { explain, runNode } from './subprocess.mjs';

const anonymize = (report) => createAnonymizer().anonymize(report);
const text = (value) => JSON.stringify(value);
const ID = '1f1f1f1f-0000-4000-8000-00000000001f';
/**
 * Links simbólicos de ARQUIVO exigem privilégio no Windows (administrador ou modo de
 * desenvolvedor); junctions de DIRETÓRIO não. Só `EPERM` no Windows conta como "não suportado";
 * qualquer outro erro falha. A cobertura de contenção roda sempre com junctions.
 */
function probeFileSymlink() {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-probe-'));
  writeFileSync(join(dir, 'alvo.txt'), 'x');
  try {
    symlinkSync(join(dir, 'alvo.txt'), join(dir, 'link.txt'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && error?.code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const FILE_SYMLINKS = probeFileSymlink();
const fileSymlinkSkip = FILE_SYMLINKS
  ? false
  : 'Windows sem privilégio para link simbólico de arquivo; contenção coberta por junctions';
const junction = (target, path) => symlinkSync(target, path, 'junction');

const all = (raw, fixture) => [
  ...leakPaths(raw, text(fixture)),
  ...patternFindings(fixture).map((f) => f.path),
  ...unexpectedStrings(fixture),
  ...unexpectedNumbers(fixture),
];

// ---------- caminhos: caixa, travessia, links ----------

function runsTree() {
  const runs = mkdtempSync(join(tmpdir(), 'e2v2-paths-'));
  mkdirSync(join(runs, ID, 'raw'), { recursive: true });
  writeFileSync(join(runs, ID, 'raw', 'report-1.json'), '{}');
  return runs;
}

test('caixa: RAW e QUARENTENA são reconhecidos sem distinção de caixa', () => {
  assert.equal(isQuarantinePath('/x/FIXTURES/QUARENTENA/L2.json'), true);
  assert.equal(isQuarantinePath('/x/RAW/fixtures/quarentena/L2.json'), false);
  assert.equal(isPromotedPath('/x/Raw/fixtures/L2.json'), false);
  assert.equal(isInside('C:\\Runs\\A', 'c:\\runs', 'win32'), true, 'Windows: sem caixa');
  assert.equal(isInside('C:\\RunsX\\A', 'c:\\runs', 'win32'), false);
  assert.equal(samePath('D:\\VAP\\raw\\x.json', 'd:\\vap\\RAW\\X.JSON', 'win32'), true);
  assert.equal(isInside('/Runs/a', '/runs', 'linux'), false, 'Linux: com caixa');
  assert.equal(isInside('/runs-x/a', '/runs', 'linux'), false, 'prefixo sem separador não conta');
});

test('resolvedor: caminhos válidos e contidos em runs', () => {
  const runs = runsTree();
  const paths = resolveFixturePaths({ runsDir: runs, attempt: ID, label: 'L2' });
  assert.ok(paths.raw.endsWith(join(ID, 'raw', 'report-1.json')));
  assert.ok(paths.quarantine.endsWith(join('fixtures', 'quarentena', 'L2.json')));
  assert.ok(paths.final.endsWith(join('fixtures', 'L2.json')));
});

test('resolvedor: travessia, formatos inválidos e links são recusados', () => {
  const runs = runsTree();
  const refused = (args) =>
    assert.throws(() => resolveFixturePaths({ runsDir: runs, label: 'L2', ...args }), PathRefused);
  refused({ attempt: `../${ID}` });
  refused({ attempt: ID.toUpperCase() });
  refused({ attempt: `${ID}/../x` });
  refused({ attempt: ID, label: 'L4' });
  refused({ attempt: ID, report: '../../segredo.json' });
  refused({ attempt: ID, report: 'report-1.json\\..\\x' });
});

test('resolvedor: junctions para fora de runs são recusadas (Windows sem privilégios)', () => {
  const runs = runsTree();
  const refused = (args) =>
    assert.throws(() => resolveFixturePaths({ runsDir: runs, label: 'L2', ...args }), PathRefused);
  const outside = mkdtempSync(join(tmpdir(), 'e2v2-fora-'));
  mkdirSync(join(outside, 'raw'));
  writeFileSync(join(outside, 'report-1.json'), '{}');
  writeFileSync(join(outside, 'raw', 'report-1.json'), '{}');
  // pasta raw da tentativa é junction
  const rawLink = '2f2f2f2f-0000-4000-8000-00000000002f';
  mkdirSync(join(runs, rawLink));
  junction(outside, join(runs, rawLink, 'raw'));
  refused({ attempt: rawLink });
  // a própria pasta da tentativa é junction
  const attemptLink = '4f4f4f4f-0000-4000-8000-00000000004f';
  junction(outside, join(runs, attemptLink));
  refused({ attempt: attemptLink });
  // fixtures (destino e quarentena) é junction
  const fixturesRuns = runsTree();
  junction(outside, join(fixturesRuns, 'fixtures'));
  assert.throws(
    () => resolveFixturePaths({ runsDir: fixturesRuns, attempt: ID, label: 'L2' }),
    PathRefused,
  );
  // a pasta runs informada é junction
  const linkedRuns = join(mkdtempSync(join(tmpdir(), 'e2v2-runs-link-')), 'runs');
  junction(runsTree(), linkedRuns);
  assert.throws(
    () => resolveFixturePaths({ runsDir: linkedRuns, attempt: ID, label: 'L2' }),
    PathRefused,
  );
});

test(
  'resolvedor: relatório bruto como link simbólico de arquivo é recusado',
  { skip: fileSymlinkSkip },
  () => {
    const runs = runsTree();
    const outside = mkdtempSync(join(tmpdir(), 'e2v2-fora-'));
    writeFileSync(join(outside, 'report-1.json'), '{}');
    const fileLink = '3f3f3f3f-0000-4000-8000-00000000003f';
    mkdirSync(join(runs, fileLink, 'raw'), { recursive: true });
    symlinkSync(
      join(outside, 'report-1.json'),
      join(runs, fileLink, 'raw', 'report-1.json'),
      'file',
    );
    assert.throws(
      () => resolveFixturePaths({ runsDir: runs, attempt: fileLink, label: 'L2' }),
      PathRefused,
    );
  },
);

test('CLI do resolvedor recusa travessia sem imprimir caminhos de entrada', () => {
  const runs = runsTree();
  const run = runNode(['tools/resolve-fixture-paths.mjs', runs, '../../etc', 'L2']);
  assert.equal(run.status, 2, explain('resolvedor com travessia', run));
  assert.equal(run.stderr.includes('etc'), false);
});

// ---------- quarentena e promoção: colisões, corrida, contenção ----------

function quarantine(content = '{}') {
  const dir = mkdtempSync(join(tmpdir(), 'e2v2-q-'));
  const q = join(dir, 'fixtures', 'quarentena');
  mkdirSync(q, { recursive: true });
  const file = join(q, 'L2.json');
  writeFileSync(file, content);
  return { dir, q, file, dest: join(dir, 'fixtures', 'L2.json') };
}

test('reprovações no mesmo instante não se sobrescrevem', (t) => {
  t.mock.method(Date.prototype, 'toISOString', () => '2026-12-10T12:00:00.000Z');
  const { q, file, dir } = quarantine('A');
  reject(file);
  writeFileSync(file, 'B');
  reject(file);
  const rejected = join(dir, 'fixtures', 'reprovadas');
  const contents = readdirSync(rejected).map((f) => readFileSync(join(rejected, f), 'utf8'));
  assert.deepEqual(contents.sort(), ['A', 'B']);
  assert.equal(readdirSync(q).length, 0);
});

test('promoção recusa destino em outra pasta fixtures', () => {
  const a = quarantine();
  const b = quarantine();
  assert.throws(() =>
    promoteOrReject({
      fixturePath: a.file,
      destPath: b.dest,
      verify: () => ({ status: 'APROVADA' }),
    }),
  );
  assert.equal(existsSync(a.file), true);
});

test('fixture alterada durante a verificação é reprovada', () => {
  const t = quarantine('{"v":1}');
  const result = promoteOrReject({
    fixturePath: t.file,
    destPath: t.dest,
    verify: () => {
      writeFileSync(t.file, '{"v":"dado real inserido"}');
      return { status: 'APROVADA' };
    },
  });
  assert.equal(result.status, 'REPROVADA');
  assert.equal(existsSync(t.dest), false);
});

test('destino criado durante a verificação nunca é sobrescrito', () => {
  const t = quarantine('{"v":1}');
  assert.throws(() =>
    promoteOrReject({
      fixturePath: t.file,
      destPath: t.dest,
      verify: () => {
        writeFileSync(t.dest, 'ORIGINAL');
        return { status: 'APROVADA' };
      },
    }),
  );
  assert.equal(readFileSync(t.dest, 'utf8'), 'ORIGINAL');
});

test('varredura apaga parciais, reprova sobras e recusa links', () => {
  const t = quarantine('{}');
  writeFileSync(join(t.q, 'L3.json.parcial'), '{"inc');
  const result = sweepQuarantine(t.q);
  assert.equal(result.partialsRemoved, 1);
  assert.equal(result.rejected.length, 1);
  assert.equal(readdirSync(t.q).length, 0);
  const outside = mkdtempSync(join(tmpdir(), 'e2v2-fora-'));
  writeFileSync(join(outside, 'x.json'), '{}');
  junction(outside, join(t.q, 'L5.json'));
  assert.throws(() => sweepQuarantine(t.q), 'junction dentro da quarentena');
  assert.equal(existsSync(join(outside, 'x.json')), true, 'alvo da junction intocado');
  const linkedQuarantine = quarantine('{}');
  rmSync(linkedQuarantine.q, { recursive: true });
  junction(outside, linkedQuarantine.q);
  assert.throws(() => sweepQuarantine(linkedQuarantine.q), 'a quarentena é junction');
  assert.equal(existsSync(join(outside, 'x.json')), true);
});

test('varredura recusa link simbólico de arquivo na quarentena', { skip: fileSymlinkSkip }, () => {
  const t = quarantine('{}');
  rmSync(t.file);
  const outside = mkdtempSync(join(tmpdir(), 'e2v2-fora-'));
  writeFileSync(join(outside, 'x.json'), '{}');
  symlinkSync(join(outside, 'x.json'), join(t.q, 'L5.json'), 'file');
  assert.throws(() => sweepQuarantine(t.q));
  assert.equal(existsSync(join(outside, 'x.json')), true, 'alvo do link intocado');
});

test('promoção recusa quarentena alcançada por junction para fora de fixtures', () => {
  const t = quarantine('{}');
  const outside = mkdtempSync(join(tmpdir(), 'e2v2-fora-'));
  mkdirSync(join(outside, 'quarentena'));
  writeFileSync(join(outside, 'quarentena', 'L2.json'), '{}');
  rmSync(t.q, { recursive: true });
  junction(join(outside, 'quarentena'), t.q);
  assert.throws(() =>
    promoteOrReject({
      fixturePath: join(t.q, 'L2.json'),
      destPath: t.dest,
      verify: () => ({ status: 'APROVADA' }),
    }),
  );
  assert.equal(existsSync(t.dest), false);
  assert.equal(existsSync(join(outside, 'quarentena', 'L2.json')), true);
});

// ---------- anonimizador e verificação ----------

test('ponto cego do ALIAS: dado real com cara de substituto é acusado', () => {
  const raw = {
    chat: [
      { role: 'user', content: 'num-5511955550123' },
      { role: 'user', content: 'id-12345678901' },
      { role: 'user', content: 'txt-1' },
    ],
  };
  const fixture = anonymize(raw);
  assert.deepEqual(all(raw, fixture), [], 'a fixture correta passa');
  const tampered = structuredClone(fixture);
  tampered.chat.forEach((message, i) => (message.content = raw.chat[i].content));
  const leaks = leakPaths(raw, text(tampered));
  assert.equal(leaks.length, 3, text(leaks));
  assert.ok(unexpectedStrings(tampered).length >= 2);
});

test('valores curtos e números em metadata, company, name e argumentos são substituídos', () => {
  const raw = {
    metadata: { idade: 42, ddd: '11', sala: 7, vap_attempt: ID },
    agent_config: { name: 'Bo' },
    chat: [
      {
        role: 'assistant',
        tool_calls: [
          {
            function: {
              name: 'vap_record_lead_data',
              arguments: '{"company":"XP","employees":12}',
            },
          },
        ],
      },
    ],
    function_calls: [
      { name: 'vap_record_lead_data', params: { company: 'XP', employees: 12 } },
      { name: 'vap_request_booking', params: { day: 2, listRevision: 3, option: 2 } },
    ],
  };
  const fixture = anonymize(raw);
  const out = text(fixture);
  for (const kept of ['"XP"', '"Bo"', '"11"', ':42', ':7,', ':12'])
    assert.equal(out.includes(kept), false, kept);
  assert.equal(
    fixture.function_calls[0].name,
    'vap_record_lead_data',
    'nome de ferramenta mantido',
  );
  assert.deepEqual(fixture.function_calls[1].params, { day: 2, listRevision: 3, option: 2 });
  assert.deepEqual(all(raw, fixture), [], text(all(raw, fixture)));
  const tampered = structuredClone(fixture);
  tampered.metadata[Object.keys(tampered.metadata)[0]] = 42;
  assert.ok(leakPaths(raw, text(tampered)).some((p) => p.endsWith('<sensivel>')));
});

test('fracionários negativos mantêm o sinal', () => {
  const fixture = anonymize({ call_analysis: { saldo: -12.75, outro: 3.25 } });
  const [negative, positive] = Object.values(fixture.call_analysis);
  assert.ok(negative < 0 && !Number.isInteger(negative));
  assert.ok(positive > 0);
  assert.deepEqual(unexpectedNumbers(fixture), []);
});

test('padrões codificados para URL, Basic/Bearer e chave privada são acusados na fixture', () => {
  const fixture = {
    chat: [
      { role: 'user', content: 'https%3A%2F%2Fexemplo.com%2Fx' },
      { role: 'user', content: 'ana%40exemplo.com.br' },
      { role: 'user', content: 'Authorization: Basic dXNlcjpwYXNz' },
      { role: 'user', content: '-----BEGIN PRIVATE KEY-----' },
    ],
  };
  const kinds = patternFindings(fixture).map((f) => f.kind);
  for (const kind of ['URL', 'EMAIL', 'CREDENCIAL_HTTP', 'CHAVE_PRIVADA'])
    assert.ok(kinds.includes(kind), kind);
});

// ---------- redação dos registros do laboratório ----------

test('redação: private_key, privateKey, Basic, token em URL (inclusive codificado) e PEM', () => {
  const out = redact(
    {
      private_key: 'x'.repeat(10),
      privateKey: 'pk_live_abcdefghijklmnop',
      note: 'Authorization: Basic dXNlcjpwYXNzd29yZA==',
      url: 'https%3A%2F%2Fexemplo.com%2Fx%3Ft%3Dsegredo1234567890abcdefghijkl',
      plain: 'https://exemplo.com/x?a=1&token=abcdef123456',
      pem: '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----',
      known: 'ab%2Bcd%2Fsegredo e ab+cd/segredo',
    },
    ['ab+cd/segredo'],
  );
  const serialized = text(out);
  for (const leaked of [
    'pk_live',
    'dXNlcjpw',
    'segredo1234',
    'abcdef123456',
    'MIIE',
    'ab+cd',
    'ab%2Bcd',
  ])
    assert.equal(serialized.includes(leaked), false, leaked);
  assert.equal(out.private_key, '[REDACTED]');
});

// ---------- credenciais do laboratório e attemptId ----------

let pub;
let ctl;
let runsDir;
const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
const url = (server, path) => `http://127.0.0.1:${server.address().port}${path}`;
const post = (server, path, body, headers = {}) =>
  fetch(url(server, path), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
async function register(attemptId, ttlSeconds = 600) {
  const { plain, registration } = issueAttemptSecrets({ ttlSeconds });
  const response = await post(ctl, '/attempts', {
    attemptId,
    experimentId: 'L2',
    ...registration,
    toolScenario: EXPERIMENTS.L2.toolScenario,
    reportReplies: ['OK'],
    redact: Object.values(plain),
  });
  return { response, plain };
}

before(async () => {
  runsDir = mkdtempSync(join(tmpdir(), 'e2v2-agy15-lab-'));
  const lab = createLabState({
    runsDir,
    slowReplyMs: 10,
    publicBaseUrl: 'https://tunel.example.com/',
  });
  pub = await listen(createLabServer(lab));
  ctl = await listen(createControlServer(lab));
});
after(() => {
  pub?.close();
  ctl?.close();
});

test('controle recusa attemptId fora do formato (travessia)', async () => {
  const { response } = await register('../../fora-de-runs');
  assert.equal(response.status, 400);
  const bad = await fetch(url(ctl, '/attempts/------------------------------------'));
  assert.equal(bad.status, 404);
  assert.equal(existsSync(join(runsDir, '..', 'fora-de-runs')), false);
});

test('relatório com credencial revogada ou expirada é recusado', async () => {
  const revoked = '4a4a4a4a-0000-4000-8000-00000000004a';
  const { plain } = await register(revoked);
  await post(ctl, `/attempts/${revoked}/revoke`, {});
  const r1 = await post(pub, `/session/report?t=${plain.report}`, { chat: [] });
  assert.equal(r1.status, 401);
  const expired = '5a5a5a5a-0000-4000-8000-00000000005a';
  const e = await register(expired, -1);
  const r2 = await post(
    pub,
    '/session/report',
    { chat: [] },
    { [REPORT_CREDENTIAL_HEADER]: e.plain.report },
  );
  assert.equal(r2.status, 401);
  const r3 = await post(pub, `/twilio/status?t=${e.plain.status}`, 'CallSid=CA1');
  assert.equal(r3.status, 401);
});

test('credenciais conflitantes (tentativas diferentes, ou válida + inválida) são recusadas', async () => {
  const a = await register('6a6a6a6a-0000-4000-8000-00000000006a');
  const b = await register('6b6b6b6b-0000-4000-8000-00000000006b');
  const cross = await post(
    pub,
    `/session/report?t=${a.plain.report}`,
    { chat: [] },
    {
      [REPORT_CREDENTIAL_HEADER]: b.plain.report,
    },
  );
  assert.equal(cross.status, 401);
  const mixed = await post(
    pub,
    `/session/report?t=${a.plain.report}`,
    { chat: [] },
    {
      [REPORT_CREDENTIAL_HEADER]: 'x'.repeat(43),
    },
  );
  assert.equal(mixed.status, 401);
  const ok = await post(
    pub,
    `/session/report?t=${a.plain.report}`,
    { chat: [] },
    {
      [REPORT_CREDENTIAL_HEADER]: a.plain.report,
    },
  );
  assert.equal(ok.status, 200);
});

// ---------- ensaio a seco limpa os temporários ----------

test('ensaio a seco remove a própria pasta temporária', () => {
  const before = readdirSync(tmpdir()).filter((n) => n.startsWith('e2v2-ensaio-')).length;
  const run = runNode(['tools/rehearse.mjs']);
  assert.equal(run.status, 0, explain('ensaio a seco', run));
  const afterCount = readdirSync(tmpdir()).filter((n) => n.startsWith('e2v2-ensaio-')).length;
  assert.equal(afterCount, before);
});
