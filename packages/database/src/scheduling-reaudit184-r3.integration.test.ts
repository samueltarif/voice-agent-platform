import type { PostCallReport } from '@voice-agent/contracts';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DrizzlePostCallReconciliationService } from './repositories/post-call-reconciliation-service.js';
import { recordReport } from './repositories/post-call-record.js';
import { DrizzleSchedulingAgentService } from './repositories/scheduling-agent-service.js';
import { createDisposableTestDatabase } from './test-support/disposable-test-database.js';
import {
  createDurableOutboundFixture,
  type DurableOutboundFixture,
} from './test-support/durable-outbound-fixtures.js';
import { closeAttempt, stateOf } from './test-support/post-call-audit-support.js';
import { bookingTimeline, SILENT_TIMELINE } from './test-support/post-call-timelines.js';
import {
  createAgentScenario,
  offerAndRequest,
  postCallAttemptOf,
  postCallReport,
  reconciliationOf,
} from './test-support/scheduling-agent-harness.js';
import { createControlledClock, SCHEDULING_TEST_NOW } from './test-support/scheduling-fixtures.js';

const tdb = await createDisposableTestDatabase('e2-reaudit184-r3');

/**
 * Terceira reauditoria Codex da PR #184 (HEAD `6e07fbe`).
 * - Bloqueante: `{"role":"user","content":" ","text":"Não me ligue mais."}`. O
 *   adaptador (`millis-session-report-adapter.test.ts`) normaliza exatamente
 *   para `EXACT_REAUDIT3_REPORT` (mesmo objeto, conferido lá com `toEqual`);
 *   aqui esse relatório percorre a reconciliação até o próximo claim. Nenhum
 *   pacote depende ao mesmo tempo do adaptador e do banco.
 * - Ressalva do CRM: o lead resolvido é persistido com a pendência de opt-out,
 *   e a retomada sem reentrega o usa.
 */
const EXACT_REAUDIT3_REPORT: PostCallReport = {
  ordering: 'UNKNOWN',
  integrity: 'INCOMPLETE',
  entries: [],
  endReason: 'TIMEOUT_UNSPECIFIED',
  durationSeconds: 96.09253096580505,
};

describe('re-audit #184 round 3', () => {
  let fx: DurableOutboundFixture;
  const clock = createControlledClock();
  const service = new DrizzleSchedulingAgentService(tdb.db, { clock: clock.now });
  const reports = new DrizzlePostCallReconciliationService(tdb.db, { clock: clock.now });

  beforeAll(async () => {
    fx = await createDurableOutboundFixture(tdb.db);
  });
  afterAll(async () => {
    await tdb.drop();
  });

  async function setup() {
    clock.set(SCHEDULING_TEST_NOW);
    const s = await createAgentScenario(tdb.db, { fx });
    const ids = { organizationId: s.scope.organizationId, attemptId: s.attemptId };
    await service.openReconciliation(s.scope);
    await closeAttempt(tdb.db, ids);
    return { ...s, attempt: await postCallAttemptOf(tdb.db, s), state: () => stateOf(tdb.db, s) };
  }

  it('blank `content` with the speech in `text`: HISTORY_INCOMPLETE, NEEDS_REVIEW, next claim blocked', async () => {
    const s = await setup();
    expect(await reports.ingest(s.attempt, EXACT_REAUDIT3_REPORT)).toEqual({
      status: 'NEEDS_REVIEW',
      reasons: ['HISTORY_INCOMPLETE'],
    });
    expect(await s.state()).toEqual({
      meetings: 0,
      intents: [],
      reconciliation: { status: 'NEEDS_REVIEW', reasons: ['HISTORY_INCOMPLETE'] },
      suppressions: 0,
      commercial: ['CREATED:NEW'],
      nextClaim: 'POST_CALL_RECONCILIATION_PENDING',
    });
  });

  it('re-audit 5, case 1 ("_" + text): with an open booking intent — zero meetings, next claim blocked', async () => {
    clock.set(SCHEDULING_TEST_NOW);
    const s0 = await createAgentScenario(tdb.db, { fx });
    await offerAndRequest(service, s0.scope);
    await closeAttempt(tdb.db, {
      organizationId: s0.scope.organizationId,
      attemptId: s0.attemptId,
    });
    const attempt = await postCallAttemptOf(tdb.db, s0);
    // Mesmo relatório normalizado que o adaptador produz para o caso exato (teste do adaptador).
    expect((await reports.ingest(attempt, EXACT_REAUDIT3_REPORT)).status).toBe('NEEDS_REVIEW');
    expect(await stateOf(tdb.db, s0)).toMatchObject({
      meetings: 0,
      intents: ['NEEDS_REVIEW:HISTORY_INCOMPLETE'],
      reconciliation: {
        status: 'NEEDS_REVIEW',
        reasons: ['HISTORY_INCOMPLETE', 'BOOKING_HISTORY_INCOMPLETE'],
      },
      suppressions: 0,
      nextClaim: 'POST_CALL_RECONCILIATION_PENDING',
    });
  });

  it('re-audit 5, case 2 (tool call + text on the assistant): canonical "sim" still books nothing', async () => {
    clock.set(SCHEDULING_TEST_NOW);
    const s0 = await createAgentScenario(tdb.db, { fx });
    const { listRevision } = await offerAndRequest(service, s0.scope);
    await closeAttempt(tdb.db, {
      organizationId: s0.scope.organizationId,
      attemptId: s0.attemptId,
    });
    const attempt = await postCallAttemptOf(tdb.db, s0);
    // Forma normalizada do caso exato: [AGENT canônica, LEAD "Sim.", TOOL_CALL], INCOMPLETE.
    const report = postCallReport(bookingTimeline({ listRevision }), {
      ordering: 'UNKNOWN',
      integrity: 'INCOMPLETE',
    });
    expect(await reports.ingest(attempt, report)).toEqual({
      status: 'NEEDS_REVIEW',
      reasons: ['HISTORY_INCOMPLETE', 'BOOKING_HISTORY_INCOMPLETE'],
    });
    expect(await stateOf(tdb.db, s0)).toEqual({
      meetings: 0,
      intents: ['NEEDS_REVIEW:HISTORY_INCOMPLETE'],
      reconciliation: {
        status: 'NEEDS_REVIEW',
        reasons: ['HISTORY_INCOMPLETE', 'BOOKING_HISTORY_INCOMPLETE'],
      },
      suppressions: 0,
      commercial: ['CREATED:NEW'],
      nextClaim: 'POST_CALL_RECONCILIATION_PENDING',
    });
  });

  it('CRM: the lead resolved with the report travels with the pending opt-out and is used on resume', async () => {
    const s = await setup();
    // Linha aberta sem lead (ex.: o lead só passou a ser resolvível depois).
    await tdb.db.execute(sql`UPDATE post_call_reconciliations SET lead_id = NULL
      WHERE organization_id = ${s.scope.organizationId} AND session_id = ${s.sessionId}`);
    const report = postCallReport([
      ...SILENT_TIMELINE,
      { kind: 'LEAD', text: 'Não me ligue mais.' },
    ]);
    // Queda logo após o 1º commit (digest + pendência), sem reentrega.
    expect(
      (await recordReport(tdb.db, { attempt: s.attempt, report, now: clock.now() })).kind,
    ).toBe('PROCESS');
    expect(await reconciliationOf(tdb.db, s.scope)).toMatchObject({ leadId: s.leadId });
    await reports.expireOverdue({ olderThanMinutes: 30 });
    expect(await reconciliationOf(tdb.db, s.scope)).toMatchObject({ optOutPendingAt: null });
    expect(await s.state()).toMatchObject({
      suppressions: 1,
      commercial: ['CREATED:NEW', 'OPT_OUT:DO_NOT_CALL'],
      nextClaim: 'JOB_REFUSED_SUPPRESSED',
    });
  });
});
