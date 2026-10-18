$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if (-not $IsWindows -or [IntPtr]::Size -ne 8) {
    throw 'The CI desktop budget tests require 64-bit Windows PowerShell 7.'
}

$workerId = 0
if ($env:GITHUB_ACTIONS -eq 'true') {
    $ancestorId = $PID
    $visited = [Collections.Generic.HashSet[int]]::new()
    while ($ancestorId -gt 0 -and $visited.Add($ancestorId)) {
        $ancestor = Get-CimInstance Win32_Process -Filter "ProcessId = $ancestorId"
        if ($null -eq $ancestor) { throw "Cannot inspect test ancestor $ancestorId." }
        if ($ancestor.Name -eq 'Runner.Worker.exe') {
            $workerId = [int]$ancestor.ProcessId
            break
        }
        $ancestorId = [int]$ancestor.ParentProcessId
    }
    if ($workerId -eq 0) { throw 'CI budget tests require a real Runner.Worker.exe ancestor.' }
}

function Assert-BudgetCase {
    param([string] $Name, [string] $Mask, [string] $ExpectedError)

    $start = [Diagnostics.ProcessStartInfo]::new((Join-Path $PSHOME 'pwsh.exe'))
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.Environment['FINANCE_BUDGET_TEST_CASE'] = ConvertTo-Json -Compress -InputObject @{
        EntryPoint = Join-Path $PSScriptRoot 'ci-windows-budget.ps1'
        Mask = $Mask
        ExpectedError = $ExpectedError
        WorkerId = $workerId
    }
    $command = @'
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
try {
    $case = ConvertFrom-Json $env:FINANCE_BUDGET_TEST_CASE
    $processes = @(Get-Process -Id $PID)
    if ($case.WorkerId -gt 0) { $processes += Get-Process -Id $case.WorkerId }
    $before = @($processes | ForEach-Object {
        [pscustomobject]@{ Process = $_; Priority = $_.PriorityClass; Affinity = $_.ProcessorAffinity }
    })
    $failure = $null
    $parameters = @{}
    if ($case.Mask) { $parameters.ProcessorMask = $case.Mask }
    try { & $case.EntryPoint @parameters } catch { $failure = $_.Exception.Message }
    foreach ($snapshot in $before) {
        $snapshot.Process.Refresh()
        if ($snapshot.Process.PriorityClass -ne $snapshot.Priority -or
            $snapshot.Process.ProcessorAffinity -ne $snapshot.Affinity) {
            throw "Budget changed for process $($snapshot.Process.Id)."
        }
    }
    if ($case.ExpectedError) {
        if ($null -eq $failure -or $failure -notmatch $case.ExpectedError) {
            throw "Expected rejection matching '$($case.ExpectedError)', received '$failure'."
        }
    } elseif ($null -ne $failure) { throw $failure }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
'@
    foreach ($argument in @('-NoProfile', '-NonInteractive', '-EncodedCommand',
        [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command)))) {
        $start.ArgumentList.Add($argument)
    }
    $child = [Diagnostics.Process]::Start($start)
    $stdout = $child.StandardOutput.ReadToEndAsync()
    $stderr = $child.StandardError.ReadToEndAsync()
    if (-not $child.WaitForExit(30000)) {
        $child.Kill()
        throw "$Name exceeded 30 seconds."
    }
    $output = $stdout.GetAwaiter().GetResult() + $stderr.GetAwaiter().GetResult()
    if ($child.ExitCode -ne 0) { throw "$Name failed. $output" }
    Write-Host "PASS $Name"
}

foreach ($value in @('0', '1', '7')) {
    Assert-BudgetCase "reject mask $value" $value 'exactly two CPU bits'
}
foreach ($value in @('-1', '18446744073709551616')) {
    Assert-BudgetCase "reject UInt64 input $value" $value 'ProcessorMask'
}
Assert-BudgetCase 'reject missing mask' '' 'ProcessorMask'

if ($workerId -eq 0) {
    Write-Host 'SKIP runner-context cases outside GitHub Actions.'
    return
}

$current = Get-Process -Id $PID
$worker = Get-Process -Id $workerId
if ($current.PriorityClass -ne 'BelowNormal' -or $worker.PriorityClass -ne 'BelowNormal' -or
    $current.ProcessorAffinity -ne $worker.ProcessorAffinity) {
    throw 'Apply the CI budget before running runner-context tests.'
}
$mask = [BitConverter]::ToUInt64([BitConverter]::GetBytes($current.ProcessorAffinity.ToInt64()), 0)
Assert-BudgetCase 'same mask is idempotent' "$mask" ''
$inside = 0UL
$outside = 0UL
for ($cpu = 0; $cpu -lt 64 -and ($inside -eq 0 -or $outside -eq 0); $cpu++) {
    $bit = 1UL -shl $cpu
    if (($mask -band $bit) -ne 0 -and $inside -eq 0) { $inside = $bit }
    if (($mask -band $bit) -eq 0 -and $outside -eq 0) { $outside = $bit }
}
Assert-BudgetCase 'reject mask outside allowed intersection' "$($inside -bor $outside)" `
    'subset of the runner and shell allowed CPU intersection'
