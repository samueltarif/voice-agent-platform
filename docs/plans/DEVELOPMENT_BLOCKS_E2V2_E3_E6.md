# Organização do desenvolvimento em três blocos — E2-V2, E3+E4+E5 e E6

> **Status:** estrutura **APROVADA** pelo operador em 07/12/2026 (DEC-078). **Execução NÃO autorizada:** cada bloco só começa com autorização expressa própria. Este documento não autoriza código, ligações, gastos, merge, migrations em bancos existentes nem configuração de fornecedores.
>
> **Origem:** relatório estratégico de contexto de 02/12/2026 (revisão somente leitura da `main` `d319904`; preservado em `docs/research/STRATEGIC_CONTEXT_REVIEW_2026-12-02.md`), que apontou: E2 concluída só offline; nenhuma composição de produção; contratos da conexão telefônica direta ainda não comprovados; fronteira da "E3" inconsistente entre os documentos.

## 1. Por que reorganizar

- A tabela original E3–E6 (`PROJECT_STATUS.md` §9, 25/11/2026) é anterior à DEC-076 e à DEC-077.
- Os documentos da E2 atribuíam à "E3" a fiação do provedor e o vínculo `session_id` ↔ tentativa (`E2V_RESEARCH_AND_VALIDATION.md` §4.4; `E2_AGENT_SCHEDULING_PROTOCOL.md` §12), enquanto a tabela oficial definia a E3 como "Telas". As duas leituras agora ficam dentro do Bloco 2.
- **Lição da E2:** os controles de fala foram construídos e depois removidos porque dependiam de capacidades não comprovadas da Millis (DEC-077). A fiação telefônica (E4) tem o mesmo risco; por isso os contratos são validados **antes** (Bloco 1).
- E3, E4 e E5 são interdependentes (as telas consomem a API e a revisão humana; a montagem usa os adaptadores). Desenvolvê-las juntas, com testes direcionados por PR e gates agrupados, evita retrabalho sem reduzir controles.

## 2. Blocos

| Bloco | Conteúdo | Natureza | Status |
| :- | :- | :- | :- |
| **1 — E2-V2** | Validação telefônica dos contratos da conexão direta Twilio → Millis | Sessões reais supervisionadas, pagas, fora da plataforma | Estrutura aprovada; **execução NÃO autorizada** (exige autorização e orçamento) |
| **2 — E3 + E4 + E5** | Telas, adaptadores e montagem supervisionada | Desenvolvimento OFFLINE integrado | Estrutura aprovada; **execução NÃO autorizada** |
| **3 — E6** | Ligação real iniciada pela VAP | Validação real supervisionada | Estrutura aprovada; **execução NÃO autorizada** |

### 2.1 Bloco 1 — E2-V2: validação telefônica

**Objetivo:** comprovar, com o mínimo de sessões, os contratos de que o Bloco 2 depende. Nenhum código de produção; nenhum dado de cliente.

Hipóteses a validar (relatório de 02/12, §3; `E2V_RESEARCH_AND_VALIDATION.md` §3 e §8; lacunas M1–M6 em `docs/research/PHASE_8_FIRST_LIVE_CALL_WSS_AND_SCHEDULING_DECISIONS.md` §3):

| # | Hipótese | Por que importa |
| :-: | :- | :- |
| H1 | O relatório pós-chamada chega pelo caminho telefônico direto (`twilio_inbound`) com o mesmo formato da amostra de navegador; entrega, retentativa, atraso e valores de `call_status` além de `timeout` | Reconciliação da E2 (adaptador `PROVIDER-UNVERIFIED`, 1 amostra) |
| H2 | Como correlacionar a sessão da Millis com a tentativa da VAP (`session_id` ↔ `call_attempts.provider_reference`; parâmetros do `<Stream>` como metadados — M3; CallSid) | Vínculo exigido pela reconciliação e pelas ferramentas |
| H3 | `agent_config` inline numa ligação Twilio **ou** agente temporário por tentativa (Opção A, DEC-073): limites, latência, custo, exclusão (M5) | Define o adaptador de provisionamento do agente |
| H4 | Credencial por tentativa no cabeçalho das ferramentas (M2) e autenticação do relatório além do token na URL | Isolamento multiempresa e segurança dos webhooks |
| H5 (opcional) | Parâmetros de naturalidade a validar (`response_delay`, `auto_fill_responses`, `vad_threshold`, `voice.settings`) e conversão de créditos → US$ | `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` §5; `docs/COST_MODEL.md` |

**Condições obrigatórias:**
- autorização expressa e orçamento aprovado antes de qualquer sessão;
- agente de teste dedicado (nunca o agente Qualitec v4); destino: telefone verificado do operador; nenhum lead ou cliente real;
- nenhum banco da plataforma alterado; Knowledge v2 OFF; DEC-042 preservado; NUM-0 não é decidido por este bloco;
- endpoints temporários só para receber evidências, desligados ao final; tokens efêmeros, nunca registrados;
- evidências anonimizadas em `docs/research/` (sem credenciais, dados pessoais ou URLs privadas de gravação);
- cada hipótese classificada como `REAL`, `DOC`, `HIPÓTESE` ou `LACUNA`, como na E2-V.

**Saída:** documento de resultados e, se necessário, decisão do operador ajustando o desenho do Bloco 2 (por exemplo, agente temporário × `agent_config` inline). Um resultado negativo em H1/H2 reabre a avaliação da Media Bridge pelos critérios de `E2V_RESEARCH_AND_VALIDATION.md` §7.

### 2.2 Bloco 2 — E3 + E4 + E5: desenvolvimento integrado (OFFLINE)

| Etapa | Escopo |
| :- | :- |
| **E3 — Telas e operação humana** | **Fila de revisão humana** (decisões da reconciliação, liberação da barreira de discagem, opt-out pendente — pré-requisito de qualquer operação real); agenda e reuniões; ficha do lead; tela de ligação de teste supervisionada (só utilizável após a E5) |
| **E4 — Adaptadores** | Originação Twilio pela Calls API com `<Connect><Stream>` atrás da porta de originação existente; provisionamento do agente na Millis conforme o Bloco 1; credencial por tentativa (hash, expira, revogável — `PHASE_8_FIRST_LIVE_CALL_WSS_AND_SCHEDULING_DECISIONS.md` §4); canal de ferramentas; vínculo `session_id` ↔ `provider_reference`; composição do adaptador e do autenticador do relatório já entregues (`packages/integrations/src/millis/`) |
| **E5 — Montagem supervisionada** | Composição fail-closed; gateway HTTPS mínimo **separado** da API principal, só com as rotas de webhook; worker e agendador reais (inclusive `expireOverdue`); reserva financeira **obrigatória** no disparo real; linha de migrations limpa para banco novo de staging (ressalva da 0017); observabilidade mínima para o teste |

**Dependências:** a E4 depende dos resultados do Bloco 1. A E3 não depende de fornecedor e pode ser desenvolvida em paralelo ao Bloco 1, se autorizada.

**Reaproveitamento:** as PRs abertas #150–#155 (era SIP, DEC-052/053) **não** são integradas como estão (DEC-073). Componentes úteis — por exemplo, mapeamento do agente publicado (#153) e checklist pré-ligação (#154) — podem ser reaproveitados em PRs novas sobre a `main`. O destino das PRs é decisão pendente do operador.

**Validação (gates agrupados — mesma metodologia de 26/11/2026, `PROJECT_STATUS.md` §9):**
- cada PR de código: testes direcionados, autorrevisão adversarial e gate Linux completo (`pnpm check:disposable`) na sua versão final;
- PRs do bloco podem ser empilhadas, sem merge, até a **auditoria independente consolidada** do bloco sobre o diff acumulado desde a `main`;
- **gate Windows uma vez**, pelo operador, no HEAD final auditado; qualquer correção posterior exige novo gate Linux e Windows;
- merge só com autorização expressa; nenhuma ligação real neste bloco.

### 2.3 Bloco 3 — E6: validação real pela VAP

- Uma ligação supervisionada **iniciada pela plataforma**, com qualificação e agendamento, para o telefone verificado do operador ou destino de teste autorizado.
- Número: conforme NUM-0 (pendente) ou número de teste equivalente ao da E0, mediante autorização; DEC-042 preservado.
- Critérios: `PROJECT_STATUS.md` §6 (áudio, entendimento, interrupções, latência, ferramentas, falhas de API, encerramento, logs, custo, isolamento, ausência de evidência) e critérios da Media Bridge (`E2V_RESEARCH_AND_VALIDATION.md` §7).
- Comprova integração técnica limitada (Gate A, DEC-043). **Não** autoriza operação comercial, tráfego de clientes nem integrações com escrita (Gate B separado).

## 3. Preservação integral (vale para todos os blocos)

- **Funcionalidades:** nenhuma é descartada. Inbound, gravações, transbordo humano, CRM/calendário externos (008-POST1 a POST4), I1–I3 somente leitura, naturalidade, financeiro (créditos, Pix/cartão), Knowledge B2d/B2e/B3 e SIP/BYOC futuros continuam no backlog com o status atual.
- **Proteções da E2 (DEC-077):** intenção pendente; reserva só com aceite comprovado no histórico; pergunta canônica literal; opt-out preventivo e reconciliado; barreira de discagem; `CALL_OUTCOME` automático só `CONTACTED`; selo da sessão; integridade por fala; revisão humana na dúvida.
- **Segurança:** isolamento por `organizationId`; contexto sempre do registro durável da tentativa; webhooks fail-closed; nenhum segredo em logs ou documentos; `docs/SECURITY.md` §11 continua bloqueando upload público.
- **Ambientes protegidos:** banco original da Qualitec, `voice_agent_pr157_test` e agente Qualitec v4 publicado — não alterar nem republicar.
- **Invariantes:** Knowledge v2 OFF; NUM-0 pendente; DEC-042 preservado; integrações empresariais somente leitura; sem migrations em bancos existentes, chamadas pagas ou merge sem aprovação expressa.

## 4. Pendências de decisão do operador

1. Autorização e orçamento do Bloco 1.
2. Destino das PRs #150–#155 (avaliação individual no §6).
3. Autorização do Bloco 2 (pode ser parcial: E3 em paralelo ao Bloco 1).
4. NUM-0 antes do Bloco 3.

## 5. Riscos residuais da E2 que os blocos precisam tratar

Riscos registrados no merge da #184 (`PROJECT_STATUS.md` §2), com o bloco responsável. Nenhum deles é removido por este documento.

| Risco | Estado atual (código da `main`) | Bloco |
| :- | :- | :- |
| **Fala além da profundidade 8** | O adaptador inspeciona campos alternativos (fora de `content`) até 8 níveis de objeto/lista: até essa profundidade, qualquer campo não estrutural com letra ou dígito torna o histórico `INCOMPLETE` (lado seguro); **além disso, não há inspeção** e o histórico não é marcado como incompleto. Nenhum formato observado (1 amostra de navegador) chega perto disso. Metadados textuais futuros da Millis em campos rasos mandariam todos os relatórios para revisão. | **Bloco 1:** registrar a estrutura real do relatório pelo canal telefônico (profundidade máxima e campos textuais fora de `content`). **Bloco 2 (E4):** se o formato real se aproximar do limite ou trouxer metadados textuais, ajustar o adaptador antes da composição (decisão registrada). **Bloco 3:** conferir na reconciliação da E6 |
| **Concorrência entre campanhas legadas e a E2** | Ver o detalhamento abaixo | **Bloco 2 (E5):** decidir se a ocupação do destino vale para qualquer tentativa antes de operar campanhas legadas e agentes da E2 em paralelo |
| Relatório de tentativa sem sessão vinculada | Rejeitado; o opt-out dessa chamada só chega pela revisão `SESSION_NOT_BOUND` | Bloco 1 (correlação) e Bloco 2 (E4: vínculo) |
| `expireOverdue` | Necessário para adotar órfãs e retomar opt-out pendente; não há agendador real | Bloco 2 (E5) |
| Revisão humana sem tela | A barreira trava o telefone até a decisão humana | Bloco 2 (E3) |
| Migration 0017 sem upgrade incremental | Só bancos descartáveis a aplicaram | Bloco 2 (E5: linha limpa para banco novo) |
| Token do relatório na URL | Único mecanismo comprovado; sem anti-replay (idempotência por digest absorve) | Bloco 1 (H4) e Bloco 2 (E4/E5: redação nos logs de toda a infraestrutura) |
| Fases de fala inertes da PR 1 | Sem efeito; remoção pendente | Bloco 2 (limpeza) |

**Concorrência entre campanhas legadas e a E2 — detalhamento (código da #184).** A decisão é tomada numa única consulta, na transação do claim e sob a trava do telefone (`packages/database/src/repositories/post-call-destination.ts`, chamada por `send-time-gates.ts` para **toda** tentativa):

| Situação no mesmo telefone e na mesma organização | Resultado do claim |
| :- | :- |
| Reconciliação pós-chamada aberta (qualquer agente que esteja discando) | Recusa `POST_CALL_RECONCILIATION_PENDING` — vale também para campanha legada |
| Tentativa da E2 encerrada sem linha de reconciliação (órfã) | Recusa `POST_CALL_RECONCILIATION_PENDING` — vale também para campanha legada |
| Tentativa em curso e **uma das duas** é de agente da E2 (E2 → legada ou legada → E2) | Recusa `DESTINATION_IN_FLIGHT` (teste `scheduling-reaudit184.integration.test.ts`, "mixed versions … never dial in parallel") |
| Tentativa em curso e **as duas** são de agentes sem ferramentas da E2 | **Sem bloqueio** — comportamento anterior à E2 preservado |
| Organizações diferentes | Sem bloqueio entre elas (a consulta é restrita à organização, coerente com o isolamento multiempresa) |

"Agente da E2" = versão publicada que contém alguma ferramenta de agendamento, `lead.record_outcome` ou `lead.record_opt_out`. A frase do `PROJECT_STATUS.md` §2 ("campanhas legadas podem discar o mesmo telefone em paralelo") refere-se só ao caso legada × legada.

## 6. Avaliação individual das PRs abertas #150–#155

Todas foram abertas em 11/11/2026, sobre a `main` `0561f39`, antes da E0 e da DEC-073 a DEC-078. As PRs #151–#154 estão empilhadas sobre a #150. A #150 e a #155 têm conflito com a `main` atual. Nenhuma é integrável como está (DEC-073). **O destino de cada uma é decisão do operador;** a coluna "Recomendação" é proposta.

| PR | Conteúdo | Situação diante da arquitetura vigente | Recomendação |
| :- | :- | :- | :- |
| **#150** — S2 Twilio outbound | Originação pela Calls API (`twilio-outbound-origination-adapter.ts`, porta `TelephonyOriginationPort`), transporte REST, configuração, mapeamento de resposta, autenticador e normalizador de callbacks de status, simuladores; TwiML `<Dial><Sip>` | O mecanismo SIP (`twilio-dial-sip-twiml.ts`) está **obsoleto** para o piloto (WSS `<Connect><Stream>`). Calls API, transporte, callbacks, mapeamento e reconciliação são **aproveitáveis** na E4 | **Aproveitamento parcial alto:** fechar sem merge e portar, em PR nova do Bloco 2 (E4), o que não é SIP, trocando o TwiML por `<Connect><Stream>` |
| **#151** — S3 Millis SIP | Registro de chamada SIP na Millis, transporte HTTP, configuração, simulador; `PHASE_8_PROVIDER_CONTRACT_VERIFICATION.md` | Registro SIP **obsoleto** para o piloto. Transporte HTTP e configuração podem servir ao provisionamento do agente (Opção A), conforme o Bloco 1 | **Referência SIP** (DEC-073): fechar sem merge preservando o ramo; reaproveitar transporte/configuração se o Bloco 1 confirmar a Opção A |
| **#152** — S4 orquestração | Orquestrador de uma tentativa (portão, sessão, *write-ahead* do hash do token, originação, recuperação), *harness* E2E offline Twilio + Millis | Fluxo desenhado para preparar sessão SIP antes da discagem; a E2 adotou reconciliação pós-chamada. Portão, *write-ahead* do token e recuperação são **conceitos úteis** para a E5 | **Referência SIP** (DEC-073): fechar sem merge preservando o ramo; usar como referência de desenho na E5 |
| **#153** — 008-MVP3 mapeamento | Mapeamento determinístico da versão publicada do Agent Studio para `agent_config` da Millis (prompt, primeira fala, idioma, `session_timeout`), com relatório por campo; ferramentas deliberadamente fora | **Diretamente relevante** para a E4. Precisa de atualização: incluir as ferramentas da E2 (POST, contrato `result`, credencial por tentativa), inatividade e `max_idle` comprovados, e respeitar o requisito de naturalidade | **Aproveitar:** portar para PR nova do Bloco 2 (E4) sobre a `main`, depois do Bloco 1 |
| **#154** — 008-OF6 preflight | Checklist de prontidão *value-blind* (bloqueios de código, de fornecedor e de operador) e runbook do primeiro teste real | Runbook escrito para SIP/S2–S4; o conceito de *preflight* sem expor valores serve ao **Bloco 1** e ao **Bloco 3** | **Aproveitamento parcial:** adaptar o checklist e o runbook para WSS direto ao preparar o Bloco 1/E6; fechar a PR original sem merge |
| **#155** — navegação do painel (DEC-053) | Lista única de módulos, motivo real quando falta organização, rótulos honestos ("Ambiente offline · sem discagem real"), acessibilidade | **Continua relevante:** a `main` ainda mostra "Em breve" e "Workspace Demo" em `apps/web/src/shell/`. Independente da telefonia; conflita com a `main` | **Aproveitar:** atualizar sobre a `main` (rebase ou PR nova) dentro da E3, incluindo os módulos novos (revisão, agenda, leads); exige gate Windows antes do merge, como registrado na própria PR |
