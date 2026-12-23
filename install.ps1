#Requires -Version 5.1
<#
.SYNOPSIS
    Install the dev configuration on Windows.

.DESCRIPTION
    Copies the OpenCode, DCP and OMO-Slim configuration from this package into
    the user's OpenCode config directory, links the Worktrunk config to the
    AppData location when the source exists, and registers the OpenCode
    Desktop CLI helper in the PowerShell profile. Existing files are backed up
    before they are replaced. Re-running is safe; differing files and symlinks
    are reported instead of silently overwritten.

    This installer does not install npm dependencies or register plugins in
    OpenCode.

.PARAMETER SourceDir
    Package or checkout root. Defaults to the directory containing this script.

.PARAMETER HomeDir
    User home used for the default OpenCode and Worktrunk paths.

.PARAMETER ConfigDir
    OpenCode config directory. Defaults to OPENCODE_CONFIG_DIR, or
    <HomeDir>/.config/opencode.

.PARAMETER AppDataDir
    Windows roaming app-data directory. Defaults to APPDATA.

.PARAMETER ProfilePath
    PowerShell profile to update. Defaults to the current $PROFILE.

.EXAMPLE
    .\install.ps1

.EXAMPLE
    .\install.ps1 -WhatIf
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$SourceDir = $PSScriptRoot,
    [string]$HomeDir = $HOME,
    [string]$ConfigDir = '',
    [string]$AppDataDir = $env:APPDATA,
    [string]$ProfilePath = $PROFILE
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $SourceDir) { $SourceDir = $PSScriptRoot }
$SourceDir = [System.IO.Path]::GetFullPath($SourceDir)
if (-not $HomeDir) { $HomeDir = $HOME }
$HomeDir = [System.IO.Path]::GetFullPath($HomeDir)
if (-not $ConfigDir) {
    if ($env:OPENCODE_CONFIG_DIR) {
        $ConfigDir = $env:OPENCODE_CONFIG_DIR
    } else {
        $ConfigDir = Join-Path (Join-Path $HomeDir '.config') 'opencode'
    }
}
$ConfigDir = [System.IO.Path]::GetFullPath($ConfigDir)
if (-not $AppDataDir) { $AppDataDir = Join-Path $HomeDir 'AppData\Roaming' }
$AppDataDir = [System.IO.Path]::GetFullPath($AppDataDir)
if ($ProfilePath) { $ProfilePath = [System.IO.Path]::GetFullPath($ProfilePath) }

$script:Added = 0
$script:Updated = 0
$script:Unchanged = 0
$script:Conflicts = 0
$script:Skipped = 0
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path (Join-Path $ConfigDir '.install-backups') $stamp

function Write-Action {
    param([string]$Action, [string]$Path)
    if ($WhatIfPreference) {
        Write-Host "[whatif] $Action`: $Path"
    } else {
        Write-Host "${Action}: $Path"
    }
}

function Get-ContentHash {
    param([string]$Path)
    $bytes = [System.IO.File]::ReadAllBytes($Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        return [BitConverter]::ToString($sha.ComputeHash($bytes))
    } finally {
        $sha.Dispose()
    }
}

function Test-IsSymlink {
    param([string]$Path)
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) { return $false }
    return [bool]($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
}

function Get-LinkTargetPath {
    param([string]$Path)
    $item = Get-Item -LiteralPath $Path -Force
    $target = $item.PSObject.Properties['LinkTarget']
    if ($target -and $target.Value) {
        return [System.IO.Path]::GetFullPath([string]$target.Value)
    }
    $target = $item.PSObject.Properties['Target']
    if ($target -and $target.Value) {
        return [System.IO.Path]::GetFullPath([string]($target.Value | Select-Object -First 1))
    }
    return $null
}

function Backup-File {
    param([string]$Source, [string]$BackupRoot, [string]$Relative)
    $destination = Join-Path $BackupRoot $Relative
    $parent = Split-Path -Parent $destination
    if (-not (Test-Path -LiteralPath $parent -PathType Container)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    Copy-Item -LiteralPath $Source -Destination $destination -Force
}

function Install-File {
    param(
        [string]$Source,
        [string]$Destination,
        [string]$Relative,
        [string]$BackupRoot
    )

    if (Test-Path -LiteralPath $Destination -PathType Container) {
        Write-Warning "Skipping directory target: $Destination"
        $script:Conflicts++
        return
    }

    if (Test-IsSymlink $Destination) {
        if ((Get-ContentHash $Source) -eq (Get-ContentHash $Destination)) {
            $script:Unchanged++
            return
        }
        Write-Warning "Preserving existing symlink with different content: $Destination"
        $script:Conflicts++
        return
    }

    if (Test-Path -LiteralPath $Destination -PathType Leaf) {
        if ((Get-ContentHash $Source) -eq (Get-ContentHash $Destination)) {
            $script:Unchanged++
            return
        }
        if (-not $WhatIfPreference) {
            Backup-File -Source $Destination -BackupRoot $BackupRoot -Relative $Relative
            Copy-Item -LiteralPath $Source -Destination $Destination -Force
        }
        Write-Action 'update' $Destination
        $script:Updated++
        return
    }

    if (-not $WhatIfPreference) {
        $parent = Split-Path -Parent $Destination
        if (-not (Test-Path -LiteralPath $parent -PathType Container)) {
            New-Item -ItemType Directory -Force -Path $parent | Out-Null
        }
        Copy-Item -LiteralPath $Source -Destination $Destination -Force
    }
    Write-Action 'create' $Destination
    $script:Added++
}

function Install-ConfigItem {
    param(
        [string]$Source,
        [string]$Destination,
        [string]$Relative,
        [string]$BackupRoot
    )
    if (-not (Test-Path -LiteralPath $Source)) {
        Write-Warning "Missing package config item: $Source"
        $script:Skipped++
        return
    }
    if (Test-Path -LiteralPath $Source -PathType Container) {
        $files = Get-ChildItem -LiteralPath $Source -File -Recurse -Force
        foreach ($file in $files) {
            $subPath = $file.FullName.Substring($Source.Length).TrimStart('\', '/')
            $relativePath = Join-Path $Relative $subPath
            $targetPath = Join-Path $Destination $subPath
            Install-File -Source $file.FullName -Destination $targetPath -Relative $relativePath -BackupRoot $BackupRoot
        }
        return
    }
    Install-File -Source $Source -Destination $Destination -Relative $Relative -BackupRoot $BackupRoot
}

function New-DirectoryLink {
    param([string]$Link, [string]$Target)
    $isUnix = $false
    if ($PSVersionTable -is [System.Collections.IDictionary] -and $PSVersionTable.ContainsKey('Platform')) {
        $isUnix = $PSVersionTable.Platform -eq 'Unix'
    }
    if ($isUnix) {
        New-Item -ItemType SymbolicLink -Path $Link -Target $Target | Out-Null
        return
    }
    & cmd.exe /c mklink $Link $Target | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "mklink failed for $Link -> $Target (exit $LASTEXITCODE)"
    }
}

function Ensure-WorktrunkLink {
    $source = Join-Path (Join-Path (Join-Path $HomeDir '.config') 'worktrunk') 'config.toml'
    $target = Join-Path (Join-Path $AppDataDir 'worktrunk') 'config.toml'

    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
        Write-Host "skip: Worktrunk source not found: $source"
        $script:Skipped++
        return
    }

    if (Test-IsSymlink $target) {
        $existingTarget = Get-LinkTargetPath $target
        if ($existingTarget -and $existingTarget -ieq $source) {
            $script:Unchanged++
            return
        }
    }

    if (Test-Path -LiteralPath $target) {
        $backup = "$target.bak-$stamp"
        if (-not $WhatIfPreference) {
            Move-Item -LiteralPath $target -Destination $backup -Force
        }
        Write-Action 'backup' $backup
    }

    if (-not $WhatIfPreference) {
        $parent = Split-Path -Parent $target
        if (-not (Test-Path -LiteralPath $parent -PathType Container)) {
            New-Item -ItemType Directory -Force -Path $parent | Out-Null
        }
        New-DirectoryLink -Link $target -Target $source
    }
    Write-Action 'link' "$target -> $source"
    $script:Added++
}

function Update-PowerShellProfile {
    $helperSource = Join-Path (Join-Path $SourceDir 'scripts') 'opencode-desktop.ps1'
    if (-not (Test-Path -LiteralPath $helperSource -PathType Leaf)) {
        Write-Warning "Missing Desktop CLI helper: $helperSource"
        $script:Skipped++
        return
    }

    $helperTarget = Join-Path $ConfigDir 'opencode-desktop.ps1'
    Install-File -Source $helperSource -Destination $helperTarget -Relative 'opencode-desktop.ps1' -BackupRoot $backupRoot

    if (-not $ProfilePath) {
        Write-Warning 'PowerShell profile path is not available; skipping profile update.'
        $script:Skipped++
        return
    }

    $existing = ''
    if (Test-Path -LiteralPath $ProfilePath -PathType Leaf) {
        $existing = Get-Content -LiteralPath $ProfilePath -Raw -ErrorAction Stop
    }
    if ($existing -match 'opencode-desktop\.ps1') {
        $script:Unchanged++
        return
    }

    $escaped = $helperTarget -replace "'", "''"
    $block = ". '$escaped'"
    if (-not $WhatIfPreference) {
        if (Test-Path -LiteralPath $ProfilePath -PathType Leaf) {
            Copy-Item -LiteralPath $ProfilePath -Destination "$ProfilePath.bak-$stamp" -Force
        }
        $profileParent = Split-Path -Parent $ProfilePath
        if ($profileParent -and -not (Test-Path -LiteralPath $profileParent -PathType Container)) {
            New-Item -ItemType Directory -Force -Path $profileParent | Out-Null
        }
        $prefix = ''
        if ($existing.Length -gt 0 -and -not $existing.EndsWith("`n")) { $prefix = "`n" }
        $text = "$prefix# >>> rozsazoltan/dev >>>`n$block`n# <<< rozsazoltan/dev <<<`n"
        [System.IO.File]::AppendAllText($ProfilePath, $text)
    }
    Write-Action 'update profile' $ProfilePath
    $script:Updated++
}

$configItems = @(
    'AGENTS.md',
    'dcp.jsonc',
    'oh-my-opencode-slim.jsonc',
    'opencode.jsonc',
    'opencode-wsl.jsonc',
    'prompts',
    'oh-my-opencode-slim'
)

foreach ($item in $configItems) {
    $source = Join-Path (Join-Path $SourceDir 'config') $item
    $destination = Join-Path $ConfigDir $item
    Install-ConfigItem -Source $source -Destination $destination -Relative $item -BackupRoot $backupRoot
}

Ensure-WorktrunkLink
Update-PowerShellProfile

Write-Host "Config: $ConfigDir"
Write-Host "Summary: $($script:Added) added, $($script:Updated) updated, $($script:Unchanged) unchanged, $($script:Conflicts) conflicts, $($script:Skipped) skipped"
if ($script:Conflicts -gt 0) { exit 1 }
