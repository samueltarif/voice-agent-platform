# E2-V2 / B2-0 — Fixtures anonimizadas dos relatórios telefônicos reais

> **Estado (10/12/2026):** revisão 4 do anonimizador (AGY-15) e do procedimento (AGY-09). As quatro fixtures da revisão 3 foram geradas e aprovadas localmente pelo operador; elas **não devem ser compartilhadas** antes da nova geração com a revisão 4 (§5.1), que trata valores curtos em `metadata`, empresa, nome e argumentos. Execução **somente** no computador do operador; **nenhum relatório bruto sai dele**.

## 1. Objetivo

Gerar, a partir dos 4 relatórios brutos locais (L1, L5, L2, L3), fixtures que reproduzam no adaptador da VAP os **mesmos resultados estruturais**: integridade, ordem, ocorrências (inclusive `FUNCTION_CALLS_MISMATCH`), fim, duração, contagens e inspeção. Elas não carregam nenhum conteúdo real.

Para testes **semânticos** de agendamento e opt-out, que dependem do texto das falas, usam-se **fixtures sintéticas separadas**, sem falas reais.

## 2. Regras do anonimizador (`src/anonymizer.mjs`)

**Contexto sensível prevalece (revisão 3).** Um valor que aparece em contexto sensível (credencial, cabeçalho, senha, token, gravação, voip, contato…) em qualquer ponto é substituído **em todo o arquivo**. Isso vale mesmo que, fora desse contexto, ele fosse mantido: valor estrutural, símbolo, código curto ou inteiro pequeno. Só a string vazia é mantida. As chaves estruturais conhecidas continuam mantidas, porque têm espaço próprio.

**Contexto sensível ampliado (revisão 4, AGY-15).** Também são contexto sensível, pela mesma regra usada na verificação (`childSensitive`):
- `metadata`, `variables`, `extra_prompt*`, `custom_param*`;
- empresa, nome, cargo e contato (`company`, `empresa`, `employer`, `nome`, `cargo`, `job_title`, `contact`);
- `name` cujo valor **não** seja um nome de ferramenta conhecido;
- todo argumento de ferramenta (`params`/`arguments`) exceto os estruturais `day`, `listRevision` e `option`.

Números fracionários negativos mantêm o sinal. Os substitutos têm no máximo 6 dígitos (`txt-N` … `chave-N`).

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

- Os argumentos do script são validados por lista fechada **antes** de virar caminho:
  - `-Attempt` = `attemptId` em UUID minúsculo;
  - `-Label` = L1, L2, L3 ou L5;
  - `-Report` = `report-N.json`.

  Os caminhos são resolvidos por `tools/resolve-fixture-paths.mjs`, que confere a **contenção real** em `runs\`: caminho real, sem distinção de caixa no Windows, e recusa de links simbólicos e junctions.
- A fixture **nasce** em `runs\fixtures\quarentena\`. A escrita é atômica: o arquivo `.parcial` é renomeado no fim ou apagado se falhar.
- `tools/fixture-check.mjs --promover` move a fixture para `runs\fixtures\` **somente** se ela for APROVADA, sem ter mudado durante a verificação (hash) e para a **mesma** pasta `fixtures` da quarentena. Reprovação, erro ou exceção ⇒ `runs\fixtures\reprovadas\`, com nome único (carimbo + sufixo aleatório).
- **Mover nunca sobrescreve:** o harness usa cópia exclusiva seguida da remoção da origem, porque o `rename` sobrescreve o destino.
- **Marcadores de pasta** (`raw`, `fixtures`, `quarentena`) são comparados sem distinção de caixa.
- **O script PowerShell envolve tudo em `try/finally`:** em reprovação, falha inesperada ou Ctrl+C, nada fica na quarentena. Na próxima execução, `tools/fixture-quarantine-sweep.mjs`:
  - **apaga** os parciais `.parcial`;
  - move as demais sobras para `reprovadas\`;
  - recusa links e pastas inesperadas.
- **Nunca** compartilhar `raw\`, `quarentena\` ou `reprovadas\`.

Validado com dados sintéticos adversariais (`test/anonymizer-adversarial.test.mjs`, `test/anonymizer.test.mjs`, `test-vap/fixture-parity.test.mjs`):
- e-mail usado como chave dentro de cabeçalhos e de JSON serializado;
- telefone numérico em `cost_center` e em chaves parecidas com as numéricas;
- mesmo valor em contexto estrutural e sensível;
- substitutos literais e números de substituto já presentes no bruto;
- `__proto__` e `constructor` como chaves;
- profundidade excessiva e bruto inválido;
- valores curtos em cabeçalho sensível (`"123"`, `417`, `"!?$%&*!"`, `"assistant"`), substituídos e detectados se permanecerem;
- revisão 4 (`test/agy15-hardening.test.mjs`):
  - dado real com cara de substituto;
  - valores curtos em `metadata`, empresa, nome e argumentos;
  - sinal de fracionários;
  - padrões codificados para URL, `Basic`/`Bearer`, chave privada;
  - travessia, caixa, links e junctions;
  - colisão, corrida e alteração durante a verificação;
  - parciais;
- número e chave desconhecidos numa fixture adulterada;
- chave desconhecida no nível superior;
- promoção, reprovação, exceção, pré-condições e sobras da quarentena;
- fluxo de ponta a ponta pela linha de comando.

Também foram confirmados: o mismatch reproduzido, o caso sem divergência sem ocorrência e a amostra da E2-V aprovada.

## 5. Procedimento do operador (Windows, PowerShell)

Pré-requisitos: branch `exp/e2v2-telephony` atualizada; `pnpm install` feito na raiz; os relatórios brutos ainda em `runs\<attemptId>\raw\`. Os scripts estão em UTF-8 **com BOM** (exigido pelo Windows PowerShell 5.1; `.editorconfig` `[*.ps1]`).

```powershell
cd D:\vap-e2v2\experiments\e2v2-telephony
npm test                       # harness (sem rede)
npm run test:vap               # paridade com a VAP, inclusive do anonimizador e da promoção
.\ps\E2V2-Fixtures.ps1 -Attempt <attemptId-da-L1> -Label L1
.\ps\E2V2-Fixtures.ps1 -Attempt <attemptId-da-L5> -Label L5
.\ps\E2V2-Fixtures.ps1 -Attempt <attemptId-da-L2> -Label L2
.\ps\E2V2-Fixtures.ps1 -Attempt <attemptId-da-L3> -Label L3
```

### 5.1 Nova geração sem sobrescrever as fixtures anteriores

O script **recusa** gerar se `runs\fixtures\Lx.json` já existir. Para gerar com a revisão 4, **preserve** a pasta anterior renomeando-a. Nada é apagado:

```powershell
Rename-Item .\runs\fixtures ("fixtures-rev3-" + (Get-Date -Format yyyyMMdd-HHmm))
```

As fixtures antigas continuam no Windows, ignoradas pelo Git e **não compartilháveis**. Se alguma fixture nova for reprovada, ela fica em `reprovadas\` só no Windows; use fixtures sintéticas e trate a pendência na B2-0.

Se a verificação **reprovar**, a fixture vai para `runs\fixtures\reprovadas\`. Envie só o veredito impresso, que não contém valores.

**Revisão manual obrigatória** de cada fixture aprovada, antes de compartilhar:
- [ ] nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real, **em chaves ou valores**;
- [ ] nenhum token, cabeçalho de credencial ou identificador real de sessão, agente ou chamada;
- [ ] textos e chaves desconhecidas aparecem como `txt-N`, `redigido-N`, `id-N`, `num-N` ou `chave-N`;
- [ ] nomes de ferramenta só entre `vap_*`, `scheduling.*`, `lead.*`, `e2v2.*` (os demais viram substituto).

> **Atualização (11/12/2026, DEC-083):** o repositório é público e as quatro fixtures reais da revisão 4 **não** são compartilhadas nem versionadas. Ficam só no computador do operador. O diagnóstico usa a ferramenta do §6, que imprime só estrutura.

**(Histórico, substituído pela DEC-083)** Compartilhe somente `runs\fixtures\L1.json`, `L5.json`, `L2.json` e `L3.json`. **Nunca** as pastas `raw\`, `quarentena\` ou `reprovadas\`, o `run.json` bruto ou o registro do laboratório.

## 6. Diagnóstico estrutural das fixtures (B2-0, DEC-083)

`tools/diagnose-fixtures.mjs` lê **somente** `runs\fixtures\{L1,L2,L3,L5}.json` (nunca `raw\`, `quarentena\` ou `reprovadas\`). Funciona offline, sem rede e sem escrever nada.

- **Leitura protegida:**
  - recusa links simbólicos e junctions;
  - confere o hash de cada arquivo antes e depois da leitura.
- **O que imprime** (só JSON estrutural):
  - quantidades, tipos e profundidade;
  - presença de chaves do vocabulário conhecido; as demais aparecem como `<chave-fora-do-vocabulario>`;
  - relações de igualdade (sim/não) entre `chat.tool_calls` e `function_calls`, par a par;
  - `session_id` injetado (ausente, igual ou diferente da sessão);
  - fechamento das chamadas;
  - classificação da VAP: integridade, ordem, motivo de fim, `issues` e categorias de divergência;
  - conclusão por caso.
- **Barreira de saída:** `assertSafeOutput` só deixa sair textos de uma lista fechada. Se aparecer qualquer outro texto, a ferramenta aborta (código 2) sem imprimir conteúdo.

No Windows PowerShell 5.1, sem privilégios administrativos, a partir da raiz do repositório:

```powershell
Set-Location D:\vap-e2v2
node --experimental-transform-types --no-warnings --import ./packages/database/src/test-support/typescript-source-loader.mjs experiments/e2v2-telephony/tools/diagnose-fixtures.mjs .\experiments\e2v2-telephony\runs > $env:TEMP\vap-b2-0-diagnostico.json
$LASTEXITCODE    # 0 = diagnóstico gerado
Get-Content $env:TEMP\vap-b2-0-diagnostico.json
```

**Revise a saída antes de enviá-la:** deve conter só números, booleanos, tipos e as categorias acima. Ela traz o que falta para fechar a causa do `FUNCTION_CALLS_MISMATCH`: em cada caso, `conclusao.causasNaFixture` e, em cada par, `chavesSoNosParams`/`chavesSoNoChat`/`chavesComuns`.

> **Executado em 11/12/2026 (DEC-084):** EXIT 0, quatro arquivos inalterados. Resultado em `docs/research/e2v2/E2V2_RESULTS.md` §3.1.
