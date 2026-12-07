# E2-V2 — Bloco 1: validação telefônica (DEC-078)

> **Estado (07/12/2026):** preparação OFFLINE concluída na branch `exp/e2v2-telephony` (base `main` `59c0194`). **Ligações NÃO executadas e NÃO autorizadas**; nenhum crédito consumido; nenhum recurso criado nos fornecedores. Blocos 2 e 3 não autorizados. Knowledge v2 OFF; NUM-0 pendente; DEC-042 preservado.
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

## 2. Ligações preparadas

| Ligação | Roteiro | Capacidades | Limites |
| :- | :- | :- | :- |
| L1 | Agente temporário; 3 ferramentas com credencial da tentativa; `<Parameter>` com a referência da tentativa; relatório como objeto com cabeçalho **e** token na URL; `extra_prompt_webhook`. Pergunta canônica falada pelo agente, resposta natural do operador; operador desliga | C1, C3, C4, C5, C6, C7, C8 | toque 25 s, 240 s, reserva US$ 1,50 |
| L2 | Opt-out explícito; agente encerra; 1ª entrega do relatório respondida com 500; naturalidade A (atraso 700 ms) | C2, C3, C4, C6, C10 | 210 s, US$ 1,50 |
| L3 | 1ª consulta com falha técnica; interrupção; silêncio até `max_idle`; relatório lento uma vez; naturalidade B (atraso 100 ms + "Um instante." após 1,5 s) | C2, C3, C8, C10 | 240 s, US$ 1,50 |
| L4 | Não atendida | C3, C9 | toque 15 s, US$ 0,50 |
| L5 | Contingência dirigida, com justificativa escrita | conforme a lacuna | 240 s, US$ 1,50 |

Fontes de contrato: OpenAPI oficial da Millis (consultada em 07/12/2026): `authorization` com chave privada; `POST /agents` (`name`, `config` com `prompt` e `voice`), `DELETE /agents/{id}`, `GET /call-logs/{session_id}`; `session_data_webhook` aceita `WebhookConfig {url, headers}`; ferramentas com `include_metadata`; `extra_prompt_webhook`; `CallHistory` com `carrier_call_log`; `response_delay.generic_delay` e `auto_fill_responses.response_gap_threshold` em milissegundos; `vad_threshold` fora de `flow`, sem faixa documentada (não testado).

## 3. Resultados offline (07/12/2026, Linux, Node 22.23.5)

| Verificação | Resultado |
| :- | :- |
| `npm test` (harness, sem rede) | **39 aprovados / 0 falhas** |
| `npm run test:vap` (paridade com o código da VAP, sem alterá-lo) | **6 aprovados / 0 falhas** |
| `npm run rehearse` (ensaio a seco de ponta a ponta, HTTP local) | **10/10 verificações OK** |
| Prettier e ESLint do repositório na pasta do harness | sem pendências |

Achados:
- **Pergunta canônica + resposta natural (classificador real da VAP):** "Sim.", "Pode marcar." e "Sim, pode marcar." ⇒ **ACEITO**; "Pode sim, perfeito." e "Uhum, fechado." ⇒ **REVISÃO** (lado seguro). Paráfrase da pergunta pelo agente ⇒ REVISÃO. A L1 medirá isso com fala real.
- **Opt-out preservado:** fala inteira "Não quero mais receber ligações." com histórico INCOMPLETO ⇒ `optOut = REQUESTED` (comportamento atual de `post-call-evaluation.ts`); opt-out pela ferramenta é marcado no laboratório na hora (preventivo).
- **Lacuna da profundidade (requisito da E4):** fala aninhada além de 8 níveis ⇒ a VAP hoje mantém `COMPLETE`; a regra conservadora exige `INCOMPLETE`. `analyze-with-vap` mostra a divergência em cada relatório real.
- **Amostra real da E2-V** passa pelo adaptador da VAP como `COMPLETE`/`TIMELINE`; ela já traz a chave `carrier_call_log` (nula no navegador) — candidata de correlação com a Twilio (C4).
- **Correlação e credenciais:** credencial desconhecida/curta/expirada/revogada ⇒ 401; credencial da tentativa A com a sessão de B ⇒ 403 (`SESSION_MISMATCH`); a mesma sessão em duas tentativas ⇒ 409 e quarentena das duas; relatório resolvido pelos próprios campos (`session_id`, `agent_id`, `metadata.vap_attempt`, CallSid), token só como conferência (`TOKEN_DISAGREES`).
- **Defeito encontrado e corrigido na autorrevisão:** nomes herdados do protótipo (`/tool/constructor`) resolviam manipulador e podiam devolver o estado interno a um chamador autenticado; corrigido com `Object.hasOwn` e teste de regressão (falha sem a correção, passa com ela).

## 4. Requisitos registrados para a E4 (Bloco 2)

1. **Profundidade:** qualquer estrutura do relatório não inspecionada por limite de profundidade torna o histórico **INCOMPLETO** (revisão humana; nunca aceite automático). Fechar antes da composição, com teste adversarial; limite recalibrável pelo C8.
2. **Opt-out:** o tratamento de integridade (inclusive o item 1) **nunca anula** opt-out explícito comprovado — fala inteira classificada como pedido ou ferramenta registrada.

## 5. Registros pendentes a consolidar na entrega do Bloco 1

- `PROJECT_STATUS.md`: merge da #186 (`59c0194`, árvore idêntica a `3a88abe`, só documentação); encerramento de #150–#155 como substituídas pela DEC-078 (branches preservadas); estado do Bloco 1 (preparação, ligações, resultados).
- `DECISIONS_LOG.md`: orçamento e ajustes do Bloco 1 (07/12/2026); requisitos da E4 (§4); decisões que os resultados exigirem (agente temporário × outra forma, correlação, autenticação do relatório).
- `AI_WORKLOG.md`: preparação, execução e resultados.
- `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md`: resultado do Bloco 1 e ajustes do desenho do Bloco 2.
- Esta pasta: evidência anonimizada e documento de resultados (C1–C10 classificadas `REAL`/`DOC`/`HIPÓTESE`/`LACUNA`, avaliação dos critérios da Media Bridge).
