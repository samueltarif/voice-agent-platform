# Contexto Operacional Central de IA (AI_CONTEXT.md)

<!--
AI_CONTEXT_HEADER_START
CONTEXT_SCHEMA_VERSION: 1.1.0
LAST_REFRESHED_AT: 2026-12-10T12:10-03:00
CONTEXT_BASE_MAIN_SHA: 59c0194235e3987e86db81cc55e6f32582b7b7d3
CURRENT_PHASE: Phase 8 — Bloco 1 (E2-V2) encerrado com ressalvas (DEC-079/DEC-080); Bloco 2 não autorizado
CURRENT_SLICE: PR única #187 de integração do Bloco 1 (exp/e2v2-telephony) aberta, sem merge; decisões de entrada do Bloco 2 aprovadas (DEC-080)
CONTEXT_UPDATE_BRANCH: exp/e2v2-telephony
CONTEXT_UPDATE_PR: 187
LAST_MERGED_PR_AT_REFRESH: 186
LAST_MERGE_SHA_AT_REFRESH: 59c0194235e3987e86db81cc55e6f32582b7b7d3
LAST_TESTED_CODE_SHA: 1d05b0f2cdb5239ba8df31824f1dd2846b0af72d
CONTEXT_STATUS_AT_REFRESH: CURRENT
CONTEXT_RECONSTRUCTED_FROM_EVIDENCE: YES
AI_CONTEXT_HEADER_END
-->

> **Snapshot de navegação, não evidência primária.** Em divergência com Git, código, testes observados, `docs/DECISIONS_LOG.md` ou `docs/PROJECT_STATUS.md`, este arquivo está defasado (*stale*) e a evidência prevalece.
>
> **Reescrita de 07/12/2026 (DEC-078):** a versão anterior (refresh de 11/11/2026, base `0561f39`, 307 linhas) estava defasada — citava OpenAI como provedor primário de conversa e PRs #150–#158 abertas. O histórico detalhado das fases 6–8 (PRs #94–#149, gates, achados AS1/D8, artefatos do Jev) continua no `docs/AI_WORKLOG.md`, nos documentos de `docs/research/` e na versão anterior deste arquivo no Git (`git show d319904:docs/AI_CONTEXT.md`).

---

## 1. Arquitetura vigente (DEC-042, DEC-073, DEC-076, DEC-077)

- **Twilio** — telefonia, só números gerenciados pela Twilio (DEC-042). Caminho do piloto: Calls API com `<Connect><Stream>` (WSS) **direto** para a Millis. SIP não validado. ConversationRelay inativo (ADR-015 superado para o piloto).
- **Millis AI** — conduz a conversa: STT, LLM, TTS, interrupções e diálogo (DEC-076). Não reconstruir o que a Millis oferece; verificar capacidades reais antes de criar controles.
- **VAP** — plataforma empresarial: multiempresa, Agent Studio, Base de Conhecimento, ferramentas, agenda, leads, campanhas, supressão, autorização, financeiro, auditoria.
- **Media Bridge** — só por gatilho objetivo (`docs/architecture/E2V_RESEARCH_AND_VALIDATION.md` §7).
- **OpenAI / TypeSafe Jev (Fases 6–7)** — código preservado offline; não são o caminho do piloto (ADR-018 superado como provedor de conversa).

## 2. Estado dos subsistemas (na `main` `d319904`)

| Subsistema | Status | Observação |
| :- | :- | :- |
| Web (`apps/web`) | `IMPLEMENTED` (offline) | Agentes, simulador, Base de Conhecimento, campanhas e relatório, contatos, `/calls`, `/dashboard`. **Ausentes:** agenda, reuniões, leads, fila de revisão humana (Bloco 2 — E3) |
| API (`apps/api`) | `IMPLEMENTED` (offline) | Rotas autenticadas; agenda/disponibilidade da E1 montadas. Webhooks de fornecedor (`apps/api/src/webhooks/`, inclusive relatório pós-chamada) **existem e NÃO estão montados** |
| Voice (`apps/voice`) | `PARTIAL` | Ferramentas (catálogo, horário, conhecimento, leads, agendamento) e autoridade de sessão; sem fiação de produção |
| Worker (`apps/worker`) | `PARTIAL` | Coordenador e despachante com portas **em memória**; sem discagem real nem agendador de `expireOverdue` |
| Integrações | `PARTIAL` | Millis: adaptador e autenticador do relatório (`PROVIDER-UNVERIFIED`, sem uso fora de testes). Twilio: só ConversationRelay inativo; **sem** originação `<Stream>` |
| Database | `IMPLEMENTED` | PostgreSQL 16 + Drizzle; migrations até `0017` (reescrita na #184; sem upgrade incremental — só bancos descartáveis a aplicaram) |
| Financeiro | `PARTIAL` | Tetos de gasto, reservas por tentativa, simultaneidade (008-OF3). Sem carteira de créditos, pagamentos, tarifas de venda; reserva obrigatória no disparo real pendente |
| Base de Conhecimento | `IMPLEMENTED` v1 | v2 só na comparação administrativa (**OFF** para agentes); `knowledge.search` não ligado ao runtime de voz |

## 3. Entregas recentes

- **E0** (#178, documentação): 1 ligação real Twilio WSS → Millis, 64 s, fora da plataforma (DEC-073).
- **E1** (#177): leads, agendas, reserva transacional de reuniões, offline (DEC-074).
- **E2 PR 1** (#180) e **E2 simplificada** (#184, merge `ee23878`): intenção de agendamento pendente, reconciliação pós-chamada, opt-out preventivo e reconciliado, barreira de discagem, selo da sessão, integridade por fala (DEC-075, DEC-076, DEC-077). **Concluída só offline.**
- **E2-V** (27/11): 5 experimentos reais em WebSocket de navegador — evidências em `docs/research/e2v/` e `docs/architecture/E2V_RESEARCH_AND_VALIDATION.md`.

## 4. Organização (DEC-078) e estado dos blocos

| Bloco | Conteúdo |
| :- | :- |
| 1 — E2-V2 | **Encerrado com ressalvas em 07/12/2026** (DEC-079 execução; DEC-080 encerramento formal; não é aprovação comercial): relatório telefônico, agente temporário, ferramentas autenticadas e correlação comprovados; opt-out, aceite canônico ponta a ponta, reentrega do relatório, naturalidade e coleta completa inconclusivos — `docs/research/e2v2/E2V2_RESULTS.md` |
| 2 — E3 + E4 + E5 | Telas e fila de revisão humana; adaptadores Twilio/Millis e vínculo de sessão; montagem fail-closed, gateway mínimo, worker/agendador, reserva financeira obrigatória |
| 3 — E6 | Ligação real supervisionada iniciada pela VAP (Gate A) |

Detalhes: `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md`. PRs #150–#155 (era SIP, DEC-052/053): **encerradas** em 07/12/2026 como substituídas pela DEC-078, com branches preservadas; reaproveitamento no §6 do documento dos blocos. Proposta de organização do Bloco 2 em entregas: §8 do mesmo documento.

## 5. Invariantes arquiteturais e de governança

1. LLM e fornecedores nunca decidem autorização, preço, multiempresa ou mutações duráveis (DEC-008); banco e máquinas de estado determinísticas são a autoridade.
2. Toda entidade de organização exige `organizationId` explícito; contexto de chamada sempre do registro durável da tentativa, nunca do corpo do fornecedor.
3. Frase passada pelo modelo nunca é prova de consentimento; reserva só com aceite comprovado no histórico; dúvida ⇒ revisão humana (DEC-077).
4. Testes automatizados nunca chamam APIs pagas reais.
5. Integrações empresariais somente leitura até testes reais de ligações e nova autorização.
6. Transcrições e dados pessoais fora de logs de rotina.

## 6. Invariantes de segurança operacional

1. Zero segredos em saídas, logs, commits ou documentos; auditoria de segredos booleana sobre o diff rastreado.
2. Proibido inspecionar ou pesquisar arquivos `.env` reais.
3. Ambientes protegidos: banco original da Qualitec, `voice_agent_pr157_test`, agente Qualitec v4 publicado — não alterar nem republicar.
4. Sem migrations em bancos existentes, chamadas pagas, merge ou configuração de fornecedores sem autorização expressa.
5. `docs/SECURITY.md` §11 continua bloqueando o upload público.

## 7. Evidência de qualidade mais recente

- **HEAD testado:** `1d05b0f2cdb5239ba8df31824f1dd2846b0af72d` (#184).
- **Gate Linux** (Claude, `pnpm check:disposable`): 3.152 aprovados / 45 ignorados / 0 falhas, exit 0.
- **Gate Windows** (operador, 01/12/2026): 3.152 / 45 / 0, `GATE_EXIT=0`, bancos preservados.
- **Merge** `ee23878` com árvore idêntica ao HEAD testado; #185 só documentação (`d319904`).
- PRs só de documentação: `git diff --check` e revisão de links/estado, sem gate completo (`PROJECT_STATUS.md` §10).

## 8. Bloqueios e prontidão

- `REAL_PROVIDER_CALLS = 0` pela plataforma | `CUSTOMER_TRAFFIC = PROHIBITED` | `PRODUCTION_RUNTIME_WIRING = NO` | `PUBLIC_WEBHOOKS = 0` | `REMOTE_MIGRATIONS = 0` | `PURCHASE_OF_PHONE_NUMBERS = 0` | `ACTIVE_GUARDED = BLOCKED`.
- `KNOWLEDGE_V2 = OFF` | `NUM-0 = PENDING` | `DEC-042 = PRESERVED`.
- Contratos da conexão telefônica direta `PROVIDER-UNVERIFIED` (lacunas M1–M6; hipóteses do Bloco 1).
- MVP comercial não concluído (`PROJECT_STATUS.md` §8); produção bloqueada (`PROJECT_STATUS.md` §7).

## 9. Próximo passo permitido

- Planejamento final do Bloco 2 (quatro marcos, critérios transversais) e do Bloco 3 (Gate A, validações complementares, Gate B): `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8–§11. Anonimizador de fixtures: `experiments/e2v2-telephony/FIXTURES.md`.
- Decisões aprovadas (DEC-080): encerramento do Bloco 1; arquitetura direta mantida; sem Media Bridge agora; agente temporário exclusivo por tentativa; confirmação de agenda conversacional determinística; coleta configurável por agente; barreira universal (inclusive legado × legado); fixtures locais com revisão manual; PR única; quatro grupos do Bloco 2. Requisitos de voz e do LLM: `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` §8.
- Superauditorias encerradas (DEC-081, 10/12/2026): D-01 a D-12 aprovadas. Sem nova auditoria global; implementação com regressão e revisão direcionada. Incorporações por grupo, manutenção preventiva e Blocos 4A/4B/5A/5B: `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §12.
- `NEXT_ALLOWED_STEP = HUMAN_DECISION_REQUIRED`: gate Windows e autorização do merge da PR #187; PR de manutenção preventiva + CI mínimo (D-02/D-08/D-10); plano de staging (D-07); autorização do desenvolvimento funcional do Bloco 2; NUM-0 antes do Bloco 3.
- Sem autorização: nenhum código, ligação, gasto, merge, migration em banco existente, endpoint público ou configuração de fornecedor.

## 10. Referências canônicas

- `AGENTS.md`, `docs/AI_EXECUTION_RULES.md`, `CLAUDE.md` — regras operacionais.
- `docs/PROJECT_STATUS.md` — estado vivo; `docs/DECISIONS_LOG.md` — decisões; `docs/AI_WORKLOG.md` — histórico append-only.
- `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` — organização dos blocos (DEC-078), riscos residuais por bloco (§5) e avaliação das PRs #150–#155 (§6).
- `docs/research/STRATEGIC_CONTEXT_REVIEW_2026-12-02.md` — relatório de recuperação estratégica de 02/12/2026 (retrato datado).
- `docs/architecture/E2V_RESEARCH_AND_VALIDATION.md`, `docs/architecture/E2_AGENT_SCHEDULING_PROTOCOL.md`, `docs/architecture/E2_SIMPLIFICATION_PROPOSAL.md` — E2 e evidências da Millis.
- `docs/research/PHASE_8_FIRST_LIVE_CALL_WSS_AND_SCHEDULING_DECISIONS.md` — E0, lacunas M1–M6, estratégia de credenciais, diagnóstico financeiro.
- `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` — requisito futuro de naturalidade.
- `docs/SECURITY.md` — segurança e bloqueadores de produção.

## 11. Resolução de conflitos e bootstrap

1. **Prevalência factual:** Git, código, testes observados e `docs/DECISIONS_LOG.md` prevalecem sobre este arquivo.
2. **Papéis:** `AI_CONTEXT.md` = snapshot mutável (alvo ≤ 250 linhas); `AI_WORKLOG.md` = histórico append-only; ADRs = decisões arquiteturais formais; código/Git/testes = evidência primária.
3. **Bootstrap:** comparar `CONTEXT_BASE_MAIN_SHA` e `CONTEXT_UPDATE_PR` com a `origin/main` atual (AGENTS.md §15) antes de trabalho substancial.
