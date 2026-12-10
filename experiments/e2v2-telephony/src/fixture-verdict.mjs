/**
 * E2-V2 / B2-0 — veredito de uma fixture (estrutura + argumentos + vazamento
 * + padrões + lista permitida de chaves, strings e números). Dependências da VAP injetadas (testável com e sem carregador TS).
 * Nunca devolve valores: só caminhos, tipos, contagens e o veredito.
 */
import {
  analysisSignature,
  argumentSignature,
  diffPaths,
  leakPaths,
  patternFindings,
  unexpectedNumbers,
  unexpectedStrings,
} from './fixture-checks.mjs';
import { analyzeWithVap } from './vap-analysis.mjs';

export function checkFixture({
  rawText,
  fixtureText,
  integrations,
  contracts,
  allowed,
  knownTools,
}) {
  const raw = JSON.parse(rawText);
  const fixture = JSON.parse(fixtureText);
  const analyze = (text) =>
    analyzeWithVap({ raw: text, summary: null, integrations, contracts, receivedAt: new Date(0) });
  const structural = diffPaths(
    analysisSignature(analyze(rawText), knownTools),
    analysisSignature(analyze(fixtureText), knownTools),
  );
  const argumentsDiff = diffPaths(
    argumentSignature(raw, knownTools),
    argumentSignature(fixture, knownTools),
  );
  const leaks = leakPaths(raw, fixtureText, allowed);
  const patterns = patternFindings(fixture);
  const unexpected = [...unexpectedStrings(fixture, allowed), ...unexpectedNumbers(fixture)];
  const fixtureSignature = analysisSignature(analyze(fixtureText), knownTools);
  const ok =
    structural.length === 0 &&
    argumentsDiff.length === 0 &&
    leaks.length === 0 &&
    patterns.length === 0 &&
    unexpected.length === 0;
  return {
    status: ok ? 'APROVADA' : 'REPROVADA',
    estrutura: structural.length === 0 ? 'IGUAL' : { divergencias: structural },
    argumentos: argumentsDiff.length === 0 ? 'IGUAL' : { divergencias: argumentsDiff },
    vazamentos: { quantidade: leaks.length, caminhosNoBruto: leaks.slice(0, 20) },
    padroesSensiveis: { quantidade: patterns.length, achados: patterns.slice(0, 20) },
    foraDaListaPermitida: { quantidade: unexpected.length, caminhos: unexpected.slice(0, 20) },
    resumoDaFixture: {
      integrity: fixtureSignature.integrity,
      ordering: fixtureSignature.ordering,
      issues: fixtureSignature.issues,
      endReason: fixtureSignature.endReason,
    },
    lembrete: 'Aprovação automática NÃO dispensa a revisão manual antes de compartilhar.',
  };
}
