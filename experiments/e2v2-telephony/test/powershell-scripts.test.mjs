/**
 * E2-V2 — regressão AGY-09 (PowerShell 5.1 × 7). Sem PowerShell no ambiente
 * Linux: a sintaxe é conferida no Windows pelo parser (FIXTURES.md §5); aqui
 * ficam as garantias que quebram o 5.1 ou o procedimento.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ATTEMPT_ID } from '../src/local-paths.mjs';
import { HARNESS_DIR } from './subprocess.mjs';

const PS_DIR = join(HARNESS_DIR, 'ps');
const scripts = readdirSync(PS_DIR).filter((name) => name.endsWith('.ps1'));
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
// Aspas que o PowerShell aceita como delimitadores de string além de ' e ".
const PS_QUOTES = /[‘’‚‛“”„]/;

test('há quatro scripts PowerShell', () => {
  assert.deepEqual(scripts.sort(), [
    'E2V2-Clear.ps1',
    'E2V2-Env.ps1',
    'E2V2-Fixtures.ps1',
    'E2V2-Preflight.ps1',
  ]);
});

for (const name of scripts) {
  test(`${name}: UTF-8 com BOM (Windows PowerShell 5.1)`, () => {
    const bytes = readFileSync(join(PS_DIR, name));
    assert.ok(bytes.subarray(0, 3).equals(BOM), 'sem BOM o 5.1 lê o arquivo como Windows-1252');
    const body = bytes.subarray(3);
    assert.doesNotThrow(() => new TextDecoder('utf-8', { fatal: true }).decode(body));
  });
}

test('causa raiz reproduzida: sem BOM, "Ó" vira aspa tipográfica no Windows-1252', () => {
  const decoded = new TextDecoder('windows-1252').decode(Buffer.from('OBRIGATÓRIA', 'utf8'));
  assert.match(decoded, PS_QUOTES);
});

test('E2V2-Clear remove NODE_USE_SYSTEM_CA e todas as variáveis lidas pelo harness', () => {
  const clear = readFileSync(join(PS_DIR, 'E2V2-Clear.ps1'), 'utf8');
  const sources = ['src/config.mjs', 'tools/rehearse.mjs', 'webhook/main.mjs', 'tools/run.mjs']
    .map((file) => readFileSync(join(HARNESS_DIR, file), 'utf8'))
    .join('\n');
  const used = new Set([...sources.matchAll(/env\.([A-Z][A-Z0-9_]+)/g)].map((match) => match[1]));
  used.add('NODE_USE_SYSTEM_CA');
  for (const variable of used) assert.ok(clear.includes(`'${variable}'`), variable);
});

test('E2V2-Fixtures valida os argumentos antes de compor caminhos', () => {
  const fixtures = readFileSync(join(PS_DIR, 'E2V2-Fixtures.ps1'), 'utf8');
  const pattern = /ValidatePattern\('([^']+)'\)\]\s*\[string\]\$Attempt/.exec(fixtures);
  assert.ok(pattern, 'Attempt com ValidatePattern');
  assert.equal(pattern[1], ATTEMPT_ID.source, 'mesmo formato que o Node');
  assert.match(fixtures, /ValidateSet\('L1', 'L2', 'L3', 'L5'\)/);
  assert.match(fixtures, /ValidatePattern\('\^report-\\d\{1,3\}\\\.json\$'\)/);
  assert.match(fixtures, /resolve-fixture-paths\.mjs/);
  assert.doesNotMatch(fixtures, /Join-Path 'runs'/, 'caminhos vêm do resolvedor com contenção');
  assert.match(fixtures, /-LiteralPath/);
});
