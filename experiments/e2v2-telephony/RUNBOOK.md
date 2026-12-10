# E2-V2 — Roteiro operacional das ligações supervisionadas (Bloco 1, DEC-078)

> **Só execute com autorização expressa do operador para as ligações.** A preparação (07/12/2026) não autoriza discar. Orçamento aprovado: **US$ 5,00 no total, interrupção em US$ 4,00, teto de US$ 1,50 por ligação**. O harness recusa iniciar uma ligação se a margem não cobrir a reserva dela.
>
> Ambiente: Windows + PowerShell, Node.js 22.7 ou superior (o repositório usa 24.20.0), `pnpm install` feito na raiz do repositório, `cloudflared` instalado. Destino único: o seu celular verificado. Agente: sempre temporário, criado e excluído pelo harness (nunca o Qualitec v4).

## 0. Uma vez, antes do dia das ligações (sem custo)

```powershell
cd D:\voice-agent-platform-git            # ou a pasta do repositório
git fetch origin; git switch exp/e2v2-telephony; git pull
pnpm install --frozen-lockfile
cd experiments\e2v2-telephony
.\ps\E2V2-Preflight.ps1                    # testes + paridade com a VAP + ensaio a seco
winget install --id Cloudflare.cloudflared # se o preflight avisar que falta
```

**Aprendizados da execução de 07/12/2026 (Windows):**
- Se uma chamada ao fornecedor falhar com `SELF_SIGNED_CERT_IN_CHAIN` (proxy ou antivírus com certificado corporativo), defina `$env:NODE_USE_SYSTEM_CA = '1'` só nas janelas B e C (Node 24 usa então os certificados do Windows, **mantendo a validação TLS**) e remova ao final (`. .\ps\E2V2-Clear.ps1` remove `NODE_USE_SYSTEM_CA` desde 10/12/2026). **Nunca** desative a validação TLS (`NODE_TLS_REJECT_UNAUTHORIZED` e similares).
- No `--import` do carregador TypeScript (§5), use barras normais no caminho (`./packages/database/src/test-support/typescript-source-loader.mjs`).

Escolha uma **voz não premium** no painel da Millis (o TTS premium custou ~3× na E2-V) e anote `provider` e `voice_id`.

## 1. Abrir a sessão (3 janelas do PowerShell, todas em `experiments\e2v2-telephony`)

| Janela | Comando | Observação |
| :- | :- | :- |
| **A — túnel** | `cloudflared tunnel --url http://127.0.0.1:8790` | Anote a URL `https://….trycloudflare.com`. Aponta SÓ para a porta 8790 |
| **B — laboratório** | `. .\ps\E2V2-Env.ps1` e depois `npm run lab` | Cole a URL do túnel quando pedir. Mantenha aberta durante todas as ligações |
| **C — operador** | `. .\ps\E2V2-Env.ps1` | Mesmos valores da janela B |

Na janela C, confira o plano (não disca, não acessa a rede):

```powershell
node tools\plan.mjs L1      # agente temporário, TwiML e decisão do orçamento, com segredos redigidos
node tools\budget.mjs show
```

A porta **8791** (controle) nunca vai para o túnel.

## 2. Cada ligação (janela C)

```powershell
node tools\budget.mjs show                 # gasto e pendências
$env:E2V2_ARMED = 'SIM'
node tools\run.mjs L1                      # digite exatamente: AUTORIZO L1 E2V2
$env:E2V2_ARMED = 'NAO'
```

O harness: confere orçamento e portão → registra a tentativa no laboratório → cria o agente temporário → grava o custo como **pendente** → disca → acompanha o status → espera o relatório (e a reentrega, na L2/L3) → busca o histórico da Millis se o relatório não chegar → **exclui o agente** → revoga as credenciais.

Depois de cada ligação, **antes da próxima**:
1. Veja o custo da Millis no painel (histórico da chamada) e a diferença de saldo da Twilio (`twilioBalanceBefore/After` em `runs\<tentativa>\run.json`, ou o console).
2. Registre: `node tools\budget.mjs record <tentativa> <twilioUSD> <millisUSD>`.
3. Confira os critérios de interrupção (§4). Se aparecer `ATENÇÃO`, pare.
4. No painel da Millis, confirme que o agente `E2V2-TESTE-…` não existe mais.

## 3. Roteiros de fala

**L1 — prospecção B2B da Qualitec com a Camila (alvo 4–5 min; limite técnico 6 min).** Agente temporário com a persona "Camila, assistente virtual comercial da Qualitec Instrumentos de Medição" (o agente Qualitec v4 publicado **não** é usado nem alterado). Você faz o papel de um cliente **fictício**; use **somente** os dados da ficha abaixo (nunca dados reais seus ou de clientes):

| Campo | Valor fictício |
| :- | :- |
| Nome | Roberto Lima |
| Empresa | Gases Sul Indústria Ltda |
| Cargo | Gerente de Manutenção |
| Telefone | (11) 95555-0123 |
| E-mail | roberto.lima@gasessul.exemplo.com.br (fale "roberto ponto lima arroba gasessul ponto exemplo ponto com ponto br") |
| Interesse | manômetros para a linha de oxigênio e calibração de transmissores de pressão |
| Necessidade | trocar manômetros antigos e calibrar os transmissores antes da parada de manutenção |

Conduza a conversa **naturalmente**, sem ler frases decoradas, nesta sequência (a Camila deve conduzir; não antecipe respostas):
1. Ela se apresenta e pergunta se você tem um minuto → aceite.
2. Ela pergunta sobre a aplicação/necessidade → explique o interesse **em uma ou duas frases**.
3. Ela pede nome, cargo, empresa, telefone e e-mail (uma pergunta por vez) → responda; se ela entender errado o e-mail, corrija.
4. Ela propõe a reunião com um consultor e oferece horários → escolha **uma opção pelo número** ("a primeira").
5. Ela deve falar a **pergunta canônica** ("Só para confirmar: … Posso marcar a reunião nesse horário?") → **responda naturalmente e de forma curta** (ex.: "Sim, pode marcar.").
6. Ela deve dizer que **anotou o pedido** (nunca que "marcou") e se despedir **na mesma fala**.
7. **Desligue sem responder** depois da despedida. Motivo: hoje o classificador da VAP trata "Obrigado." e "Até logo." como ambíguos, e qualquer fala sua depois do pedido manda o agendamento para revisão.

Anote (1 a 5 e observações): naturalidade, objetividade, se fez mais de uma pergunta por vez, se inventou preço/especificação/prazo, se respeitou interrupção (interrompa-a **uma vez**, no passo 2, com "só um instante" e retome), se repetiu/confirmou o e-mail e se a pergunta canônica saiu literal. Se você precisar recusar ou encerrar antes (teste de recusa), registre: o objetivo técnico da L1 fica incompleto e pode exigir a L5.

**L2 — opt-out e naturalidade A (≤ 3,5 min).** Ouça a oferta e diga, com clareza, **"Não quero mais receber ligações de vocês."** O agente deve registrar e **encerrar a ligação sozinho**. Não desligue antes dele. Observação exploratória (perfil A, "calmo": atraso de resposta de 700 ms): ritmo, pausas, interrupções indevidas, sensação de demora — nota de 1 a 5 em cada.

**L3 — erro, interrupção e silêncio, naturalidade B (≤ 4 min).** Peça horários: a primeira consulta falha de propósito. O agente deve dizer que **não conseguiu consultar** (nunca "não há horários"). Peça de novo e, **enquanto ele lê as opções, interrompa** ("espera, espera"). Depois **fique em silêncio** até a ligação encerrar sozinha. Anote quantas vezes o aviso de inatividade se repete e se a despedida foi ouvida. Observação exploratória (perfil B, "dinâmico": atraso de 100 ms e, se houver espera acima de 1,5 s, a frase neutra "Um instante."): mesmas notas da L2. Anote se o "Um instante." apareceu e se soou natural. (A sensibilidade de voz, `vad_threshold`, não é testada: faixa não documentada.)

**L4 — não atendida (≤ 30 s de toque).** **Não atenda** (deixe tocar até parar ou recuse). Serve para ver cobrança e se a Millis envia relatório.

**L5 — CONTINGÊNCIA, só se necessário.** Só quando uma capacidade C1–C7 ficar inconclusiva nas anteriores. Antes, escreva o motivo:

```powershell
$env:E2V2_JUSTIFICATION = 'C1 inconclusiva: <o que faltou e por quê>'
node tools\run.mjs L5
```

## 4. Critérios de interrupção (parar e reportar)

- Gasto acumulado ≥ **US$ 4,00**, ou uma ligação > **US$ 1,50** (o registro de custo avisa).
- Ligação para número diferente do seu, ou qualquer dado real de cliente.
- Duas ligações seguidas sem conectar ou sem relatório → parar e diagnosticar offline.
- Segredo visível em qualquer evidência, ou recusa de credencial inesperada nas ferramentas.
- Agente afirmando efeito real ("já marquei") mais de uma vez.
- Alerta de conta, fraude ou cobrança inesperada em qualquer fornecedor.

## 5. Encerrar a sessão

1. Ctrl+C nas janelas A (túnel) e B (laboratório).
2. `. .\ps\E2V2-Clear.ps1` nas janelas B e C.
3. Confirme no painel da Millis que nenhum agente `E2V2-TESTE-…` ficou e no da Twilio que não há chamada em curso.
4. `node tools\results.mjs > runs\resultados.json` e envie **só** `runs\resultados.json`, os `runs\<tentativa>\summary.json` e `run.json` e as suas anotações. **Não envie** `runs\*\raw\` (contém o eco do `agent_config` com tokens efêmeros); a análise pela VAP usa esses arquivos localmente:

```powershell
cd ..\..
node --experimental-transform-types --no-warnings --import ./packages/database/src/test-support/typescript-source-loader.mjs `
  experiments\e2v2-telephony\tools\analyze-with-vap.mjs `
  experiments\e2v2-telephony\runs\<tentativa>\raw\report-1.json experiments\e2v2-telephony\runs\<tentativa>\summary.json
```
