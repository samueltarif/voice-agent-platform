# E2-V2 — remove da janela atual todas as variáveis do experimento.
# Uso:   . .\ps\E2V2-Clear.ps1
$names = 'TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_FROM_NUMBER','E2V2_OPERATOR_PHONE',
  'MILLIS_PRIVATE_KEY','MILLIS_PUBLIC_KEY','MILLIS_VOICE_PROVIDER','MILLIS_VOICE_ID','MILLIS_LLM_MODEL',
  'E2V2_PUBLIC_BASE_URL','E2V2_ARMED','E2V2_JUSTIFICATION'
foreach ($name in $names) { Remove-Item "Env:$name" -ErrorAction SilentlyContinue }
Write-Host 'Variáveis do E2-V2 removidas desta janela.'
