# E2-V2 — remove da janela atual todas as variáveis do experimento.
# Uso:   . .\ps\E2V2-Clear.ps1
# Inclui NODE_USE_SYSTEM_CA (definida só para contornar o certificado corporativo no Windows,
# mantendo a validação TLS) e as variáveis opcionais de portas, diretórios e ensaio.
$names = 'TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER','E2V2_OPERATOR_PHONE',
  'MILLIS_PRIVATE_KEY','MILLIS_PUBLIC_KEY','MILLIS_VOICE_PROVIDER','MILLIS_VOICE_ID','MILLIS_LLM_MODEL',
  'MILLIS_API_BASE','MILLIS_WS_BASE',
  'E2V2_PUBLIC_BASE_URL','E2V2_ARMED','E2V2_JUSTIFICATION','E2V2_RUNS_DIR','E2V2_LAB_CONTROL',
  'E2V2_LAB_CONTROL_PORT','E2V2_LAB_PORT','E2V2_SLOW_REPLY_MS','E2V2_KEEP_REHEARSAL',
  'NODE_USE_SYSTEM_CA'
foreach ($name in $names) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
$left = @($names | Where-Object { Test-Path "Env:$_" })
if ($left.Count -gt 0) { Write-Host ('Ainda definidas: ' + ($left -join ', ')) -ForegroundColor Yellow }
else { Write-Host 'Variáveis do E2-V2 (inclusive NODE_USE_SYSTEM_CA) removidas desta janela.' }
