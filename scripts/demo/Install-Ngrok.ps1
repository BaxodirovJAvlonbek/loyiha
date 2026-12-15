$ErrorActionPreference = 'Stop'
# Use the vendor-recommended Microsoft Store distribution. Never restore a
# quarantined binary, weaken Application Control, or accept license terms here.
$packages = @(Get-AppxPackage '*ngrok*' | Where-Object {
  $_.SignatureKind -eq 'Store' -and $_.Publisher -match '(?i)ngrok' -and $_.Status -eq 'Ok'
})
if ($packages.Count -ne 1) {
  throw 'Install the official ngrok Microsoft Store app (9MVS1J51GMK6) after reviewing its agreements: https://apps.microsoft.com/detail/9mvs1j51gmk6 . No security policy or license acceptance was changed.'
}
$package = $packages[0]
$candidates = @(Get-ChildItem -LiteralPath $package.InstallLocation -Filter 'ngrok.exe' -File -Recurse)
if ($candidates.Count -ne 1) { throw 'Cannot identify one executable in the trusted Store package. No alternate binary was launched.' }
$binary = $candidates[0].FullName
# Execute in its signed Store location; never copy it outside the package.
& $binary version | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'The official Store agent could not run. Respect Windows security policy; no fallback was attempted.' }
Write-Output $binary
