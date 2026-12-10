// A pasta runs/ guarda evidência privada do operador (relatórios brutos,
// fixtures, resultados — inclusive em UTF-16). O gate do repositório
// (`prettier --check .` e `eslint .`) não pode ler nem formatar nada nela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (name) => readFileSync(root + name, 'utf8');

test('gate: .prettierignore exclui experiments/e2v2-telephony/runs/', () => {
  const lines = read('.prettierignore')
    .split(/\r?\n/)
    .map((line) => line.trim());
  assert.ok(lines.includes('experiments/e2v2-telephony/runs/'));
  assert.ok(!lines.some((line) => line.startsWith('!') && line.includes('e2v2-telephony')));
});

test('gate: ESLint ignora experiments/e2v2-telephony/runs/', () => {
  assert.match(read('eslint.config.mjs'), /'experiments\/e2v2-telephony\/runs\/\*\*'/);
});
