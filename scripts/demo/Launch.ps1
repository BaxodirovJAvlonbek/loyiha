param([ValidateSet('cloudflare','ngrok')][string]$Provider = 'cloudflare')
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$folder = Join-Path $root '.hotelos-demo'
[void](New-Item -ItemType Directory -Force -Path $folder)
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$entry = 'manager.mjs'
if ($Provider -eq 'ngrok') { $entry = 'ngrok-manager.mjs' }
$arguments = @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"' + (Join-Path $PSScriptRoot 'Run-InJob.ps1') + '"'),'-Entry',('"' + (Join-Path $PSScriptRoot $entry) + '"'))
$process = Start-Process -FilePath $shell -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardError (Join-Path $folder 'supervisor.log') -RedirectStandardOutput (Join-Path $folder 'supervisor-output.log') -PassThru
Write-Output ('Private demo supervisor launched: ' + $process.Id)
