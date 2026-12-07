# E2-V2 / B2-0 — Fixtures anonimizadas dos relatórios telefônicos reais

> **Estado:** procedimento e ferramentas preparados e revisados em 07/12/2026 (revisão 2, falha fechada) com dados **sintéticos**. **Não executar** sobre os relatórios reais antes da autorização da B2-0. Execução **somente** no computador do operador; **nenhum relatório bruto sai dele**.

## 1. Objetivo

Gerar, a partir dos 4 relatórios brutos locais (L1, L5, L2, L3), fixtures que reproduzam no adaptador da VAP os **mesmos resultados estruturais**: integridade, ordem, ocorrências (inclusive `FUNCTION_CALLS_MISMATCH`), fim, duração, contagens e inspeção. Elas não carregam nenhum conteúdo real.

Para testes **semânticos** de agendamento e opt-out, que dependem do texto das falas, usam-se **fixtures sintéticas separadas**, sem falas reais.

## 2. Regras do anonimizador (`src/anonymizer.mjs`)

**Contexto sensível prevalece (revisão 3).** Um valor que aparece em contexto sensível (credencial, cabeçalho, senha, token, gravação, voip, contato…) em qualquer ponto é substituído **em todo o arquivo**. Isso vale mesmo que, fora desse contexto, ele fosse mantido: valor estrutural, símbolo, código curto ou inteiro pequeno. Só a string vazia é mantida. As chaves estruturais conhecidas continuam mantidas, porque têm espaço próprio.

**Tratamento global por valor.** Uma pré-passagem olha todas as ocorrências de cada valor e decide **uma única vez** se ele é mantido, deslocado ou substituído; a decisão vale em qualquer contexto (chave ou valor, sensível ou não). Um único mapa por arquivo, com verificação explícita de injetividade: duas origens nunca produzem a mesma saída, e nenhum substituto coincide com valor mantido nem com qualquer valor do bruto. Se isso falhar, **nada é gerado**.

| Elemento | Mantido | Substituído |
| :- | :- | :- |
| **Chaves** | Só as da lista fechada `KNOWN_KEYS` (formato observado da Millis, adaptador da VAP, argumentos das ferramentas). As 19 chaves de nível superior dos relatórios do Bloco 1 estão nela. | Qualquer outra chave, **inclusive dentro de cabeçalhos, credenciais, gravação, voip, `carrier_call_log` e metadados** → `chave-N`/`redigido-N`, na mesma ordem. Criadas com `defineProperty` (`__proto__` não altera o protótipo). |
| **Strings** | Fora de contexto sensível: valor estrutural (`role`, `type: function`, `call_status`), nome de ferramenta conhecido, nome de chave conhecido, texto sem letra/dígito (silêncio), até 3 dígitos. | Todo o resto → `txt-N`, `id-N` (identificadores), `num-N` (só dígitos) ou `redigido-N` (contexto ou padrão sensível: URL, e-mail, 8+ dígitos, CallSid, UUID, token). Acima de 4.000 caracteres, o substituto mantém o tamanho. |
| **JSON em string** | Anonimizado por dentro, pelas mesmas regras, e reserializado. Mesmo conteúdo com formatação diferente gera saídas distintas e equivalentes. | Se aparecer em contexto sensível, é substituído inteiro. |
| **Números** | Fora de contexto sensível: inteiros com \|n\| < 1000; números sob chave numérica **exata** (`NUMERIC_KEYS`: `duration`, `credit`, `listRevision`, `option`…) com \|n\| < 10⁷; datas-hora sob chave de época exata (`ts`, `call_metrics/call_end_ts`, `started_at`) **deslocadas** por um mesmo valor (ordem e diferenças mantidas). | Qualquer ocorrência em contexto sensível ⇒ substituído em todo o arquivo; demais ⇒ sintéticos do mesmo tipo (inteiro ou fracionário), sem colidir com nenhum número do bruto. `cost_center`, `max_cost_ref` e similares **não** preservam números. |
| **Profundidade** | Até 64 níveis. | Acima disso, ou tipo não suportado ⇒ erro; nada é gerado. |

## 3. Verificação automática (`tools/fixture-check.mjs`)

A fixture só é **APROVADA** se, ao mesmo tempo:
1. **Estrutura IGUAL:** a assinatura da análise da VAP é idêntica no bruto e na fixture. Chave desconhecida no nível superior altera essa assinatura ⇒ **reprovada** (estrutura que não se pode garantir).
2. **Argumentos IGUAIS:** a assinatura por posição de `chat.tool_calls` × `function_calls` é idêntica: chaves conhecidas pelo nome, desconhecidas pela posição; lado (com `hasOwn`), tipos, igualdade e nome.
3. **Zero vazamentos:** nenhum valor que o bruto tenha em **contexto sensível** reaparece idêntico na fixture, por menor que seja (inteiro, símbolo, código curto, valor estrutural, JSON inteiro). Também nenhuma **chave** ou **texto** do bruto com 4+ caracteres (fora do vocabulário fixo) e nenhum número longo reaparece em chaves ou valores da fixture, inclusive dentro de JSON serializado.
4. **Zero padrões sensíveis** em chaves e valores da fixture, inclusive dentro de JSON serializado.
5. **Lista permitida (falha fechada):** toda chave é conhecida ou substituto; toda string é valor mantido ou substituto; todo número é inteiro pequeno, número sob chave numérica conhecida, época deslocada ou substituto sintético. Qualquer outra coisa reprova.

O veredito **nunca imprime valores**: só caminhos, tipos, contagens e o status. Nos caminhos, inclusive nos do bruto, chaves desconhecidas aparecem como `<?>`. Erros (JSON inválido, por exemplo) imprimem só o **tipo** do erro, porque a mensagem do `JSON.parse` traz trechos do conteúdo.

## 4. Quarentena e promoção

- A fixture **nasce** em `runs\fixtures\quarentena\` (escrita atômica: arquivo `.parcial` renomeado no fim, apagado se falhar).
- `tools/fixture-check.mjs --promover` move a fixture para `runs\fixtures\` **somente** se ela for APROVADA. Reprovação, erro ou exceção ⇒ `runs\fixtures\reprovadas\` (com carimbo, sem sobrescrever).
- O script PowerShell envolve tudo em `try/finally`: em reprovação, falha inesperada ou Ctrl+C, nada fica na quarentena. Se a janela for fechada à força, a sobra é movida para `reprovadas\` no início da próxima execução (`tools/fixture-quarantine-sweep.mjs`).
- **Nunca** compartilhar `raw\`, `quarentena\` ou `reprovadas\`.

Validado com dados sintéticos adversariais (`test/anonymizer-adversarial.test.mjs`, `test/anonymizer.test.mjs`, `test-vap/fixture-parity.test.mjs`):
- e-mail usado como chave dentro de cabeçalhos e de JSON serializado;
- telefone numérico em `cost_center` e em chaves parecidas com as numéricas;
- mesmo valor em contexto estrutural e sensível;
- substitutos literais e números de substituto já presentes no bruto;
- `__proto__` e `constructor` como chaves;
- profundidade excessiva e bruto inválido;
- valores curtos em cabeçalho sensível (`"123"`, `417`, `"!?$%&*!"`, `"assistant"`), substituídos e detectados se permanecerem;
- número e chave desconhecidos numa fixture adulterada;
- chave desconhecida no nível superior;
- promoção, reprovação, exceção, pré-condições e sobras da quarentena;
- fluxo de ponta a ponta pela linha de comando.

Também foram confirmados: o mismatch reproduzido, o caso sem divergência sem ocorrência e a amostra da E2-V aprovada.

## 5. Procedimento do operador (Windows, PowerShell)

Pré-requisitos: branch `exp/e2v2-telephony` atualizada; `pnpm install` feito na raiz; os relatórios brutos ainda em `runs\<tentativa>\raw\`.

```powershell
cd D:\voice-agent-platform-git\experiments\e2v2-telephony
npm test                       # harness (sem rede)
npm run test:vap               # paridade com a VAP, inclusive do anonimizador e da promoção
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L1> -Label L1
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L5> -Label L5
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L2> -Label L2
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L3> -Label L3
```

Se a verificação **reprovar**, a fixture vai para `runs\fixtures\reprovadas\`. Envie só o veredito impresso, que não contém valores.

**Revisão manual obrigatória** de cada fixture aprovada, antes de compartilhar:
- [ ] nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real, **em chaves ou valores**;
- [ ] nenhum token, cabeçalho de credencial ou identificador real de sessão, agente ou chamada;
- [ ] textos e chaves desconhecidas aparecem como `txt-N`, `redigido-N`, `id-N`, `num-N` ou `chave-N`;
- [ ] nomes de ferramenta só entre `vap_*`, `scheduling.*`, `lead.*`, `e2v2.*` (os demais viram substituto).

**Compartilhe somente** `runs\fixtures\L1.json`, `L5.json`, `L2.json` e `L3.json`. **Nunca** as pastas `raw\`, `quarentena\` ou `reprovadas\`, o `run.json` bruto ou o registro do laboratório.
