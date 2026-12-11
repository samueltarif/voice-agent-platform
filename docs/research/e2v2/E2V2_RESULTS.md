# E2-V2 — Relatório técnico consolidado do Bloco 1 (validação telefônica)

> **Data:** 07/12/2026 · **Decisão de origem:** DEC-078 · **Branch:** `exp/e2v2-telephony` (harness no HEAD `45d8928`) · **Base:** `main` `59c0194`
> **Escopo desta consolidação:** técnico e documental. Não inicia o Bloco 2, não implementa correções, não faz ligações nem consome créditos, não altera agentes existentes, não faz merge.
> **Fontes:** `E2V2-Evidencias.zip` do operador (SHA-256 `daea18b6…870d`), consolidação escrita do operador (07/12/2026, 13:44) e leitura dirigida do código da `main`. Evidência sanitizada: [`evidence/E2V2_EVIDENCE_SANITIZED.json`](evidence/E2V2_EVIDENCE_SANITIZED.json). Os relatórios brutos (`raw/`) ficaram só no computador do operador e **não** foram recebidos nem versionados.

> **Encerramento formal (07/12/2026, 16h39 — DEC-080):** Bloco 1 **encerrado com as ressalvas e lacunas registradas** neste relatório. **Não** é aprovação comercial nem validação telefônica completa da VAP. Custo oficial: **US$ 1,34**. O modelo de voz `eleven_multilingual_v2` foi escolhido pelo operador no painel **depois** dos experimentos; nenhum achado deste relatório é atribuído a ele.

> **Ajustes de 07/12/2026, 14h40 (revisão do operador):** redação de correlação e opt-out precisada; organização do Bloco 2, critérios transversais, marcos de naturalidade e gates do Bloco 3 detalhados em `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8–§11; procedimento seguro de fixtures em `experiments/e2v2-telephony/FIXTURES.md`. A avaliação técnica do operador é favorável à continuidade da arquitetura direta.

Classificação usada: **REAL** = observado nas ligações deste bloco · **DOC** = só documentação do fornecedor · **HIPÓTESE** = inferência ainda não comprovada · **LACUNA** = não observado ou inconclusivo.

## 1. Execução

| Tentativa | Roteiro previsto | O que ocorreu (evidência) | Twilio | Millis | Custo registrado |
| :- | :- | :- | :- | :- | -: |
| **L1** | Prospecção Qualitec (Camila), fluxo completo | Voz "Ana"; operador encerrou em 27 s; 3 mensagens; nenhuma ferramenta | `completed`, 27 s | `user-ended` | US$ 0,10 |
| **L5** (contingência) | Persona da L1 | Voz "Diego"; 201 s; coleta parcial (1 envio); sem horários | `completed`, 201 s | `user-ended` | US$ 0,57 |
| **L2** | Opt-out + encerramento pelo agente + 1ª entrega do relatório com 500 | Consulta de horários e **pedido de agendamento** (opção 1); **nenhum opt-out registrado** (não confirmado se o pedido foi feito); encerramento pelo usuário | `completed`, 126 s | `user-ended` | US$ 0,41 |
| **L3** | Falha técnica, interrupção, silêncio, relatório lento | Consulta com `TECHNICAL_ERROR`, nova consulta com oferta; encerramento por silêncio | `completed`, 69 s | `timeout` | US$ 0,26 |
| **L4a** | Não atendida | Erro TLS (`SELF_SIGNED_CERT_IN_CHAIN`) na origem antes da discagem; agente criado e excluído; sem `CallSid` | — | — | US$ 0,00 |
| **L4b** | Não atendida | Não atendida | `no-answer`, 0 s | sem relatório | US$ 0,00 |

Limpeza: 6/6 agentes temporários excluídos (HTTP 200); credenciais de todas as tentativas revogadas; operador confirmou ausência de agente remanescente e de ligação em curso, túnel, laboratório e variáveis encerrados, Docker desligado.

### 1.1 Custos — registros originais e critérios de apuração

| Critério | Valor | Observação |
| :- | -: | :- |
| **Registro do laboratório** (`budget-ledger`, oficial do bloco) | **US$ 1,34** | Arredondamento a centavos **por componente** (Twilio e Millis separadamente) em cada tentativa |
| Soma exata dos componentes registrados | US$ 1,3332 | Twilio 0,6850 + Millis 0,6482 |
| Twilio — preço da API (`price` da chamada) | US$ 0,5967 (L5, L2, L3) | L1 sem preço disponível na leitura |
| Twilio — diferença de saldo | L2 0,2121 · L3 0,1414 | L1 e L5 sem leitura completa de saldo |
| **Estimativa (HIPÓTESE)** com o fator saldo/preço observado | **≈ US$ 1,36** | Ver abaixo |

- Na L2 e na L3, diferença de saldo ÷ preço da API = **1,0664** (idêntico nas duas). Aplicado ao preço da L5 (0,2652), dá **0,2828**, exatamente a queda de saldo entre o fim da L5 e o início da L2. Isso indica que o débito da L5 foi lançado depois da leitura de saldo. O registro do laboratório usou o preço da API para a L5 (0,2652) e o valor de 1 minuto da API para a L1 (0,0663).
- Se o fator valer também para a L1 e a L5, o Twilio registrado está subestimado em ≈ US$ 0,022. Causa do fator (impostos ou tarifas): **HIPÓTESE**.
- Taxas observadas: Twilio ≈ US$ 0,0663/min pela API, por minuto iniciado (EUA → celular BR), ≈ US$ 0,0707/min pelo saldo. Millis US$ 0,077–0,101 por minuto conectado. Total US$ 0,17–0,23 por minuto conectado. Os valores mais altos vêm das ligações curtas (L1 com 27 s, L3 com 69 s), por causa do arredondamento por minuto da Twilio.
- Orçamento autorizado US$ 5,00, interrupção em US$ 4,00, teto de US$ 1,50 por ligação: nenhum limite atingido; maior ligação US$ 0,57; nenhuma pendência.
- O campo `source` do registro aparece como `DIFEREN├çA`: é a leitura em CP850 de "DIFERENÇA" (console do Windows). Está preservado como gravado.

### 1.2 Tempos observados (REAL, n = 4 atendidas)

- Toque até atender: 8–15 s.
- **Relatório recebido 2,0–2,9 s depois do `completed` da Twilio.**
- Duração da Millis = duração da Twilio + 0,3 a 2,0 s.

## 2. Matriz C1–C11

| # | Capacidade | Evidência | Classificação | Limitações e conclusão |
| :-: | :- | :- | :- | :- |
| C1 | Relatório pós-chamada pelo canal telefônico | 4/4 ligações atendidas com relatório; chaves de topo iguais nas 4; nenhuma chave desconhecida | **REAL** | Recuperação alternativa (`GET /call-logs`) só exercitada na L4b, não atendida: HTTP 200 e zero sessões. **Recuperação de relatório de ligação atendida: LACUNA** |
| C2 | Entrega: reentrega e duplicidade | L2: 1ª entrega com HTTP 500, nenhuma reentrega em 420,9 s. L3: resposta lenta (35 s), nenhuma reentrega em 420,9 s. Sem duplicidade | **REAL** (janela observada) / reentrega **LACUNA** | Não se conclui que a Millis nunca reenvia. Requisitos: recuperação independente, processamento durável, idempotência, reconciliação e revisão humana quando faltar evidência |
| C3 | Estados de encerramento | Millis: `user-ended` (L1, L5, L2) e `timeout` (L3). Twilio: `initiated`, `ringing`, `in-progress`, `completed`, `no-answer`, todos com assinatura válida e `CallSid` conferido | **REAL** (estados citados) | `agent-ended` **não observado** (nenhum opt-out registrado na L2; o encerramento foi `user-ended`). Demais estados: só **DOC** |
| C4 | Correlação tentativa ↔ sessão | L1 por `agent_id`, sem ferramentas e portanto sem sessão vinculada. L5, L2 e L3 por `session_id` e `agent_id`. Token concordante nas 4. CallSid persistido pela VAP a partir da criação e conferido nos status da Twilio | **REAL** (via agente temporário + sessão + token + CallSid persistido) | Relatórios sem `CallSid`, com `call_id` vazio, `metadata` vazio e `carrier_call_log` nulo; os `<Parameter>` do `<Stream>` não apareceram. **Correlação direta Twilio ↔ Millis: não observada nas amostras (LACUNA)**; isso não prova que ela não exista. O `agent_id` do agente exclusivo foi a única âncora quando não houve ferramenta (L1). `extra_prompt_webhook` (só L1): nenhuma chamada autenticada recebida (registro do laboratório não enviado) |
| C5 | Agente temporário | 6/6 criados (HTTP 200) e excluídos (HTTP 200), inclusive L4a; L4a/L4b sem custo da Millis | **REAL** | Latência de criação não medida; limites de quantidade não testados |
| C6 | Ferramentas autenticadas por tentativa | 5 chamadas reais admitidas (L5 coleta; L2 consulta e pedido; L3 2 consultas), com credencial da tentativa no cabeçalho e sessão vinculada; 0 recusas | **REAL** (caminho positivo) | Recusas (credencial inválida, cruzamento, ambiguidade) só validadas no harness offline: **não** observadas em telefonia |
| C7 | Autenticação do relatório | Query válida nas 4. **Cabeçalho configurado só na L1** (`session_data_webhook` objeto) e recebido válido. L5, L2 e L3 usaram a variante texto, sem cabeçalho: "ausente" era o **esperado** | Query **REAL** (4/4) · Cabeçalho **REAL** (1/1 configurado) | Correção à leitura "cabeçalho inconsistente": o cabeçalho chegou em todas as ligações em que foi configurado, mas a amostra é 1. Não declarar suporte garantido nem ausência. Manter token por tentativa e proteções de correlação |
| C8 | Estrutura e profundidade | Profundidade máxima 6 (L5, L2, L3) e 4 (L1); 0 caminhos não inspecionados; 0 textos fora de `content`; 0 chaves desconhecidas | **REAL** (n = 4) | Requisito conservador mantido para estruturas profundas ou desconhecidas |
| C9 | Não atendida | L4b: `no-answer`, 0 s, preço nulo, saldo inalterado, Millis US$ 0,00, nenhum relatório em 90 s, histórico com 0 sessões | **REAL** (cenário único) | Sem conclusão para ocupado, recusa, caixa postal ou falha de rede |
| C10 | Naturalidade | Perfis BASE, A (`response_delay` 700 ms) e B (100 ms + `auto_fill_responses`) aceitos pela API na 1ª tentativa; feedback do operador (§5) | Aceitação **REAL** · efeito acústico **LACUNA** | Aceitar configuração não prova aplicação nem superioridade perceptiva; sem avaliação comparativa A × B; `vad_threshold` não testado |
| C11 | Coleta comercial estruturada | L5: 1 envio; nome, empresa, cargo, e-mail, produtos (PRESSÃO) e necessidade aceitos estruturalmente; telefone recusado (`INVALID_MOBILE`) | Validação estrutural **REAL** · exatidão **LACUNA** | O e-mail capturado **diverge** do roteiro fictício: validação estrutural não prova exatidão semântica. Sem coleta completa nem reunião. A evidência do harness mostrava o domínio do e-mail mascarado; foi omitido na anonimização e vira requisito (§8) |

## 3. Relatórios reais pelo código da VAP (análise local do operador)

Executada pelo operador com `tools/analyze-with-vap.mjs` sobre os relatórios brutos locais. **Não reproduzida aqui** (brutos não recebidos).

| Tentativa | Integridade | Ordenação | Ocorrência | Agendamento | Fim |
| :- | :- | :- | :- | :- | :- |
| L1 | COMPLETE | TIMELINE | — | NONE | UNKNOWN |
| L5 | COMPLETE | UNKNOWN | `FUNCTION_CALLS_MISMATCH` | NONE | UNKNOWN |
| L2 | COMPLETE | UNKNOWN | `FUNCTION_CALLS_MISMATCH` | **REVIEW / ORDERING_UNKNOWN** | UNKNOWN |
| L3 | COMPLETE | UNKNOWN | `FUNCTION_CALLS_MISMATCH` | NONE | TIMEOUT_UNSPECIFIED |

Leitura dirigida do código, confirmando e delimitando:

- **Fim `user-ended` → `UNKNOWN`: confirmado no código.** `endReasonOf` (`packages/integrations/src/millis/millis-session-report-adapter.ts`) só mapeia `error_message` → `ERROR` e `timeout` → `TIMEOUT_UNSPECIFIED`. O resto vira `UNKNOWN`, porque até a #184 só `timeout` tinha sido observado.
- **`FUNCTION_CALLS_MISMATCH`: causa NÃO determinada.**
  - O que se pode afirmar: `checkFunctionCalls` (`millis-session-report-consistency.ts`) acusa divergência por quantidade, nome ou argumentos. Nas 3 amostras, a contagem bate (mensagens `tool` × `function_calls`: 1/1, 2/2, 2/2). O nome bruto é usado nas duas listas, então o mapa de nomes não é a causa. Restam **argumentos** ou alinhamento por posição.
  - **HIPÓTESE principal:** o harness ativou `include_metadata: true` nas ferramentas, ao contrário da amostra da E2-V, que bateu. Isso pode acrescentar chaves a `function_calls[].params` que não existem nos argumentos do `chat`.
  - Hipóteses secundárias: diferença de tipo ou codificação de argumentos; argumentos vazios representados de forma diferente.
  - Diagnóstico sugerido para o Bloco 2: comparar **só as chaves** (sem valores) dos argumentos do `chat` e dos `params` nos 4 relatórios brutos locais.
- **L2 → revisão:** comportamento conservador correto nessa análise local. Ordem desconhecida impede reserva automática. **Não** é uma execução completa da VAP em produção, e a pergunta canônica não pôde ser verificada sem o bruto.

### 3.1 Diagnóstico B2-0 das fixtures (11/12/2026, DEC-084)

Executado pelo operador no Windows com `tools/diagnose-fixtures.mjs` sobre as quatro fixtures da revisão 4. Saída só estrutural, revisada pelo coordenador; os arquivos ficaram inalterados.

| Caso | Mensagens / profundidade | Chamadas (resultados) | VAP | Categorias |
| :- | :- | :- | :- | :- |
| L1 | 3 / 4 | 0 | COMPLETE · TIMELINE · LEAD_HANGUP (OBSERVED) | — |
| L2 | 19 / 6 | 2 (2) | COMPLETE · UNKNOWN · LEAD_HANGUP | `EXTRA_PARAMS` |
| L3 | 15 / 6 | 2 (2) | COMPLETE · UNKNOWN · TIMEOUT_UNSPECIFIED | `EXTRA_PARAMS`, `DUPLICATE_CALL` (regra anterior) |
| L5 | 25 / 6 | 1 (1) | COMPLETE · UNKNOWN · LEAD_HANGUP | `EXTRA_PARAMS` |

Nos quatro casos:
- 19 chaves de topo, nenhuma fora do vocabulário;
- nenhum campo desconhecido;
- nenhuma chamada sem fechamento, resultado sem par ou id duplicado;
- quantidade e sequência de nomes iguais;
- `session_id` injetado igual à sessão.

**Comprovado (REAL, n = 3 relatórios, 5 chamadas):**
- a **única** diferença estrutural entre `chat` e `function_calls` é a chave `metadata`, presente **somente** em `function_calls[].params`, em todas as chamadas;
- os argumentos comerciais comuns têm tipos e valores iguais.

**Origem — fortemente sustentada, não confirmada por experimento controlado:**
- o laboratório configurou `include_metadata: true` em todas as ferramentas (`experiments/e2v2-telephony/src/agent-spec.mjs`, configuração versionada: REAL);
- a documentação da Millis descreve o campo como inclusão de metadados na requisição do webhook (DOC);
- a amostra da E2-V, sem essa configuração, não tinha `metadata` nos `params` (REAL).
- Falta uma ligação com `include_metadata` desligado para fechar a relação causal.
- A equivalência semântica de `metadata` **não** é declarada, e o resultado não é generalizado para todos os relatórios da Millis.

**`DUPLICATE_CALL` na L3:** era repetição legítima, não duplicidade.
- **Evidência:** duas chamadas com ids próprios e dois resultados; listas do mesmo tamanho; o registro do laboratório mostra uma consulta com `TECHNICAL_ERROR` seguida de nova consulta com oferta.
- **Correção da regra:** `DUPLICATE_CALL` passa a exigir **excedente** idêntico numa das listas (tamanhos diferentes). A repetição legítima não é marcada, e nada é deduplicado.
- **Limitação:** o diagnóstico não compara o conteúdo dos resultados. A distinção usa ids, pareamento e quantidade.

**Encaminhamento (opção A, DEC-084):**
- os agentes temporários da B2-3 **não** devem ativar `include_metadata` nas ferramentas (a VAP não usa esse campo; a correlação é por agente exclusivo, sessão, token e CallSid);
- o adaptador continua conservador (opção C): `metadata` extra mantém `FUNCTION_CALLS_MISMATCH` e ordem `UNKNOWN`;
- a normalização (opção B) foi **rejeitada**, porque a irrelevância do conteúdo não é comprovável;
- a primeira ligação supervisionada com a configuração nova deve confirmar `TIMELINE`.

## 4. Opt-out

Nenhuma chamada à ferramenta de opt-out e nenhuma evidência de opt-out na análise local. O roteiro da L2 previa o pedido, mas a ligação seguiu para agendamento, e não está confirmado se a frase foi dita. **Validação telefônica do opt-out: LACUNA (inconclusiva).** As garantias offline continuam válidas, cobertas por teste do harness e da VAP:
- opt-out preventivo pela ferramenta;
- opt-out explícito preservado mesmo com histórico incompleto.

Validação supervisionada exigida antes de operação comercial (Bloco 3).

## 5. Naturalidade — feedback do operador (não atribuído a causa)

- **Voz Ana (L1):** sonolenta, pouco envolvente; ligação encerrada antecipadamente.
- **Voz Diego (L5):**
  - melhor percepção geral, velocidade mais agradável, menos pausas excessivas;
  - porém alterna momentos naturais e robóticos, tem aumentos bruscos de volume e perguntas com entonação de afirmação;
  - algumas palavras pouco inteligíveis; dificuldade na captura do telefone;
  - abordagem inicial com cara de atendimento receptivo, e não de prospecção ativa.
- Causas possíveis (TTS, LLM, prompt, telefonia a 8 kHz, STT) **não** foram isoladas. Não há conclusão sobre os perfis de 100 ms × 700 ms.

## 6. Critérios da Media Bridge (DEC-077, `E2V_RESEARCH_AND_VALIDATION.md` §7)

| Critério | Avaliação |
| :- | :- |
| (a) exigência regulatória ou contratual de transcrição em tempo real ou prova de reprodução | Nenhuma identificada — **não acionado** |
| (b) opt-out falado não registrado, ou reserva sem aceite | Nenhuma reserva confirmada; nenhum opt-out registrado e não confirmado se foi pedido — **não acionado, inconclusivo** |
| (c) relatório ausente ou atrasado > 1%, ou sem conteúdo suficiente | Ausência e atraso: 4/4 em ≤ 3 s — **não acionado (n = 4)**. Conteúdo: 3/4 com ordem `UNKNOWN` (`FUNCTION_CALLS_MISMATCH`) — **inconclusivo até a investigação** |
| (d) taxa de revisão humana inviável | 1/1 intenção foi para revisão (ordem) — **inconclusivo** |

**Conclusão:** a conexão direta Twilio + Millis mostrou viabilidade técnica para telefonia, ferramentas autenticadas e relatórios. **Não foi demonstrada necessidade imediata de Media Bridge.** Reavaliar (c) e (d) depois de investigar o `FUNCTION_CALLS_MISMATCH`: se a causa for configuração do harness (`include_metadata`), é corrigível sem Media Bridge; se for inerente aos relatórios telefônicos, (c) e (d) voltam à decisão. Nada disto é aprovação comercial nem produção pronta.

**Reavaliação de (c) e (d) depois do diagnóstico B2-0 (11/12/2026, DEC-084):**
- **(c) Conteúdo:** os 3/4 relatórios com ordem `UNKNOWN` são explicados por `metadata` extra nos `params`. A causa estrutural é comprovada, a origem provável é configuração e a correção não exige Media Bridge. **Não acionado.**
- **(d) Taxa de revisão:** a única intenção em revisão (L2) decorre dessa mesma ordem `UNKNOWN`. Espera-se que caia com a opção A, mas a amostra é pequena (n = 1). **Não acionado; inconclusivo.**
- Twilio + Millis nativos continuam como arquitetura. Os critérios **não** são declarados definitivamente satisfeitos com quatro fixtures: voltam a ser medidos nas ligações supervisionadas.

## 7. Critérios de saída do Bloco 1 (proposta §5; plano §2.1)

| Critério | Situação |
| :- | :- |
| C1, C4, C5 e C6 REAL, ou lacuna com caminho fail-closed aceito pelo operador | C1, C5 e C6 **REAL**. C4 **REAL** pelo caminho agente exclusivo + sessão + token + CallSid persistido; a correlação direta Twilio ↔ Millis **não foi observada nas amostras** (LACUNA), com caminho fail-closed proposto (aceite do operador pendente) |
| Relatório em todas as ligações atendidas; formato compatível ou divergências listadas | **Atendido** (4/4). Divergências listadas: `FUNCTION_CALLS_MISMATCH` e mapeamento de fim |
| Correlação só no servidor | **Atendido** |
| Credencial por tentativa funcionando | **Atendido** no caminho positivo; recusas só offline |
| Custo dentro do limite; evidência sem segredo ou dado pessoal | **Atendido** (US$ 1,34 registrados; evidência sanitizada) |
| Documento de resultados com classificação e avaliação da Media Bridge | **Atendido** (este documento) |

**Avaliação:** os critérios de saída essenciais foram atendidos, **com ressalvas**. Continuam inconclusivos e passam para os Blocos 2 e 3 como requisitos de validação, sem serem declarados aprovados:
- opt-out telefônico;
- aceite canônico ponta a ponta;
- reentrega e recuperação do relatório;
- cabeçalho do relatório (n = 1);
- `agent-ended`;
- `extra_prompt_webhook`;
- efeito da naturalidade;
- coleta comercial completa.

**O encerramento formal do Bloco 1 depende de aprovação do operador.**

## 8. Requisitos identificados (para o planejamento; nada implementado)

1. **Relatórios (E4/E5):**
   - mapear `user-ended` (observado) e os estados documentados, sinalizando os não observados;
   - reconciliar `chat` × `function_calls` sem inventar ordem cronológica;
   - recuperação independente (consulta ao histórico por agente ou sessão) com processamento durável, idempotência por digest e reconciliação;
   - ausência ou dúvida ⇒ revisão humana;
   - fixtures anonimizadas representativas dos 4 relatórios reais.
2. **Correlação (E4):** agente temporário exclusivo por tentativa como âncora obrigatória enquanto nenhum identificador da Twilio for observado no relatório; `agent_id` e `CallSid` persistidos na tentativa; token por tentativa; vínculo de sessão.
3. **Profundidade (E4):** estrutura não inspecionada ⇒ INCOMPLETO. Conteúdo relevante não inspecionado bloqueia agendamento automático e novas discagens enquanto houver revisão pendente, **preservando opt-out inequívoco**.
4. **Opt-out:** garantias da E2 inalteradas; o pedido parte do interlocutor, a abordagem comercial é interrompida enquanto se esclarece um possível pedido, e o registro não depende do estado de encerramento; validação supervisionada em telefonia no Bloco 3 (validações complementares).
5. **Confirmação de agenda:**
   - separar a representação técnica do horário (data absoluta, fuso, revisão da oferta e opção, no backend) da fala conversacional (ex.: "Então, podemos marcar para quarta-feira, às dez da manhã?");
   - manter confirmação inequívoca e determinística, inclusive com datas ambíguas;
   - sem flexibilizar a correspondência nem aceitar respostas genéricas.

   Altera o texto da pergunta canônica (DEC-077), então **exige decisão do operador**. A despedida depois do pedido (`AMBIGUOUS`) segue pendente.
6. **Agente comercial (prospecção B2B Qualitec):**
   - apresentar-se como agente virtual em contato comercial; identificar a empresa e o motivo; pedir permissão para continuar;
   - investigar a necessidade; coletar nome, empresa, cargo, telefone, e-mail e interesse; confirmar dados críticos com naturalidade;
   - usar o telefone de destino conhecido pelo servidor mediante confirmação, sem pedir repetição;
   - registrar dados parciais sem marcá-los como completos; oferecer reunião com representante;
   - nunca afirmar reserva antes da confirmação do backend; respeitar recusas e opt-out.

   Separar voz, persona, nome do agente e configuração comercial. Não alterar o agente Qualitec original.
7. **Coleta de dados (produto):** validação no servidor; exatidão confirmada com o interlocutor; máscara que também oculte o domínio do e-mail na evidência; armazenamento por organização com finalidade e retenção (LGPD); nada em CRM externo antes da autorização de escrita.
8. **Naturalidade (Agent Studio):** incorporado a `docs/plans/AGENT_CONVERSATIONAL_NATURALNESS_REQUIREMENT.md` §6.
9. **Operação (Windows):**
   - `SELF_SIGNED_CERT_IN_CHAIN` resolvido com `NODE_USE_SYSTEM_CA=1` (Node 24), **mantendo a validação TLS**; nunca desativar a validação;
   - no `--import` do carregador TypeScript, usar barras normais no caminho.

## 9. Riscos residuais e bloqueadores

- **Riscos residuais:**
  - amostra pequena (4 atendidas, 1 voz por roteiro);
  - causa do `FUNCTION_CALLS_MISMATCH` desconhecida;
  - reentrega do relatório não observada;
  - token do relatório na URL;
  - histórico de STT e LLM não prova áudio reproduzido;
  - naturalidade abaixo do aceitável para prospecção, com causa desconhecida;
  - exatidão da coleta por voz (telefone e e-mail).
- **Dependências do Bloco 2:**
  - decisões do operador (§10);
  - fixtures a partir dos brutos locais do operador.
- **Bloqueadores de produção inalterados:**
  - NUM-0;
  - `SECURITY.md` §11;
  - Knowledge v2 OFF;
  - DEC-042;
  - integrações somente leitura;
  - nenhuma ligação pela plataforma.

## 10. Decisões pendentes do operador

1. Encerramento formal do Bloco 1 com as ressalvas do §7.
2. Aceite do caminho de correlação do §8.2 (o agente exclusivo por tentativa passa de provisório a obrigatório enquanto durar a lacuna).
3. Formato conversacional da confirmação de agenda (§8.5) e tratamento das despedidas depois do pedido.
4. Escopo da coleta de dados de qualificação no produto (§8.7).
5. Barreira de discagem concorrente universal na mesma organização, inclusive legada × legada.
6. Autorização do Bloco 2, na organização proposta em `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8.
