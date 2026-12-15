$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$folder = Join-Path $root '.hotelos-demo'
try {
  $binary = & (Join-Path $PSScriptRoot 'Install-Ngrok.ps1')
  [void](New-Item -ItemType Directory -Force -Path $folder)
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & icacls.exe $folder '/inheritance:r' '/grant:r' ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Cannot protect private demo configuration.' }
  $path = Join-Path $folder 'ngrok.json'
  if (Test-Path -LiteralPath $path) { throw 'Private ngrok configuration already exists. Refusing automatic credential rotation; contact the administrator for a deliberate update.' }
  Write-Output 'Use an ngrok FREE account and its assigned HTTPS dev domain. No card, subscription or custom domain is needed.'
  $origin = (Read-Host 'Assigned HTTPS dev domain (https://...ngrok-free.app or .dev)').Trim().TrimEnd('/')
  if ($origin -notmatch '^https://[a-z0-9]+(?:-[a-z0-9]+)*\.ngrok-free\.(?:app|dev)$') { throw 'Only the exact HTTPS dev domain from your free account is accepted.' }
  $secureToken = Read-Host 'Paste your ngrok authtoken (hidden; never paste it into chat)' -AsSecureString
  $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
  try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
  if ($token -notmatch '^[A-Za-z0-9_-]{20,200}$') { throw 'The hidden input must be only the ngrok authtoken, not a command.' }
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $gateBytes = New-Object byte[] 24; $rng.GetBytes($gateBytes)
    $proofBytes = New-Object byte[] 32; $rng.GetBytes($proofBytes)
  } finally { $rng.Dispose() }
  $password = 'Gate-' + [Convert]::ToBase64String($gateBytes).TrimEnd('=').Replace('+','-').Replace('/','_')
  $proof = [BitConverter]::ToString($proofBytes).Replace('-','').ToLowerInvariant()
  $config = @{ version = 1; origin = $origin; authtoken = $token; executable = $binary; username = 'demo_gate'; password = $password; originSecret = $proof }
  $utf8 = New-Object Text.UTF8Encoding($false)
  [IO.File]::WriteAllText((Join-Path $folder 'DEMO-ACCESS.txt'), ("HotelOS DEMO outer HTTPS access only`r`nURL: " + $origin + "`r`nUsername: demo_gate`r`nPassword: " + $password + "`r`nKeep private. HotelOS uses separate DEMO-LOGIN.txt credentials.`r`n"), $utf8)
  [IO.File]::WriteAllText($path, ($config | ConvertTo-Json), $utf8)
  $token = $null; $password = $null; $config = $null
  Write-Output ('Private setup saved. Access credentials: ' + (Join-Path $folder 'DEMO-ACCESS.txt'))
  Write-Output 'No endpoint was started. Use START-HOTELOS-DEMO-NGROK.bat after stopping only the previous demo.'
} catch { Write-Error 'ngrok demo setup was not completed. Check official Store installation/agreements, the free dev domain and private file permissions. No tunnel or production change was attempted.'; exit 1 }
