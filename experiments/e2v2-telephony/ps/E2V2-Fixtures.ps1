# E2-V2 / B2-0 — gera e confere UMA fixture anonimizada a partir de UM relatório bruto LOCAL.
# Executar na pasta experiments\e2v2-telephony, SÓ depois de autorização da B2-0:
#   .\ps\E2V2-Fixtures.ps1 -Attempt <pasta-da-tentativa-em-runs> -Label L2
# Sem rede. Nenhum relatório bruto sai deste computador. Ver FIXTURES.md.
param(
  [Parameter(Mandatory = $true)][string]$Attempt,
  [Parameter(Mandatory = $true)][ValidateSet('L1', 'L2', 'L3', 'L5')][string]$Label,
  [string]$Report = 'report-1.json'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path '.\tools\anonymize-report.mjs')) { throw 'Execute na pasta experiments\e2v2-telephony.' }

$raw = Join-Path 'runs' (Join-Path $Attempt (Join-Path 'raw' $Report))
$out = Join-Path 'runs\fixtures' "$Label.json"
if (-not (Test-Path $raw)) { throw "Relatório bruto não encontrado: $raw" }
if (Test-Path $out) { throw "A fixture $out já existe. Apague-a conscientemente antes de gerar de novo." }

Write-Host "1/3 Anonimizando (sem rede)..."
node .\tools\anonymize-report.mjs $raw $out
if ($LASTEXITCODE -ne 0) { throw 'Falha na anonimização.' }

Write-Host "2/3 Conferindo estrutura, argumentos, vazamento e lista permitida pelo código da VAP..."
$rawRel = "experiments/e2v2-telephony/" + ($raw -replace '\\', '/')
$outRel = "experiments/e2v2-telephony/" + ($out -replace '\\', '/')
Push-Location ..\..
try {
  node --experimental-transform-types --no-warnings `
    --import ./packages/database/src/test-support/typescript-source-loader.mjs `
    experiments/e2v2-telephony/tools/fixture-check.mjs $rawRel $outRel
  $check = $LASTEXITCODE
} finally { Pop-Location }

if ($check -ne 0) {
  $rejected = 'runs\fixtures\reprovadas'
  New-Item -ItemType Directory -Force -Path $rejected | Out-Null
  Move-Item $out (Join-Path $rejected "$Label.json") -Force
  Write-Host "REPROVADA: fixture movida para $rejected. NÃO compartilhe. Envie só o veredito acima." -ForegroundColor Red
  exit 1
}

Write-Host "3/3 APROVADA na verificação automática." -ForegroundColor Green
Write-Host "Revisão manual OBRIGATÓRIA antes de compartilhar (checklist em FIXTURES.md §4): abra $out e confira"
Write-Host "  - nenhum nome, empresa, cargo, telefone, e-mail, endereço ou URL real;"
Write-Host "  - nenhum token, cabeçalho de credencial ou identificador de sessão/agente/chamada real;"
Write-Host "  - textos substituídos por txt-N/redigido-N/id-N/num-N/chave-N."
Write-Host "Compartilhe SOMENTE runs\fixtures\$Label.json depois da revisão. Nunca a pasta raw."
