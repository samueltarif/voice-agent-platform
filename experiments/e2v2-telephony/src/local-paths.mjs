/**
 * E2-V2 — validação e CONTENÇÃO dos caminhos locais do harness (AGY-09/AGY-15).
 * Nomes vindos de argumentos (tentativa, rótulo, relatório) são validados por
 * lista fechada ANTES de virar caminho; a contenção é conferida pelo caminho
 * REAL (`realpathSync`), recusando links simbólicos e junctions, e comparando
 * sem distinção de caixa onde o sistema de arquivos não distingue (Windows).
 * Marcadores (`raw`, `fixtures`, `quarentena`) são comparados SEMPRE sem caixa:
 * a regra conservadora vale em qualquer sistema.
 */
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import path, { join, resolve, sep } from 'node:path';

/** `attemptId` gerado por `randomUUID()` (minúsculas). */
export const ATTEMPT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const FIXTURE_LABELS = new Set(['L1', 'L2', 'L3', 'L5']);
export const REPORT_NAME = /^report-\d{1,3}\.json$/;

export class PathRefused extends Error {
  name = 'PathRefused';
}

export const isAttemptId = (value) => typeof value === 'string' && ATTEMPT_ID.test(value);

export function assertAttemptId(value) {
  if (!isAttemptId(value))
    throw new PathRefused('attemptId inválido (esperado UUID em minúsculas)');
  return value;
}

const caseInsensitiveFs = (platform) => platform === 'win32' || platform === 'darwin';
const fold = (path, platform) => (caseInsensitiveFs(platform) ? path.toLowerCase() : path);

/** Segmentos do caminho absoluto, em minúsculas (para marcadores). */
export const lowerSegments = (path) => resolve(path).toLowerCase().split(sep);

const flavor = (platform) => (platform === 'win32' ? path.win32 : path.posix);

/** `child` está dentro de `parent` (ou é ele)? Regras de caminho e de caixa da plataforma. */
export function isInside(child, parent, platform = process.platform) {
  const p = flavor(platform);
  const c = fold(p.resolve(child), platform);
  const base = fold(p.resolve(parent), platform);
  return c === base || c.startsWith(base.endsWith(p.sep) ? base : base + p.sep);
}

/** Caminho real de algo que existe; recusa link simbólico/junction no próprio item. */
export function realExisting(path, what) {
  if (!existsSync(path)) throw new PathRefused(`${what} não encontrado`);
  if (lstatSync(path).isSymbolicLink()) throw new PathRefused(`${what} é link simbólico/junction`);
  return realpathSync(path);
}

/** Recusa link simbólico/junction em qualquer segmento existente entre `root` e `path`. */
export function assertNoLinksBetween(root, path) {
  const target = resolve(path);
  let current = resolve(root);
  if (lstatSync(current).isSymbolicLink()) throw new PathRefused('pasta raiz é link simbólico');
  const rest = target.slice(current.length).split(sep).filter(Boolean);
  for (const part of rest) {
    current = join(current, part);
    if (!existsSync(current)) break;
    if (lstatSync(current).isSymbolicLink())
      throw new PathRefused('link simbólico/junction no caminho');
  }
}

/**
 * Caminhos do procedimento de fixtures, validados e contidos em `runsDir`:
 * bruto `runs/<attempt>/raw/<report>`, quarentena `runs/fixtures/quarentena/<label>.json`
 * e destino `runs/fixtures/<label>.json`.
 */
export function resolveFixturePaths({ runsDir, attempt, label, report = 'report-1.json' }) {
  assertAttemptId(attempt);
  if (!FIXTURE_LABELS.has(label)) throw new PathRefused('rótulo inválido (L1, L2, L3 ou L5)');
  if (!REPORT_NAME.test(report))
    throw new PathRefused('nome de relatório inválido (report-N.json)');
  const runs = realExisting(resolve(runsDir), 'pasta runs');
  const raw = join(runs, attempt, 'raw', report);
  assertNoLinksBetween(runs, raw);
  const realRaw = realExisting(raw, 'relatório bruto');
  if (!isInside(realRaw, join(runs, attempt, 'raw')))
    throw new PathRefused('bruto fora da tentativa');
  const fixtures = join(runs, 'fixtures');
  const quarantineDir = join(fixtures, 'quarentena');
  assertNoLinksBetween(runs, quarantineDir);
  return {
    raw: realRaw,
    quarantineDir,
    quarantine: join(quarantineDir, `${label}.json`),
    final: join(fixtures, `${label}.json`),
    rejectedDir: join(fixtures, 'reprovadas'),
  };
}

/** Mesmo arquivo (comparação com a caixa do sistema)? */
export const samePath = (a, b, platform = process.platform) =>
  fold(flavor(platform).resolve(a), platform) === fold(flavor(platform).resolve(b), platform);
