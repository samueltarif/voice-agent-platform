# Plano de atualização segura de staging (D-07)

> **Status:** proposta para aprovação do operador (DEC-082, 10/12/2026; revisada após a revisão independente da #188). **Nada aqui foi executado. Nenhuma operação no Neon está autorizada.**
> Nenhuma migration em banco persistente está autorizada (D-07, DEC-081). Este plano não toca o banco original da Qualitec, o banco de homologação `voice_agent_pr157_test` nem o agente Qualitec v4 publicado.
> **Sequenciamento:** a atualização de staging deve acontecer **antes da B2-7** (montagem supervisionada), mas **não bloqueia** os grupos offline iniciais do Bloco 2 (B2-0 a B2-6), que usam apenas bancos descartáveis.
> **Adiamento aprovado (11/12/2026, DEC-083):** o operador aprovou adiar a atualização efetiva até o marco anterior à B2-7. Na preparação, valem os ajustes do §7.

## 1. Situação

- **Staging:** Neon Managed PostgreSQL 16 (`aws-sa-east-1`), registrado em `docs/DEPLOYMENT.md`.
  - O nível de migrations aplicado **não está registrado** no repositório.
  - O conteúdo e a importância dos dados lá guardados também **não estão registrados**.
  - Os dois precisam ser conferidos (§3). **Não se presume que os dados sejam descartáveis.**
- **Linha de migrations:** `0000`–`0017` (18 arquivos), aplicadas pelo migrador do Drizzle (`packages/database/src/client/migrate.ts`). Em staging ele exige `MIGRATION_DATABASE_URL` e nunca recorre a `DATABASE_URL`.
- **Como o migrador decide:** guarda em `drizzle.__drizzle_migrations` o `sha256` do arquivo e o `created_at` (o `when` do `_journal.json`). Aplica só o que é **mais novo** que o último `created_at` e **não compara hashes**. Por isso, um banco que aplicou uma versão antiga de qualquer migration **não recebe a nova, e nada avisa**.
- **Ressalva da 0017 (AUD-26):** a `0017` foi reescrita durante a revisão da #184. Até hoje, só bancos descartáveis a aplicaram.

### Natureza das migrations recentes

| Migration | Mudanças | Destrutiva? |
| :- | :- | :- |
| `0014_leads_scheduling_meetings` | 7 tabelas novas | Não |
| `0015_scheduling_session_context` | 1 tabela; 2 colunas (uma `NOT NULL` **com** `DEFAULT false`) | Não |
| `0016_scheduling_protocol_state` | 1 tabela | Não |
| `0017_e2_post_call_reconciliation` | 2 tabelas; 2 colunas; `ALTER TYPE ... ADD VALUE 'CALL_OUTCOME'` | Não remove nada, mas o `ADD VALUE` não tem reversão por DDL simples |

Nenhuma remove ou renomeia colunas, nem troca tipos (padrão *expand*).

### Valores esperados das 18 migrations (conteúdo atual)

Para cada migration, a linha correspondente em `drizzle.__drizzle_migrations` deve ter este `hash` e este `created_at`:

| Migration | `created_at` (`when`) | `sha256` |
| :- | :- | :- |
| `0000_dizzy_runaways` | `1790160502093` | `ac8e46d0ae36a730bbbb1477113f1db55666a3a7c7725802066d779a5c5ee2b8` |
| `0001_numerous_eddie_brock` | `1790186136584` | `e71d25f204d4ed2787b33dec55cef99c1f8c818240817c7935cf28eeadc02edc` |
| `0002_silent_squadron_sinister` | `1791457897874` | `c3994a9c116e189d2201447660d56db143e97a604ea271b94649ca393237971f` |
| `0003_tiresome_nemesis` | `1791462632773` | `a4dad528ea302d281c1f0154a1d3f299757abf095ed41fd6a93c7941bd805648` |
| `0004_ordinary_charles_xavier` | `1791488613126` | `3c345bea52cb9892c4b01d892c2895c42c421fd24157b7d6ab5cc1460ebc5c42` |
| `0005_curly_reptil` | `1791545659516` | `b5d1c589e03b1d65b2cd22bfc4cb2ab710a3749fc91decd1543b476e39061710` |
| `0006_wide_marauders` | `1791901848514` | `353dff88d834c689bb61918c78f22da8565d20698f6363c3e9eb1d36055fc4b7` |
| `0007_durable_outbound_persistence` | `1792520500458` | `50b1adff3f47cc2d6ecff81990b27bb326a83d438df35e70991ab63b52e8c9b7` |
| `0008_outbound_budget_quotas` | `1793131700074` | `4dc6bd9298c086bdfd52e372d5fbbe26f8773ec37470cb4be80ea986000f1842` |
| `0009_provider_reference_lookup` | `1793204625128` | `96b126622aaa9bfeb341f587b9a66ae882d5f93eeb4e9d49a3cb9bdd5aa49dae` |
| `0010_contacts_audiences_suppression` | `1793209964350` | `d96ea17f95ddda96a40bee229027eed22405ae34b7713129bcc26765526654ad` |
| `0011_campaign_audience_lifecycle` | `1793280900067` | `43e07afc27912e31c768578839009275bfc207494ad705acec14aaa18c40849f` |
| `0012_campaign_report_index` | `1793373579363` | `d62a6c38b94b76b26b73c4578dd43181d8eae27e22c1b4507d940ed3854c120a` |
| `0013_operations_overview_index` | `1793703617318` | `f6511341a3d695b8262b7464bddb86efe5d1f50076300a522c46b31fd9f7754a` |
| `0014_leads_scheduling_meetings` | `1795617933591` | `22ad2e32e68ea131c2f429ac6d6c97f701a0d9c167464112eec9c919bfb2feb8` |
| `0015_scheduling_session_context` | `1795700641512` | `7c9efbd551e2daec8400f39daad4cd4d726dbb3c74221b5c9806aa41eca8626f` |
| `0016_scheduling_protocol_state` | `1795716545962` | `2ac38ae0a2728898a912a4647fb655fe2652c591eecd1cd1cbbc30b22d2e5548` |
| `0017_e2_post_call_reconciliation` | `1796047171235` | `bded7275e0ecc47766c81b7f00418fddc4762d32388a46e227b10008fb4834b6` |

## 2. Princípios

1. **Somente leitura até a autorização.** A conferência do §3 é só `SELECT`, feita pelo operador. Nenhum DSN é colado em conversa, log ou documento.
2. **Dados preservados por padrão.** Nenhuma recriação, limpeza ou sobrescrita sem que o operador confirme por escrito quais dados precisam ser preservados e autorize a operação expressamente.
3. **Cópia antes de tudo.** Toda mudança é ensaiada primeiro numa cópia descartável (restauração local de `pg_dump`; uma cópia no Neon só com autorização).
4. **Comparação de esquema, não só de migrations.** Considera-se pronto quando o esquema atualizado é **idêntico** ao de um banco novo migrado do zero.
5. **Sem atalhos.** Não editar `__drizzle_migrations` à mão, não fazer DDL manual e não reescrever migrations publicadas.
6. **Nenhuma suíte de teste no staging real** (inclusive `test:staging`) antes de comprovar por escrito os efeitos de cada teste (leitura ou escrita, tabelas tocadas, limpeza) e o isolamento dos dados que ele cria.

## 3. Conferência inicial (somente leitura, pelo operador)

```sql
-- Nível e integridade das migrations: comparar as 18 linhas com o §1
SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at;
-- Volume por tabela: n_live_tup é só uma ESTIMATIVA (orientação inicial)
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
-- Preservação comprovada usa contagens EXATAS das tabelas a preservar (antes e depois)
-- SELECT count(*) FROM <tabela>;  -- uma por tabela, sem conteúdo
```

Registrar sem DSN nem dados pessoais:
- quantas linhas existem em `__drizzle_migrations`;
- para cada uma, se `hash` e `created_at` batem com a tabela do §1;
- quais tabelas têm dados e se esses dados precisam ser preservados (decisão do operador).

## 4. Árvore de decisão

| Resultado da conferência | Caminho |
| :- | :- |
| **A.** As 18 linhas, ou um prefixo contínuo delas (ex.: `0000`–`0016`), com hash e `created_at` iguais | Upgrade incremental do restante, ensaiado na cópia (§5) |
| **B.** Alguma migration com hash diferente (ex.: a `0017` antiga) | Depende dos dados. Se o operador confirmar que **nenhum dado** precisa ser preservado, recriar staging a partir de banco novo. Se houver dado a preservar, escrever uma migration corretiva idempotente (`0018`) que leve o esquema antigo ao atual, ensaiada na cópia, com conferência dos dados preservados. |
| **C.** Nível desconhecido, linhas fora de ordem ou divergências | Tratar como B. Nenhuma ação antes de entender a divergência. |

Qualquer recriação ou migration corretiva exige **autorização expressa** do operador, dada **depois** da confirmação dos dados a preservar.

## 5. Procedimento (somente depois de autorizado)

1. **Backup.**
   - `pg_dump -Fc` com esquema e dados, guardado fora do repositório.
   - Se houver autorização, também um ponto de restauração no Neon.
   - Registrar a data e hora do backup (RPO).
2. **Teste de restauração.**
   - Restaurar o dump num PostgreSQL 16 local descartável e conferir as contagens do §3.
   - Um backup sem restauração testada não conta.
   - Medir o tempo de restauração LOCAL. Ele **não** é o tempo de recuperação no Neon: o RTO efetivo do Neon só vale se for medido no próprio Neon, com autorização específica.
3. **Ensaio na cópia restaurada.**
   - Aplicar `runMigrations` com `APP_ENV=staging` e `MIGRATION_DATABASE_URL` da **cópia**.
   - Comparar `pg_dump --schema-only --no-owner` da cópia com o de um banco novo migrado do zero. A diferença deve ser zero.
   - Conferir que as contagens dos dados preservados não mudaram.
   - O `check:disposable` nunca aponta para a cópia: ele só cria e apaga bancos `of2_test_*`.
4. **Execução no staging real** (só com autorização expressa e janela combinada):
   - repetir o passo 3;
   - conferir de novo o §3 e a comparação de esquema.
5. **Reversão.**
   - Restaurar o backup do passo 1 pelo procedimento ensaiado no passo 2.
   - O `ADD VALUE` da `0017` não tem *down*: a reversão é sempre por restauração, nunca por DDL manual.
6. **Registro.** Anotar no `PROJECT_STATUS.md`:
   - nível de migrations e hashes;
   - resultado da comparação de esquema;
   - RPO e RTO medidos;
   - local do backup (sem DSN).

## 6. Custos e autorizações pendentes

- Qualquer operação no Neon (consulta, cópia, branch, restauração) **não está autorizada** e pode ter custo conforme o plano contratado.
- Próximos passos que não exigem gasto:
  - a conferência do §3, feita pelo operador e só quando ele decidir;
  - a decisão A/B/C;
  - a confirmação dos dados a preservar.

## 7. Ajustes aprovados para a preparação (DEC-083)

- A preservação de dados é comprovada por **contagens exatas** (`count(*)`) das tabelas a preservar, antes e depois. `n_live_tup` serve só como estimativa inicial.
- O tempo de restauração **local** (pg_restore) é registrado separadamente do tempo de recuperação **no Neon**. Nenhum dos dois é presumido a partir do outro.
- Qualquer operação persistente ou paga (consulta, cópia, branch, restauração ou migration no Neon) exige **autorização específica** do operador. **Nenhuma está autorizada agora.**
