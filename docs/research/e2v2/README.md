# E2-V2 — Bloco 1: validação telefônica (DEC-078)

> **Encerramento formal (07/12/2026, 16h39 — DEC-080):** Bloco 1 **encerrado com as ressalvas e lacunas registradas** neste relatório. **Não** é aprovação comercial nem validação telefônica completa da VAP. Custo oficial: **US$ 1,34**. O modelo de voz `eleven_multilingual_v2` foi escolhido pelo operador no painel **depois** dos experimentos; nenhum achado deste relatório é atribuído a ele.

> **Estado (07/12/2026, 13h44): Bloco 1 EXECUTADO e CONSOLIDADO** (DEC-079). Foram 5 ligações reais supervisionadas e 1 tentativa sem discagem, com US$ 1,34 registrados de US$ 5,00. Critérios de saída essenciais atendidos **com ressalvas**; o encerramento formal depende do operador. Resultado completo: [`E2V2_RESULTS.md`](E2V2_RESULTS.md). Evidência sanitizada: [`evidence/E2V2_EVIDENCE_SANITIZED.json`](evidence/E2V2_EVIDENCE_SANITIZED.json). Bloco 2 e Bloco 3 não autorizados. Knowledge v2 OFF; NUM-0 pendente; DEC-042 preservado.
>
> **Ajustes de 07/12/2026, 14h40:** planejamento final do Bloco 2 e do Bloco 3 em `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8–§11. Procedimento seguro de fixtures em [`experiments/e2v2-telephony/FIXTURES.md`](../../../experiments/e2v2-telephony/FIXTURES.md), validado só com dados sintéticos e **ainda não executado** sobre os relatórios reais.
>
> *Estado anterior (07/12/2026, manhã):* preparação offline concluída, ligações não autorizadas.
>
> Harness: `experiments/e2v2-telephony/` ([README](../../../experiments/e2v2-telephony/README.md), [roteiro operacional](../../../experiments/e2v2-telephony/RUNBOOK.md)). Esta pasta recebe, depois das ligações, a evidência **redigida e anonimizada** e o documento de resultados.

## 1. Autorização e ajustes do operador (07/12/2026)

- Preparação offline conforme a proposta do Bloco 1 (`claude/BLOCO1_E2V2_EXECUTION_PROPOSAL.md` no Project), reaproveitando o protótipo da E2-V: **L1–L4 + L5 só de contingência**.
- L1: o agente pronuncia a pergunta canônica; o operador responde **naturalmente**.
- **Opt-out explícito comprovado é preservado mesmo com histórico incompleto.**
- L2 e L3: observações **exploratórias** de naturalidade.
- Testes offline de credencial inválida, cruzamento entre sessões e correlação ambígua.
- Orçamento: **US$ 5,00 no total, interrupção em US$ 4,00, teto estimado de US$ 1,50 por ligação**; não iniciar ligação sem margem.
- Registros documentais pendentes consolidados na entrega do Bloco 1 (sem PRs documentais intermediárias).
- **Complemento (07/12/2026, 09:44):** a L1 passa a ser uma prospecção B2B realista da **Qualitec Instrumentos de Medição** com a agente **Camila** (apresentação, disponibilidade, necessidade, qualificação, coleta de nome, empresa, cargo, telefone, e-mail, produtos e necessidade, e agendamento com consultor), com dados **fictícios**, armazenamento experimental local, sem CRM, sem agendamento real e sem alterar o agente Qualitec existente; objetivos técnicos da L1 preservados.

## 2. Ligações preparadas

| Ligação | Roteiro | Capacidades | Limites |
| :- | :- | :- | :- |
| L1 | **Prospecção B2B Qualitec (Camila)**, agente temporário; 4 ferramentas (coleta de dados validada + 3 da E2) com credencial da tentativa; `<Parameter>` com a referência da tentativa; relatório como objeto com cabeçalho **e** token na URL; `extra_prompt_webhook`. Coleta ANTES dos horários; pergunta canônica falada pela agente; resposta natural do operador; despedida na mesma fala do pedido; operador desliga sem responder | C1, C3, C4, C5, C6, C7, C8, C11 | toque 25 s, 360 s, reserva US$ 1,50 (pior caso US$ 1,20) |
| L2 | Opt-out explícito; agente encerra; 1ª entrega do relatório respondida com 500; naturalidade A (atraso 700 ms) | C2, C3, C4, C6, C10 | 210 s, US$ 1,50 |
| L3 | 1ª consulta com falha técnica; interrupção; silêncio até `max_idle`; relatório lento uma vez; naturalidade B (atraso 100 ms + "Um instante." após 1,5 s) | C2, C3, C8, C10 | 240 s, US$ 1,50 |
| L4 | Não atendida | C3, C9 | toque 15 s, US$ 0,50 |
| L5 | Contingência dirigida, com justificativa escrita | conforme a lacuna | 240 s, US$ 1,50 |

Fontes de contrato: OpenAPI oficial da Millis (consultada em 07/12/2026): `authorization` com chave privada; `POST /agents` (`name`, `config` com `prompt` e `voice`), `DELETE /agents/{id}`, `GET /call-logs/{session_id}`; `session_data_webhook` aceita `WebhookConfig {url, headers}`; ferramentas com `include_metadata`; `extra_prompt_webhook`; `CallHistory` com `carrier_call_log`; `response_delay.generic_delay` e `auto_fill_responses.response_gap_threshold` em milissegundos; `vad_threshold` fora de `flow`, sem faixa documentada (não testado).

## 3. Resultados offline (07/12/2026, Linux, Node 22.23.5)

| Verificação | Resultado |
| :- | :- |
| `npm test` (harness, sem rede) | **52 aprovados / 0 falhas** (39 + 13 do complemento) |
| `npm run test:vap` (paridade com o código da VAP, sem alterá-lo) | **9 aprovados / 0 falhas** |
| `npm run rehearse` (ensaio a seco de ponta a ponta, HTTP local) | **12/12 verificações OK** |
| Prettier e ESLint do repositório na pasta do harness | sem pendências |

Achados:
- **C11 — coleta estruturada é viável no harness:** ferramenta `vap_record_lead_data` com validação no servidor (nome, empresa, cargo com letras e limites; telefone no plano brasileiro normalizado para E.164; e-mail normalizado; produtos classificados nas categorias do portfólio informado — pressão, temperatura, nível, vazão, transmissores/sensores, válvulas industriais, válvulas criogênicas, serviços; necessidade até 300 caracteres), envios parciais e incrementais, resposta com aceitos/inválidos/faltantes para a agente confirmar só o necessário. Evidência redigida só com campos, status e valores mascarados; valores completos apenas em `runs/<tentativa>/raw/lead-data.json` (local, ignorado pelo Git).
- **Despedida depois do pedido (achado para o Bloco 2):** no classificador atual da VAP, "Obrigado.", "Obrigado, até mais.", "Valeu, tchau." e "Até logo." são `AMBIGUOUS`; depois do pedido de agendamento, isso leva a revisão (`LEAD_REPLY_AFTER_REQUEST`). Lado seguro, mas despedidas naturais gerarão revisões. Mitigação na L1: a agente se despede na mesma fala do pedido e o operador desliga sem responder. **Decisão de produto pendente** (Bloco 2): tratar cortesias de encerramento depois do pedido sem enfraquecer a regra.
- **Pergunta canônica + resposta natural (classificador real da VAP):** "Sim.", "Pode marcar." e "Sim, pode marcar." ⇒ **ACEITO**; "Pode sim, perfeito." e "Uhum, fechado." ⇒ **REVISÃO** (lado seguro). Paráfrase da pergunta pelo agente ⇒ REVISÃO. A L1 medirá isso com fala real.
- **Opt-out preservado:** fala inteira "Não quero mais receber ligações." com histórico INCOMPLETO ⇒ `optOut = REQUESTED` (comportamento atual de `post-call-evaluation.ts`); opt-out pela ferramenta é marcado no laboratório na hora (preventivo).
- **Lacuna da profundidade (requisito da E4):** fala aninhada além de 8 níveis ⇒ a VAP hoje mantém `COMPLETE`; a regra conservadora exige `INCOMPLETE`. `analyze-with-vap` mostra a divergência em cada relatório real.
- **Amostra real da E2-V** passa pelo adaptador da VAP como `COMPLETE`/`TIMELINE`; ela já traz a chave `carrier_call_log` (nula no navegador) — candidata de correlação com a Twilio (C4).
- **Correlação e credenciais:** credencial desconhecida/curta/expirada/revogada ⇒ 401; credencial da tentativa A com a sessão de B ⇒ 403 (`SESSION_MISMATCH`); a mesma sessão em duas tentativas ⇒ 409 e quarentena das duas; relatório resolvido pelos próprios campos (`session_id`, `agent_id`, `metadata.vap_attempt`, CallSid), token só como conferência (`TOKEN_DISAGREES`).
- **Defeito encontrado e corrigido na autorrevisão:** nomes herdados do protótipo (`/tool/constructor`) resolviam manipulador e podiam devolver o estado interno a um chamador autenticado; corrigido com `Object.hasOwn` e teste de regressão (falha sem a correção, passa com ela).

## 4. Requisitos registrados para a E4 (Bloco 2)

1. **Profundidade:** qualquer estrutura do relatório não inspecionada por limite de profundidade torna o histórico **INCOMPLETO** (revisão humana; nunca aceite automático). Fechar antes da composição, com teste adversarial; limite recalibrável pelo C8.
2. **Opt-out:** o tratamento de integridade (inclusive o item 1) **nunca anula** opt-out explícito comprovado — fala inteira classificada como pedido ou ferramenta registrada.
3. **Cortesias de encerramento depois do pedido** (achado acima): decidir o tratamento antes da operação real; qualquer mudança no classificador exige autorização e testes adversariais.
4. **Coleta de dados de qualificação** (C11): se adotada no produto, validação no servidor, armazenamento por organização com finalidade e retenção definidas (LGPD) e nenhuma escrita em CRM externo antes da autorização de integrações com escrita.

## 5. Registros consolidados na entrega do Bloco 1 (07/12/2026, 13h44)

- ✅ `PROJECT_STATUS.md`: merge da #186 (`59c0194`, árvore idêntica a `3a88abe`, só documentação); encerramento de #150–#155 como substituídas pela DEC-078 (branches preservadas); estado do Bloco 1 (preparação, ligações, resultados).
- ✅ `DECISIONS_LOG.md` (DEC-079): orçamento e ajustes do Bloco 1 (07/12/2026), inclusive a L1 Qualitec; requisitos da E4 e itens do Bloco 2 (§4); decisões que os resultados exigirem (agente temporário × outra forma, correlação, autenticação do relatório).
- ✅ `AI_WORKLOG.md`: preparação, execução e resultados.
- ✅ `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §7–§9: resultado, organização do Bloco 2, cenários do Bloco 3.
- ✅ `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` §6: achados de naturalidade.
- ✅ Esta pasta: evidência anonimizada e documento de resultados (C1–C10 classificadas `REAL`/`DOC`/`HIPÓTESE`/`LACUNA`, avaliação dos critérios da Media Bridge).
