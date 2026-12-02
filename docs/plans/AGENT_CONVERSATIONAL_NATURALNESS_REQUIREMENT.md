# Requisito futuro — Naturalidade conversacional nas configurações do agente

**Status:** REQUISITO APROVADO PELO OPERADOR (30/11/2026) — **NÃO IMPLEMENTADO, NÃO AUTORIZADO PARA IMPLEMENTAÇÃO.** Registrado durante a PR #184 (E2 simplificada, DEC-077) apenas como planejamento de produto; nenhuma tela, contrato, migration ou chamada à Millis foi alterada por este documento.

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
| Duração máxima | `session_timeout.max_duration` | campo presente | A validar |
| Encerramento pelo agente | `flow.agent_terminate_call` | campo presente; comportamento não medido | A validar |
| Atraso de resposta | `flow.response_delay` | campo presente (nulo) | **A validar** (unidade, faixa e efeito) |
| Preenchimento automático | `flow.auto_fill_responses` | campo presente (nulo) | **A validar** (formato, idioma pt-BR, interação com ferramentas) |
| Sensibilidade de detecção de voz | `vad_threshold` | campo presente (nulo) | **A validar** (faixa e efeito em telefonia 8 kHz) |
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
