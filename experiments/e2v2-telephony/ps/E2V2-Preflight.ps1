# E2-V2 — verificação prévia OFFLINE (sem ligação, sem custo, sem recursos no fornecedor).
# Executar na pasta experiments\e2v2-telephony:   .\ps\E2V2-Preflight.ps1
$ErrorActionPreference = 'Stop'
$ok = $true
function Step([string]$Name, [scriptblock]$Block) {
  Write-Host "== $Name"
  & $Block
  if ($LASTEXITCODE -ne 0) { Write-Host "FALHA: $Name" -ForegroundColor Red; $script:ok = $false }
  else { Write-Host "OK: $Name" -ForegroundColor Green }
}

$major = [int]((node --version).TrimStart('v').Split('.')[0])
if ($major -lt 22) { Write-Host "Node $major < 22" -ForegroundColor Red; exit 1 }
Step 'Testes do harness (sem rede)' { npm test --silent }
Step 'Paridade com o código da VAP (requer pnpm install na raiz)' { npm run test:vap --silent }
Step 'Ensaio a seco de ponta a ponta' { npm run rehearse --silent }

if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
  Write-Host 'cloudflared ausente: winget install --id Cloudflare.cloudflared' -ForegroundColor Yellow
}
$required = 'TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER','E2V2_OPERATOR_PHONE',
  'MILLIS_PRIVATE_KEY','MILLIS_PUBLIC_KEY','MILLIS_VOICE_PROVIDER','MILLIS_VOICE_ID','E2V2_PUBLIC_BASE_URL'
$missing = $required | Where-Object { -not (Test-Path "Env:$_") }
if ($missing) { Write-Host ("Variáveis ausentes (rode . .\ps\E2V2-Env.ps1): " + ($missing -join ', ')) -ForegroundColor Yellow }
else { Write-Host 'Variáveis presentes (valores não exibidos).' -ForegroundColor Green }
if ($env:E2V2_ARMED -eq 'SIM') { Write-Host 'ATENÇÃO: E2V2_ARMED=SIM — desarme até a hora da ligação.' -ForegroundColor Yellow }

if ($ok) { Write-Host 'PREFLIGHT OFFLINE: OK' -ForegroundColor Green; exit 0 }
Write-Host 'PREFLIGHT OFFLINE: FALHOU' -ForegroundColor Red; exit 1
