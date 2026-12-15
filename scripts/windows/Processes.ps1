param([Parameter(Mandatory=$true)][string]$ProjectRoot)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($ProjectRoot).Replace('\','/').TrimEnd('/').ToLowerInvariant()
$nodes = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | ForEach-Object {
    $command = ([string]$_.CommandLine).Replace('\','/').ToLowerInvariant()
    $role = $null
    if ($command -match 'apps/api/(src/main\.ts|dist/main\.js)') { $role = 'api' }
    elseif ($command -match 'apps/bot/(src/main\.ts|dist/main\.js)') { $role = 'bot' }
    elseif ($command -match 'next/dist/(server/lib/start-server\.js|bin/next)') { $role = 'web' }
    if ($role) {
        [PSCustomObject]@{ pid=[int]$_.ProcessId; role=$role; verifiedRoot=$command.Contains($root + '/'); startedAt=$_.CreationDate.ToUniversalTime().ToString('o') }
    }
})
$ports = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 3000 -or $_.LocalPort -eq 3001 } | ForEach-Object {
    [PSCustomObject]@{ port=[int]$_.LocalPort; pid=[int]$_.OwningProcess; address=[string]$_.LocalAddress }
})
[PSCustomObject]@{ processes=$nodes; ports=$ports } | ConvertTo-Json -Depth 4 -Compress
