#requires -Version 7.2
[CmdletBinding()]
param([string] $GitBashPath = 'C:/Program Files/Git/bin/bash.exe')

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'runner-manifest.json') -Raw | ConvertFrom-Json
$checkoutRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$auditRoot = Join-Path $checkoutRoot '.audit/self-hosted-static'
New-Item -ItemType Directory -Path $auditRoot -Force | Out-Null

function Assert {
    param([bool] $Condition, [string] $Message)
    if (-not $Condition) { throw $Message }
}

foreach ($script in @('runner.ps1', 'check.ps1')) {
    $tokens = $null
    $parseErrors = $null
    [void][Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot $script), [ref]$tokens, [ref]$parseErrors)
    Assert ($parseErrors.Count -eq 0) "$script PowerShell parser failed: $parseErrors"
}
Assert (($manifest.labels -join ',') -eq 'finance-tracker-ci,local-ci') 'Custom runner labels drifted.'
Assert ($manifest.windowsName -eq 'local-windows' -and $manifest.linuxName -eq 'local-linux') 'Runner names drifted.'
foreach ($property in @('ubuntuImage', 'dindImage', 'dockerCliImage', 'playwrightImage')) {
    Assert ($manifest.$property -match '@sha256:[0-9a-f]{64}$') "$property must pin an immutable digest."
}
foreach ($property in @('windowsSha256', 'linuxSha256', 'nodeSha256')) {
    Assert ($manifest.$property -match '^[0-9a-f]{64}$') "$property must pin a SHA256 checksum."
}

$envFile = Join-Path $auditRoot 'compose.env'
@(
    "UBUNTU_IMAGE=$($manifest.ubuntuImage)", "DIND_IMAGE=$($manifest.dindImage)", "DOCKER_CLI_IMAGE=$($manifest.dockerCliImage)", "PLAYWRIGHT_IMAGE=$($manifest.playwrightImage)",
    "RUNNER_VERSION=$($manifest.runnerVersion)", "RUNNER_URL=$($manifest.linuxUrl)", "RUNNER_SHA256=$($manifest.linuxSha256)",
    "NODE_URL=$($manifest.nodeUrl)", "NODE_SHA256=$($manifest.nodeSha256)", "PNPM_VERSION=$($manifest.pnpmVersion)", "PNPM_SHA512=$($manifest.pnpmSha512)",
    "PLAYWRIGHT_VERSION=$($manifest.playwrightVersion)", "PLAYWRIGHT_SHA512=$($manifest.playwrightSha512)", "PLAYWRIGHT_CORE_SHA512=$($manifest.playwrightCoreSha512)"
) | Set-Content -LiteralPath $envFile -Encoding utf8NoBOM
$topologyJson = & docker compose --env-file $envFile -f (Join-Path $PSScriptRoot 'compose.yaml') --profile setup config --format json
Assert ($LASTEXITCODE -eq 0) 'Docker Compose config failed.'
$topology = ($topologyJson -join "`n") | ConvertFrom-Json
$dind = $topology.services.dind
$runner = $topology.services.runner
Assert ($dind.image -eq $manifest.dindImage -and $dind.privileged) 'DinD image or privileged mode drifted.'
Assert (($dind.command -join ' ') -eq 'dockerd --host=unix:///run/finance-tracker-docker/docker.sock --group=2375 --label=finance-tracker-ci-dind-v1=true') 'DinD must bypass auto TCP and own its Unix socket.'
Assert (-not ($dind.PSObject.Properties.Name -contains 'ports')) 'DinD must not publish ports.'
Assert ($runner.network_mode -eq 'service:dind') 'Runner and DinD must share the loopback namespace.'
Assert ($runner.user -eq '1000:1000' -and $runner.group_add[0] -eq '2375') 'Runner uid or socket gid drifted.'
Assert ($runner.init -and $runner.shm_size -eq '1073741824') 'Runner needs init and 1 GiB Chromium shared memory.'
Assert ($runner.environment.DOCKER_HOST -eq $manifest.dockerSocket) 'Runner must use the inner Docker socket.'
foreach ($hook in @('ACTIONS_RUNNER_HOOK_JOB_STARTED', 'ACTIONS_RUNNER_HOOK_JOB_COMPLETED')) {
    Assert ($runner.environment.$hook -match '^/.*\.(sh|ps1|js)$') 'GitHub job hooks require an absolute script path with a supported extension.'
}
foreach ($service in @($dind, $runner, $topology.services.'runner-init')) {
    foreach ($volume in $service.volumes) { Assert ($volume.type -eq 'volume') 'No host socket, home or source bind mount is allowed.' }
}
foreach ($service in @($dind, $runner)) {
    $workVolume = @($service.volumes | Where-Object target -eq '/opt/actions-runner/_work')
    Assert ($workVolume.Count -eq 1 -and $workVolume[0].source -eq 'linux-work') 'Both services must share exactly the same work volume/path.'
}
Assert (@($dind.volumes | Where-Object target -eq '/var/lib/docker')[0].source -eq 'linux-docker-data') 'DinD must own its data volume.'

$runnerScript = Join-Path $PSScriptRoot 'runner.ps1'
$status = & $runnerScript -Action Status -RuntimeRoot (Join-Path $auditRoot 'not-installed')
Assert ($status -eq 'Not installed. Run -Action Setup.') 'Status must work before installation without creating runtime state.'
$refused = $false
try { & $runnerScript -Action Setup -RuntimeRoot (Join-Path $auditRoot 'forbidden-runtime') } catch { $refused = $_.Exception.Message -eq 'RuntimeRoot must be outside the repository.' }
Assert $refused 'Setup must refuse repository runtime before any host mutation.'
Assert (-not (Test-Path -LiteralPath (Join-Path $auditRoot 'forbidden-runtime'))) 'Rejected Setup wrote runtime state.'
$invalidActionRefused = $false
try { & $runnerScript -Action Destroy -RuntimeRoot (Join-Path $auditRoot 'not-installed') } catch { $invalidActionRefused = $_ -is [Management.Automation.ErrorRecord] }
Assert $invalidActionRefused 'CLI action validation must reject unsupported operations.'

foreach ($script in (Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.sh')) {
    & $GitBashPath -n ($script.FullName -replace '\\', '/')
    Assert ($LASTEXITCODE -eq 0) "Bash syntax failed: $($script.Name)"
}
& $GitBashPath ((Join-Path $PSScriptRoot 'runner-cleanup-test.sh') -replace '\\', '/')
Assert ($LASTEXITCODE -eq 0) 'Cleanup behavior tests failed.'
Write-Output 'Manifest, Compose isolation, CLI safety/parser and Bash behavior checks passed.'
