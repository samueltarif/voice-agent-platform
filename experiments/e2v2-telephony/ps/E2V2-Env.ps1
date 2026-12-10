# E2-V2 — variáveis de ambiente SÓ desta janela do PowerShell (nada é gravado em disco).
# Uso (carregar no shell atual, com o ponto):   . .\ps\E2V2-Env.ps1
# Segredos são pedidos sem eco. Não cole valores em arquivos, chats ou commits.

function Read-E2V2Secret([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

$env:TWILIO_ACCOUNT_SID   = Read-Host -Prompt 'TWILIO_ACCOUNT_SID (AC...)'
$env:TWILIO_AUTH_TOKEN    = Read-E2V2Secret 'TWILIO_AUTH_TOKEN (oculto)'
$env:TWILIO_FROM_NUMBER   = Read-Host -Prompt 'Número Twilio de origem da E0 (+1...)'
$env:E2V2_OPERATOR_PHONE  = Read-Host -Prompt 'Seu celular verificado (+55...)'
$env:MILLIS_PRIVATE_KEY   = Read-E2V2Secret 'MILLIS_PRIVATE_KEY (oculta)'
$env:MILLIS_PUBLIC_KEY    = Read-E2V2Secret 'MILLIS_PUBLIC_KEY (oculta)'
$env:MILLIS_VOICE_PROVIDER = Read-Host -Prompt 'Provedor de voz NÃO premium (ex.: elevenlabs)'
$env:MILLIS_VOICE_ID      = Read-Host -Prompt 'voice_id da voz escolhida'
$llm = Read-Host -Prompt 'Modelo LLM (Enter = padrão da Millis)'
if ($llm) { $env:MILLIS_LLM_MODEL = $llm } else { Remove-Item Env:MILLIS_LLM_MODEL -ErrorAction SilentlyContinue }
$env:E2V2_PUBLIC_BASE_URL = Read-Host -Prompt 'URL https do túnel (https://....trycloudflare.com)'
$env:E2V2_ARMED = 'NAO'

Write-Host 'Variáveis definidas só nesta janela. E2V2_ARMED=NAO (armar apenas na hora da ligação).'
Write-Host 'Para limpar ao final:  . .\ps\E2V2-Clear.ps1'
