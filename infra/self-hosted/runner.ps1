#requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidateSet('Setup', 'Start', 'Stop', 'Status', 'Watch')]
    [string] $Action,
    [string] $RuntimeRoot = (Join-Path $env:USERPROFILE '.local/share/finance-tracker-runners'),
    [string] $GitBashPath = 'C:/Program Files/Git/bin/bash.exe'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$RuntimeRoot = [IO.Path]::GetFullPath($RuntimeRoot)
$SourceRoot = Join-Path $RuntimeRoot 'source'
$WindowsRoot = Join-Path $RuntimeRoot 'windows'
$SettingsPath = Join-Path $RuntimeRoot 'settings.json'
$DesiredPath = Join-Path $RuntimeRoot 'desired-state'
$Manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runner-manifest.json') -Raw | ConvertFrom-Json
$Settings = if (Test-Path -LiteralPath $SettingsPath) { Get-Content -LiteralPath $SettingsPath -Raw | ConvertFrom-Json } else { $null }

function Invoke-Tool {
    param([string] $File, [string[]] $Arguments, [string] $InputText, [switch] $Secret, [hashtable] $Environment = @{})
    $info = [Diagnostics.ProcessStartInfo]::new($File)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WorkingDirectory = (Get-Location).Path
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.RedirectStandardInput = $true
    foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    foreach ($key in $Environment.Keys) { $info.Environment[$key] = $Environment[$key] }
    $process = [Diagnostics.Process]::Start($info)
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    if ($InputText) { $process.StandardInput.WriteLine($InputText) }
    $process.StandardInput.Close()
    $process.WaitForExit()
    $output = $stdout.GetAwaiter().GetResult()
    $errorOutput = $stderr.GetAwaiter().GetResult()
    if ($process.ExitCode -ne 0) {
        $detail = if ($Secret) { 'registration output withheld' } else { $errorOutput.Trim() }
        throw "$([IO.Path]::GetFileName($File)) exited $($process.ExitCode): $detail"
    }
    return $output.Trim()
}

function Invoke-Compose {
    param([string[]] $Arguments, [string] $InputText, [switch] $Secret)
    $composeArguments = @('compose', '--project-name', $Manifest.project, '--env-file', (Join-Path $SourceRoot '.env'), '-f', (Join-Path $SourceRoot 'compose.yaml')) + $Arguments
    Invoke-Tool -File $Settings.dockerPath -Arguments $composeArguments -InputText $InputText -Secret:$Secret
}

function Get-WindowsListeners {
    $listenerPath = Join-Path $WindowsRoot 'bin/Runner.Listener.exe'
    @(Get-CimInstance Win32_Process -Filter "Name = 'Runner.Listener.exe'" | Where-Object { $_.ExecutablePath -eq $listenerPath })
}

function Stop-WindowsListener {
    foreach ($listener in (Get-WindowsListeners)) {
        [Diagnostics.Process]::GetProcessById($listener.ProcessId).Kill($true)
    }
}

function Set-DesiredState {
    param([ValidateSet('running', 'stopped')] [string] $State)
    $temporaryPath = "$DesiredPath.$PID.tmp"
    [IO.File]::WriteAllText($temporaryPath, $State)
    [IO.File]::Move($temporaryPath, $DesiredPath, $true)
}

function Test-DesiredRunning {
    (Test-Path -LiteralPath $DesiredPath) -and ((Get-Content -LiteralPath $DesiredPath -Raw).Trim() -eq 'running')
}

function Assert-Installed {
    if (-not $Settings) { throw 'Run -Action Setup first.' }
}

function New-SupervisorMutex {
    $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($RuntimeRoot.ToLowerInvariant())))
    [Threading.Mutex]::new($false, "Local\FinanceTrackerRunners-$hash")
}

function Enter-SupervisorMutex {
    param([Threading.Mutex] $Mutex, [int] $TimeoutMilliseconds)
    try { return $Mutex.WaitOne($TimeoutMilliseconds) } catch [Threading.AbandonedMutexException] { return $true }
}

function Initialize-Docker {
    try {
        if ((Invoke-Tool -File $Settings.dockerPath -Arguments @('info', '--format', '{{.OSType}}')) -eq 'linux') { return }
    } catch { Write-Verbose 'Waiting for Docker Desktop Linux engine.' }
    [void](Invoke-Tool -File $Settings.dockerPath -Arguments @('desktop', 'start'))
    for ($attempt = 0; $attempt -lt 120; $attempt++) {
        try {
            if ((Invoke-Tool -File $Settings.dockerPath -Arguments @('info', '--format', '{{.OSType}}')) -eq 'linux') { return }
        } catch { Write-Verbose 'Waiting for Docker Desktop Linux engine.' }
        Start-Sleep -Seconds 2
    }
    throw 'Docker Desktop Linux engine did not become ready.'
}

function Install-LogonTask {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $powerShellPath = (Get-Process -Id $PID).Path
    $arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -Action Watch -RuntimeRoot "{1}"' -f (Join-Path $SourceRoot 'runner.ps1'), $RuntimeRoot
    $taskAction = New-ScheduledTaskAction -Execute $powerShellPath -Argument $arguments
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
    $principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
    $taskSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    try {
        [void](Register-ScheduledTask -TaskName $Manifest.taskName -Action $taskAction -Trigger $trigger -Principal $principal -Settings $taskSettings -Force)
    } catch {
        Write-Warning "Logon task could not be installed: $($_.Exception.Message). Start/Stop/Status remain available; Start uses a hidden supervisor."
    }
}

function Install-Runners {
    if (-not $IsWindows) { throw 'Setup requires Windows and PowerShell 7.' }
    $checkoutRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
    if ((Test-Path -LiteralPath (Join-Path $checkoutRoot '.git')) -and
        ($RuntimeRoot.Equals($checkoutRoot, [StringComparison]::OrdinalIgnoreCase) -or
        $RuntimeRoot.StartsWith($checkoutRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase))) {
        throw 'RuntimeRoot must be outside the repository.'
    }
    if (@(Get-WindowsListeners).Count -gt 0 -or (Test-DesiredRunning)) { throw 'Stop the runners before Setup.' }
    if (-not (Test-Path -LiteralPath $GitBashPath)) { throw "Git Bash is missing: $GitBashPath" }
    $dockerPath = (Get-Command docker.exe -ErrorAction Stop).Source
    $ghPath = (Get-Command gh.exe -ErrorAction Stop).Source
    New-Item -ItemType Directory -Force -Path $RuntimeRoot, $SourceRoot, $WindowsRoot, (Join-Path $RuntimeRoot 'downloads'), (Join-Path $RuntimeRoot 'logs') | Out-Null
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    [void](Invoke-Tool -File 'icacls.exe' -Arguments @($RuntimeRoot, '/inheritance:r', '/grant:r', "${identity}:(OI)(CI)F", 'SYSTEM:(OI)(CI)F'))
    if ([IO.Path]::GetFullPath($PSScriptRoot) -ne [IO.Path]::GetFullPath($SourceRoot)) {
        Get-ChildItem -LiteralPath $PSScriptRoot -File | Copy-Item -Destination $SourceRoot -Force
    }
    $buildVariables = [ordered]@{
        UBUNTU_IMAGE = $Manifest.ubuntuImage; DIND_IMAGE = $Manifest.dindImage
        DOCKER_CLI_IMAGE = $Manifest.dockerCliImage; PLAYWRIGHT_IMAGE = $Manifest.playwrightImage
        RUNNER_VERSION = $Manifest.runnerVersion; RUNNER_URL = $Manifest.linuxUrl; RUNNER_SHA256 = $Manifest.linuxSha256
        NODE_URL = $Manifest.nodeUrl; NODE_SHA256 = $Manifest.nodeSha256
        PNPM_VERSION = $Manifest.pnpmVersion; PNPM_SHA512 = $Manifest.pnpmSha512
        PLAYWRIGHT_VERSION = $Manifest.playwrightVersion; PLAYWRIGHT_SHA512 = $Manifest.playwrightSha512
        PLAYWRIGHT_CORE_SHA512 = $Manifest.playwrightCoreSha512
    }
    @($buildVariables.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) | Set-Content -LiteralPath (Join-Path $SourceRoot '.env') -Encoding utf8NoBOM
    $gitRoot = Split-Path (Split-Path $GitBashPath)
    $script:Settings = [pscustomobject]@{
        repository = $Manifest.repository
        dockerPath = $dockerPath
        ghPath = $ghPath
        windowsPath = "$gitRoot\bin;$gitRoot\usr\bin;$gitRoot\mingw64\bin;$env:PATH"
    }
    $Settings | ConvertTo-Json | Set-Content -LiteralPath $SettingsPath -Encoding utf8NoBOM
    if (-not (Test-Path -LiteralPath $DesiredPath)) { Set-DesiredState stopped }
    $archive = Join-Path $RuntimeRoot "downloads/actions-runner-win-x64-$($Manifest.runnerVersion).zip"
    if (-not (Test-Path -LiteralPath $archive)) { Invoke-WebRequest -Uri $Manifest.windowsUrl -OutFile $archive }
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $Manifest.windowsSha256) { throw 'Windows runner archive checksum mismatch.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $WindowsRoot -Force
    Initialize-Docker
    [void](Invoke-Compose -Arguments @('build', 'runner'))
    [void](Invoke-Compose -Arguments @('run', '--rm', '--no-deps', 'runner-init'))
    [void](Invoke-Compose -Arguments @('up', '-d', '--wait', 'dind'))
    $pages = Invoke-Tool -File $ghPath -Arguments @('api', "repos/$($Manifest.repository)/actions/runners", '--paginate', '--slurp') | ConvertFrom-Json
    $remoteRunners = @($pages | ForEach-Object { $_.runners })
    $repositoryUrl = "https://github.com/$($Manifest.repository)"
    $labels = $Manifest.labels -join ','
    $linuxRegistration = Invoke-Compose -Arguments @('run', '--rm', '--no-deps', '-T', '--entrypoint', '/bin/bash', 'runner', '-c', 'if [[ -f .runner ]]; then cat .runner; fi')
    foreach ($runner in @(
        @{ Name = $Manifest.windowsName; Registration = if (Test-Path -LiteralPath (Join-Path $WindowsRoot '.runner')) { Get-Content -LiteralPath (Join-Path $WindowsRoot '.runner') -Raw } else { '' }; Platform = 'Windows' },
        @{ Name = $Manifest.linuxName; Registration = $linuxRegistration; Platform = 'Linux' }
    )) {
        $remote = @($remoteRunners | Where-Object name -eq $runner.Name)
        if ($runner.Registration) {
            $local = $runner.Registration | ConvertFrom-Json
            if ($remote.Count -ne 1 -or $local.agentId -ne $remote[0].id -or $local.gitHubUrl -ne $repositoryUrl) {
                throw "$($runner.Name) local and GitHub registrations do not match. Repair the registration before Setup."
            }
            continue
        }
        if ($remote.Count -gt 0) { throw "$($runner.Name) already exists on GitHub without matching local credentials. Refusing a duplicate registration." }
        $token = Invoke-Tool -File $ghPath -Arguments @('api', '--method', 'POST', "repos/$($Manifest.repository)/actions/runners/registration-token", '--jq', '.token') -Secret
        try {
            if ($runner.Platform -eq 'Windows') {
                Push-Location $WindowsRoot
                try {
                    [void](Invoke-Tool -File (Join-Path $WindowsRoot 'bin/Runner.Listener.exe') -Arguments @('configure', '--unattended', '--disableupdate', '--url', $repositoryUrl, '--name', $runner.Name, '--labels', $labels, '--work', '_work') -Environment @{ ACTIONS_RUNNER_INPUT_TOKEN = $token } -Secret)
                } finally { Pop-Location }
            } else {
                [void](Invoke-Compose -Arguments @('run', '--rm', '--no-deps', '-T', 'runner', 'configure', '--url', $repositoryUrl, '--name', $runner.Name, '--labels', $labels) -InputText $token -Secret)
            }
        } finally { $token = $null }
    }
    Install-LogonTask
    Write-Output "Setup complete. Runtime: $RuntimeRoot. Run -Action Start to start both listeners."
}

function Start-Supervisor {
    Assert-Installed
    $mutex = New-SupervisorMutex
    $ownsMutex = Enter-SupervisorMutex -Mutex $mutex -TimeoutMilliseconds 0
    if (-not $ownsMutex -and (Test-DesiredRunning)) {
        $mutex.Dispose()
        Write-Output 'Supervisor is already running.'
        return
    }
    if (-not $ownsMutex) { $ownsMutex = Enter-SupervisorMutex -Mutex $mutex -TimeoutMilliseconds 45000 }
    if (-not $ownsMutex) { $mutex.Dispose(); throw 'The previous supervisor is still stopping. Start was not applied.' }
    try { Set-DesiredState running } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
    $task = Get-ScheduledTask -TaskName $Manifest.taskName -ErrorAction SilentlyContinue
    if ($task) {
        Start-ScheduledTask -TaskName $Manifest.taskName
    } else {
        Start-Process -FilePath (Get-Process -Id $PID).Path -WindowStyle Hidden -ArgumentList @('-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $SourceRoot 'runner.ps1')`"", '-Action', 'Watch', '-RuntimeRoot', "`"$RuntimeRoot`"") | Out-Null
    }
    Write-Output 'Start requested. Use -Action Status to check both listeners.'
}

function Watch-Runners {
    Assert-Installed
    $mutex = New-SupervisorMutex
    if (-not (Enter-SupervisorMutex -Mutex $mutex -TimeoutMilliseconds 45000)) { $mutex.Dispose(); throw 'Another supervisor still owns this runtime.' }
    $logPath = Join-Path $RuntimeRoot 'logs/supervisor.log'
    try {
        while (Test-DesiredRunning) {
            try {
                Initialize-Docker
                if (-not (Test-DesiredRunning)) { break }
                [void](Invoke-Compose -Arguments @('up', '-d', '--wait', 'dind'))
                $dindId = Invoke-Compose -Arguments @('ps', '-q', 'dind')
                $runnerId = Invoke-Compose -Arguments @('ps', '-aq', 'runner')
                $networkMode = if ($runnerId) { Invoke-Tool -File $Settings.dockerPath -Arguments @('inspect', '--format', '{{.HostConfig.NetworkMode}}', $runnerId) } else { '' }
                $dindStartedAt = [datetimeoffset](Invoke-Tool -File $Settings.dockerPath -Arguments @('inspect', '--format', '{{.State.StartedAt}}', $dindId))
                $runnerStartedAt = if ($runnerId) { [datetimeoffset](Invoke-Tool -File $Settings.dockerPath -Arguments @('inspect', '--format', '{{.State.StartedAt}}', $runnerId)) } else { [datetimeoffset]::MinValue }
                $upArguments = @('up', '-d', '--no-deps')
                if ($networkMode -ne "container:$dindId" -or $runnerStartedAt -lt $dindStartedAt) { $upArguments += '--force-recreate' }
                [void](Invoke-Compose -Arguments ($upArguments + 'runner'))
                if (-not (Test-DesiredRunning)) { break }
                $listeners = @(Get-WindowsListeners)
                if ($listeners.Count -gt 1) { throw 'Multiple Windows listeners share this runtime path.' }
                if ($listeners.Count -eq 0) {
                    $listenerEnvironment = @{
                        PATH = $Settings.windowsPath
                        GOPATH = (Join-Path $WindowsRoot 'go')
                        GOCACHE = (Join-Path $WindowsRoot 'go-build')
                        DOTNET_SYSTEM_GLOBALIZATION_INVARIANT = '1'
                        DOTNET_SYSTEM_GLOBALIZATION_PREDEFINEDCULTURESONLY = 'false'
                    }
                    $previousEnvironment = @{}
                    try {
                        foreach ($key in $listenerEnvironment.Keys) {
                            $previousEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
                            [Environment]::SetEnvironmentVariable($key, $listenerEnvironment[$key], 'Process')
                        }
                        Start-Process -FilePath (Join-Path $WindowsRoot 'bin/Runner.Listener.exe') -ArgumentList 'run' -WorkingDirectory $WindowsRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $RuntimeRoot 'logs/windows-listener.log') -RedirectStandardError (Join-Path $RuntimeRoot 'logs/windows-listener-error.log') | Out-Null
                    } finally {
                        foreach ($key in $previousEnvironment.Keys) { [Environment]::SetEnvironmentVariable($key, $previousEnvironment[$key], 'Process') }
                    }
                }
            } catch {
                Add-Content -LiteralPath $logPath -Value "$(Get-Date -Format o) $($_.Exception.Message)"
            }
            Start-Sleep -Seconds 10
        }
    } finally {
        Stop-WindowsListener
        try { [void](Invoke-Compose -Arguments @('stop', 'runner', 'dind')) } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
    }
}

switch ($Action) {
    Setup { Install-Runners }
    Start { Start-Supervisor }
    Stop {
        Assert-Installed
        Set-DesiredState stopped
        Stop-WindowsListener
        [void](Invoke-Compose -Arguments @('stop', 'runner', 'dind'))
        $mutex = New-SupervisorMutex
        if (-not (Enter-SupervisorMutex -Mutex $mutex -TimeoutMilliseconds 45000)) { $mutex.Dispose(); throw 'Stop was requested, but the supervisor has not finished. Start remains blocked until it exits.' }
        try {
            Stop-WindowsListener
            [void](Invoke-Compose -Arguments @('stop', 'runner', 'dind'))
            $task = Get-ScheduledTask -TaskName $Manifest.taskName -ErrorAction SilentlyContinue
            if ($task -and $task.State -eq 'Running') { Stop-ScheduledTask -TaskName $Manifest.taskName }
        } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
        Write-Output 'Stopped. Registration, work, toolcache and Docker data are retained.'
    }
    Status {
        if (-not $Settings) { Write-Output 'Not installed. Run -Action Setup.'; break }
        $task = Get-ScheduledTask -TaskName $Manifest.taskName -ErrorAction SilentlyContinue
        [pscustomobject]@{
            RuntimeRoot = $RuntimeRoot
            DesiredState = if (Test-DesiredRunning) { 'running' } else { 'stopped' }
            WindowsListenerCount = @(Get-WindowsListeners).Count
            LogonTask = if ($task) { $task.State } else { 'not installed' }
        }
        Invoke-Compose -Arguments @('ps', '--all')
    }
    Watch { Watch-Runners }
}
