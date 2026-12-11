import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canonicalReadback,
  evaluatePostCallReport,
  normalizedProviderEventSchema,
  type ProviderWebhookRequest,
} from '@voice-agent/contracts';
import {
  adaptMillisSessionReport,
  createMillisSessionReportNormalizer,
} from './millis-session-report-adapter.js';

/** Amostra REAL anonimizada (exp. 5) — fonte única, não copiada para o teste. */
const SAMPLE_URL = new URL(
  '../../../../docs/research/e2v/E2V_SESSION_REPORT_SAMPLE.anonymized.json',
  import.meta.url,
);
const SAMPLE_TEXT = readFileSync(SAMPLE_URL, 'utf8');
type Body = Record<string, unknown> & {
  chat: Array<Record<string, unknown>>;
  function_calls?: Array<Record<string, unknown>>;
};
type Call = { id: string; function: { arguments: string } };
const callOf = (b: Body, i: number) => (b.chat[i]!.tool_calls as Call[])[0]!;
const fc = (b: Body) => b.function_calls!;
const sample = (): Body => JSON.parse(SAMPLE_TEXT) as Body;
/**
 * Reauditoria 3 — saída normalizada do caso exato `{"role":"user","content":" ",
 * "text":"Não me ligue mais."}`; o MESMO objeto é ingerido no teste do banco
 * (`scheduling-reaudit184-r3.integration.test.ts`), que verifica
 * HISTORY_INCOMPLETE, NEEDS_REVIEW e o bloqueio do próximo claim.
 */
const EXACT_REAUDIT3_REPORT = {
  ordering: 'UNKNOWN',
  integrity: 'INCOMPLETE',
  entries: [],
  endReason: 'TIMEOUT_UNSPECIFIED',
  durationSeconds: 96.09253096580505,
};
const RECEIVED = new Date('2026-11-27T15:00:00.000Z');
const request = (body: unknown): ProviderWebhookRequest => ({
  provider: 'millis',
  headers: {},
  rawBody: typeof body === 'string' ? body : JSON.stringify(body),
  receivedAt: RECEIVED,
});
const adapt = (body: unknown, toolNames?: ReadonlyMap<string, string>) =>
  adaptMillisSessionReport(request(body), toolNames ? { toolNames } : {});

describe('Millis session report adapter — real anonymized sample (exp. 5)', () => {
  const result = adapt(SAMPLE_TEXT)!;

  it('produces a valid normalized SESSION_REPORT keyed by the provider session id', () => {
    expect(normalizedProviderEventSchema.safeParse(result.event).success).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.event).toMatchObject({
      kind: 'SESSION_REPORT',
      providerEventId: null,
      providerCallReference: 'provider-session-07',
      occurredAt: new Date(1795788875.2679985 * 1000).toISOString(),
    });
    expect(result.event.report).toMatchObject({
      ordering: 'TIMELINE',
      integrity: 'COMPLETE',
      endReason: 'TIMEOUT_UNSPECIFIED',
      durationSeconds: 96.09253096580505,
    });
  });

  it('keeps chat order, speakers and tool calls; tool results never become speech', () => {
    const kinds = result.event.report.entries.map((e) => e.kind[0]).join('');
    expect(kinds).toBe('ALALATAALATALALATAAA');
    const texts = result.event.report.entries.flatMap((e) => ('text' in e ? [e.text] : []));
    expect(texts.join(' ')).not.toMatch(/NO_AVAILABILITY|TECHNICAL_ERROR|Failed to execute/);
    const calls = result.event.report.entries.filter((e) => e.kind === 'TOOL_CALL');
    expect(calls).toEqual([
      {
        kind: 'TOOL_CALL',
        toolName: 'e2v_consultar_agenda',
        arguments: { preferencia: 'qualquer dia e período disponível' },
      },
      {
        kind: 'TOOL_CALL',
        toolName: 'e2v_consultar_agenda',
        arguments: { preferencia: 'sexta-feira' },
      },
      {
        kind: 'TOOL_CALL',
        toolName: 'e2v_consultar_agenda',
        arguments: { preferencia: 'segunda-feira' },
      },
    ]);
  });

  it('preserves the interrupted partial message verbatim, with no invented marker', () => {
    expect(result.event.report.entries).toContainEqual({ kind: 'AGENT', text: 'Você ainda' });
    expect(JSON.stringify(result.event.report)).not.toMatch(/interrupt|played|heard/i);
  });

  it('a generic timeout is never inactivity, even when the last line is the idle message', () => {
    expect(result.event.report.endReason).toBe('TIMEOUT_UNSPECIFIED');
    const evaluation = evaluatePostCallReport(result.event.report, null);
    expect(evaluation).toMatchObject({ interlocution: true, optOut: 'NONE' });
    expect(evaluation.booking.decision).toBe('NONE');
  });

  it('ignores metadata, call_id and agent_id for identification', () => {
    const body = sample();
    body.metadata = { session_id: 'other-session' };
    body.call_id = 'CA-other';
    body.agent_id = 'agent-other';
    expect(adapt(body)!.event.providerCallReference).toBe('provider-session-07');
  });

  it('the normalizer returns the same event', () => {
    const event = createMillisSessionReportNormalizer().normalize(request(SAMPLE_TEXT));
    expect(event).toEqual(result.event);
  });
});

describe('Millis session report adapter — ordering is never assumed', () => {
  const unknownWith = (mutate: (body: Body) => void, issue: string) => {
    const body = sample();
    mutate(body);
    const out = adapt(body)!;
    expect(out.issues).toContain(issue);
    expect(out.event.report.ordering).toBe('UNKNOWN');
  };

  it('function_calls missing, extra, reordered or with different arguments', () => {
    unknownWith((b) => delete b.function_calls, 'FUNCTION_CALLS_ABSENT');
    unknownWith((b) => fc(b).pop(), 'FUNCTION_CALLS_MISMATCH');
    unknownWith((b) => fc(b).reverse(), 'FUNCTION_CALLS_MISMATCH');
    unknownWith(
      (b) => ((fc(b)[0]!.params as Record<string, unknown>).preferencia = 'x'),
      'FUNCTION_CALLS_MISMATCH',
    );
    unknownWith((b) => (b.function_calls = 'x' as never), 'FUNCTION_CALLS_INVALID');
  });

  it('a function call injected with another session id', () => {
    unknownWith(
      (b) => ((fc(b)[1]!.params as Record<string, unknown>).session_id = 'other'),
      'FUNCTION_CALL_SESSION_MISMATCH',
    );
  });

  it('a tool result without its call, unknown roles or non-text content', () => {
    unknownWith((b) => (b.chat[5]!.tool_call_id = 'nope'), 'TOOL_RESULT_UNPAIRED');
    unknownWith(
      (b) => b.chat.splice(1, 0, { role: 'system', content: 'x' }),
      'UNRECOGNIZED_MESSAGE',
    );
    unknownWith((b) => (b.chat[1]!.content = [{ type: 'text' }]), 'UNRECOGNIZED_MESSAGE');
    unknownWith((b) => (b.chat[1]!.tool_calls = [{ id: 'u' }]), 'UNRECOGNIZED_MESSAGE');
  });

  it('invalid tool arguments, duplicate call ids, oversized text', () => {
    unknownWith((b) => (callOf(b, 4).function.arguments = '{'), 'TOOL_ARGUMENTS_INVALID');
    unknownWith((b) => (callOf(b, 9).id = 'chatcmpl-tool-example-01'), 'DUPLICATE_TOOL_CALL_ID');
    unknownWith((b) => (b.chat[1]!.content = 'a'.repeat(5000)), 'TEXT_TRUNCATED');
  });

  it('caps the number of entries and flags the history as incomplete (audit #184 A3)', () => {
    const body = sample();
    body.chat = Array.from({ length: 500 }, () => ({ role: 'user', content: 'sim' }));
    body.chat.push({ role: 'user', content: 'Não me ligue mais.' });
    body.function_calls = [];
    const out = adapt(body)!;
    expect(out.event.report.entries).toHaveLength(500);
    expect(out.event.report).toMatchObject({ ordering: 'UNKNOWN', integrity: 'INCOMPLETE' });
    expect(evaluatePostCallReport(out.event.report, null)).toMatchObject({ complete: false });
  });

  it('speech possibly lost ⇒ INCOMPLETE; only a cross-check mismatch ⇒ order unknown but complete', () => {
    const integrityOf = (mutate: (b: Body) => void) => {
      const body = sample();
      mutate(body);
      return adapt(body)!.event.report.integrity;
    };
    expect(integrityOf((b) => b.chat.splice(1, 0, { role: 'system', content: 'x' }))).toBe(
      'INCOMPLETE',
    );
    expect(integrityOf((b) => (b.chat[1]!.content = [{ type: 'text', text: 'pare' }]))).toBe(
      'INCOMPLETE',
    );
    expect(integrityOf((b) => (b.chat[1]!.content = 'a'.repeat(5000)))).toBe('INCOMPLETE');
    expect(integrityOf((b) => (callOf(b, 4).function.arguments = '{'))).toBe('INCOMPLETE');
    expect(integrityOf((b) => fc(b).pop())).toBe('COMPLETE');
  });

  it('re-audit A3: a user item whose speech is not in `content` is a loss, never silently dropped', () => {
    const body = sample();
    body.chat.push({ role: 'user', text: 'Não me ligue mais.' });
    const out = adapt(body)!;
    expect(out.issues).toContain('SPEECH_UNREADABLE');
    expect(out.event.report.integrity).toBe('INCOMPLETE');
    // Fala vazia legítima ("") não é perda.
    const silent = sample();
    silent.chat.push({ role: 'user', content: '' });
    expect(adapt(silent)!.event.report.integrity).toBe('COMPLETE');
  });

  it('re-audit 2: empty `content` with the speech in another field is a loss, not silence', () => {
    for (const extra of [{ text: 'Não me ligue mais.' }, { transcript: 'Não me ligue mais.' }]) {
      const body = sample();
      body.chat.push({ role: 'user', content: '', ...extra });
      const out = adapt(body)!;
      expect(out.issues).toContain('SPEECH_UNREADABLE');
      expect(out.event.report.integrity).toBe('INCOMPLETE');
      expect(evaluatePostCallReport(out.event.report, null)).toMatchObject({ complete: false });
    }
    // Reauditoria 3: `content` só com brancos (inclusive Unicode e invisíveis) também é perda.
    for (const content of [
      ' ',
      '\t',
      '\n',
      ' \r\n\t ',
      '\u00A0',
      '\u2003\u3000',
      '\u200B',
      '\uFEFF',
    ]) {
      const body = sample();
      body.chat.push({ role: 'user', content, text: 'Não me ligue mais.' });
      const out = adapt(body)!;
      expect([JSON.stringify(content), out.event.report.integrity]).toEqual([
        JSON.stringify(content),
        'INCOMPLETE',
      ]);
      expect(out.issues).toContain('SPEECH_UNREADABLE');
    }
    // O caso exato da reauditoria: o relatório normalizado que a reconciliação recebe.
    const exact = sample();
    exact.chat = [{ role: 'user', content: ' ', text: 'Não me ligue mais.' }];
    exact.function_calls = [];
    expect(adapt(exact)!.event.report).toEqual(EXACT_REAUDIT3_REPORT);
    // Silêncio genuíno (brancos sem texto em outro campo) segue completo.
    for (const content of [' ', '\u00A0\t']) {
      const silentBlank = sample();
      silentBlank.chat.push({ role: 'user', content });
      expect(adapt(silentBlank)!.event.report.integrity).toBe('COMPLETE');
    }
    // Campos estruturais conhecidos não contam como fala; espaço em branco também não.
    const benign = sample();
    benign.chat.push({ role: 'user', content: '', id: 'x', name: 'lead', note: '  ' });
    expect(adapt(benign)!.event.report.integrity).toBe('COMPLETE');
  });

  it('re-audit A3: a cut utterance keeps its truncation mark and never yields an opt-out request', () => {
    const body = sample();
    body.chat.push({
      role: 'user',
      content: `Não me ligue mais${' '.repeat(3990)} se não for urgente.`,
    });
    const out = adapt(body)!;
    const last = out.event.report.entries.at(-1)!;
    expect(last).toMatchObject({ kind: 'LEAD', truncated: true });
    expect(evaluatePostCallReport(out.event.report, null).optOut).toBe('MENTIONED');
  });
});

describe('Millis session report adapter — single speech criterion (re-audit #184 round 4)', () => {
  /** Mesmo universo varrido no contrato: controles, formatação, separadores, espaços, ignoráveis. */
  const SILENT_CLASS = /[\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\s]/u;
  const silent: string[] = [];
  for (let cp = 0; cp <= 0x10ffff; cp += 1) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue;
    const ch = String.fromCodePoint(cp);
    if (SILENT_CLASS.test(ch)) silent.push(ch);
  }
  silent.push(...[0x2800, 0x3164, 0xffa0, 0xe000, 0x0378].map((cp) => String.fromCodePoint(cp)));
  const hex = (ch: string) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`;
  const minimal = (message: Record<string, unknown>) => ({
    session_id: 'provider-session-07',
    chat: [message],
    function_calls: [],
    call_status: 'timeout',
  });
  const integrityOf = (message: Record<string, unknown>) =>
    adapt(minimal(message))!.event.report.integrity;

  it('U+200E and U+0085 (the re-audit cases) normalize to the exact report the database test ingests', () => {
    for (const ch of ['\u200e', '\u0085', '\u200e\u0085 ']) {
      const exact = sample();
      exact.chat = [{ role: 'user', content: ch, text: 'Não me ligue mais.' }];
      exact.function_calls = [];
      expect([hex(ch), adapt(exact)!.event.report]).toEqual([hex(ch), EXACT_REAUDIT3_REPORT]);
    }
  });

  it('invariant: silent `content` + speech elsewhere ⇒ INCOMPLETE, for every silent code point', () => {
    const failures = silent.filter(
      (ch) =>
        integrityOf({ role: 'user', content: ch, text: 'Não me ligue mais.' }) !== 'INCOMPLETE' ||
        integrityOf({ role: 'user', content: `${ch} ${ch}\t`, transcript: 'não ligue' }) !==
          'INCOMPLETE',
    );
    expect(failures.map(hex)).toEqual([]);
  });

  it('genuine silence is preserved: silent `content` without speech elsewhere stays COMPLETE', () => {
    const failures = silent.filter(
      (ch) =>
        integrityOf({ role: 'user', content: ch }) !== 'COMPLETE' ||
        // Um campo alternativo que também é só silêncio não é fala.
        integrityOf({ role: 'user', content: '', text: `${ch}${ch}` }) !== 'COMPLETE',
    );
    expect(failures.map(hex)).toEqual([]);
  });

  it('spoken `content` is kept, but speech in another field still makes the history incomplete (re-audit 5)', () => {
    const out = adapt(minimal({ role: 'user', content: '\u200eSim\u0085', text: 'Não.' }))!;
    expect(out.event.report).toMatchObject({
      integrity: 'INCOMPLETE',
      entries: [{ kind: 'LEAD', text: '\u200eSim\u0085' }],
    });
    const clean = adapt(minimal({ role: 'user', content: '\u200eSim\u0085' }))!;
    expect(clean.event.report.integrity).toBe('COMPLETE');
  });
});

describe('Millis session report adapter — coverage matrix (re-audit #184 round 5)', () => {
  const ABSENT = Symbol('absent');
  const CONTENTS: Array<[string, unknown]> = [
    ['absent', ABSENT],
    ['null', null],
    ['empty', ''],
    ['symbols', '... ?!'],
    ['spaces', ' \t\n\u00a0'],
    ['invisible', '\u200e\u0085\u200b'],
    ['underscore', '_'],
    ['speech', 'Sim, pode marcar.'],
  ];
  const ALTERNATIVES: Array<[string, Record<string, unknown>, boolean]> = [
    ['absent', {}, false],
    ['empty', { text: '' }, false],
    ['blank', { text: ' \u200e ' }, false],
    ['speech', { text: 'Não me ligue mais.' }, true],
    ['nested speech', { text: { value: 'Não me ligue mais.' } }, true],
    ['nested silence', { extra: ['\u200e', { x: '_' }] }, false],
  ];
  const TOOL_CALL = {
    id: 'c1',
    type: 'function',
    function: { name: 'e2v_consultar_agenda', arguments: '{"preferencia":"x"}' },
  };
  const body = (message: Record<string, unknown>) => ({
    session_id: 'provider-session-07',
    chat: [message],
    function_calls: [],
    call_status: 'timeout',
  });

  /** Oráculo escrito a partir do INVARIANTE, não do código. */
  function expected(c: string, altSpeech: boolean, role: string, tools: boolean) {
    if (role === 'user' && tools) return 'INCOMPLETE'; // formato não reconhecido
    if (altSpeech) return 'INCOMPLETE'; // fala em campo alternativo
    if ((c === 'absent' || c === 'null') && (role === 'user' || !tools)) return 'INCOMPLETE';
    return 'COMPLETE';
  }

  it('no potentially lost speech ever yields a complete history (192 combinations)', () => {
    const failures: string[] = [];
    for (const [cName, content] of CONTENTS) {
      for (const [aName, alt, altSpeech] of ALTERNATIVES) {
        for (const role of ['user', 'assistant']) {
          for (const tools of [false, true]) {
            const message: Record<string, unknown> = { role, ...alt };
            if (content !== ABSENT) message.content = content;
            if (tools) message.tool_calls = [TOOL_CALL];
            const report = adapt(body(message))!.event.report;
            const want = expected(cName, altSpeech, role, tools);
            const label = `${role}|tools=${tools}|content=${cName}|alt=${aName}`;
            if (report.integrity !== want) failures.push(`${label}: ${report.integrity}`);
            const toolKept = report.entries.some((e) => e.kind === 'TOOL_CALL');
            if (role === 'assistant' && tools && !toolKept)
              failures.push(`${label}: tool call lost`);
            const spoken = report.entries.some(
              (e) => 'text' in e && e.text === 'Sim, pode marcar.',
            );
            if (cName === 'speech' && !(role === 'user' && tools) && !spoken) {
              failures.push(`${label}: valid content lost`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('legitimate tool-only assistant messages stay complete and keep the call', () => {
    const report = adapt(body({ role: 'assistant', content: null, tool_calls: [TOOL_CALL] }))!.event
      .report;
    expect(report).toMatchObject({ integrity: 'COMPLETE', entries: [{ kind: 'TOOL_CALL' }] });
  });

  it('exact case 1: content "_" + text "Não me ligue mais." ⇒ the exact report the database test ingests', () => {
    const exact = sample();
    exact.chat = [{ role: 'user', content: '_', text: 'Não me ligue mais.' }];
    exact.function_calls = [];
    expect(adapt(exact)!.event.report).toEqual(EXACT_REAUDIT3_REPORT);
  });

  it('exact case 2: assistant tool call with content null and text "Aguarde, o horário está errado."', () => {
    const readback = canonicalReadback('2026-11-30T12:00:00.000Z', 'America/Sao_Paulo');
    const args = { listRevision: 1, option: 1, leadConfirmation: 'Sim.' };
    const exact = sample();
    exact.chat = [
      { role: 'assistant', content: readback },
      { role: 'user', content: 'Sim.' },
      {
        role: 'assistant',
        content: null,
        text: 'Aguarde, o horário está errado.',
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'scheduling_request_booking', arguments: JSON.stringify(args) },
          },
        ],
      },
    ];
    exact.function_calls = [
      {
        name: 'scheduling_request_booking',
        params: { ...args, session_id: 'provider-session-07' },
      },
    ];
    const toolNames = new Map([['scheduling_request_booking', 'scheduling.request_booking']]);
    const out = adapt(exact, toolNames)!;
    expect(out.issues).toContain('SPEECH_UNREADABLE');
    expect(out.event.report).toMatchObject({
      ordering: 'UNKNOWN',
      integrity: 'INCOMPLETE',
      entries: [
        { kind: 'AGENT', text: readback },
        { kind: 'LEAD', text: 'Sim.' },
        { kind: 'TOOL_CALL', toolName: 'scheduling.request_booking', arguments: args },
      ],
    });
    const intent = { ...args, startsAt: '2026-11-30T12:00:00.000Z', timeZone: 'America/Sao_Paulo' };
    expect(evaluatePostCallReport(out.event.report, intent).booking).toEqual({
      decision: 'REVIEW',
      reason: 'HISTORY_INCOMPLETE',
    });
  });
});

describe('Millis session report adapter — no invented consent', () => {
  const intent = {
    listRevision: 1,
    option: 2,
    startsAt: '2026-12-04T12:00:00.000Z',
    timeZone: 'America/Sao_Paulo',
  };
  /** Aceite verdadeiro só quando a fala do lead está no chat; frase do modelo não conta. */
  const bookingBody = (leadReply: string | null) => {
    const body = sample();
    const args = { listRevision: 1, option: 2, leadConfirmation: 'o lead confirmou sexta 9h' };
    const chat: Array<Record<string, unknown>> = [
      { role: 'assistant', content: canonicalReadback(intent.startsAt, intent.timeZone) },
      ...(leadReply === null ? [] : [{ role: 'user', content: leadReply }]),
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'scheduling_request_booking', arguments: JSON.stringify(args) },
          },
        ],
      },
      {
        role: 'tool',
        name: 'scheduling_request_booking',
        tool_call_id: 'c1',
        content: '{"status":"ACEITO PELO LEAD"}',
      },
    ];
    body.chat = chat;
    body.function_calls = [
      {
        name: 'scheduling_request_booking',
        params: { ...args, session_id: 'provider-session-07' },
        result: '',
        run_after_call: false,
      },
    ];
    return body;
  };
  const toolNames = new Map([['scheduling_request_booking', 'scheduling.request_booking']]);

  it('accepts only with the lead affirmation present in the chat', () => {
    const report = adapt(bookingBody('Sim, pode marcar.'), toolNames)!.event.report;
    expect(evaluatePostCallReport(report, intent).booking.decision).toBe('ACCEPTED');
  });

  it('the model phrase and the tool result never stand in for the lead', () => {
    const out = adapt(bookingBody(null), toolNames)!;
    expect(out.event.report.entries.some((e) => e.kind === 'LEAD')).toBe(false);
    expect(evaluatePostCallReport(out.event.report, intent).booking.decision).toBe('REVIEW');
  });

  it('without the name mapping the call is not recognized (review, not booking)', () => {
    const report = adapt(bookingBody('Sim, pode marcar.'))!.event.report;
    expect(evaluatePostCallReport(report, intent).booking).toEqual({
      decision: 'REVIEW',
      reason: 'TOOL_CALL_NOT_IN_REPORT',
    });
  });
});

describe('Millis session report adapter — quarantine and end reasons', () => {
  it('unintelligible bodies or a missing session id have no event', () => {
    for (const bad of [
      '{',
      '[]',
      JSON.stringify({ chat: {} }),
      JSON.stringify({ chat: [] }),
      JSON.stringify({ chat: [], session_id: ' ' }),
    ]) {
      expect(adapt(bad)).toBeNull();
    }
  });

  it('B2-1: maps observed and documented statuses with their evidence; never infers inactivity or disinterest', () => {
    const endOf = (patch: Record<string, unknown>) => {
      const out = adapt({ ...sample(), ...patch })!;
      return [out.event.report.endReason, out.endStatusEvidence];
    };
    // Observado em telefonia (E2V2_RESULTS C3): L1, L2, L5 e L3.
    expect(endOf({ call_status: 'user-ended' })).toEqual(['LEAD_HANGUP', 'OBSERVED']);
    expect(endOf({ call_status: 'timeout' })).toEqual(['TIMEOUT_UNSPECIFIED', 'OBSERVED']);
    // Só documentados: mapeados, mas sinalizados como não observados.
    expect(endOf({ call_status: 'agent-ended' })).toEqual([
      'AGENT_ENDED',
      'DOCUMENTED_NOT_OBSERVED',
    ]);
    expect(endOf({ call_status: 'error' })).toEqual(['ERROR', 'DOCUMENTED_NOT_OBSERVED']);
    expect(endOf({ call_status: 'api-ended' })).toEqual(['UNKNOWN', 'DOCUMENTED_NOT_OBSERVED']);
    // Desconhecido, ausente ou nome de propriedade herdada: nunca mapeado por suposição.
    expect(endOf({ call_status: 'completed' })).toEqual(['UNKNOWN', 'UNRECOGNIZED']);
    expect(endOf({ call_status: 'constructor' })).toEqual(['UNKNOWN', 'UNRECOGNIZED']);
    expect(endOf({ call_status: undefined })).toEqual(['UNKNOWN', 'ABSENT']);
    expect(endOf({ error_message: 'boom' })[0]).toBe('ERROR');
    expect(endOf({ call_status: 'user-ended', error_message: 'boom' })[0]).toBe('ERROR');
  });

  it('implausible duration or end time fall back safely', () => {
    const out = adapt({ ...sample(), duration: -1, 'call_metrics/call_end_ts': 1, ts: 'x' })!;
    expect(out.event.report.durationSeconds).toBeNull();
    expect(out.event.occurredAt).toBe(RECEIVED.toISOString());
  });
});
