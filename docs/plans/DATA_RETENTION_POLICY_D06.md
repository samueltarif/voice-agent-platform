# Política de retenção e tratamento de dados (D-06)

> **Achado atendido:** AUD-10.
> **Status:** D1–D7 **aprovadas provisoriamente** pelo operador em 11/12/2026 (DEC-086) como padrões técnicos. Implementado no Grupo 2: retenção do corpo do relatório (30 dias depois da reconciliação final), preservação, pedido do titular, registro de exclusões reaplicável e revogação de credenciais. As demais categorias seguem as estruturas já existentes; a anonimização de leads inativos (item 5) e a interface administrativa ficam para depois, com procedimento manual seguro até lá.
> **Natureza:** recomendação **técnica e comercial**. Os prazos abaixo **não** são obrigações da LGPD. A LGPD não fixa prazos; ela exige eliminar os dados ao fim do tratamento e permite conservá-los em hipóteses específicas (art. 16). `SECURITY.md` §4.5 continua valendo: os prazos definitivos dependem de **parecer jurídico formal** antes da produção.

## 1. Fundamentos verificados (e o que não foi verificado)

| Fonte | O que diz | Uso nesta política |
| :- | :- | :- |
| LGPD art. 16 | Dados são eliminados após o término do tratamento; a conservação é autorizada para finalidades específicas, entre elas obrigação legal ou regulatória e uso exclusivo do controlador com dados anonimizados (inc. IV). | Regra geral: eliminar ou anonimizar. Exceções só com finalidade registrada. |
| Código Civil art. 206 §3º V; CDC art. 27 | Reparação civil prescreve em 3 anos; pelo CDC, a reparação por fato do produto ou serviço prescreve em 5 anos. | **Referência** para guardar evidências de aceite e recusa. Não é obrigação de guarda. |
| Anatel (ago/2025) | Revogou a obrigatoriedade do prefixo 0303 e passou a exigir autenticação de chamadas ("Origem Verificada") para grandes chamadores. | Fora da retenção; registrado para a B2-3 e a operação (identificação do número). |
| Twilio (DOC) | Logs de chamadas visíveis por 13 meses, depois só pela Bulk Export, sem exclusão automática. Excluir o registro da chamada **não** exclui gravações e transcrições associadas. Há API de exclusão. | Expiração na Twilio é ação **nossa**, não automática. |
| Millis (DOC) | Existe "Data Opt-Out": ativado, a Millis não guarda o histórico das ligações. | Conflita com a recuperação por histórico da B2-2 (decisão D3). |
| Neon (DOC) | Janela de restauração (PITR) de 6 h (Free), até 7 dias (Launch) ou até 30 dias (Scale). | Prazo máximo em que um dado excluído pode voltar por restauração. |

**Não verificado (LACUNA):**
- se a Millis tem API para **excluir** relatórios e históricos de sessão e por quanto tempo os guarda sem o Data Opt-Out;
- se a Millis grava áudio nas ligações telefônicas: a chave `recording` existe nos 4 relatórios reais; na amostra da E2-V veio vazia;
- se excluir o agente temporário apaga os relatórios. **Não se presume que sim.**

## 2. Política recomendada

**Legenda:**
- **Config.** = configurável por organização, dentro do mínimo e do máximo indicados.
- **Acesso:** P = plataforma (operação técnica, sem acesso de rotina ao conteúdo); OWN/ADM/OP/VIEW = papéis da organização.

| # | Categoria | Finalidade | Prazo recomendado | Config. | Acesso | Ao expirar | Consequência |
| :-: | :- | :- | :- | :-: | :- | :- | :- |
| 1 | **Relatório bruto do fornecedor** (corpo do webhook da Millis) | Reconciliação, reprocessamento, prova de integridade | **30 dias após a reconciliação ficar FINAL**; nunca antes disso | Não | P | Excluir o corpo; manter digest, tamanho, data e identificadores | Sem reprocessamento depois do prazo; o relatório normalizado continua |
| 2 | **Histórico/transcrição normalizado** (falas e ferramentas) | Revisão humana, consulta do operador, qualidade | **12 meses** após a ligação | Sim (3–24 meses) | OWN, ADM, OP (VIEW sem texto) | Excluir as falas; manter contagens, duração, motivo de fim e resultado | O histórico some da tela; os resultados permanecem |
| 3 | **Gravação de áudio** | (futuro) qualidade e contestação | **Não gravar** (decisão atual). Se ativada no futuro: 90 dias | Sim, desligada por padrão | OWN, ADM | Excluir o arquivo na VAP **e** no fornecedor | — |
| 4 | **Resumo da ligação** | Consulta rápida, histórico do lead | Igual ao lead (item 5) | Sim | OWN, ADM, OP, VIEW | Excluir junto com o lead | — |
| 5 | **Dados comerciais do lead** (nome, empresa, cargo, contatos, interesse) | Prospecção, agendamento, CRM | Enquanto houver relacionamento; **24 meses sem interação** ⇒ anonimizar | Sim (12–60 meses) | OWN, ADM, OP; VIEW sem contatos | Anonimizar (preserva métricas) ou excluir a pedido do titular | O lead sai das buscas e exportações |
| 6 | **Resultado e motivo de encerramento** | Métricas de campanha, faturamento, auditoria | **5 anos** (agregável; anonimizado depois de 24 meses) | Não | OWN, ADM, OP, VIEW | Desvincular da pessoa | Métricas históricas preservadas |
| 7 | **Intenção de agendamento** (pendente) | Reconciliação com a confirmação | Até a confirmação, recusa ou expiração + **90 dias** | Não | OWN, ADM, OP | Excluir | — |
| 8 | **Reunião confirmada** | Agenda comercial | Igual ao lead (item 5); a agenda segue as regras do cliente | Sim | OWN, ADM, OP, VIEW | Anonimizar junto com o lead | — |
| 9 | **Evidência de aceite, recusa ou opt-out** (trecho mínimo + metadados) | Provar o que o lead disse, em disputa | **5 anos** a partir do evento (referência CDC art. 27) | Não (só aumentar) | OWN, ADM; P sob auditoria | Excluir o trecho; manter o registro do evento sem texto | Sem prova textual depois do prazo |
| 10 | **Supressão de contato** (opt-out, número bloqueado) | **Impedir nova ligação** | **Enquanto a organização existir**; só o telefone normalizado (ou hash), motivo e data | **Não** | OWN, ADM (ver); remover só por ação explícita e auditada | **Nunca expira automaticamente** | Expirar faria a pessoa ser chamada de novo |
| 11 | **Identificadores** (CallSid, `session_id`, `agent_id`, tentativa) | Correlação, idempotência, auditoria | Igual ao item 6 (5 anos) | Não | P, OWN, ADM | Manter (não são conteúdo) ou desvincular | — |
| 12 | **Eventos do fornecedor** (status da Twilio, webhooks) | Reconciliação técnica | **90 dias** após o fim da tentativa | Não | P | Excluir; manter o estado final na tentativa | — |
| 13 | **Custos e faturamento** (reservas, ledger, moedas) | Cobrança, conciliação financeira e fiscal | **5 anos** (a confirmar com a contabilidade) | Não | OWN, ADM; P | Sem dados pessoais; manter | — |
| 14 | **Logs técnicos** (já redigidos, DEC-082) | Diagnóstico | **30 dias** | Não | P | Excluir | — |
| 15 | **Trilha de auditoria** (quem fez o quê) | Segurança, disputas, exclusões rastreáveis | **5 anos** | Não | OWN (da org); P | Excluir conteúdo pessoal residual; manter a ação | — |
| 16 | **Credenciais temporárias** (token por tentativa, cabeçalho de ferramenta) | Autenticar o fornecedor durante a tentativa | **Revogar no fim da tentativa**; guardar só hash e estado por 90 dias | Não | Ninguém (só hash) | Excluir o hash | — |
| 17 | **Backups** | Recuperação de desastre | PITR conforme o plano (hoje até 7–30 dias no Neon); dumps manuais **≤ 30 dias** | Não | P | Expiram sozinhos; exclusões são reaplicadas na restauração (§3.6) | — |

**No fornecedor:**
- **Millis:** recuperar o relatório **antes** de excluir o agente temporário (B2-2). Se houver API de exclusão, excluir na Millis no mesmo prazo do item 1; se não houver, registrar a lacuna no contrato e no aviso ao cliente.
- **Twilio:** nenhuma gravação é criada. Os registros de chamada são excluídos por API ao fim do prazo do item 12 (a Twilio não expira esses registros sozinha).

## 3. Requisitos obrigatórios (valem para qualquer prazo aprovado)

1. **Minimização.**
   - O relatório bruto não guarda `agent_config` completo (prompts e URLs com token). Fica só um digest do original e uma cópia **minimizada** para reprocessamento.
   - Contatos do lead só nos campos de dados comerciais.
   - Nada de dado pessoal em logs (DEC-082).
2. **Isolamento entre organizações** em toda leitura e expiração (`organizationId` obrigatório). RLS nas tabelas com dados pessoais permanece no plano 5A (AUD-06).
3. **Acesso por papel** (tabela acima). Toda exportação e exclusão gera registro de auditoria.
4. **Criptografia** em trânsito (TLS, DEC-082) e em repouso (Neon). Relatórios brutos e evidências podem ganhar criptografia adicional por campo no futuro (não bloqueante).
5. **Expiração automatizada:** um job idempotente por categoria, em lotes, com registro de quantos itens expiraram (sem conteúdo) e falha fechada. Na dúvida, **não** expira e alerta.
6. **Backups e restauração:** um **registro de exclusões** (ids e data, sem conteúdo) é reaplicado depois de qualquer restauração, antes de reabrir o acesso. Assim, um dado excluído não volta pelo backup.
7. **Retenção não libera ligação:** expirar relatório, histórico ou evidência **nunca** remove supressão, barreira de discagem ou estado `UNKNOWN`, nem transforma resultado desconhecido em autorização de nova ligação. A barreira é um registro próprio, que não depende do conteúdo expirado.
8. **Exclusão prematura proibida:** reconciliação não FINAL, revisão humana aberta ou **preservação** ativa (disputa, pedido judicial) bloqueiam a expiração. A preservação é registrada, auditada e tem responsável.
9. **Direitos do titular** (acesso, correção, exclusão):
   - atendidos por organização, com exportação do que a VAP guarda;
   - na exclusão, apagar dados comerciais, históricos e resumos;
   - **manter** a supressão (telefone, ou seu hash, e motivo) e as evidências exigidas para impedir novo contato e provar o opt-out, com justificativa registrada (finalidade de conservação, sujeita ao parecer jurídico).
10. **Retenção diferenciada:** dados operacionais (meses), comerciais (relacionamento) e financeiros/auditoria (anos), como na tabela.

## 4. Experiência do operador (o que a política permite)

- Histórico das ligações por 12 meses (configurável até 24), com falas.
- Depois disso: resultados, contagens e reuniões continuam consultáveis; o texto some.
- Leads, reuniões e resultados de campanha consultáveis e pesquisáveis enquanto houver relacionamento; exportação para OWN e ADM.
- Administração de retenção e exclusão (OWN) dentro dos limites da tabela; nunca abaixo do mínimo que protege a supressão.

## 5. Decisões que exigem aprovação do operador

| # | Decisão | Recomendação |
| :- | :- | :- |
| D1 | Aprovar os prazos da tabela §2 como padrão técnico (sujeitos a parecer jurídico antes da produção) | Aprovar |
| D2 | Relatório bruto: 30 dias após a reconciliação FINAL, com cópia minimizada | Aprovar |
| D3 | Data Opt-Out da Millis: **desligado** (permite recuperar relatórios pelo histórico, B2-2) × **ligado** (menos dados no fornecedor, sem recuperação) | Desligado por ora, com retenção na Millis verificada e documentada; reavaliar na exposição comercial |
| D4 | Gravação de áudio: continua **desligada**; recurso previsto, ativação só por organização, com base legal e aviso | Manter desligada |
| D5 | Supressão nunca expira automaticamente; na exclusão a pedido do titular, guardar só telefone (ou hash) e motivo | Aprovar |
| D6 | Evidências de aceite, recusa e opt-out por 5 anos (referência CDC) | Aprovar, sujeito ao parecer |
| D7 | Encomendar parecer jurídico (LGPD e telecom) antes da operação comercial aberta | Aprovar (não bloqueia a B2-2) |

## 6. Sequência de implementação (depois da aprovação)

**B2-2 — Persistência e recuperação durável**
1. Migration **nova** (`0018`) só em bancos descartáveis: relatório bruto minimizado com digest, reconciliação durável (estados), registro de exclusões, preservação.
2. Recepção autenticada que **grava antes do 2xx**, com idempotência por (organização, `session_id`, digest), reentregas, conflitos (mesmo `session_id`, digest diferente ⇒ revisão) e relatórios tardios.
3. Worker de processamento recuperável: lease, retentativa e retomada após reinício; reconciliação pelo adaptador do Grupo 1; revisão humana para casos inconclusivos.
4. Recuperação pelo histórico da Millis (simulada) quando o relatório não chega, **antes** de excluir o agente temporário.
5. Jobs de expiração (§3.5–3.8) com testes de que nenhuma barreira é liberada.

**B2-3 — Integração Twilio + Millis** (fornecedores simulados; nenhuma operação real)
1. Clientes Twilio/Millis atrás de portas testáveis; criação de agente temporário com snapshot publicado, **sem `include_metadata`** (DEC-084); credenciais por tentativa; TwiML.
2. Registro durável **antes** do envio ao fornecedor; resultado desconhecido ⇒ sem rediscagem (AGY-04); recuperação de agentes órfãos; limpeza e revogação.
3. Assinatura Twilio correta (AGY-12), correlação CallSid × `session_id` × `agent_id` (AGY-03), `callSessionId` correto (AGY-07).
4. Concorrência, reservas, moedas e ledger (AGY-16, AGY-18); trava por destino na organização; campanha `DRAFT` não disca (D-03); impedimento temporário × cancelamento (AGY-01, AGY-02); janela, fuso e elegibilidade com falha fechada (AUD-03).

**Rastreabilidade:**
- **AUD-10** (retenção, exclusão e exportação inexistentes) é tratado por esta política e implementado na B2-2 (expiração, registro de exclusões, direitos do titular).
- **AGY-10** não tem o texto versionado no repositório (plano dos blocos §12.4): depende do relatório do Antigravity para definir o escopo.

Validação Windows consolidada no fechamento do Grupo 2.
