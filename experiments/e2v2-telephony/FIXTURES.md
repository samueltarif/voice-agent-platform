# E2-V2 / B2-0 — Fixtures anonimizadas dos relatórios telefônicos reais

> **Estado:** procedimento e ferramentas preparados e revisados em 07/12/2026 com dados **sintéticos**. **Não executar** sobre os relatórios reais antes da autorização da B2-0. Execução **somente** no computador do operador; **nenhum relatório bruto sai dele**.

## 1. Objetivo

Gerar, a partir dos 4 relatórios brutos locais (L1, L5, L2, L3), fixtures que reproduzam no adaptador da VAP os **mesmos resultados estruturais**: integridade, ordem, ocorrências (inclusive `FUNCTION_CALLS_MISMATCH`), fim, duração, contagens e inspeção. Elas não carregam nenhum conteúdo real.

Para testes **semânticos** de agendamento e opt-out, que dependem do texto das falas, usam-se **fixtures sintéticas separadas**, sem falas reais.

## 2. O que é preservado e o que é substituído

| Preservado | Substituído |
| :- | :- |
| Chaves, tipos, ordem, tamanho das listas, aninhamento | Todo texto livre (falas, prompt, descrições, nomes de pessoa ou empresa) → `txt-N` (mesmo valor ⇒ mesmo substituto) |
| **Relações de igualdade** entre valores (`chat` × `function_calls`), por um mapa único e injetivo | Identificadores (`session_id`, `agent_id`, `tool_call_id`…) → `id-N` |
| Papéis, `type: function`, `call_status` conhecidos, **nomes de ferramenta conhecidos** (`name` de pessoa é substituído) | Chaves sensíveis e toda a subárvore delas (credencial, cabeçalho, URL, webhook, gravação, voip, `carrier_call_log`, contato) → `redigido-N` |
| Texto vazio ou sem letra/dígito (silêncio); tamanho acima de 4.000 caracteres (truncamento) | Valores com padrão sensível em qualquer lugar (URL, e-mail, 8+ dígitos, CallSid, UUID, tokens) → `redigido-N` |
| Números em chaves estruturais (revisão, opção, duração, latência, custo…) e inteiros pequenos | Outros números → sintéticos do mesmo tipo; **datas-hora deslocadas** por um mesmo valor (ordem e diferenças mantidas) |
| JSON serializado em string: anonimizado por dentro e reserializado | Chaves de mapas dinâmicos (`metadata`, variáveis) → `chave-N` |

**Limite conhecido:** duas strings JSON diferentes só na formatação, mas com o mesmo conteúdo, ficam iguais depois da reserialização. A verificação de argumentos (§3) acusa qualquer efeito disso sobre o mismatch.

## 3. Verificação automática (`tools/fixture-check.mjs`)

A fixture só é **APROVADA** se, ao mesmo tempo:
1. **Estrutura IGUAL:** a assinatura da análise da VAP é idêntica no bruto e na fixture.
2. **Argumentos IGUAIS:** a assinatura por posição de `chat.tool_calls` × `function_calls` é idêntica (chaves, lado, tipos, igualdade por chave, nome igual).
3. **Zero vazamentos:** nenhum texto do bruto com 4+ caracteres (fora da lista estrutural) e nenhum número longo aparece nos **valores** da fixture.
4. **Zero padrões sensíveis** nas strings da fixture.
5. **Zero strings fora da lista permitida:** valor estrutural, substituto sintético, texto sem letra/dígito, até 3 dígitos, ou JSON cujas folhas obedecem à mesma regra.

O veredito **nunca imprime valores**: só caminhos, tipos, contagens e o status.

Validado com relatório sintético adversarial (`test/anonymizer-synthetic.mjs`, `test/anonymizer.test.mjs`, `test-vap/fixture-parity.test.mjs`):
- dados pessoais e segredos plantados não sobrevivem;
- o mismatch por chave extra de metadados e por tipo diferente é reproduzido;
- o caso sem divergência continua sem ocorrência;
- a amostra da E2-V é aprovada;
- fixtures adulteradas (igualdade quebrada, vazamento, texto fora da lista) são reprovadas.

## 4. Procedimento do operador (Windows, PowerShell)

Pré-requisitos: branch `exp/e2v2-telephony` atualizada; `pnpm install` feito na raiz; os relatórios brutos ainda em `runs\<tentativa>\raw\`.

```powershell
cd D:\voice-agent-platform-git\experiments\e2v2-telephony
npm test                       # harness (sem rede)
npm run test:vap               # paridade com a VAP, inclusive do anonimizador
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L1> -Label L1
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L5> -Label L5
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L2> -Label L2
.\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-L3> -Label L3
```

Se a verificação **reprovar**, a fixture vai para `runs\fixtures\reprovadas\`. Envie só o veredito impresso, que não contém valores.

**Revisão manual obrigatória** de cada fixture aprovada, antes de compartilhar:
- [ ] nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real;
- [ ] nenhum token, cabeçalho de credencial ou identificador real de sessão, agente ou chamada;
- [ ] textos aparecem como `txt-N`, `redigido-N`, `id-N`, `num-N` ou `chave-N`;
- [ ] nomes de ferramenta só entre `vap_*`, `scheduling.*`, `lead.*`, `e2v2.*` (os demais viram substituto).

**Compartilhe somente** `runs\fixtures\L1.json`, `L5.json`, `L2.json` e `L3.json`. **Nunca** a pasta `raw\`, o `run.json` bruto ou o registro do laboratório.
