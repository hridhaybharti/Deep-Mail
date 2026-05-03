param(
    [switch]$SkipReboot
)

$ErrorActionPreference = "Stop"

function Assert-Admin {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = [Security.Principal.WindowsPrincipal]::new($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "Run this script from PowerShell as Administrator."
    }
}

function Enable-Feature {
    param([string]$Name)

    $feature = Get-WindowsOptionalFeature -Online -FeatureName $Name
    if ($feature.State -eq "Enabled") {
        Write-Host "$Name is already enabled."
        return $false
    }

    Write-Host "Enabling $Name..."
    Enable-WindowsOptionalFeature -Online -FeatureName $Name -All -NoRestart | Out-Null
    return $true
}

Assert-Admin

$needsReboot = $false
$needsReboot = (Enable-Feature "Microsoft-Windows-Subsystem-Linux") -or $needsReboot
$needsReboot = (Enable-Feature "VirtualMachinePlatform") -or $needsReboot

Write-Host "Installing Docker Desktop..."
winget install --id Docker.DockerDesktop --source winget --accept-package-agreements --accept-source-agreements

$dockerDesktop = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
if (Test-Path $dockerDesktop) {
    Write-Host "Starting Docker Desktop..."
    Start-Process $dockerDesktop
} else {
    Write-Host "Docker Desktop executable was not found yet. The installer may require a reboot."
}

if ($needsReboot -and -not $SkipReboot) {
    Write-Host ""
    Write-Host "WSL/virtualization features were enabled. Reboot Windows, then open Docker Desktop."
} else {
    Write-Host ""
    Write-Host "Docker setup command completed. Open a new PowerShell and run: docker --version"
}
