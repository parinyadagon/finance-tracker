#!/usr/bin/env bash
set -euo pipefail

fail() { printf 'Windows platform: %s\n' "$*" >&2; exit 1; }
probe() { printf 'Windows platform: %s\n' "$*"; }

[[ $# == 0 ]] || fail 'no arguments are accepted'
pause_runtime_tests=false
if [[ "${CI:-}" == true && "${FINANCE_CI_PAUSE_RUNTIME_TESTS:-}" == true ]]; then
    pause_runtime_tests=true
fi
case "$(uname -s)" in
    MINGW*|MSYS*) ;;
    *) fail 'Git Bash on Windows is required' ;;
esac
for tool in git cygpath node corepack go pwsh mktemp; do
    command -v "$tool" >/dev/null || fail "missing tool: $tool"
done
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)

probe 'native Node win32/x64'
node -e 'if (process.platform !== "win32" || process.arch !== "x64") throw new Error("native Windows x64 Node is required");'
probe 'native Go Windows/amd64 host and target'
go_platform=$(go env GOHOSTOS GOHOSTARCH GOOS GOARCH)
[[ ${go_platform//$'\r'/} == $'windows\namd64\nwindows\namd64' ]] || fail 'Go host and target must both be windows/amd64'

probe 'native 64-bit Windows PowerShell 7'
pwsh -NoLogo -NoProfile -NonInteractive -Command "$(cat <<'POWERSHELL'
    $ErrorActionPreference = "Stop"
    if (-not $IsWindows -or -not [Environment]::Is64BitProcess -or $PSVersionTable.PSVersion.Major -ne 7) {
        throw "64-bit Windows PowerShell 7 is required"
    }
POWERSHELL
)"

probe 'exact pnpm pin through Corepack'
(
    cd -- "$repo_root/apps/frontend"
    expected=$(node -e 'const pin = require("./package.json").packageManager; if (!/^pnpm@\d+\.\d+\.\d+$/.test(pin)) throw new Error("expected an exact pnpm packageManager pin"); console.log(pin.slice(5));')
    actual=$(COREPACK_ENABLE_DOWNLOAD_PROMPT=0 corepack pnpm --version)
    [[ ${actual//$'\r'/} == "$expected" ]] || fail "pnpm version does not match packageManager ($expected)"
)

temp_parent=$(cd -- "${TMPDIR:-/tmp}" && pwd -P)
owned_temp=$(mktemp -d "$temp_parent/finance windows.XXXXXXXX")
cleanup() {
    local resolved
    resolved=$(cd -- "$owned_temp" && pwd -P) || return 1
    [[ $resolved == /* && $resolved == "$owned_temp" && $resolved == "$temp_parent"/finance\ windows.* && ! -L $owned_temp ]] || {
        printf 'Windows platform: refusing cleanup outside the owned temp directory\n' >&2
        return 1
    }
    rm -f -- "$resolved/bash.txt" "$resolved/node.txt" "$resolved/powershell.txt" \
        "$resolved/powershell-files" "$resolved/api.exe" "$resolved/migrate.exe"
    rmdir -- "$resolved"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
native_temp=$(cygpath -am "$owned_temp")
native_repo=$(cygpath -am "$repo_root")

probe 'tracked infra PowerShell parser inventory'
git -C "$repo_root" ls-files -z -- ':(glob)infra/**/*.ps1' > "$owned_temp/powershell-files"
FINANCE_WINDOWS_PROBE_TEMP="$native_temp" FINANCE_WINDOWS_PROBE_REPO="$native_repo" \
    pwsh -NoLogo -NoProfile -NonInteractive -Command "$(cat <<'POWERSHELL'
        $ErrorActionPreference = "Stop"
        $inventory = [IO.File]::ReadAllText((Join-Path $env:FINANCE_WINDOWS_PROBE_TEMP "powershell-files"))
        $files = $inventory.Split([char]0, [StringSplitOptions]::RemoveEmptyEntries)
        if ($files.Count -eq 0) { throw "no tracked infra PowerShell files found" }
        foreach ($file in $files) {
            $tokens = $null
            $parseErrors = $null
            $path = Join-Path $env:FINANCE_WINDOWS_PROBE_REPO $file
            $null = [Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$parseErrors)
            if ($parseErrors.Count -gt 0) { throw "$file parser errors: $parseErrors" }
            Write-Output "Windows platform: parsed $file"
        }
POWERSHELL
)"

if "$pause_runtime_tests"; then
    probe 'PAUSED / NOT RUN: Windows cross-shell/path roundtrip tests.'
else
    probe 'Git Bash/native path with spaces and content roundtrip'
    roundtrip=$(cygpath -u "$native_temp")
    [[ $(cd -- "$roundtrip" && pwd -P) == "$owned_temp" && $native_temp == *' '* ]] || fail 'native path roundtrip failed'
    printf '%s' 'Bash to Node' > "$owned_temp/bash.txt"
    MSYS2_ARG_CONV_EXCL='*' node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const directory = process.argv[1];
    if (fs.readFileSync(path.join(directory, "bash.txt"), "utf8") !== "Bash to Node") throw new Error("Bash content mismatch");
    fs.writeFileSync(path.join(directory, "node.txt"), "Node to PowerShell");
    ' "$native_temp"
    FINANCE_WINDOWS_PROBE_TEMP="$native_temp" pwsh -NoLogo -NoProfile -NonInteractive -Command "$(cat <<'POWERSHELL'
    $ErrorActionPreference = "Stop"
    $content = [IO.File]::ReadAllText((Join-Path $env:FINANCE_WINDOWS_PROBE_TEMP "node.txt"))
    if ($content -cne "Node to PowerShell") { throw "Node content mismatch" }
    [IO.File]::WriteAllText((Join-Path $env:FINANCE_WINDOWS_PROBE_TEMP "powershell.txt"), "PowerShell to Bash")
POWERSHELL
    )"
    cmp -s -- "$owned_temp/powershell.txt" <(printf '%s' 'PowerShell to Bash') || fail 'PowerShell content mismatch'
fi

cd -- "$repo_root/apps/backend"
for entrypoint in api migrate; do
    probe "native $entrypoint.exe build"
    MSYS2_ARG_CONV_EXCL='*' go build -mod=readonly -trimpath -o "$native_temp/$entrypoint.exe" "./cmd/$entrypoint"
    [[ -s $owned_temp/$entrypoint.exe ]] || fail "$entrypoint.exe is missing or empty"
done
probe 'remove owned temporary files'
cleanup
trap - EXIT
probe 'all enabled checks passed'
