# Plano de atualização segura de staging (D-07)

> **Status:** proposta para aprovação do operador (DEC-082, 10/12/2026). **Nada aqui foi executado.**
> Nenhuma migration em banco persistente está autorizada (D-07, DEC-081). Este plano não toca o banco original da Qualitec, o banco de homologação `voice_agent_pr157_test` nem o agente Qualitec v4 publicado.

## 1. Situação

- **Staging:** Neon Managed PostgreSQL 16 (`aws-sa-east-1`), registrado em `docs/DEPLOYMENT.md`. O nível de migrations aplicado lá **não está registrado no repositório** e precisa ser conferido (§3).
- **Linha de migrations:** `0000`–`0017`, aplicadas pelo migrador do Drizzle (`packages/database/src/client/migrate.ts`). Em staging ele exige `MIGRATION_DATABASE_URL` e nunca cai em `DATABASE_URL`.
- **Como o migrador decide:** guarda em `drizzle.__drizzle_migrations` o `sha256` do arquivo e o `created_at` (o `when` do `_journal.json`). Ele aplica só o que é **mais novo** que o último `created_at` e **não compara hashes**. Um banco que aplicou uma versão antiga de uma migration **não recebe a versão nova, e nada avisa**.
- **Ressalva da 0017 (AUD-26):** a `0017` foi reescrita durante a revisão da #184. Até hoje, só bancos descartáveis a aplicaram.

### Natureza das migrations recentes

| Migration | Mudanças | Destrutiva? |
| :- | :- | :- |
| `0014_leads_scheduling_meetings` | 7 tabelas novas | Não |
| `0015_scheduling_session_context` | 1 tabela; 2 colunas (uma `NOT NULL` **com** `DEFAULT false`) | Não |
| `0016_scheduling_protocol_state` | 1 tabela | Não |
| `0017_e2_post_call_reconciliation` | 2 tabelas; 2 colunas; `ALTER TYPE ... ADD VALUE 'CALL_OUTCOME'` | Não. Porém `ADD VALUE` não pode ser desfeito sem recriar o tipo, e o valor não pode ser usado na mesma transação. |

Nenhuma remove ou renomeia colunas, nem troca tipos. Todas são compatíveis com dados existentes (padrão *expand*).

### `sha256` esperados (conteúdo atual dos arquivos)

| Migration | sha256 |
| :- | :- |
| 0014 | `22ad2e32e68ea131c2f429ac6d6c97f701a0d9c167464112eec9c919bfb2feb8` |
| 0015 | `7c9efbd551e2daec8400f39daad4cd4d726dbb3c74221b5c9806aa41eca8626f` |
| 0016 | `2ac38ae0a2728898a912a4647fb655fe2652c591eecd1cd1cbbc30b22d2e5548` |
| 0017 | `bded7275e0ecc47766c81b7f00418fddc4762d32388a46e227b10008fb4834b6` |

## 2. Princípios

1. **Somente leitura até a autorização.** A conferência do §3 é só `SELECT`, feita pelo operador. Nenhum DSN é colado em conversa, log ou documento.
2. **Cópia antes de tudo.** Toda mudança é ensaiada primeiro numa cópia descartável (branch do Neon ou `pg_restore` local).
3. **Comparação de esquema, não só migrations.** Considera-se pronto quando o esquema de staging, depois da atualização, é **idêntico** ao de um banco novo migrado do zero.
4. **Sem atalhos.** Não editar `__drizzle_migrations` à mão, não fazer DDL manual e não reescrever migrations já publicadas.

## 3. Conferência inicial (somente leitura, pelo operador)

```sql
-- Nível e integridade das migrations aplicadas
SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at;
-- Volume de dados que importa preservar (contagens, sem conteúdo)
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
```

Compare os `hash` com a tabela do §1 e o número de linhas com os 18 arquivos.

## 4. Árvore de decisão

| Resultado da conferência | Caminho | Recomendação |
| :- | :- | :- |
| **A.** Staging em `0016` ou antes, com hashes iguais | Upgrade incremental (`0017` em diante), ensaiado na cópia | Seguir §5 |
| **B.** Staging com a `0017` antiga (hash diferente) | (B1) **recriar staging** a partir de banco novo; ou (B2) migration corretiva `0018` idempotente que leva o esquema antigo ao atual, ensaiada na cópia | **B1** se os dados de staging forem descartáveis (esperado: dados de teste); B2 só se houver dado a preservar |
| **C.** Nível desconhecido ou divergências anteriores à `0014` | Tratar como B | B1 |

Recriar (B1) usa a "linha limpa para banco novo" já prevista no E5/B2-7. É o caminho de menor risco: o esquema resultante é, por construção, igual ao dos testes.

## 5. Procedimento (depois de autorizado)

1. **Backup.**
   - Ponto de restauração do Neon (branch de snapshot) **e** `pg_dump -Fc` com esquema e dados, guardado fora do repositório.
   - Registrar RPO = momento do snapshot.
2. **Teste de restauração.**
   - Restaurar o dump num PostgreSQL 16 local descartável e conferir as contagens do §3.
   - Um backup sem restauração testada não conta.
3. **Ensaio na cópia.**
   - Aplicar `runMigrations` com `APP_ENV=staging` e `MIGRATION_DATABASE_URL` da **cópia**.
   - Rodar a suíte `test:staging` apontada para a **cópia** e comparar o esquema:
     `pg_dump --schema-only --no-owner` da cópia × de um banco novo migrado do zero. Diferença zero.
   - O `check:disposable` nunca aponta para a cópia: ele só cria e apaga bancos `of2_test_*`.
4. **Janela e execução** (só com autorização expressa): repetir o passo 3 no staging real e conferir de novo o §3.
5. **Reversão.**
   - Se algo divergir, restaurar o branch de snapshot do Neon (RTO de minutos).
   - O `ADD VALUE` da `0017` não tem *down*: a reversão é sempre por restauração, nunca por DDL manual.
6. **Registro.** Anotar no `PROJECT_STATUS.md` o nível de migrations, os hashes, o resultado da comparação de esquema e o local do backup (sem DSN).

## 6. Custos e autorizações pendentes

- Criar branch ou banco no Neon pode ter custo conforme o plano contratado. **Depende de autorização do operador.**
- A conferência do §3 e a decisão A/B/C são os próximos passos e não exigem gasto.
- Este plano não muda o momento previsto: a atualização de staging acontece antes da B2-7 (Bloco 2), como já está no plano dos blocos.
