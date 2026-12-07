# Revisão estratégica de contexto da VAP — 02/12/2026

> **Preservação:** relatório produzido em 02/12/2026 numa revisão **somente leitura** da `main` `d319904e044ca0ca3620c48c3dd34ead0cf3003a` (sem alterar arquivos, executar gates, ligações ou gastos) e registrado no repositório em 07/12/2026, na PR da DEC-078. É um retrato datado: o estado atual está em `docs/PROJECT_STATUS.md`.
>
> **Desdobramentos:** a recomendação de reorganização foi aprovada pelo operador em 07/12/2026 como **DEC-078** (`docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md`). Complementos posteriores (07/12/2026): concorrência entre campanhas legadas e a E2 detalhada pelo código da #184 e avaliação individual das PRs #150–#155 — ambos no documento dos blocos, §5 e §6.

## Síntese

A E2 está concluída só offline: não existe composição de produção nem caminho que ligue a ligação da plataforma ao relatório. O objetivo do plano E3–E6 continua correto, mas a fronteira entre etapas precisava de correção antes de autorizar a E3: a documentação da E2 atribuía à "E3" trabalho de fiação do fornecedor, enquanto a tabela oficial definia a E3 como "telas".

## 1. Fatos comprovados

**Visão e objetivo comercial.** SaaS B2B multiempresa de agentes de voz, primeiro outbound (qualificação, agendamento, cobrança preventiva); a IA conduz a conversa e regras de preço, disponibilidade e agendamento ficam em código determinístico (`docs/PROJECT_VISION.md` §1–§5; DEC-008). Modelo comercial futuro: mensalidade + créditos pré-pagos (Pix/cartão). Critério do MVP: 9 passos (`PROJECT_STATUS.md` §8), não atingido.

**Arquitetura vigente.** Twilio = telefonia (só números gerenciados, DEC-042); Millis = conversa (DEC-076); VAP = dados, ferramentas, agenda, supressão, financeiro e isolamento; conexão direta `<Connect><Stream>` → Millis; Media Bridge só por gatilho (DEC-077; `E2V_RESEARCH_AND_VALIDATION.md` §7).

**Ligações reais até 02/12 (todas fora da plataforma).** E0: uma ligação Twilio WSS → Millis, 64 s, US$ 0,2113; SIP não validado. E2-V: 5 experimentos, todos em WebSocket de navegador, nenhum pela Twilio.

**Comprovado na E2-V:** `agent_config` por sessão aceito com `gpt-4o`; ferramenta sem `method` usa GET (declarar POST); corpo da ferramenta traz `session_id`; `strict` não garante texto literal; `execute_after_message` não prova áudio tocado; aviso de inatividade e `max_idle` funcionam; relatório pós-chamada por POST com token na URL; `onsessionended` sem status; `chat` com ordem confiável entre mensagens, não dentro de uma mensagem; eco do `agent_config` incompleto.

**Estado do código na `main` `d319904`:**
- webhooks de fornecedor (`apps/api/src/webhooks/`) existem e **não estão montados** (`registerProviderWebhookRoutes` só em testes);
- adaptador e autenticador do relatório Millis (`packages/integrations/src/millis/`) sem uso fora de testes;
- Twilio: só ConversationRelay (inativo); **sem** originação Calls API com `<Stream>`;
- worker só com portas em memória;
- web sem agenda, reuniões, leads ou fila de revisão humana;
- financeiro com tetos e reservas (008-OF3), sem créditos, pagamentos, tarifas de venda nem reserva obrigatória no disparo real;
- `knowledge.search` fora do runtime de voz.

## 2. Decisões vigentes e superadas

**Vigentes:** DEC-001–031 (fundação); DEC-054–072 (Base de Conhecimento; v2 bloqueada); DEC-042, 043, 044, 073, 074, 075 (PR 1, parcialmente substituída), 076, 077; integrações empresariais somente leitura.

| Antes | Situação em 02/12 |
| :- | :- |
| DEC-037 / ADR-018 (OpenAI) | Superada pela Millis (DEC-042); código offline |
| DEC-034/035 / ADR-015/016 (ConversationRelay) | Inativo; fora do caminho do piloto |
| Pilha SIP #150–#154 (DEC-052) | "Não integrada como está" (DEC-073); #151/#152 referência SIP |
| Controles de fala da DEC-075 | Removidos pela DEC-077; fases inertes na PR 1 |
| `confirm_offer` | Substituída por `request_booking` |
| Gate Windows por PR | Validação agrupada por fase |
| Linguagem do motor de voz / sessão em tempo real | Sem objeto enquanto a Millis conduz; fila do worker continua pendente |

## 3. Hipóteses não validadas

1. Relatório pelo caminho `twilio_inbound` igual à amostra de navegador; entrega, retentativa, atraso, status além de `timeout`.
2. Correlação `session_id` ↔ `call_attempts.provider_reference`; parâmetros do `<Stream>` como metadados (M3).
3. `agent_config` inline numa ligação Twilio ou agente temporário (Opção A): limites, latência, custo (M5).
4. Credencial por tentativa no cabeçalho das ferramentas (M2); autenticação do relatório além do token na URL.
5. Assinatura dos webhooks (nenhuma encontrada).
6. Custos: créditos → US$, modelo efetivo, tarifas BR.
7. Números brasileiros na Twilio e regras de telemarketing (NUM-0).
8. Parâmetros de naturalidade a validar.
9. Taxa real de revisão humana (critério (d) da Media Bridge).
10. `agent_terminate_call` e repetição do aviso de inatividade.

## 4. Pendências

**Funcionalidades:** concluído offline — multiempresa, Agent Studio, simulador, Base de Conhecimento v1, campanhas/contatos/supressão/relatórios, tetos de gasto, webhooks fail-closed (008-OF4), E1 e E2. Parcial — financeiro, adaptadores Millis (só relatório), `knowledge.search` (só simulador). Desativado — Knowledge v2, ConversationRelay/OpenAI, webhooks públicos, fases de fala inertes, integrações com escrita. Pendente — discagem Twilio WSS, agente na Millis, credencial por tentativa, vínculo de sessão, composição e gateway, worker/agendador reais, telas de revisão/agenda/leads, ligação real pela plataforma, billing, observabilidade, backups, LGPD, I1–I3.

**Dívida técnica e riscos residuais:** migration 0017 sem upgrade incremental; `expireOverdue` sem agendador real; revisão humana sem tela (a barreira de discagem trava o telefone até a decisão); concorrência entre campanhas legadas e E2 (detalhada em 07/12 — ver complemento); token do relatório na URL; inspeção de campos alternativos limitada à profundidade 8; fases de fala inertes da PR 1.

**Inconsistências documentais:** fronteira da E3; `ROADMAP.md` da raiz vazio; `docs/ROADMAP.md` sem E0–E6 e com 008-OF4 "pendente de merge"; `AI_CONTEXT.md` de 11/11; documentos de arquitetura sem DEC-073–077; ADR-015/018 não marcadas como superadas; DEC-052/053 fora do log; item 5 do MVP (inbound) × estratégia outbound; linha da E2 longa no `PROJECT_STATUS.md`. *(Todas tratadas na PR da DEC-078.)*

**Requisitos futuros:** naturalidade (30/11); financeiro (créditos, Pix/cartão, tarifas, câmbio, margem, saldo de fornecedores); segurança (`SECURITY.md` §11, APIs empresariais, LGPD, observabilidade, backups); telefonia (NUM-0, SIP/BYOC, gravações, transbordo, inbound); operação SaaS (onboarding, planos, suporte, piloto — Gate B).

## 5. Coerência do plano E3–E6

- E3 (telas) incompleta: faltava a **fila de revisão humana** com liberação da barreira.
- E4 parcialmente adiantada (relatório e autenticador na #184); faltam originação `<Stream>`, agente na Millis, credencial por tentativa e vínculo de sessão; #153 e #154 têm partes reaproveitáveis.
- E5 precisa incluir worker/agendador, reserva financeira obrigatória e gateway mínimo separado.
- E6 depende de NUM-0 (ou número de teste) e das hipóteses 1–4.
- Lição da E2: controles construídos sobre capacidades não comprovadas foram removidos; a E4 tem o mesmo risco.

## 6. Recomendações (02/12/2026)

1. PR documental de alinhamento (fronteiras E3–E6, roadmaps, `AI_CONTEXT`, ADRs, DEC-052/053, item 5 do MVP).
2. Decisão do operador sobre #150–#155.
3. Pacote E2-V2: 1–2 ligações supervisionadas pagas, com autorização e orçamento, para as hipóteses 1–4 antes da E4.
4. E3 redefinida (offline), em paralelo ao item 3.
5. E4 sobre os contratos comprovados.
6. E5 (montagem, gateway, worker/agendador, reserva obrigatória, migrations limpas para staging).
7. E6 supervisionada; depois I1–I3, naturalidade, financeiro, segurança/produção e piloto (Gate B).
