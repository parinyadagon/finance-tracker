param(
    [Parameter(Mandatory)]
    [ValidateScript({
        if ([System.Numerics.BitOperations]::PopCount([UInt64]$_) -ne 2) {
            throw 'ProcessorMask must contain exactly two CPU bits.'
        }
        $true
    })]
    [UInt64] $ProcessorMask
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if (-not $IsWindows -or [IntPtr]::Size -ne 8) {
    throw 'The CI desktop budget requires 64-bit Windows PowerShell 7.'
}

$current = Get-Process -Id $PID
$ancestorId = $PID
$visited = [Collections.Generic.HashSet[int]]::new()
$workerInfo = $null
while ($ancestorId -gt 0 -and $visited.Add($ancestorId)) {
    $ancestor = Get-CimInstance Win32_Process -Filter "ProcessId = $ancestorId"
    if ($null -eq $ancestor) { throw "Cannot inspect process ancestor $ancestorId." }
    if ($ancestor.Name -eq 'Runner.Worker.exe') {
        $workerInfo = $ancestor
        break
    }
    $ancestorId = [int]$ancestor.ParentProcessId
}
if ($null -eq $workerInfo) {
    throw 'No Runner.Worker.exe ancestor found. Refusing to change process budgets.'
}

$listener = Get-CimInstance Win32_Process -Filter "ProcessId = $($workerInfo.ParentProcessId)"
if ($null -eq $listener -or $listener.Name -ne 'Runner.Listener.exe' -or
    [string]::IsNullOrWhiteSpace($workerInfo.ExecutablePath) -or
    [string]::IsNullOrWhiteSpace($listener.ExecutablePath)) {
    throw 'Cannot verify the worker belongs to a runner listener.'
}
$workerBin = Split-Path -Parent $workerInfo.ExecutablePath
$listenerBin = Split-Path -Parent $listener.ExecutablePath
if ($workerBin -ne $listenerBin -or
    -not (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $workerBin) '.runner') -PathType Leaf)) {
    throw 'Worker and listener must belong to the same configured runner runtime.'
}
$worker = Get-Process -Id $workerInfo.ProcessId
if ($worker.Path -ne $workerInfo.ExecutablePath) {
    throw 'Runner worker changed during ancestor validation.'
}

$allowed = [BitConverter]::ToUInt64([BitConverter]::GetBytes($worker.ProcessorAffinity.ToInt64()), 0) -band
    [BitConverter]::ToUInt64([BitConverter]::GetBytes($current.ProcessorAffinity.ToInt64()), 0)
if (($ProcessorMask -band $allowed) -ne $ProcessorMask) {
    throw 'ProcessorMask must be a subset of the runner and shell allowed CPU intersection.'
}
$mask = $ProcessorMask
$affinity = [IntPtr]::new([BitConverter]::ToInt64([BitConverter]::GetBytes($mask), 0))
foreach ($process in @($worker, $current)) {
    $process.PriorityClass = [Diagnostics.ProcessPriorityClass]::BelowNormal
    $process.ProcessorAffinity = $affinity
    $process.Refresh()
    if ($process.PriorityClass -ne 'BelowNormal' -or $process.ProcessorAffinity -ne $affinity) {
        throw "Desktop resource budget did not apply to process $($process.Id)."
    }
    Write-Host ("{0} pid={1} priority={2} affinity=0x{3:X}" -f
        $process.ProcessName, $process.Id, $process.PriorityClass, $mask)
}
