param([ValidateSet('start','stop','status')][string]$Action = 'start', [switch]$NoBrowser, [ValidateSet('cloudflare','ngrok')][string]$Provider)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
function Test-DemoDockerEngine {
  $previous = $ErrorActionPreference
  try { $ErrorActionPreference = 'Continue'; & docker.exe info --format '{{.ServerVersion}}' 2>$null | Out-Null; return ($LASTEXITCODE -eq 0) }
  finally { $ErrorActionPreference = $previous }
}
try {
  if ($PSVersionTable.PSVersion.Major -lt 5) { throw 'Windows PowerShell 5.1 or newer is required on the main server.' }
  if ($Action -eq 'start') {
    [void](Get-Command docker.exe -ErrorAction Stop)
    if (-not (Test-DemoDockerEngine)) {
      $desktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
      if (-not (Test-Path -LiteralPath $desktop)) { throw 'Docker Desktop was not found.' }
      Start-Process -FilePath $desktop -WindowStyle Hidden
      $deadline = [DateTime]::UtcNow.AddSeconds(180)
      do { if (Test-DemoDockerEngine) { break }; Start-Sleep -Seconds 2 } while ([DateTime]::UtcNow -lt $deadline)
      if (-not (Test-DemoDockerEngine)) { throw 'Docker Engine readiness timeout.' }
    }
  }
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  foreach ($folder in @((Join-Path $root '.hotelos-demo'), (Join-Path $root '.hotelos\state'))) {
    [void](New-Item -ItemType Directory -Force -Path $folder)
    & icacls.exe $folder '/inheritance:r' '/grant:r' ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot restrict demo configuration/control to this Windows user and SYSTEM.' }
  }
  $arguments = @((Join-Path $PSScriptRoot 'cli.mjs'), $Action)
  if ($Provider) { $arguments += ('--provider=' + $Provider) }
  if ($NoBrowser) { $arguments += '--no-browser' }
  & node.exe @arguments
  exit $LASTEXITCODE
} catch { Write-Error 'HotelOS DEMO failed. No production reset, password change or unprotected fallback was attempted.'; exit 1 }
