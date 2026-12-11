/**
 * AUD-01 (DEC-082): valida a configuração de autenticação no BOOT do servidor
 * Node. Em produção, segredo, banco ou URL inseguros encerram o processo antes
 * de aceitar requisições (falha fechada). Build e edge não passam por aqui.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { resolveAuthRuntimeConfig } = await import('./lib/auth/auth-runtime-config');
  try {
    resolveAuthRuntimeConfig(process.env);
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Configuração de autenticação inválida.',
    );
    process.exit(1);
  }
}
