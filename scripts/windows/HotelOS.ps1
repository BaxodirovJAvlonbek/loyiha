[CmdletBinding()]
param(
    [ValidateSet('Start','Stop','Status','InstallShortcuts','EnableAutostart','DisableAutostart')]
    [string]$Action = 'Start',
    [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))

function New-HotelOSShortcut([string]$Folder, [string]$Name, [string]$Target, [string]$Arguments = '') {
    $shortcutPath = Join-Path $Folder ($Name + '.lnk')
    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut($shortcutPath)
    if ((Test-Path -LiteralPath $shortcutPath) -and $link.TargetPath -ne $Target) {
        throw 'A different shortcut already uses this name; it was not overwritten.'
    }
    $link.TargetPath = $Target
    $link.Arguments = $Arguments
    $link.WorkingDirectory = $projectRoot
    $icon = Join-Path $projectRoot 'assets\hotelos.ico'
    if (Test-Path -LiteralPath $icon) { $link.IconLocation = $icon + ',0' }
    else { $link.IconLocation = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') + ',0' }
    $link.Description = 'HotelOS local application launcher'
    $link.Save()
    Write-Host ('Created: ' + $shortcutPath)
}

try {
    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'package.json'))) { throw 'HotelOS project files were not found.' }
    $startFile = Join-Path $projectRoot 'START-HOTELOS.bat'
    if ($Action -eq 'InstallShortcuts') {
        $desktop = [Environment]::GetFolderPath('Desktop')
        New-HotelOSShortcut $desktop ('HotelOS ' + [char]0x2014 + ' Ishga tushirish') $startFile
        New-HotelOSShortcut $desktop ('HotelOS ' + [char]0x2014 + ' To' + [char]0x2018 + 'xtatish') (Join-Path $projectRoot 'STOP-HOTELOS.bat')
        exit 0
    }
    if ($Action -eq 'EnableAutostart') {
        Write-Host 'OPTIONAL: start HotelOS for this Windows user at sign-in.'
        if ((Read-Host 'Type YES to enable; anything else cancels') -cne 'YES') { Write-Host 'Not enabled.'; exit 0 }
        New-HotelOSShortcut ([Environment]::GetFolderPath('Startup')) 'HotelOS local startup' $startFile '--no-pause'
        exit 0
    }
    if ($Action -eq 'DisableAutostart') {
        $startupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'HotelOS local startup.lnk'
        if (Test-Path -LiteralPath $startupLink) {
            $shell = New-Object -ComObject WScript.Shell
            if ($shell.CreateShortcut($startupLink).TargetPath -ne $startFile) { throw 'Autostart shortcut belongs to another target; it was not removed.' }
            Remove-Item -LiteralPath $startupLink
        }
        Write-Host 'HotelOS automatic sign-in startup disabled.'
        exit 0
    }
    # State contains random local-control credentials. Restrict it to this user/SYSTEM.
    $userSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    foreach ($relative in @('.hotelos', '.hotelos\state', 'logs')) {
        $folder = Join-Path $projectRoot $relative
        [void](New-Item -ItemType Directory -Force -Path $folder)
        & icacls.exe $folder '/inheritance:r' '/grant:r' ('*' + $userSid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' /Q | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not protect local state/logs.' }
    }
    Set-Location -LiteralPath $projectRoot
    $nodeArgs = @((Join-Path $PSScriptRoot 'hotelos.mjs'), $Action.ToLowerInvariant())
    if ($NoBrowser) { $nodeArgs += '--no-browser' }
    & node.exe @nodeArgs
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine('HotelOS launcher could not complete. Check the project location, Node.js, file permissions and sanitized logs.')
    exit 1
}
