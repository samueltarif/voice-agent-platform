/**
 * E2-V2 — subprocessos dos testes, multiplataforma (Windows e Linux).
 * Diretórios resolvidos com `fileURLToPath` (nunca `URL.pathname`, que no
 * Windows vira "/D:/..." e faz o `spawnSync` falhar com ENOENT e status null).
 * Só dados sintéticos passam por aqui.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Pasta do harness (`experiments/e2v2-telephony`). */
export const HARNESS_DIR = fileURLToPath(new URL('../', import.meta.url));
/** Raiz do repositório. */
export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Executa o Node atual (`process.execPath`) com `cwd` explícito. */
export function runNode(args, { cwd = HARNESS_DIR } = {}) {
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', cwd });
  return Object.assign(run, { cwd, args });
}

const tail = (text) => (text ? String(text).slice(-1500) : '(vazio)');

/** Diagnóstico de um subprocesso, para a mensagem das assertions. */
export function explain(label, run) {
  const error = run.error ? `${run.error.code ?? run.error.name}: ${run.error.message}` : 'nenhum';
  return [
    `${label}: status=${run.status} signal=${run.signal} erro_de_inicializacao=${error}`,
    `node=${process.execPath} (${process.version}, ${process.platform})`,
    `cwd=${run.cwd}`,
    `args=${JSON.stringify(run.args)}`,
    `stdout: ${tail(run.stdout)}`,
    `stderr: ${tail(run.stderr)}`,
  ].join('\n');
}
