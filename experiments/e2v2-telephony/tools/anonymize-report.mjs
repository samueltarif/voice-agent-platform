/**
 * E2-V2 / B2-0 — gera UMA fixture anonimizada a partir de UM relatório bruto,
 * SÓ no computador do operador (procedimento: `FIXTURES.md`). Sem rede.
 *   node tools/anonymize-report.mjs <runs/<tentativa>/raw/report-1.json> <runs/fixtures/L2.json>
 * Recusa: saída fora de uma pasta `fixtures`, saída dentro de `raw/`, saída
 * igual à entrada ou já existente. Imprime só contagens (nenhum valor).
 * A fixture só pode ser compartilhada depois de `tools/fixture-check.mjs`
 * aprovar E da revisão manual.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { createAnonymizer } from '../src/anonymizer.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error('uso: node tools/anonymize-report.mjs <relatorio-bruto.json> <fixtures/NOME.json>');
  process.exit(2);
}
const inPath = resolve(input);
const outPath = resolve(output);
const parts = outPath.split(sep);
if (inPath === outPath || parts.includes('raw') || !parts.includes('fixtures')) {
  console.error(
    'recusado: a saída deve ficar numa pasta "fixtures", fora de "raw", e ser diferente da entrada',
  );
  process.exit(2);
}
if (existsSync(outPath)) {
  console.error(
    'recusado: a fixture de saída já existe (apague-a conscientemente antes de gerar de novo)',
  );
  process.exit(2);
}
const anonymizer = createAnonymizer();
const fixture = anonymizer.anonymize(JSON.parse(readFileSync(inPath, 'utf8')));
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`);
console.log(JSON.stringify({ status: 'GERADA', substitutos: anonymizer.stats() }));
console.log(
  'Próximo passo obrigatório: tools/fixture-check.mjs (estrutura e vazamento) e revisão manual.',
);
