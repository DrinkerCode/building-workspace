[CmdletBinding()]
param(
    [string]$ConfigPath = (Join-Path $PSScriptRoot 'codex-proxy-guardian.config.json'),
    [switch]$Once,
    [switch]$Quiet
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Resolve-GuardianPath {
    param([Parameter(Mandatory)][string]$Value)
    $expanded = [Environment]::ExpandEnvironmentVariables($Value)
    if ([string]::IsNullOrWhiteSpace($expanded)) { return $expanded }
    if ([System.IO.Path]::IsPathRooted($expanded)) { return $expanded }
    return (Join-Path $PSScriptRoot $expanded)
}

function New-DefaultConfig {
    return [ordered]@{
        proxyDiscovery = [ordered]@{
            sources = @(
                [ordered]@{
                    name = 'vortex-json'
                    type = 'json_file'
                    path = '%APPDATA%\sdkdns\vortex.json'
                    host = '127.0.0.1'
                    portProperty = 'proxy_port'
                    enabledProperty = 'connected'
                    requireEnabled = $true
                    scheme = 'http'
                },
                [ordered]@{
                    name = 'vortex-process'
                    type = 'listening_process'
                    processName = 'com.vortex.helper'
                    candidatePorts = @(7897)
                    host = '127.0.0.1'
                    scheme = 'http'
                },
                [ordered]@{
                    name = 'system-proxy'
                    type = 'system_proxy'
                    scheme = 'http'
                }
            )
        }
        codex = [ordered]@{
            executablePath = ''
            processNames = @('codex', 'codex-code-mode-host', 'cc-switch')
            launchIfMissing = $false
            restartGraceSeconds = 15
            startWindowStyle = 'Normal'
        }
        guardian = [ordered]@{
            pollIntervalSeconds = 15
            debounceSeconds = 8
            retryBackoffSeconds = 30
            logDirectory = '%LOCALAPPDATA%\CodexProxyGuardian\logs'
            stateDirectory = '%LOCALAPPDATA%\CodexProxyGuardian\state'
            stateFileName = 'guardian-state.json'
            mutexName = 'Global\CodexProxyGuardian'
            allowDirectFallback = $false
            noProxyValue = 'localhost,127.0.0.1,::1'
            managedEnvVars = @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy')
        }
    }
}

function Merge-Hashtable {
    param(
        [Parameter(Mandatory)]$Base,
        [Parameter(Mandatory)]$Override
    )
    $result = [ordered]@{}
    foreach ($key in $Base.Keys) {
        $baseValue = $Base[$key]
        if ($Override.Contains($key)) {
            $overrideValue = $Override[$key]
            if ($baseValue -is [System.Collections.IDictionary] -and $overrideValue -is [System.Collections.IDictionary]) {
                $result[$key] = Merge-Hashtable -Base $baseValue -Override $overrideValue
            } elseif ($baseValue -is [object[]] -and $overrideValue -is [object[]]) {
                $result[$key] = @($overrideValue)
            } else {
                $result[$key] = $overrideValue
            }
        } else {
            $result[$key] = $baseValue
        }
    }
    foreach ($key in $Override.Keys) {
        if (-not $result.Contains($key)) {
            $result[$key] = $Override[$key]
        }
    }
    return $result
}

function ConvertTo-PlainObject {
    param([Parameter(Mandatory)]$InputObject)
    if ($InputObject -is [System.Collections.IDictionary]) {
        $o = [ordered]@{}
        foreach ($key in $InputObject.Keys) {
            $o[$key] = ConvertTo-PlainObject $InputObject[$key]
        }
        return $o
    }
    $properties = @()
    if ($InputObject -is [psobject]) {
        $properties = @($InputObject.PSObject.Properties)
    }
    if ($InputObject -is [psobject] -and $properties.Count -gt 0) {
        $o = [ordered]@{}
        foreach ($property in $properties) {
            $o[$property.Name] = ConvertTo-PlainObject $property.Value
        }
        return $o
    }
    if ($InputObject -is [System.Collections.IEnumerable] -and -not ($InputObject -is [string])) {
        $arr = @()
        foreach ($item in $InputObject) { $arr += ,(ConvertTo-PlainObject $item) }
        return $arr
    }
    return $InputObject
}

function Get-GuardianConfig {
    $defaults = New-DefaultConfig
    if (-not (Test-Path $ConfigPath)) {
        $defaults | ConvertTo-Json -Depth 12 | Set-Content -Encoding UTF8 $ConfigPath
    }
    $raw = Get-Content -Raw -LiteralPath $ConfigPath
    if ([string]::IsNullOrWhiteSpace($raw)) {
        return $defaults
    }
    $loaded = $raw | ConvertFrom-Json
    $loadedHash = ConvertTo-PlainObject $loaded
    return Merge-Hashtable -Base $defaults -Override $loadedHash
}

function Initialize-Logging {
    param([Parameter(Mandatory)]$Config)
    $dir = Resolve-GuardianPath $Config.guardian.logDirectory
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $file = Join-Path $dir ('guardian-{0:yyyyMMdd}.log' -f [DateTime]::UtcNow)
    return $file
}

function Rotate-Logs {
    param(
        [Parameter(Mandatory)][string]$LogDirectory,
        [int]$MaxFiles = 14
    )
    $logs = @(Get-ChildItem -LiteralPath $LogDirectory -Filter '*.log' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
    if ($logs.Count -le $MaxFiles) { return }
    $logs | Select-Object -Skip $MaxFiles | Remove-Item -Force -ErrorAction SilentlyContinue
}

function Write-Log {
    param(
        [Parameter(Mandatory)][string]$Message,
        [ValidateSet('INFO','WARN','ERROR')][string]$Level = 'INFO'
    )
    $line = '{0} {1} {2}' -f ([DateTime]::UtcNow.ToString('o')), $Level, $Message
    Add-Content -LiteralPath $script:LogFile -Value $line -Encoding UTF8
    if (-not $Quiet) {
        Write-Host $line
    }
}

function Read-State {
    param([Parameter(Mandatory)]$Config)
    $dir = Resolve-GuardianPath $Config.guardian.stateDirectory
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $path = Join-Path $dir $Config.guardian.stateFileName
    if (-not (Test-Path $path)) {
        return [ordered]@{}
    }
    try {
        return (Get-Content -Raw -LiteralPath $path | ConvertFrom-Json | ConvertTo-PlainObject)
    } catch {
        return [ordered]@{}
    }
}

function Save-State {
    param(
        [Parameter(Mandatory)]$Config,
        [Parameter(Mandatory)]$State
    )
    $dir = Resolve-GuardianPath $Config.guardian.stateDirectory
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $path = Join-Path $dir $Config.guardian.stateFileName
    $State | ConvertTo-Json -Depth 16 | Set-Content -LiteralPath $path -Encoding UTF8
}

function Get-StateValue {
    param(
        [Parameter(Mandatory)]$State,
        [Parameter(Mandatory)][string]$Name,
        $Default = $null
    )
    if ($null -eq $State) { return $Default }
    if ($State.Contains($Name)) { return $State[$Name] }
    return $Default
}

function Set-StateValue {
    param(
        [Parameter(Mandatory)]$State,
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)]$Value
    )
    $State[$Name] = $Value
}

function Get-SystemProxyCandidate {
    try {
        $settings = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction Stop
        if ($settings.ProxyEnable -ne 1 -or [string]::IsNullOrWhiteSpace($settings.ProxyServer)) {
            return $null
        }
        $server = $settings.ProxyServer
        $scheme = 'http'
        $hostPort = $server
        if ($server -match '=') {
            $pairs = @{}
            foreach ($part in ($server -split ';')) {
                if ($part -match '^(?<key>[^=]+)=(?<value>.+)$') {
                    $pairs[$Matches.key.ToLowerInvariant()] = $Matches.value
                }
            }
            if ($pairs.ContainsKey('http')) {
                $scheme = 'http'
                $hostPort = $pairs['http']
            } elseif ($pairs.ContainsKey('https')) {
                $scheme = 'http'
                $hostPort = $pairs['https']
            } elseif ($pairs.ContainsKey('socks')) {
                $scheme = 'socks5'
                $hostPort = $pairs['socks']
            } else {
                return $null
            }
        }
        if ($hostPort -notmatch '^[^:]+:\d+$') {
            return $null
        }
        return [ordered]@{
            source = 'system-proxy'
            scheme = $scheme
            host = ($hostPort -split ':')[0]
            port = [int](($hostPort -split ':')[-1])
            uri = ('{0}://{1}' -f $scheme, $hostPort)
        }
    } catch {
        return $null
    }
}

function Get-JsonProxyCandidate {
    param([Parameter(Mandatory)]$Source)
    $path = Resolve-GuardianPath $Source.path
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    try {
        $obj = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
    } catch {
        return $null
    }
    if ($Source.requireEnabled -and $Source.enabledProperty) {
        $enabled = $obj.($Source.enabledProperty)
        if ($enabled -is [bool] -and -not $enabled) { return $null }
    }
    $port = $obj.($Source.portProperty)
    if (-not $port) { return $null }
    $host = if ($Source.host) { $Source.host } else { '127.0.0.1' }
    $scheme = if ($Source.scheme) { $Source.scheme } else { 'http' }
    return [ordered]@{
        source = $Source.name
        scheme = $scheme
        host = $host
        port = [int]$port
        uri = ('{0}://{1}:{2}' -f $scheme, $host, [int]$port)
    }
}

function Get-TcpListeners {
    $listeners = @()
    $netstat = & netstat -ano -p tcp 2>$null
    foreach ($line in $netstat) {
        if ($line -notmatch '^\s*TCP\s+(?<local>\S+)\s+\S+\s+LISTENING\s+(?<pid>\d+)\s*$') { continue }
        $local = $Matches.local
        $pid = [int]$Matches.pid
        $address = $null
        $port = $null
        if ($local -match '^\[(?<addr>[^\]]+)\]:(?<port>\d+)$') {
            $address = $Matches.addr
            $port = [int]$Matches.port
        } elseif ($local -match '^(?<addr>.*):(?<port>\d+)$') {
            $address = $Matches.addr
            $port = [int]$Matches.port
        }
        if ($port) {
            $listeners += [ordered]@{
                address = $address
                port = $port
                pid = $pid
            }
        }
    }
    return $listeners
}

function Get-ListeningProcessCandidate {
    param([Parameter(Mandatory)]$Source)
    $procName = $Source.processName
    if ([string]::IsNullOrWhiteSpace($procName)) { return $null }
    $procs = Get-Process -Name $procName -ErrorAction SilentlyContinue
    if (-not $procs) { return $null }
    $candidatePorts = @()
    if ($Source.candidatePorts) { $candidatePorts = @($Source.candidatePorts | ForEach-Object { [int]$_ }) }
    $listeners = Get-TcpListeners
    $matches = $listeners | Where-Object {
        $procs.Id -contains $_.pid -and (
            $candidatePorts.Count -eq 0 -or $candidatePorts -contains $_.port
        )
    }
    if (-not $matches) { return $null }
    $best = $matches | Sort-Object @{Expression = 'port'; Ascending = $true} | Select-Object -First 1
    $host = if ($Source.host) { $Source.host } else { $best.address }
    if ([string]::IsNullOrWhiteSpace($host) -or $host -eq '0.0.0.0' -or $host -eq '::' ) {
        $host = '127.0.0.1'
    }
    $scheme = if ($Source.scheme) { $Source.scheme } else { 'http' }
    return [ordered]@{
        source = $Source.name
        scheme = $scheme
        host = $host
        port = [int]$best.port
        uri = ('{0}://{1}:{2}' -f $scheme, $host, [int]$best.port)
    }
}

function Test-TcpEndpoint {
    param(
        [Parameter(Mandatory)][string]$HostName,
        [Parameter(Mandatory)][int]$Port
    )
    try {
        $client = [System.Net.Sockets.TcpClient]::new()
        $iar = $client.BeginConnect($HostName, $Port, $null, $null)
        if (-not $iar.AsyncWaitHandle.WaitOne(1000, $false)) {
            $client.Close()
            return $false
        }
        $client.EndConnect($iar)
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

function Resolve-ProxyCandidate {
    param([Parameter(Mandatory)]$Config)
    foreach ($source in $Config.proxyDiscovery.sources) {
        $candidate = switch ($source.type) {
            'json_file' { Get-JsonProxyCandidate -Source $source }
            'listening_process' { Get-ListeningProcessCandidate -Source $source }
            'system_proxy' { Get-SystemProxyCandidate }
            default { $null }
        }
        if (-not $candidate) { continue }
        if (-not (Test-TcpEndpoint -HostName $candidate.host -Port $candidate.port)) {
            Write-Log "proxy candidate rejected: $($candidate.uri) source=$($candidate.source) reason=port-not-listening" 'WARN'
            continue
        }
        return $candidate
    }
    return $null
}

function Get-CodexExecutable {
    param([Parameter(Mandatory)]$Config)
    if ($Config.codex.executablePath) {
        $resolved = Resolve-GuardianPath $Config.codex.executablePath
        if (Test-Path -LiteralPath $resolved) { return $resolved }
    }
    $cmd = Get-Command codex -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd -and $cmd.Source -and (Test-Path -LiteralPath $cmd.Source)) {
        return $cmd.Source
    }
    $searchRoot = Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
    if (Test-Path -LiteralPath $searchRoot) {
        $exe = Get-ChildItem -LiteralPath $searchRoot -Recurse -Filter 'codex.exe' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($exe) { return $exe.FullName }
    }
    $logRoot = Join-Path $env:LOCALAPPDATA 'Codex\Logs'
    if (Test-Path -LiteralPath $logRoot) {
        $hit = $null
        $files = Get-ChildItem -LiteralPath $logRoot -Recurse -Filter '*.log' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending
        foreach ($file in $files) {
            $m = Select-String -Path $file.FullName -Pattern 'codexCliPath=([^\s]+)' -ErrorAction SilentlyContinue
            if ($m) {
                $hit = $m | Select-Object -First 1
                break
            }
        }
        if ($hit) {
            $path = ($hit.Matches[0].Groups[1].Value).Trim()
            if (Test-Path -LiteralPath $path) { return $path }
        }
    }
    throw 'Unable to locate Codex executable.'
}

function Get-CodexProcess {
    param([Parameter(Mandatory)]$Config)
    $primary = Get-Process -Name 'codex' -ErrorAction SilentlyContinue | Sort-Object StartTime -Descending | Select-Object -First 1
    if ($primary) {
        $candidate = $primary
    } else {
        $procs = @()
        foreach ($name in $Config.codex.processNames) {
            $procs += Get-Process -Name $name -ErrorAction SilentlyContinue
        }
        if (-not $procs) { return $null }
        $candidate = $procs | Sort-Object StartTime -Descending | Select-Object -First 1
    }
    try {
        $start = $candidate.StartTime.ToUniversalTime().ToString('o')
    } catch {
        $start = $null
    }
    return [ordered]@{
        id = $candidate.Id
        name = $candidate.ProcessName
        startTimeUtc = $start
    }
}

function Is-ManagedCodexProcess {
    param(
        [Parameter(Mandatory)]$State,
        [Parameter(Mandatory)]$ProcessInfo
    )
    $managedPid = Get-StateValue -State $State -Name 'ManagedCodexPid'
    $managedStart = Get-StateValue -State $State -Name 'ManagedCodexStartUtc'
    if (-not $managedPid -or -not $managedStart) { return $false }
    if ($managedPid -ne $ProcessInfo.id) { return $false }
    return ($managedStart -eq $ProcessInfo.startTimeUtc)
}

function Stop-Codex {
    param([Parameter(Mandatory)]$Config)
    foreach ($name in $Config.codex.processNames) {
        Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    }
    $deadline = [DateTime]::UtcNow.AddSeconds([int]$Config.codex.restartGraceSeconds)
    while ([DateTime]::UtcNow -lt $deadline) {
        $left = Get-CodexProcess -Config $Config
        if (-not $left) { return }
        Start-Sleep -Milliseconds 500
    }
}

function Start-CodexWithProxy {
    param(
        [Parameter(Mandatory)]$Config,
        [Parameter(Mandatory)]$Candidate,
        [Parameter(Mandatory)]$State
    )
    $exe = Get-CodexExecutable -Config $Config
    $noProxy = $Config.guardian.noProxyValue
    $proxyUri = $Candidate.uri
    foreach ($key in @('HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy')) {
        Set-Item -Path ("Env:{0}" -f $key) -Value $proxyUri
    }
    foreach ($key in @('NO_PROXY', 'no_proxy')) {
        Set-Item -Path ("Env:{0}" -f $key) -Value $noProxy
    }
    $style = $Config.codex.startWindowStyle
    if ([string]::IsNullOrWhiteSpace($style)) { $style = 'Normal' }
    $process = Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -PassThru -WindowStyle $style
    Start-Sleep -Seconds 2
    $running = Get-CodexProcess -Config $Config
    Set-StateValue -State $State -Name 'ManagedCodexPid' -Value (if ($running) { $running.id } else { $process.Id })
    Set-StateValue -State $State -Name 'ManagedCodexStartUtc' -Value (if ($running) { $running.startTimeUtc } else { [DateTime]::UtcNow.ToString('o') })
    Set-StateValue -State $State -Name 'LastAppliedProxyUri' -Value $proxyUri
    Set-StateValue -State $State -Name 'LastAppliedSource' -Value $Candidate.source
    Set-StateValue -State $State -Name 'LastAppliedUtc' -Value ([DateTime]::UtcNow.ToString('o'))
    Save-State -Config $Config -State $State
    Write-Log ("codex started with proxy={0} source={1} pid={2}" -f $proxyUri, $Candidate.source, (Get-StateValue -State $State -Name 'ManagedCodexPid'))
}

function Write-StatusOnce {
    param(
        [Parameter(Mandatory)]$Config,
        [Parameter(Mandatory)]$State,
        [Parameter(Mandatory)][string]$StatusKey,
        [Parameter(Mandatory)][string]$Message
    )
    if ((Get-StateValue -State $State -Name 'LastStatusKey') -ne $StatusKey) {
        Set-StateValue -State $State -Name 'LastStatusKey' -Value $StatusKey
        Set-StateValue -State $State -Name 'LastStatusUtc' -Value ([DateTime]::UtcNow.ToString('o'))
        Save-State -Config $Config -State $State
        Write-Log $Message
    }
}

function Apply-ProxyIfNeeded {
    param(
        [Parameter(Mandatory)]$Config,
        [Parameter(Mandatory)]$Candidate,
        [Parameter(Mandatory)]$State
    )
    $current = Get-CodexProcess -Config $Config
    $managed = $false
    if ($current) {
        $managed = Is-ManagedCodexProcess -State $State -ProcessInfo $current
    }
    $needTakeover = $current -and -not $managed
    $needRestart = $needTakeover -or ((Get-StateValue -State $State -Name 'LastAppliedProxyUri') -ne $Candidate.uri)
    if (-not $current) {
        if ($Config.codex.launchIfMissing) {
            Start-CodexWithProxy -Config $Config -Candidate $Candidate -State $State
        } else {
            Write-StatusOnce -Config $Config -State $State -StatusKey ("ready-not-running:{0}" -f $Candidate.uri) -Message ("proxy={0} ready source={1}; codex not running" -f $Candidate.uri, $Candidate.source)
        }
        return
    }
    if (-not $needRestart) {
        Write-StatusOnce -Config $Config -State $State -StatusKey ("steady:{0}:{1}" -f $Candidate.uri, $current.id) -Message ("proxy unchanged {0} source={1}; codex already managed" -f $Candidate.uri, $Candidate.source)
        return
    }
    $reasons = @()
    if ($needTakeover) { $reasons += 'unmanaged-process' }
    if ((Get-StateValue -State $State -Name 'LastAppliedProxyUri') -ne $Candidate.uri) { $reasons += 'proxy-changed' }
    Write-Log ("restarting codex reason={0} proxy={1} source={2}" -f ([string]::Join(',', $reasons)), $Candidate.uri, $Candidate.source) 'WARN'
    Stop-Codex -Config $Config
    Start-CodexWithProxy -Config $Config -Candidate $Candidate -State $State
}

function Ensure-SingleInstance {
    param([Parameter(Mandatory)]$Config)
    $created = $false
    $mutex = New-Object System.Threading.Mutex($true, $Config.guardian.mutexName, [ref]$created)
    if (-not $created) {
        exit 0
    }
    return $mutex
}

function Main {
    $config = Get-GuardianConfig
    $script:LogFile = Initialize-Logging -Config $config
    Rotate-Logs -LogDirectory (Resolve-GuardianPath $config.guardian.logDirectory)
    $mutex = Ensure-SingleInstance -Config $config
    try {
        $state = Read-State -Config $config
        $backoff = [int]$config.guardian.retryBackoffSeconds
        $pendingProxy = Get-StateValue -State $state -Name 'PendingProxyUri'
        $pendingSince = $null
        $pendingSinceValue = Get-StateValue -State $state -Name 'PendingSinceUtc'
        if ($pendingSinceValue) {
            try { $pendingSince = [DateTime]::Parse($pendingSinceValue).ToUniversalTime() } catch { $pendingSince = $null }
        }
        while ($true) {
            try {
                $candidate = Resolve-ProxyCandidate -Config $config
                if (-not $candidate) {
                    if ($config.guardian.allowDirectFallback) {
                        $candidate = [ordered]@{
                            source = 'direct'
                            scheme = 'http'
                            host = '127.0.0.1'
                            port = 0
                            uri = $null
                        }
                    } else {
                        Write-StatusOnce -Config $config -State $state -StatusKey 'no-proxy' -Message 'no valid proxy candidate found; keeping current Codex state'
                        if ($Once) { break }
                        Start-Sleep -Seconds $config.guardian.pollIntervalSeconds
                        continue
                    }
                }

                if ($candidate.uri -ne $pendingProxy) {
                    $pendingProxy = $candidate.uri
                    $pendingSince = [DateTime]::UtcNow
                    Set-StateValue -State $state -Name 'PendingProxyUri' -Value $pendingProxy
                    Set-StateValue -State $state -Name 'PendingSinceUtc' -Value $pendingSince.ToString('o')
                    Save-State -Config $config -State $state
                    Write-Log "proxy candidate pending source=$($candidate.source) uri=$($candidate.uri)"
                    if ($Once) { break }
                    Start-Sleep -Seconds $config.guardian.pollIntervalSeconds
                    continue
                }

                if ($pendingSince -and (([DateTime]::UtcNow - $pendingSince).TotalSeconds -lt [int]$config.guardian.debounceSeconds)) {
                    if ($Once) { break }
                    Start-Sleep -Seconds $config.guardian.pollIntervalSeconds
                    continue
                }

                if ($candidate.uri) {
                    Apply-ProxyIfNeeded -Config $config -Candidate $candidate -State $state
                }
                if ($Once) { break }
                Start-Sleep -Seconds $config.guardian.pollIntervalSeconds
            } catch {
                Write-Log $_.Exception.Message 'ERROR'
                Save-State -Config $config -State $state
                if ($Once) { break }
                Start-Sleep -Seconds $backoff
            }
        }
    } finally {
        if ($mutex) {
            $mutex.ReleaseMutex() | Out-Null
            $mutex.Dispose()
        }
    }
}

Main
