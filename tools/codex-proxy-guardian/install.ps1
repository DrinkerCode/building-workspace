[CmdletBinding()]
param(
    [string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'CodexProxyGuardian'),
    [string]$TaskName = 'CodexProxyGuardian'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function New-HiddenVbs {
    param(
        [Parameter(Mandatory)][string]$TargetPath,
        [Parameter(Mandatory)][string]$ScriptPath
    )
    $content = @"
Set shell = CreateObject("WScript.Shell")
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$ScriptPath""", 0, False
"@
    Set-Content -LiteralPath $TargetPath -Value $content -Encoding ASCII
}

function New-TaskXml {
    param(
        [Parameter(Mandatory)][string]$Command,
        [Parameter(Mandatory)][string]$Arguments,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$UserId
    )
    $cmd = [Security.SecurityElement]::Escape($Command)
    $args = [Security.SecurityElement]::Escape($Arguments)
    $wd = [Security.SecurityElement]::Escape($WorkingDirectory)
    $uid = [Security.SecurityElement]::Escape($UserId)
    return @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.4" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Codex proxy guardian</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <Delay>PT20S</Delay>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$uid</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <DisallowStartOnRemoteAppSession>false</DisallowStartOnRemoteAppSession>
    <UseUnifiedSchedulingEngine>true</UseUnifiedSchedulingEngine>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>$cmd</Command>
      <Arguments>$args</Arguments>
      <WorkingDirectory>$wd</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"@
}

$sourceRoot = $PSScriptRoot
New-Item -ItemType Directory -Force -Path $InstallRoot | Out-Null
Copy-Item -LiteralPath (Join-Path $sourceRoot 'codex-proxy-guardian.ps1') -Destination (Join-Path $InstallRoot 'codex-proxy-guardian.ps1') -Force
Copy-Item -LiteralPath (Join-Path $sourceRoot 'codex-proxy-guardian.config.json') -Destination (Join-Path $InstallRoot 'codex-proxy-guardian.config.json') -Force
Copy-Item -LiteralPath (Join-Path $sourceRoot 'uninstall.ps1') -Destination (Join-Path $InstallRoot 'uninstall.ps1') -Force

$launcher = Join-Path $InstallRoot 'start-hidden.vbs'
New-HiddenVbs -TargetPath $launcher -ScriptPath (Join-Path $InstallRoot 'codex-proxy-guardian.ps1')

$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskXml = New-TaskXml -Command 'powershell.exe' -Arguments ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f (Join-Path $InstallRoot 'codex-proxy-guardian.ps1')) -WorkingDirectory $InstallRoot -UserId $user
$taskXmlPath = Join-Path $InstallRoot 'CodexProxyGuardian.task.xml'
Set-Content -LiteralPath $taskXmlPath -Value $taskXml -Encoding Unicode

$taskCreated = $false
try {
    $taskOutput = & schtasks.exe /Create /TN $TaskName /XML $taskXmlPath /F 2>&1
    $taskCreated = ($LASTEXITCODE -eq 0)
    if (-not $taskCreated) {
        Write-Warning ("Scheduled task creation failed (exit {0}): {1}" -f $LASTEXITCODE, ($taskOutput -join ' '))
    }
} catch {
    Write-Warning ("Scheduled task creation failed: {0}" -f $_.Exception.Message)
    $taskCreated = $false
}

if (-not $taskCreated) {
    $startup = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
    New-Item -ItemType Directory -Force -Path $startup | Out-Null
    Copy-Item -LiteralPath $launcher -Destination (Join-Path $startup 'CodexProxyGuardian.vbs') -Force
}

Write-Host "Installed to $InstallRoot"
Write-Host ("Autostart: {0}" -f ($(if ($taskCreated) { 'scheduled task' } else { 'startup folder fallback' })))
