# E2-V2 / B2-0 — gera e confere UMA fixture anonimizada a partir de UM relatório bruto LOCAL.
# Executar na pasta experiments\e2v2-telephony, SÓ depois de autorização da B2-0:
#   .\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-tentativa-em-runs> -Label L2
# Sem rede. Nenhum relatório bruto sai deste computador. Ver FIXTURES.md.
#
# Falha fechada: a fixture nasce em runs\fixtures\quarentena\ e só é PROMOVIDA para
# runs\fixtures\ pelo verificador, depois de APROVADA. Reprovação, erro, exceção ou
# interrupção (Ctrl+C) => vai para runs\fixtures\reprovadas\. Uma sobra na quarentena
# (ex.: janela fechada à força) é movida para reprovadas\ no início da próxima execução.
# NUNCA compartilhe quarentena\ nem reprovadas\.
param(
  [Parameter(Mandatory = $true)][string]$Attempt,
  [Parameter(Mandatory = $true)][ValidateSet('L1', 'L2', 'L3', 'L5')][string]$Label,
  [string]$Report = 'report-1.json'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.\tools\anonymize-report.mjs')) { throw 'Execute na pasta experiments\e2v2-telephony.' }

$raw = Join-Path 'runs' (Join-Path $Attempt (Join-Path 'raw' $Report))
$quarantineDir = 'runs\fixtures\quarentena'
$quarantine = Join-Path $quarantineDir "$Label.json"
$final = Join-Path 'runs\fixtures' "$Label.json"
if (-not (Test-Path $raw)) { throw "Relatório bruto não encontrado: $raw" }
if (Test-Path $final) { throw "A fixture $final já existe. Apague-a conscientemente antes de gerar de novo." }

function Clear-Quarantine {
  node .\tools\fixture-quarantine-sweep.mjs $quarantineDir | Out-Host
}

$promoted = $false
try {
  Write-Host '0/3 Limpando sobras da quarentena (vão para reprovadas)...'
  Clear-Quarantine

  Write-Host '1/3 Anonimizando para a QUARENTENA (sem rede)...'
  node .\tools\anonymize-report.mjs $raw $quarantine
  if ($LASTEXITCODE -ne 0) { throw 'Falha na anonimização (nada foi promovido).' }

  Write-Host '2/3 Conferindo pelo código da VAP e promovendo SÓ se APROVADA...'
  $rel = { param($p) 'experiments/e2v2-telephony/' + ($p -replace '\\', '/') }
  Push-Location ..\..
  try {
    node --experimental-transform-types --no-warnings `
      --import ./packages/database/src/test-support/typescript-source-loader.mjs `
      experiments/e2v2-telephony/tools/fixture-check.mjs (& $rel $raw) (& $rel $quarantine) `
      --promover (& $rel $final)
    $check = $LASTEXITCODE
  } finally { Pop-Location }

  $promoted = ($check -eq 0) -and (Test-Path $final) -and -not (Test-Path $quarantine)
  if (-not $promoted) { throw 'Fixture NÃO aprovada (veja o veredito acima; ele não contém valores).' }
}
catch {
  Write-Host "REPROVADA/INTERROMPIDA: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host 'A fixture (se gerada) está em runs\fixtures\reprovadas\. NÃO compartilhe. Envie só o veredito.' -ForegroundColor Red
  exit 1
}
finally {
  # Executa também em Ctrl+C: nada pode ficar na quarentena com aparência de pronto.
  if (-not $promoted -and (Test-Path $quarantine)) { Clear-Quarantine }
}

Write-Host '3/3 APROVADA na verificação automática e promovida.' -ForegroundColor Green
Write-Host "Revisão manual OBRIGATÓRIA antes de compartilhar (checklist em FIXTURES.md §5): abra $final e confira"
Write-Host '  - nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real (em chaves OU valores);'
Write-Host '  - nenhum token, cabeçalho de credencial ou identificador de sessão/agente/chamada real;'
Write-Host '  - textos e chaves desconhecidas substituídos por txt-N/redigido-N/id-N/num-N/chave-N.'
Write-Host "Compartilhe SOMENTE $final depois da revisão. Nunca raw\, quarentena\ ou reprovadas\."
