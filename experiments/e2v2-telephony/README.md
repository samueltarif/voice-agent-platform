# E2-V2 — harness de validação telefônica (Bloco 1, DEC-078)

> ⚠️ **Aviso:** este harness é **experimental** e fica **fora da execução normal da plataforma**: não faz parte do workspace pnpm, do CI nem dos gates de aplicação, e nada da VAP em produção depende dele. **Quando armado** (`E2V2_ARMED=SIM` + frase de confirmação + orçamento liberado), ele **cria agentes na Millis e faz ligações PAGAS pela Twilio**. Só use com autorização expressa e orçamento aprovado. As fixtures (`FIXTURES.md`) são geradas apenas localmente, sem rede.

Harness **isolado** (fora do workspace pnpm, sem dependências) para comprovar, com o mínimo de ligações supervisionadas, os contratos da conexão direta **Twilio `<Connect><Stream>` → Millis `twilio_inbound`** de que o Bloco 2 depende. Reaproveita o protótipo da E2-V (`exp/e2v-millis-native`: redação, registro de requisições, desenho do webhook) e não importa nada da VAP em tempo de execução (a VAP só é usada na **análise offline**).

> **Estado:** preparado em 07/12/2026 e usado nas ligações supervisionadas do Bloco 1 no mesmo dia (resultados em `docs/research/e2v2/E2V2_RESULTS.md`). Novas ligações exigem autorização expressa e orçamento (roteiro em [`RUNBOOK.md`](RUNBOOK.md)). Fixtures anonimizadas: [`FIXTURES.md`](FIXTURES.md).

## Capacidades (proposta do Bloco 1)

| # | Capacidade | Onde é observada |
| :-: | :- | :- |
| C1 | Relatório pós-chamada pela telefonia | `/session/report`; reserva `GET /call-logs` |
| C2 | Entrega: atraso, reentrega após 500/lentidão, duplicidade | L2 (`FAIL_500`), L3 (`SLOW`); digest |
| C3 | Valores reais de `call_status` | L1 `user-ended`, L2 `agent-ended`, L3 `timeout`, L4 não atendida |
| C4 | Correlação tentativa ↔ sessão | `session_id`, `agent_id` temporário, `<Parameter>` → `metadata`, CallSid em `carrier_call_log`, `extra_prompt_webhook` |
| C5 | Agente temporário (criar/usar/excluir) | `POST /agents`, `DELETE /agents/{id}` |
| C6 | Credencial por tentativa no cabeçalho das ferramentas | `x-vap-attempt-credential` |
| C7 | Autenticação do relatório além do token na URL | L1: `session_data_webhook` objeto com cabeçalho |
| C8 | Estrutura e profundidade reais do relatório | `report-inspect.mjs` |
| C9 | Ligação não atendida: cobrança e relatório | L4 |
| C10 | Naturalidade (exploratória) | L2 perfil A, L3 perfil B |
| C11 | Coleta estruturada de dados de qualificação, validada no servidor (L1 Qualitec) | `vap_record_lead_data`; `src/lead-data.mjs`; valores completos só em `runs/*/raw/lead-data.json` |

## Segurança

- **Portão de armamento** (`src/guard.mjs`): `E2V2_ARMED=SIM` + frase digitada + destino único autorizado + orçamento `ALLOWED`. Sem ele, os clientes da Twilio e da Millis recusam criar ou discar.
- **Orçamento** (`src/budget.mjs`): US$ 5 / parada em US$ 4 / US$ 1,50 por ligação; custo da ligação anterior precisa estar registrado; L5 exige justificativa.
- **Credenciais por tentativa** (`src/credentials.mjs`): ferramentas, relatório e status da Twilio com segredos distintos; laboratório guarda hash; expiram e são revogadas ao fim.
- **Correlação só no servidor** (`src/correlation.mjs`): credencial inválida, cruzamento entre sessões e sessão ambígua são recusados (quarentena).
- **Status da Twilio** com token por tentativa **e** `X-Twilio-Signature`.
- **Sem segredos em evidência**: redação por nome e por valor; corpos brutos só em `runs/*/raw/` (ignorados pelo Git).
- **Duração limitada**: `TimeLimit` da Twilio = `max_duration` da Millis.

## Comandos (sem custo)

```bash
npm test            # 110 testes do harness (sem rede); no Windows sem privilégio de link simbólico, 2 são pulados (contenção coberta por junctions)
npm run test:vap    # 22 testes de paridade com o código da VAP, das fixtures e do diagnóstico B2-0 (requer pnpm install na raiz)
npm run diagnose -- <pasta-runs>   # B2-0: diagnóstico estrutural das fixtures (FIXTURES.md §6)
npm run rehearse    # ensaio a seco de ponta a ponta em portas locais
node tools/plan.mjs L1
```

## L1 — prospecção B2B Qualitec (Camila)

Agente TEMPORÁRIO com a persona da Camila (contexto empresarial informado pelo operador; o agente Qualitec v4 publicado não é tocado). Conversa consultiva, uma pergunta por vez, sem inventar preço/especificação/prazo, respeitando recusa e interrupção. **Ordem obrigatória:** necessidade e dados ANTES dos horários; depois do pedido, a agente diz o texto devolvido e se despede na mesma fala. Dados fictícios (ficha no RUNBOOK); nada vai para CRM; nenhuma reunião real.

## Invariantes verificados contra a VAP (offline)

- Falas e pergunta canônica idênticas às de `scheduling-speech.ts`.
- Conversa da Camila com a coleta antes dos horários ⇒ aceite (`ACCEPTED`); pergunta nova depois do pedido ⇒ revisão.
- **Achado:** "Obrigado."/"Até logo." do lead depois do pedido são `AMBIGUOUS` no classificador atual ⇒ revisão (lado seguro); a L1 mitiga com despedida na mesma fala e operador sem responder.
- **Opt-out explícito comprovado é preservado mesmo com histórico incompleto** (comportamento atual de `post-call-evaluation.ts`, confirmado por teste).
- **Requisito da E4:** estrutura não inspecionada por limite de profundidade deve tornar o histórico INCOMPLETO. Hoje a VAP **não** aplica (teste documenta a lacuna); `analyze-with-vap` mostra a divergência em cada relatório real.
