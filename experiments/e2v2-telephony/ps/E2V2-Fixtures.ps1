# E2-V2 / B2-0 — gera e confere UMA fixture anonimizada a partir de UM relatório bruto LOCAL.
# Executar na pasta experiments\e2v2-telephony, SÓ depois de autorização da B2-0:
#   .\ps\E2V2-Fixtures.ps1 -Attempt <attemptId-da-tentativa> -Label L2
# Sem rede. Nenhum relatório bruto sai deste computador. Ver FIXTURES.md.
#
# Falha fechada: a fixture nasce em runs\fixtures\quarentena\ e só é PROMOVIDA para
# runs\fixtures\ pelo verificador, depois de APROVADA. Reprovação, erro, exceção ou
# interrupção (Ctrl+C) => vai para runs\fixtures\reprovadas\ (nome único, nunca sobrescreve).
# Parciais (.parcial) são apagados. Uma sobra na quarentena (ex.: janela fechada à força)
# é tratada no início da próxima execução. NUNCA compartilhe quarentena\ nem reprovadas\.
#
# Argumentos validados por lista fechada ANTES de virar caminho (Attempt = UUID em minúsculas;
# Label = L1/L2/L3/L5; Report = report-N.json) e caminhos resolvidos pelo Node com contenção
# real em runs\ (sem distinção de caixa no Windows; links simbólicos/junctions recusados).
# Codificação: UTF-8 COM BOM (exigido pelo Windows PowerShell 5.1; ver .editorconfig).
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')]
  [string]$Attempt,
  [Parameter(Mandatory = $true)][ValidateSet('L1', 'L2', 'L3', 'L5')][string]$Label,
  [ValidatePattern('^report-\d{1,3}\.json$')][string]$Report = 'report-1.json'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.\tools\anonymize-report.mjs')) { throw 'Execute na pasta experiments\e2v2-telephony.' }
$runsDir = if ($env:E2V2_RUNS_DIR) { $env:E2V2_RUNS_DIR } else { 'runs' }

# Caminhos validados e contidos (o Node confere caminho real, caixa e links).
$resolved = node .\tools\resolve-fixture-paths.mjs $runsDir $Attempt $Label $Report
if ($LASTEXITCODE -ne 0) { throw 'Argumentos ou caminhos recusados (veja o motivo acima).' }
$paths = $resolved | ConvertFrom-Json
if (Test-Path -LiteralPath $paths.final) {
  throw "A fixture $($paths.final) já existe. Para nova geração, renomeie a pasta runs\fixtures antes (FIXTURES.md §5)."
}

function Clear-Quarantine {
  node .\tools\fixture-quarantine-sweep.mjs $paths.quarantineDir | Out-Host
  if ($LASTEXITCODE -ne 0) { throw 'Limpeza da quarentena recusada (link ou item inesperado).' }
}

$promoted = $false
try {
  Write-Host '0/3 Limpando sobras da quarentena (parciais apagados; demais vão para reprovadas)...'
  Clear-Quarantine

  Write-Host '1/3 Anonimizando para a QUARENTENA (sem rede)...'
  node .\tools\anonymize-report.mjs $paths.raw $paths.quarantine
  if ($LASTEXITCODE -ne 0) { throw 'Falha na anonimização (nada foi promovido).' }

  Write-Host '2/3 Conferindo pelo código da VAP e promovendo SÓ se APROVADA...'
  Push-Location ..\..
  try {
    node --experimental-transform-types --no-warnings `
      --import ./packages/database/src/test-support/typescript-source-loader.mjs `
      experiments/e2v2-telephony/tools/fixture-check.mjs $paths.raw $paths.quarantine `
      --promover $paths.final
    $check = $LASTEXITCODE
  } finally { Pop-Location }

  $promoted = ($check -eq 0) -and (Test-Path -LiteralPath $paths.final) -and -not (Test-Path -LiteralPath $paths.quarantine)
  if (-not $promoted) { throw 'Fixture NÃO aprovada (veja o veredito acima; ele não contém valores).' }
}
catch {
  Write-Host "REPROVADA/INTERROMPIDA: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'A fixture (se gerada) está em runs\fixtures\reprovadas\. NÃO compartilhe. Envie só o veredito.' -ForegroundColor Red
  exit 1
}
finally {
  # Executa também em Ctrl+C: nada pode ficar na quarentena com aparência de pronto.
  if (-not $promoted) { try { Clear-Quarantine } catch { Write-Host $_.Exception.Message -ForegroundColor Red } }
}

Write-Host '3/3 APROVADA na verificação automática e promovida.' -ForegroundColor Green
Write-Host "Revisão manual OBRIGATÓRIA antes de compartilhar (checklist em FIXTURES.md §5): abra $($paths.final) e confira"
Write-Host '  - nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real (em chaves OU valores);'
Write-Host '  - nenhum token, cabeçalho de credencial ou identificador de sessão/agente/chamada real;'
Write-Host '  - textos e chaves desconhecidas substituídos por txt-N/redigido-N/id-N/num-N/chave-N.'
Write-Host "Compartilhe SOMENTE $($paths.final) depois da revisão e de nova autorização. Nunca raw\, quarentena\ ou reprovadas\."
