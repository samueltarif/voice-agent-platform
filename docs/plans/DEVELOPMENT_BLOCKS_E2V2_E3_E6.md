# Organização do desenvolvimento em três blocos — E2-V2, E3+E4+E5 e E6

> **Status:** estrutura **APROVADA** pelo operador em 07/12/2026 (DEC-078). **Execução NÃO autorizada:** cada bloco só começa com autorização expressa própria. Este documento não autoriza código, ligações, gastos, merge, migrations em bancos existentes nem configuração de fornecedores.
>
> **Atualização de 10/12/2026 (DEC-081):** superauditorias encerradas; 12 decisões pós-auditoria (D-01 a D-12) aprovadas. Os quatro grupos do Bloco 2 são **preservados** e recebem as incorporações do §12. Antes das PRs funcionais do Bloco 2, entram a manutenção preventiva e o CI mínimo (§12.1). Os Blocos 4A, 4B, 5A e 5B foram planejados (§12.3). **O desenvolvimento funcional do Bloco 2 continua NÃO autorizado.**
>
> **Atualização de 07/12/2026, 16h39 (DEC-080):** Bloco 1 **encerrado formalmente** com as ressalvas do §7 (não é aprovação comercial nem validação telefônica completa da VAP; custo oficial US$ 1,34). Decisões de entrada do Bloco 2 **aprovadas** (§8.1). Integração por PR única autorizada, **merge não autorizado** (§11). Requisitos de voz e do LLM acrescentados (§8.6). **O desenvolvimento funcional do Bloco 2 continua NÃO autorizado.**
>
> **Atualização de 07/12/2026, 14h40 (ajustes finais do planejamento):** Bloco 2 em quatro marcos com critérios de aceitação, testes e critérios transversais (§8); configuração comercial e naturalidade com marcos (§8.5–§8.6); Bloco 3 separado em Gate A, validações complementares e Gate B (§9); destino das validações inconclusivas (§10); integração da branch (§11).
>
> **Atualização de 07/12/2026 (consolidação do Bloco 1):** o Bloco 1 foi preparado offline e **executado** dentro do orçamento autorizado (US$ 1,34 de US$ 5,00). Resultado, critérios de saída e requisitos estão no §7. A proposta de organização do Bloco 2 em entregas está no §8, e os cenários do Bloco 3, no §9. O encerramento formal do Bloco 1 e a autorização do Bloco 2 dependem do operador.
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
| **1 — E2-V2** | Validação telefônica dos contratos da conexão direta Twilio → Millis | Sessões reais supervisionadas, pagas, fora da plataforma | **EXECUTADO em 07/12/2026** (5 ligações + 1 tentativa sem discagem; US$ 1,34). Critérios essenciais atendidos **com ressalvas**; encerramento formal pendente do operador (§7) |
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

**Reaproveitamento:** as PRs abertas #150–#155 (era SIP, DEC-052/053) **não** são integradas como estão (DEC-073). Componentes úteis — por exemplo, mapeamento do agente publicado (#153) e checklist pré-ligação (#154) — podem ser reaproveitados em PRs novas sobre a `main`. O destino das PRs é decisão pendente do operador. *(Atualização de 07/12/2026: as PRs #150–#155 foram **encerradas sem merge** como substituídas pela DEC-078, com branches, commits e históricos preservados; ver `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §6.)*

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

1. ~~Autorização e orçamento do Bloco 1~~ — autorizado e executado em 07/12/2026 (US$ 5,00 / interrupção US$ 4,00 / US$ 1,50 por ligação).
2. ~~Destino das PRs #150–#155~~ — encerradas em 07/12/2026 como substituídas pela DEC-078; branches preservadas (§6).
3. ~~Encerramento formal do Bloco 1~~ — aprovado em 07/12/2026, com as ressalvas do §7 (DEC-080).
4. ~~Decisões de entrada do Bloco 2 (§8.1)~~ — aprovadas em 07/12/2026 (DEC-080), inclusive a barreira concorrente universal.
5. Autorização do Bloco 2 (desenvolvimento funcional), na organização do §8.
5a. Autorização do merge da PR #187, de integração do Bloco 1 (§11), depois do gate Windows do operador.
6. NUM-0 antes do Bloco 3.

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

## 6. Avaliação individual das PRs #150–#155 (encerradas em 07/12/2026, branches preservadas)

*Situação atual (07/12/2026): todas **encerradas sem merge**, branches preservadas; a tabela abaixo é o registro da avaliação feita antes do encerramento.* Todas foram abertas em 11/11/2026, sobre a `main` `0561f39`, antes da E0 e da DEC-073 a DEC-078. As PRs #151–#154 estão empilhadas sobre a #150. A #150 e a #155 têm conflito com a `main` atual. Nenhuma é integrável como está (DEC-073). **O destino de cada uma é decisão do operador;** a coluna "Recomendação" é proposta.

| PR | Conteúdo | Situação diante da arquitetura vigente | Recomendação |
| :- | :- | :- | :- |
| **#150** — S2 Twilio outbound | Originação pela Calls API (`twilio-outbound-origination-adapter.ts`, porta `TelephonyOriginationPort`), transporte REST, configuração, mapeamento de resposta, autenticador e normalizador de callbacks de status, simuladores; TwiML `<Dial><Sip>` | O mecanismo SIP (`twilio-dial-sip-twiml.ts`) está **obsoleto** para o piloto (WSS `<Connect><Stream>`). Calls API, transporte, callbacks, mapeamento e reconciliação são **aproveitáveis** na E4 | **Aproveitamento parcial alto:** fechar sem merge e portar, em PR nova do Bloco 2 (E4), o que não é SIP, trocando o TwiML por `<Connect><Stream>` |
| **#151** — S3 Millis SIP | Registro de chamada SIP na Millis, transporte HTTP, configuração, simulador; `PHASE_8_PROVIDER_CONTRACT_VERIFICATION.md` | Registro SIP **obsoleto** para o piloto. Transporte HTTP e configuração podem servir ao provisionamento do agente (Opção A), conforme o Bloco 1 | **Referência SIP** (DEC-073): fechar sem merge preservando o ramo; reaproveitar transporte/configuração se o Bloco 1 confirmar a Opção A |
| **#152** — S4 orquestração | Orquestrador de uma tentativa (portão, sessão, *write-ahead* do hash do token, originação, recuperação), *harness* E2E offline Twilio + Millis | Fluxo desenhado para preparar sessão SIP antes da discagem; a E2 adotou reconciliação pós-chamada. Portão, *write-ahead* do token e recuperação são **conceitos úteis** para a E5 | **Referência SIP** (DEC-073): fechar sem merge preservando o ramo; usar como referência de desenho na E5 |
| **#153** — 008-MVP3 mapeamento | Mapeamento determinístico da versão publicada do Agent Studio para `agent_config` da Millis (prompt, primeira fala, idioma, `session_timeout`), com relatório por campo; ferramentas deliberadamente fora | **Diretamente relevante** para a E4. Precisa de atualização: incluir as ferramentas da E2 (POST, contrato `result`, credencial por tentativa), inatividade e `max_idle` comprovados, e respeitar o requisito de naturalidade | **Aproveitar:** portar para PR nova do Bloco 2 (E4) sobre a `main`, depois do Bloco 1 |
| **#154** — 008-OF6 preflight | Checklist de prontidão *value-blind* (bloqueios de código, de fornecedor e de operador) e runbook do primeiro teste real | Runbook escrito para SIP/S2–S4; o conceito de *preflight* sem expor valores serve ao **Bloco 1** e ao **Bloco 3** | **Aproveitamento parcial:** adaptar o checklist e o runbook para WSS direto ao preparar o Bloco 1/E6; fechar a PR original sem merge |
| **#155** — navegação do painel (DEC-053) | Lista única de módulos, motivo real quando falta organização, rótulos honestos ("Ambiente offline · sem discagem real"), acessibilidade | **Continua relevante:** a `main` ainda mostra "Em breve" e "Workspace Demo" em `apps/web/src/shell/`. Independente da telefonia; conflita com a `main` | **Aproveitar:** atualizar sobre a `main` (rebase ou PR nova) dentro da E3, incluindo os módulos novos (revisão, agenda, leads); exige gate Windows antes do merge, como registrado na própria PR |

## 7. Resultado do Bloco 1 (07/12/2026)

Relatório completo: [`docs/research/e2v2/E2V2_RESULTS.md`](../research/e2v2/E2V2_RESULTS.md). Evidência sanitizada: [`docs/research/e2v2/evidence/E2V2_EVIDENCE_SANITIZED.json`](../research/e2v2/evidence/E2V2_EVIDENCE_SANITIZED.json).

**Comprovado (REAL), nas amostras desta rodada:**
- relatório pelo canal telefônico em 4/4 ligações atendidas, 2–3 s depois do fim;
- agente temporário criado e excluído (6/6);
- ferramentas autenticadas por credencial da tentativa (5 chamadas, caminho positivo);
- correlação no servidor por agente exclusivo + sessão + token + CallSid persistido pela VAP;
- token na URL (4/4) e cabeçalho do relatório (1/1 configurado);
- estrutura do relatório com profundidade ≤ 6 e nada fora da inspeção;
- estados `user-ended` e `timeout` (Millis) e `initiated`, `ringing`, `in-progress`, `completed`, `no-answer` (Twilio, assinaturas válidas);
- ligação não atendida sem cobrança e sem relatório (1 cenário);
- perfis de naturalidade aceitos pela API.

**Inconclusivo (LACUNA), não aprovado:**
- opt-out em telefonia (nenhum opt-out registrado; não confirmado se o pedido foi feito);
- aceite canônico ponta a ponta;
- reentrega do relatório (nenhuma em 421 s depois de 500 e de resposta lenta);
- recuperação de relatório de ligação atendida;
- correlação direta Twilio ↔ Millis: **não observada nas amostras** (nenhum CallSid ou metadado de tentativa nos 4 relatórios; isso não prova que não exista);
- `agent-ended`;
- `extra_prompt_webhook`;
- efeito acústico e percepção da naturalidade;
- coleta comercial completa e exata (o e-mail capturado diverge do roteiro).

**Achados da análise local pela VAP:**
- `user-ended` é mapeado como `UNKNOWN`: confirmado no código.
- `FUNCTION_CALLS_MISMATCH` em 3/4 relatórios, com causa não determinada; a hipótese principal é o `include_metadata` do harness.
- Esse achado leva à ordem `UNKNOWN` e manda a intenção da L2 para revisão, o que é conservador e correto.

**Media Bridge:** necessidade imediata não demonstrada. Os critérios (c) (conteúdo) e (d) ficam inconclusivos até a investigação do `FUNCTION_CALLS_MISMATCH`. A avaliação técnica do operador (07/12/2026) é favorável à continuidade da arquitetura direta Twilio + Millis.

## 8. Organização do Bloco 2 (NÃO autorizada)

Mantém integralmente o escopo aprovado de E3 + E4 + E5 e as entregas B2-0 a B2-7, incorporando os requisitos do Bloco 1. Nada aqui autoriza implementação.

### 8.1 Decisões de entrada (operador) — APROVADAS em 07/12/2026 (DEC-080)

As cinco decisões abaixo foram aprovadas como estão descritas. Na decisão 5, a resposta foi **sim**: a ocupação do destino vale para qualquer tentativa da mesma organização, inclusive entre campanhas legadas. A decisão 4 inclui a ressalva: fixture reprovada fica em quarentena e é tratada na B2-0 antes de compartilhar, sem atrasar a integração do Bloco 1.

1. **Correlação:** agente temporário **exclusivo por tentativa** como âncora obrigatória enquanto nenhum identificador da Twilio for observado no relatório. Hoje a Opção A da DEC-073 é provisória.
2. **Confirmação de agenda:** texto conversacional da pergunta canônica, que altera o texto da DEC-077 mas a mantém canônica, inequívoca e determinística. Inclui o tratamento das despedidas depois do aceite (§8.5).
3. **Coleta de dados:** escopo configurável por agente, finalidade e retenção (LGPD) (§8.5).
4. **Fixtures:** geração local pelo operador com o anonimizador revisado (`experiments/e2v2-telephony/FIXTURES.md`). Nenhum relatório bruto sai do computador do operador.
5. **Barreira de discagem concorrente:** decidir se a ocupação do destino vale para **qualquer** tentativa da mesma organização, inclusive legada × legada. Hoje a #184 só bloqueia quando uma das tentativas é de agente da E2 (§5).

### 8.2 Marcos (grupos de desenvolvimento)

Os grupos são marcos, **não** uma quantidade obrigatória de PRs. Não há merge antecipado: as PRs do bloco são empilhadas até a auditoria consolidada.

| Marco | Entregas | Resultado esperado |
| :- | :- | :- |
| **Grupo 1** | B2-0 + B2-1 | Relatórios telefônicos reais reproduzidos em fixtures; adaptador corrigido e conservador |
| **Grupo 2** | B2-2 + B2-3 | Processamento durável e recuperação; originação e agente por tentativa com persistência prévia e limpeza garantida |
| **Grupo 3** | B2-4 + B2-5 | Agente comercial configurável e confirmação de agenda conversacional determinística |
| **Grupo 4** | B2-6 + B2-7 | Telas e operação humana (inclusive ligação supervisionada) e montagem fail-closed com preflight do Bloco 3 |

### 8.3 Entregas: dependências, aceitação e testes

**B2-0 — Fixtures e diagnóstico** (depende de 8.1-4)
- **Aceitação:**
  - fixtures dos 4 relatórios aprovadas na verificação automática e na revisão manual;
  - cada fixture reproduz no analisador os resultados estruturais do bruto (integridade, ordem, ocorrências, fim, contagens, assinatura de argumentos);
  - causa do `FUNCTION_CALLS_MISMATCH` comprovada ou declarada indeterminada com evidência;
  - critérios (c) e (d) da Media Bridge reavaliados por escrito.
- **Testes:**
  - fixtures versionadas;
  - testes de caracterização que fixam o comportamento atual antes de qualquer mudança;
  - fixtures **sintéticas separadas** para semântica de agendamento e opt-out (sem falas reais).

**B2-1 — Adaptador do relatório** (depende de B2-0)
- **Aceitação:**
  - `user-ended` mapeado com base nas fixtures; estados só documentados sinalizados como não observados;
  - `chat` × `function_calls` reconciliados sem inventar ordem (dúvida continua `UNKNOWN` e revisão);
  - estrutura não inspecionada ⇒ integridade **INCOMPLETA**, preservando opt-out inequívoco;
  - nenhuma regressão nas garantias da DEC-077.
- **Testes:**
  - fixtures reais;
  - adversariais: profundidade, argumentos divergentes, ordem trocada, opt-out com histórico incompleto, chaves desconhecidas;
  - toda a suíte E2 passando sem alteração de expectativas.

**B2-2 — Recuperação e processamento durável** (depende de B2-1)
- **Aceitação:**
  - relatório ausente aciona a recuperação pelo histórico, **antes** da exclusão definitiva do agente;
  - processamento retomável depois de falha;
  - idempotência por digest;
  - duplicidade, relatório tardio (depois do prazo ou de revisão aberta) e conflito de conteúdo sempre conservadores (revisão, nunca sobrescrita silenciosa);
  - sem evidência suficiente ⇒ revisão humana;
  - `expireOverdue` com agendador.
- **Testes:**
  - integração em banco descartável com falhas injetadas (500, lentidão, entrega dupla, tardia, conflitante, ausente);
  - histórico da Millis simulado.

**B2-3 — Originação e agente por tentativa** (depende de 8.1-1 e 8.1-5)
- **Aceitação:**
  - persistência **durável antes da originação** (`SEND_STARTED` com `agent_id`, hash da credencial e destino gravados antes de chamar a Twilio, como no coordenador existente);
  - reinício ou erro depois do envio ⇒ `OUTCOME_UNKNOWN` (ou mecanismo equivalente), **nunca** "falha";
  - **nenhuma rediscagem automática** com resultado desconhecido;
  - `<Connect><Stream>` pela porta de originação existente;
  - agente exclusivo criado, usado e excluído; exclusão só depois do relatório recebido ou recuperado, ou do prazo de recuperação vencido e registrado;
  - **varredura de agentes temporários órfãos** (criados sem tentativa concluída) com exclusão idempotente e registro;
  - `agent_id` e `CallSid` persistidos;
  - credencial e token por tentativa com expiração e revogação;
  - correlação só no servidor;
  - barreira concorrente conforme a decisão 8.1-5.
- **Testes:**
  - adaptadores com transporte simulado;
  - falhas em cada passo (antes, durante e depois do envio; queda do processo) com limpeza verificada;
  - recusas: credencial inválida, cruzamento entre sessões, ambiguidade, revogação;
  - nenhum código de fornecedor fora de `packages/integrations`.

**B2-4 — Configuração do agente comercial** (depende de B2-3 e 8.1-3)
- **Aceitação:**
  - voz, persona, nome do agente e configuração comercial separados;
  - coleta de dados configurável por agente (§8.5);
  - telefone de destino aproveitado só com confirmação do interlocutor;
  - dados parciais nunca marcados como completos;
  - agente Qualitec original intocado.
- **Testes:**
  - mapeamento determinístico da versão publicada para a configuração da Millis, sem segredos;
  - validação no servidor e máscara (inclusive domínio do e-mail);
  - isolamento por organização.

**B2-5 — Confirmação de agenda conversacional** (depende de 8.1-2)
- **Aceitação:**
  - fala objetiva (sem ano, segundos, fuso nem GMT), canônica, inequívoca e determinística;
  - backend com data absoluta, fuso, revisão da oferta e opção;
  - desambiguação determinística (mesmo dia da semana em semanas diferentes, horários próximos);
  - despedidas depois do aceite tratadas **sem** enfraquecer as proteções contra cancelamento, correção ou ambiguidade;
  - mesma taxa de rejeição nos casos adversariais da PR 1 e da #184.
- **Testes:**
  - matriz de formatos e ambiguidades;
  - gramáticas da E2 contra o novo texto;
  - adversariais de despedida que embutem cancelamento ou correção ("obrigado, mas prefiro outro dia").

**B2-6 — Telas e operação humana** (sem dependência; pode começar primeiro)
- **Aceitação:**
  - fila de revisão que libera a barreira de discagem com auditoria;
  - **opt-out pendente impede a liberação da barreira até ser aplicado**;
  - conteúdo não inspecionado visível na revisão;
  - agenda, reuniões e ficha do lead (dados parciais);
  - **tela de ligação supervisionada** (iniciar só com preflight aprovado, acompanhar estado, acionar o kill switch);
  - navegação (#155);
  - isolamento por organização.
- **Testes:**
  - componentes e API;
  - permissões por papel; ação sem permissão é recusada;
  - liberação com opt-out pendente é recusada.

**B2-7 — Montagem supervisionada** (depende de B2-1 a B2-6)
- **Aceitação:**
  - composição fail-closed;
  - gateway HTTPS mínimo e separado;
  - worker real;
  - **reserva financeira e limites obrigatórios** antes de cada originação (sem reserva ⇒ sem discagem);
  - **kill switch** global e por organização: bloqueia novas originações imediatamente e é auditado;
  - **redação de tokens nos logs de toda a infraestrutura** (gateway, proxy, worker, API; query `t` e cabeçalhos de credencial);
  - migrations limpas para banco **novo**;
  - observabilidade mínima;
  - **preflight sem exposição de valores e checklist operacional do Bloco 3** (conceito da #154 adaptado ao WSS direto);
  - aprendizados de TLS no Windows (`NODE_USE_SYSTEM_CA=1`, sem desativar a validação).
- **Testes:**
  - ponta a ponta offline com fornecedores simulados;
  - recusa sem reserva e com kill switch ativo;
  - varredura de logs com tokens plantados;
  - migration em banco descartável;
  - gate completo Linux e Windows.

### 8.4 Critérios transversais

| Critério | Entrega | Verificação |
| :- | :- | :- |
| Recuperação de falhas e de agentes temporários órfãos | B2-3 (B2-2) | Falha injetada em cada passo; varredura idempotente |
| Recuperação do relatório antes da exclusão definitiva do agente | B2-2, B2-3 | Ordem recuperação → exclusão testada; prazo registrado |
| Persistência durável antes da originação | B2-3 | Queda simulada entre gravação e chamada à Twilio |
| `SEND_STARTED` / `OUTCOME_UNKNOWN` (ou equivalente) | B2-3, B2-7 | Reinício com tentativa enviada ⇒ `OUTCOME_UNKNOWN` |
| Nenhuma rediscagem automática com resultado desconhecido | B2-3, B2-7 | Tentativa sucessora recusada sem decisão humana |
| Reserva financeira e limites obrigatórios | B2-7 | Discagem recusada sem reserva ou acima do limite |
| Kill switch | B2-6, B2-7 | Ativo ⇒ nenhuma originação; auditoria |
| Barreira concorrente universal (decisão 8.1-5) | B2-3, B2-7 | Matriz E2 × legada nas duas ordens, legada × legada |
| Redação de tokens em logs | B2-7 | Tokens plantados nunca aparecem em nenhum log |
| Duplicidade, relatório tardio e conflito | B2-2 | Falhas injetadas; nunca sobrescrita silenciosa |
| Opt-out pendente impede a liberação da barreira | B2-6 (B2-2) | Liberação recusada até a aplicação |
| Estrutura não inspecionada ⇒ INCOMPLETA, preservando opt-out inequívoco | B2-1 | Adversariais de profundidade e opt-out |
| Tela de ligação supervisionada | B2-6 | Fluxo com preflight, estado e kill switch |
| Preflight e checklist do Bloco 3 | B2-7 | Preflight bloqueia com qualquer pendência |

### 8.5 Configuração comercial do agente

- **Coleta de dados configurável por agente:** campos, obrigatoriedade e confirmação definidos na configuração. Os campos da prospecção Qualitec são um **exemplo de configuração**, não um padrão obrigatório para todos os clientes.
- **Preservado sempre:** dados parciais registrados como parciais; finalidade e retenção declaradas; isolamento multiempresa; confirmação de informações críticas; validação no servidor.
- **Telefone de destino:** o número conhecido pelo servidor pode ser aproveitado mediante **confirmação do interlocutor**, sem presumir que quem atende é a pessoa cadastrada.
- **Sem escrita em CRM externo** (integrações continuam somente leitura).
- **Confirmação de agenda:** continua canônica, inequívoca e determinística.
- **Despedidas depois do aceite:** tratadas sem enfraquecer as proteções contra cancelamento, correção ou ambiguidade.

### 8.6 Naturalidade — marcos de entrega

Nenhum parâmetro não comprovado é exposto como funcionalidade garantida. Detalhes: `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` §7 e §8 (parâmetros de voz e do LLM: comprovado × documentado × não validado).

| Controle | Evidência atual | Bloco 2 | Bloco 3 | Antes do piloto (Gate B) |
| :- | :- | :- | :- | :- |
| Escolha de voz (provedor, `voice_id`) | Comprovado | **Entrega** (sem prévia) | Avaliação comparativa de vozes | Voz padrão aprovada pelo operador |
| Primeira fala | Comprovado | **Entrega** | — | — |
| Interrupção (`allowed`, `keep_interruption_message`) | Comprovado no WebSocket; aceito em telefonia | **Entrega** | Confirmar efeito em telefonia | — |
| Aviso de inatividade e `max_idle` | Comprovado; `timeout` observado em telefonia | **Entrega** | — | — |
| Duração máxima | Aceito pela API | **Entrega** como limite de segurança | — | — |
| Atraso de resposta, preenchimento de espera | Aceitos pela API; efeito não comprovado | Só **experimental**, oculto ao cliente | **Validação** (efeito e comparação) | Perfis Calmo/Natural/Dinâmico definidos e expostos |
| `voice.settings` (ritmo, estabilidade), `vad_threshold` | Não testados | Não entra | **Validação** | Expor só o que for comprovado |
| Entonação, volume, pronúncia (incluindo números) | Problemas relatados; causa não isolada | Não entra | **Investigação** (voz, modelo, texto) | Critério de aceitação do operador |
| Prévia de voz e custo por provedor | Sem API identificada | Não entra | Definir solução | Custo exibido antes do uso |
| Modelo de síntese (`voice.model`), estabilidade, similaridade, expressividade, velocidade, volume (DEC-080) | Modelo e `voice.settings` documentados na Millis; similaridade, expressividade e volume não documentados; nada medido | Só experimental oculto, se entrar | **Validação** (inclusive oscilações da voz Diego) | Expor só o que for comprovado |
| Temperatura do LLM (`llm.temperature`), separada da voz | Documentada; ecoada no relatório; efeito não medido | Só experimental oculta, se entrar | **Validação** | Expor só o que for comprovado |

### 8.7 Validação do Bloco 2

- Testes direcionados e gate Linux por PR finalizada.
- Auditoria independente consolidada sobre o diff acumulado.
- Gate Windows uma vez no HEAD final auditado.
- Sem merges antecipados.

## 9. Bloco 3 — rodadas reais separadas por gate

**Cada rodada real depende de autorização e orçamento próprios.**

| Rodada | Objetivo | Não é |
| :- | :- | :- |
| **Gate A — primeira ligação técnica pela VAP** | Uma ligação supervisionada **iniciada pela plataforma** (montagem do Bloco 2), com relatório reconciliado e limpeza completa | Validação comercial |
| **Validações complementares** (uma ou mais rodadas, cada uma autorizada) | Pedido de opt-out **feito pelo interlocutor**: registrado pela ferramenta e com a abordagem comercial interrompida enquanto se esclarece um possível pedido. O registro **não depende** do estado de encerramento; `agent-ended` é observado à parte. Também: prospecção completa com aceite canônico e intenção reconciliada; coleta completa com confirmação de telefone e e-mail; recuperação do relatório de ligação atendida; reentrega; cabeçalho do relatório em mais de uma amostra; vozes e perfis de naturalidade com critérios definidos antes; ligação ocupada e recusada | Liberação comercial |
| **Gate B — comercial** (DEC-043) | Piloto supervisionado com clientes, depois dos critérios de volume (§10) e dos bloqueadores de produção | — |

## 10. Destino das validações inconclusivas

| Onde | Validações |
| :- | :- |
| **Bloco 2 (offline)** | Causa do `FUNCTION_CALLS_MISMATCH` e critério (c)-conteúdo (B2-0); mapeamento de `user-ended`, regra de profundidade, opt-out com histórico incompleto (B2-1); recuperação, idempotência, duplicidade, tardio e conflito (B2-2); correlação por agente exclusivo e recusas de autenticação (B2-3); máscara do domínio do e-mail (B2-4); confirmação determinística e despedidas (B2-5) |
| **Bloco 3** | Opt-out pedido pelo interlocutor; aceite canônico ponta a ponta; recuperação do relatório de ligação atendida; reentrega; cabeçalho (> 1 amostra); correlação na plataforma real; prospecção completa; ocupada e recusada; vozes e perfis |
| **Antes do piloto comercial (Gate B)** | Critérios (c) e (d) da Media Bridge medidos em volume; critério (b) durante o piloto supervisionado; aceitação da naturalidade; conformidade da coleta (LGPD); NUM-0 e regras de telemarketing; custo por minuto com número brasileiro; `SECURITY.md` §11 e produção; integrações com escrita continuam bloqueadas |

## 11. Integração da branch experimental à `main`

**Atualização de 07/12/2026, 16h39 (DEC-080):** PR única **#187 autorizada e aberta** com as verificações abaixo (1–3 e 5) executadas no HEAD final. O **merge não está autorizado**: depende do gate Windows do operador (4) e de autorização expressa. As quatro fixtures são geradas localmente pelo operador (`experiments/e2v2-telephony/FIXTURES.md`) e **não** bloqueiam a integração.

**Uma única PR** com a branch `exp/e2v2-telephony` como está, merge com commit de merge preservando os commits, porque a documentação aponta para o harness e a B2-0 usa o analisador e o anonimizador dele.

Antes do merge:
1. **Revisão de segredos** no diff completo (auditoria booleana) e conferência de que `runs/`, `raw/`, registros de orçamento e fixtures não revisadas não estão na árvore (`experiments/e2v2-telephony/.gitignore`).
2. **Gate Linux completo** (`pnpm check:disposable`): o ESLint e o prettier da raiz cobrem `experiments/`.
3. **Testes do harness:** `npm test`, `npm run test:vap` e `npm run rehearse`, sem rede.
4. **Gate Windows** pelo operador no HEAD final.
5. **Aviso** no README do harness: fora da execução normal da plataforma, fora do CI e capaz de fazer **ligações pagas quando armado**.

Alternativas registradas: duas PRs (documentação e harness), ou só a documentação na `main` com o harness preservado em tag.

## 12. Decisões pós-auditoria (DEC-081, 10/12/2026)

**Fontes:**
- superauditoria do Claude: AUD-01 a AUD-28;
- superauditoria do Antigravity: AGY-01 a AGY-22.

Os relatórios ficam fora do repositório. As descrições dos achados AGY abaixo se limitam ao que foi registrado na decisão do operador.

**Não reabrir:** arquitetura direta Twilio + Millis; Media Bridge só pelos critérios (a)–(d); monorepo e motor antigo preservados (D-09).

### 12.1 Antes das PRs funcionais do Bloco 2

> **Status (10/12/2026, DEC-082):** a #187 foi integrada (merge `69e46f3`). A PR de manutenção preventiva + CI mínimo foi implementada e está **aberta para aprovação**. O plano de staging (D-07) foi proposto em `docs/plans/STAGING_UPDATE_PLAN_D07.md`, sem execução. O Bloco 2 funcional continua **não autorizado**.

| Entrega | Conteúdo | Critério de aceite |
| :- | :- | :- |
| **PR #187** (D-01) | Harness, consolidação documental, AGY-09 (PowerShell 5.1), riscos confirmados de AGY-15 | Gates Linux e Windows no HEAD final; merge só com autorização |
| **PR de manutenção preventiva** (D-02, D-08, D-10) | AUD-01 (segredo de sessão falha fechada fora de dev e teste); AUD-02 (dependências: cada advisory e versão corrigida validados um a um; Zod sem migração v3 → v4 indiscriminada); AUD-07/D-10 (cadastro público bloqueado); AGY-05, AGY-06, AGY-08; CI mínimo com banco descartável (D-08) | Testes de boot sem segredo, de cadastro bloqueado e de cada correção; `pnpm audit` sem advisory aplicável em aberto (ou exceção justificada); CI executando o gate em PR |
| **Plano de staging** (D-07) | Atualização segura de staging e migrations (inclusive a 0017 reescrita), preservando bancos existentes | Documento aprovado; **nenhuma** migration em banco persistente |

### 12.2 Incorporações aos quatro grupos (B2-0 a B2-7 preservados)

> **Status (11/12/2026, DEC-083):** #188 integrada (merge `91e1eaf`); manutenção preventiva encerrada. **Grupo 1 (B2-0 + B2-1) implementado em PR aberta para aprovação**, com diagnóstico das fixtures reais pendente de execução local. Grupos 2 a 4 continuam planejados, **não autorizados**.
> **Grupo 2 implementado (DEC-086, EM REVISÃO):** B2-2 + B2-3 com fornecedores simulados; montagem pública, agendador e fila continuam na B2-7.
> **Grupo 1 encerrado (DEC-085):** #189 integrada (merge `e08c7fc`). **Grupo 2 autorizado**, com a B2-2 condicionada à aprovação da política D-06 (`docs/plans/DATA_RETENTION_POLICY_D06.md`).
> **Diagnóstico B2-0 concluído (DEC-084):** `metadata` extra nos `params` explica o `FUNCTION_CALLS_MISMATCH`. **Requisito novo da B2-3:** ferramentas dos agentes temporários **sem** `include_metadata`; o adaptador continua conservador.

| Grupo | Incorporações |
| :- | :- |
| **1 — B2-0/B2-1** | AUD-12 e AGY-17:<br>• mapeamento de `user-ended`;<br>• inspeção além da profundidade 8;<br>• chamadas de ferramenta sem fechamento;<br>• limite seguro de profundidade dos argumentos;<br>• distinção entre metadados estruturais e conteúdo não inspecionado;<br>• preservação do opt-out inequívoco.<br>As fixtures reais (revisão 4, `FIXTURES.md` §5.1) ficam só no Windows até nova aprovação; se alguma for reprovada, usar fixtures sintéticas. |
| **2 — B2-2/B2-3** | AGY-01, AGY-02, AGY-03, AGY-04, AGY-07, AGY-12, AGY-16, AGY-18:<br>• bloqueio transitório não cancela tentativa permanentemente;<br>• campanha `DRAFT` não disca (D-03);<br>• correlação independente de `CallSid`, `session_id` e `agent_id`;<br>• credenciais vinculadas à tentativa;<br>• contexto correto de ferramentas, snapshot e `callSessionId`;<br>• idempotência e timeout seguros (sem presumir que `AbortSignal` desfaz transação);<br>• assinatura Twilio com URL e parâmetros corretos;<br>• integridade de reservas, moedas, cotas e lançamentos;<br>• proibição de rediscagem com resultado desconhecido;<br>• barreira universal por organização e destino.<br>Também entram: retenção definida antes de persistir conteúdo (D-06); portão de horário, fuso, elegibilidade e política de discagem com falha fechada (D-03, AUD-03). |
| **3 — B2-4/B2-5** | • modelo de síntese, provedor, voz e parâmetros compatíveis (AUD-16);<br>• temperatura do LLM separada do TTS;<br>• identificação como agente virtual, não removível pelo cliente (D-04, AUD-09);<br>• Knowledge v1 controlado nas chamadas (D-12);<br>• coleta comercial configurável;<br>• opt-out ambíguo;<br>• agendamento natural sem termos técnicos;<br>• confirmação canônica segura;<br>• validação de dados críticos;<br>• critérios de naturalidade (D-05, AUD-11, AUD-23);<br>• avaliação do catálogo estruturado para a Qualitec (D-12, AUD-28). |
| **4 — B2-6/B2-7** | • limpeza das telas demonstrativas e da navegação (AUD-19, AUD-22);<br>• integração das rotas de operação (AUD-04);<br>• kill switch persistente, com permissões e comportamento definido para chamadas ativas;<br>• agendadores de recuperação e expiração;<br>• portões de discagem e orçamento;<br>• observabilidade e segurança, inclusive redação de tokens em logs (AUD-13);<br>• preflight;<br>• testes ponta a ponta das jornadas relevantes (AUD-20);<br>• preparação segura do ambiente supervisionado. |

### 12.3 Blocos posteriores planejados (D-11; não autorizados)

| Bloco | Escopo | Achados de origem |
| :- | :- | :- |
| **4A — Infraestrutura de produção** | Hospedagem, CI/CD completo, segredos em cofre, backups e restauração testados, alertas, incidentes, rate limiting e cabeçalhos de segurança | AUD-05 (completo), AUD-08, AUD-21 |
| **4B — Compliance, privacidade e regulação** | LGPD (retenção, exclusão, exportação, operadores), parecer jurídico e regulatório, Não Me Perturbe, uso do consentimento | AUD-10 (completo), AUD-24, D-03 (política) |
| **5A — SaaS multiempresa, administração e onboarding** | Cadastro e onboarding seguros, convites e papéis, painel da plataforma com autorização real, RLS nas tabelas com dados pessoais, encerramento de tenant | AUD-06, AUD-07 (onboarding), AUD-18, AUD-25 |
| **5B — Monetização** | Assinatura, carteira pré-paga, Pix, cartão, câmbio, custo real dos fornecedores, margem, faturamento, precisão abaixo do centavo | AUD-14 |

Os requisitos de segurança e compliance que os marcos anteriores exigem (Gate A e Gate B) são **antecipados** para os grupos do Bloco 2 e para as validações do Bloco 3. Continuam preservados: inbound, gravações, transcrições, monitoramento ao vivo, handoff e integrações avançadas.

### 12.4 Rastreabilidade dos demais achados

| Achado | Destino |
| :- | :- |
| AUD-15 (motor antigo) | D-09: extração cirúrgica quando um grupo precisar de uma ferramenta |
| AUD-17 (documentação canônica) | Contínuo, em PR documental; sem bloquear |
| AUD-26 (migrations e staging) | D-07 |
| AUD-27 (D24 na v2) | Antes de qualquer ativação da Knowledge v2 (continua OFF) |
| AGY-09 | Resolvido na PR #187 |
| AGY-15 | Riscos confirmados resolvidos na PR #187; nenhuma pendência bloqueante |
| AGY-10, AGY-11, AGY-13, AGY-14, AGY-19 a AGY-22 | Marco definido no relatório do Antigravity; a rastreabilidade individual deve ser anexada a este § quando o relatório for versionado |
