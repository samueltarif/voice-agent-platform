# Requisito futuro — Naturalidade conversacional nas configurações do agente

**Status:** REQUISITO APROVADO PELO OPERADOR (30/11/2026; parâmetros de voz e do LLM acrescentados em 07/12/2026, DEC-080, §8) — **NÃO IMPLEMENTADO, NÃO AUTORIZADO PARA IMPLEMENTAÇÃO.** Registrado durante a PR #184 (E2 simplificada, DEC-077) apenas como planejamento de produto; nenhuma tela, contrato, migration ou chamada à Millis foi alterada por este documento.

Relacionados: [`AGENT_STUDIO.md`](../AGENT_STUDIO.md) §2.2 e §2.8 · [`COST_MODEL.md`](../COST_MODEL.md) · [`architecture/E2V_RESEARCH_AND_VALIDATION.md`](../architecture/E2V_RESEARCH_AND_VALIDATION.md) · [pesquisas E2-V](../research/e2v/README.md) · DEC-076 (Millis conduz a conversa) · DEC-077.

## 1. Objetivo

Permitir que o cliente ajuste, na futura interface de configuração do agente (E3+), como o agente **soa e se comporta no turno da conversa**, aproveitando os **recursos nativos da Millis** (DEC-076: a Millis conduz STT, LLM, TTS, interrupções e inatividade; a VAP guarda segurança, dados e operações). A VAP não reimplementa a condução de turno.

## 2. Configurações aprovadas

| Grupo | O que o cliente ajusta |
| :- | :- |
| Velocidade e ritmo da fala | velocidade da voz; ritmo/entonação quando o provedor de voz permitir |
| Tempo de resposta e pausas | atraso antes de responder; tolerância a pausas do interlocutor antes de considerar o turno encerrado |
| Sensibilidade às interrupções | se o interlocutor pode interromper; quão fácil é interromper; manter ou descartar a fala interrompida |
| Preenchimento de silêncios | frases curtas enquanto uma ferramenta executa ou o LLM demora; aviso de inatividade |
| Perfis prontos | **Calmo**, **Natural** (padrão) e **Dinâmico** — combinações dos parâmetros acima |
| Configurações avançadas | acesso direto aos parâmetros, com faixas seguras e aviso de impacto |
| Prévia de voz com custo | ouvir uma frase de exemplo antes de salvar, com indicação do custo da prévia e do custo estimado por minuto |

## 3. Parâmetros nativos da Millis — comprovado × sujeito a validação

Classificação pela evidência de 27/11/2026 (E2-V). **Campo "presente"** = aparece no `agent_config` ecoado no relatório real anonimizado (`E2V_SESSION_REPORT_SAMPLE.anonymized.json`) ou nas pesquisas; isso prova que o campo existe, **não** o seu efeito.

| Configuração | Parâmetro Millis | Evidência | Situação |
| :- | :- | :- | :- |
| Interrupção permitida | `flow.interruption.allowed` | ✓ efeito observado (exp. 5: `clear` e fala do agente interrompida) | **Comprovado** |
| Manter fala interrompida | `flow.interruption.keep_interruption_message` | ✓ efeito observado (exp. 5: "Você ainda" mantido no histórico) | **Comprovado** |
| Aviso de inatividade | `flow.inactivity_handling.idle_time`, `.message` | ✓ aviso e retomada (exp. 4–5) | **Comprovado** (repetição do aviso: a validar) |
| Encerramento por silêncio | `session_timeout.max_idle`, `.message` | ✓ encerra; `call_status: "timeout"` (exp. 5) | **Comprovado** (relação com o aviso: hipótese, 1 sessão) |
| Duração máxima | `session_timeout.max_duration` | campo presente; aceito na criação de agentes (E2-V2, 07/12) | Aceito pela API; efeito a validar |
| Encerramento pelo agente | `flow.agent_terminate_call` | aceito na criação (E2-V2 L2); `agent-ended` **não observado** | A validar |
| Atraso de resposta | `flow.response_delay` | OpenAPI: `{generic_delay}` em ms; 700 ms e 100 ms aceitos pela API (E2-V2 L2/L3) | Formato **DOC**, aceitação **REAL**; efeito acústico **a validar** |
| Preenchimento automático | `flow.auto_fill_responses` | OpenAPI: `response_gap_threshold` (ms) + frases; aceito pela API (E2-V2 L3) | Formato **DOC**, aceitação **REAL**; fala efetiva **não verificada** |
| Sensibilidade de detecção de voz | `vad_threshold` | campo presente (nulo); fora de `flow` e sem faixa documentada; **não testado** na E2-V2 | **A validar** (faixa e efeito em telefonia 8 kHz) |
| Quem fala primeiro / 1ª fala | `flow.user_start_first`, `first_message` | `first_message` observado; `user_start_first` presente | 1ª fala comprovada; `user_start_first` a validar |
| Velocidade/ritmo da voz | `voice.settings` (por provedor, ex.: ElevenLabs) | campo presente (nulo); conteúdo depende do provedor | **A validar** (campos aceitos por provedor) |
| Voz | `voice.provider`, `voice.voice_id`, `voice.model` | provedor e voz observados | Comprovado (escolha de voz); modelo a validar |
| Estilo do LLM | `llm.model`, `llm.temperature` | observados | Comprovado (aceitos); efeito na naturalidade a avaliar |
| Prévia de voz | — | nenhuma API de prévia identificada na Millis | **A validar** (pode exigir síntese direta no provedor de voz) |
| Custo | preço por minuto (Millis + STT + LLM + TTS) | documentado nas pesquisas; relatório real traz `cost_breakdown` em créditos | Conversão crédito → moeda **a validar** (COST_MODEL) |

Notas:
- `response_mode: strict` **não** garante texto literal (E2-V); não é controle de naturalidade nem de segurança.
- Eventos `pause`/`unpause`/`start_answering` existem só no WebSocket nativo (não no WSS direto da Twilio): não servem de base para configuração na arquitetura direta.

## 4. Restrições de produto (a respeitar quando for implementado)

- Os perfis e parâmetros **não podem** alterar as proteções da E2 (DEC-077): pergunta canônica de confirmação lida literalmente antes de qualquer reserva; opt-out; barreira de discagem; revisão humana.
- Preenchimento de silêncio **não pode** anunciar resultado de ferramenta ainda não devolvido (ex.: "já marquei").
- Toda prévia de voz que gere custo exige indicação prévia do valor e consentimento; nenhuma prévia em ambiente sem orçamento aprovado.
- Parâmetros "a validar" ficam ocultos ou marcados como experimentais até uma validação real autorizada (com custo aprovado) comprovar o efeito.
- Alterações ficam versionadas na configuração do agente (DEC-028), como as demais.

## 5. Validação necessária antes de implementar

1. Sessões controladas (autorizadas, com custo aprovado) variando `response_delay`, `auto_fill_responses`, `vad_threshold`, `voice.settings` e `interruption`, em telefonia real (WSS direto), medindo latência e interrupções espúrias.
2. Confirmar os campos de `voice.settings` aceitos por provedor de voz.
3. Definir os valores dos perfis Calmo/Natural/Dinâmico a partir das medições.
4. Definir a prévia de voz (provedor, custo, limites) e a conversão de créditos.

## 6. Achados da validação telefônica E2-V2 (07/12/2026)

Fonte: [`docs/research/e2v2/E2V2_RESULTS.md`](../research/e2v2/E2V2_RESULTS.md) §2 (C10) e §5. **Continua não autorizado para implementação.**

**Feedback do operador:**
- **Voz "Ana":** sonolenta, pouco envolvente; a ligação foi encerrada antecipadamente.
- **Voz "Diego":** melhor no geral (velocidade, menos pausas excessivas), porém:
  - alterna momentos naturais e robóticos;
  - tem aumentos bruscos de volume;
  - perguntas soam como afirmações;
  - algumas palavras pouco inteligíveis;
  - dificuldade em capturar o telefone;
  - abordagem inicial de atendimento receptivo, e não de prospecção ativa.

As causas (TTS, LLM, prompt, telefonia a 8 kHz, STT) **não** foram isoladas. Não há conclusão entre os perfis de 100 ms e 700 ms. Aceitar a configuração não prova que ela é aplicada nem que é melhor.

**Requisitos acrescentados para o futuro Agent Studio:**

| Requisito | Situação |
| :- | :- |
| Escolha de voz | Suportado (provedor e `voice_id`); qualidade por voz **a avaliar** |
| Prévia de voz | Sem API de prévia identificada na Millis — **a validar** |
| Ritmo e velocidade | `voice.settings` por provedor — **a validar** |
| Atraso de resposta | Aceito pela API — efeito **a validar** |
| Entonação e expressividade (perguntas com entonação de pergunta) | **A validar** (voz, modelo de TTS e texto gerado) |
| Estabilidade de volume | **A validar** (ocorrências relatadas) |
| Pronúncia em português brasileiro (palavras pouco inteligíveis, números de telefone) | **A validar** |
| Pausas naturais | **A validar** |
| Interrupções | Comprovado (E2-V, WebSocket); em telefonia, só aceito |
| Silêncio e encerramento | Aviso e `max_idle` comprovados; `timeout` observado em telefonia |
| Preenchimento de espera | Aceito pela API — fala efetiva **não verificada** |
| Perfis configuráveis (Calmo/Natural/Dinâmico) | Valores dependem das validações acima |
| Compatibilidade e custo por provedor | Custo observado: Millis US$ 0,077–0,101 por minuto conectado (vozes testadas); **a validar** por voz e modelo |

**Fala da confirmação de agenda:** separar a representação técnica (data absoluta, fuso, revisão da oferta, opção, sempre no backend) da fala, que deve ser objetiva (ex.: "Então, podemos marcar para quarta-feira, às dez da manhã?"), sem ler ano, minutos redundantes, identificador de fuso ou GMT. A confirmação continua inequívoca e determinística, inclusive com ambiguidade de datas, sem flexibilizar a correspondência. Como isso altera o texto da pergunta canônica (DEC-077), **exige decisão do operador**.

## 7. Marcos de entrega (ajuste de 07/12/2026, 14h40)

Nenhum requisito fica sem marco, e nenhum parâmetro não comprovado é exposto como funcionalidade garantida.

| Marco | O que entra |
| :- | :- |
| **Bloco 2** (B2-4, sem implementação autorizada ainda) | Só controles **comprovados**: escolha de voz (sem prévia), primeira fala, interrupção, aviso de inatividade e `max_idle`, duração máxima como limite de segurança. Atraso de resposta e preenchimento de espera só como configuração **experimental oculta** ao cliente |
| **Bloco 3** (validações complementares, cada rodada autorizada e orçada) | Validação do efeito de atraso de resposta, preenchimento de espera, `voice.settings` e `vad_threshold`; avaliação comparativa de vozes e perfis com critérios definidos antes; investigação de entonação, volume e pronúncia (voz, modelo de TTS, texto gerado); efeito da interrupção em telefonia |
| **Antes do piloto comercial (Gate B)** | Perfis Calmo/Natural/Dinâmico definidos a partir das medições e expostos; voz padrão aprovada pelo operador; critério de aceitação da naturalidade; prévia de voz e custo por provedor exibidos antes do uso; somente parâmetros comprovados visíveis ao cliente |

Referência cruzada: `docs/plans/DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8.6.

## 8. Parâmetros de voz e do LLM no Agent Studio (DEC-080, 07/12/2026, 16h39)

**Origem:** observação do operador no painel da Millis, que oferece configurações distintas de **Voice Model** e **Temperature**. **Continua não autorizado para implementação**; nenhum teste pago novo foi feito para esta seção.

**Classificação da evidência:**
- **Comprovado:** usado nas ligações reais da E2-V2 ou observado no relatório real.
- **Documentado:** previsto na OpenAPI da Millis (`https://api-west.millis.ai/openapi.json`, consultada em 07/12/2026), sem efeito medido.
- **Não validado:** sem documentação na Millis ou sem teste. Um parâmetro nativo da ElevenLabs **não** é presumido disponível pela API da Millis.

| Parâmetro | Campo na Millis | Evidência | Observação |
| :- | :- | :- | :- |
| Provedor de voz | `voice.provider` (obrigatório) | **Comprovado** | Valores documentados: `elevenlabs`, `openai`, `cartesia`, `deepgram`, `rime`, `neets`, `openai_realtime`, `dubverse`, `orpheus`, `sesame`, `kokoro`, `sarvam`, `hume` |
| Escolha da voz | `voice.voice_id` (obrigatório) | **Comprovado** (vozes "Ana" e "Diego") | Qualidade por voz **a avaliar** (§6) |
| Modelo de síntese (Voice Model) | `voice.model` (texto, opcional) | **Documentado**; não enviado pelo harness (padrão da Millis nas ligações) | A descrição da OpenAPI cita para a ElevenLabs `eleven_turbo_v2_5`, `eleven_v3_conversational`, `eleven_v4` e `eleven_v4_turbo`. O operador escolheu `eleven_multilingual_v2` no painel **depois** dos experimentos; o efeito desse modelo **não foi medido**, e os problemas anteriores **não** lhe são atribuídos |
| Estabilidade (Stability) | `voice.settings` (objeto livre) | **Documentado** só como exemplo ("ElevenLabs stability"), sem nome exato de campo nem faixa | **Não validado**: nome, faixa, aceitação e efeito |
| Similaridade (Similarity) | — | **Não validado** (não citado pela Millis) | Existe na API nativa da ElevenLabs; não presumir que a Millis repasse |
| Expressividade (Style Exaggeration) | — | **Não validado** (não citado pela Millis) | Idem |
| Velocidade da fala (Speed) | `voice.settings` | **Documentado** só para Deepgram Aura-2 (0,7–1,5); **não validado** para ElevenLabs | Pode depender do modelo de síntese |
| Temperatura do LLM | `llm.temperature` (número, padrão 0,0) | **Documentado**; observado no `agent_config` ecoado | Parâmetro **do LLM** (variação das respostas), tratado **separadamente** da síntese de voz; efeito na naturalidade **não medido** |
| Controle de volume | — | **Não validado** (sem campo documentado) | Só se for suportado; relacionado às variações bruscas de volume relatadas |
| Prévia de voz | — | **Não validado** (sem API de prévia na Millis) | Pode exigir síntese direta no provedor, com custo informado antes (§4) |
| Compatibilidade, latência e custo por modelo e provedor | `cost_breakdown` no relatório | Custo por minuto **comprovado** só para as vozes testadas (§6) | Compatibilidade de cada parâmetro por modelo **não validada** |

**Voz "Diego" (feedback do operador):**
- boa naturalidade em alguns momentos;
- variações bruscas de volume;
- expressividade excessiva.

A causa não foi isolada (§6). **Investigação futura:** verificar se a combinação de modelo de síntese, estabilidade e expressividade reduz essas oscilações sem perder naturalidade. A investigação só ocorre em rodada real autorizada e orçada. Até lá, nenhum desses parâmetros é exposto como funcionalidade garantida.

**Marcos preservados (§7 e `DEVELOPMENT_BLOCKS_E2V2_E3_E6.md` §8.6):**

| Marco | O que entra |
| :- | :- |
| Bloco 2 | Provedor e voz já comprovados; modelo de síntese, `voice.settings` e temperatura só como configuração **experimental oculta**, se entrarem |
| Bloco 3 | Validação de aceitação e efeito de modelo, estabilidade, expressividade, velocidade e temperatura; avaliação comparativa de vozes |
| Antes do piloto comercial (Gate B) | Expor ao cliente só o que for comprovado, com prévia e custo antes do uso |
