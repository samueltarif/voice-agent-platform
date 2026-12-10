/**
 * E2-V2 — regressão da compatibilidade Windows dos subprocessos de teste
 * (PR #187, 10/12/2026): `URL.pathname` gerava "/D:/vap-e2v2/" como `cwd`,
 * e o `spawnSync` falhava com ENOENT e status null.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, REPO_ROOT, explain, runNode } from './subprocess.mjs';

test('fileURLToPath gera caminho Windows válido onde URL.pathname não gera', () => {
  const url = new URL('file:///D:/vap-e2v2/');
  assert.equal(url.pathname, '/D:/vap-e2v2/', 'forma que quebrava o spawnSync no Windows');
  assert.equal(fileURLToPath(url, { windows: true }), 'D:\\vap-e2v2\\');
});

test('diretórios resolvidos existem e o subprocesso inicia neles', () => {
  assert.ok(existsSync(join(HARNESS_DIR, 'package.json')), `HARNESS_DIR=${HARNESS_DIR}`);
  assert.ok(existsSync(join(REPO_ROOT, 'pnpm-workspace.yaml')), `REPO_ROOT=${REPO_ROOT}`);
  for (const cwd of [HARNESS_DIR, REPO_ROOT]) {
    const run = runNode(['-e', 'process.stdout.write(process.cwd())'], { cwd });
    assert.equal(run.status, 0, explain(`inicialização em ${cwd}`, run));
    assert.equal(run.error, undefined, explain('erro de inicialização', run));
  }
});

test('falha de inicialização aparece no diagnóstico', () => {
  const run = runNode(['-e', '0'], { cwd: join(HARNESS_DIR, 'nao-existe') });
  assert.equal(run.status, null);
  const message = explain('cwd inexistente', run);
  assert.match(message, /status=null/);
  assert.match(message, /erro_de_inicializacao=ENOENT/);
  assert.match(message, /cwd=.*nao-existe/);
});
