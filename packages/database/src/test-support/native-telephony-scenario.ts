import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DialingWindowPolicy } from '@voice-agent/contracts';
import type { DatabaseInstance } from '../client/connection.js';
import { DrizzleOutboundRepository } from '../repositories/outbound-repository.js';
import { agents, agentVersions } from '../schema/agents.js';
import { outboundCampaigns } from '../schema/outbound.js';
import { createSyntheticLead, createWeekdayCalendar } from './scheduling-fixtures.js';

/**
 * B2-2/B2-3 — cenário da telefonia nativa: agente PUBLICADO com snapshot V1
 * válido e as ferramentas da E2, agenda, lead, campanha ativa com janela de
 * discagem, job e carteiras de orçamento. O runner é o MESMO da produção.
 */
export const NATIVE_TEST_WINDOW: DialingWindowPolicy = {
  timeZone: 'America/Sao_Paulo',
  startMinute: 7 * 60,
  endMinute: 20 * 60,
  weekdays: [1, 2, 3, 4, 5],
};
export const NATIVE_ESTIMATES = {
  estimatedCarrierMinorUnits: 30,
  estimatedConversationalMinorUnits: 20,
};
export const E2_TOOLS = [
  'scheduling.find_slots',
  'scheduling.request_booking',
  'lead.record_opt_out',
  'lead.record_outcome',
];

export interface NativeScenario {
  readonly organizationId: string;
  readonly agentId: string;
  readonly agentVersionId: string;
  readonly campaignId: string;
  readonly jobId: string;
  readonly phone: string;
  readonly leadId: string;
}

function snapshot(calendarId: string, tools: readonly string[]) {
  return {
    persona: {
      role: 'consultora comercial',
      companyName: 'Empresa Sintética',
      objective: 'agendar uma conversa',
      tone: 'EMPATHETIC',
      greetingPhrase: 'Olá! Aqui é a assistente virtual de teste.',
      closingPhrase: 'Obrigada.',
      fallbackPhrase: 'Vou confirmar com a equipe.',
    },
    voice: { languageCode: 'pt-BR' },
    rules: { conversational: ['Uma pergunta por vez.'], deterministic: {} },
    tools,
    scheduling: { calendarId },
  };
}

async function publishedAgent(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly userId: string;
    readonly configuration: unknown;
  },
) {
  const { organizationId, userId, configuration } = input;
  const [agent] = await db
    .insert(agents)
    .values({
      organizationId,
      name: 'Native agent',
      slug: `native-${randomUUID()}`,
      status: 'ACTIVE',
    })
    .returning();
  const [version] = await db
    .insert(agentVersions)
    .values({
      organizationId,
      agentId: agent!.id,
      versionNumber: 1,
      status: 'PUBLISHED',
      configurationSchemaVersion: 1,
      configuration,
      createdBy: userId,
      publishedAt: new Date(),
      publishedBy: userId,
    })
    .returning();
  return { agentId: agent!.id, agentVersionId: version!.id };
}

/** Lead sintético novo, ou o destino/lead já existente do cenário (mesmo telefone). */
async function destinationOf(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly phone?: { readonly value: string; readonly leadId: string };
  },
): Promise<{ readonly phone: string; readonly leadId: string }> {
  if (input.phone) return { phone: input.phone.value, leadId: input.phone.leadId };
  const { contact, lead } = await createSyntheticLead(db, input.organizationId);
  return { phone: contact.phoneE164, leadId: lead.id };
}

export async function createNativeScenario(
  db: DatabaseInstance,
  input: {
    readonly organizationId: string;
    readonly userId: string;
    readonly campaignStatus?: 'ACTIVE' | 'DRAFT';
    readonly dialingWindow?: DialingWindowPolicy | null;
    readonly tools?: readonly string[];
    readonly phone?: { readonly value: string; readonly leadId: string };
  },
): Promise<NativeScenario> {
  const { organizationId } = input;
  const calendar = await createWeekdayCalendar(db, { organizationId });
  const configuration = snapshot(calendar.id, input.tools ?? E2_TOOLS);
  const agent = await publishedAgent(db, { organizationId, userId: input.userId, configuration });
  const target = await destinationOf(db, input);
  const outbound = new DrizzleOutboundRepository(db);
  const campaign = await outbound.createCampaign({
    organizationId,
    ...agent,
    name: `Native ${randomUUID().slice(0, 8)}`,
    status: input.campaignStatus ?? 'ACTIVE',
  });
  const window = input.dialingWindow === undefined ? NATIVE_TEST_WINDOW : input.dialingWindow;
  await db
    .update(outboundCampaigns)
    .set({ dialingWindow: window })
    .where(
      and(
        eq(outboundCampaigns.id, campaign.id),
        eq(outboundCampaigns.organizationId, organizationId),
      ),
    );
  const job = await outbound.createJob({
    organizationId,
    campaignId: campaign.id,
    ...agent,
    destinationPhone: target.phone,
    idempotencyKey: `native-${randomUUID()}`,
    maxAttempts: 3,
  });
  return { organizationId, ...agent, campaignId: campaign.id, jobId: job.id, ...target };
}
