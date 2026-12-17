[CmdletBinding()]
param(
    [string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'CodexProxyGuardian'),
    [string]$TaskName = 'CodexProxyGuardian'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    & schtasks.exe /Delete /TN $TaskName /F | Out-Null
} catch {
}

$startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
$startupItem = Join-Path $startup 'CodexProxyGuardian.vbs'
if (Test-Path -LiteralPath $startupItem) {
    Remove-Item -LiteralPath $startupItem -Force
}

if (Test-Path -LiteralPath $InstallRoot) {
    Remove-Item -LiteralPath $InstallRoot -Recurse -Force
}

Write-Host 'CodexProxyGuardian removed.'
