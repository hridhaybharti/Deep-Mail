param(
    [switch]$CheckDockerServices
)

$ErrorActionPreference = "Stop"

function Write-Check {
    param(
        [string]$Name,
        [bool]$Ok,
        [string]$Detail = ""
    )

    $status = if ($Ok) { "OK" } else { "MISSING" }
    $line = "{0,-28} {1}" -f $Name, $status
    if ($Detail) {
        $line = "$line - $Detail"
    }
    Write-Host $line
}

function Test-Command {
    param([string]$Command)

    $cmd = Get-Command $Command -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
        Write-Check $Command $false
        return
    }

    Write-Check $Command $true $cmd.Source
}

function Test-Protoc {
    $cmd = Get-Command "protoc" -ErrorAction SilentlyContinue
    if ($null -ne $cmd) {
        Write-Check "protoc" $true $cmd.Source
        return
    }

    $wingetProtoc = Join-Path $env:LOCALAPPDATA "Microsoft/WinGet/Packages/Google.Protobuf_Microsoft.Winget.Source_8wekyb3d8bbwe/bin/protoc.exe"
    if (Test-Path $wingetProtoc -ErrorAction SilentlyContinue) {
        Write-Check "protoc" $true "$wingetProtoc (installed; open a new shell if PATH was just updated)"
        return
    }

    $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if ($userPath -like "*Google.Protobuf_Microsoft.Winget.Source_8wekyb3d8bbwe*") {
        Write-Check "protoc" $true "installed by winget; open a new shell if this process cannot execute it yet"
        return
    }

    Write-Check "protoc" $false
}

function Test-OpenSsl {
    $cmd = Get-Command "openssl" -ErrorAction SilentlyContinue
    if ($null -ne $cmd) {
        Write-Check "openssl" $true $cmd.Source
        return
    }

    $gitOpenSsl = "C:/Program Files/Git/mingw64/bin/openssl.exe"
    if (Test-Path $gitOpenSsl -ErrorAction SilentlyContinue) {
        Write-Check "openssl" $true "$gitOpenSsl (Git bundled)"
        return
    }

    Write-Check "openssl" $false
}

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host "DeepMail local setup check"
Write-Host "Root: $root"
Write-Host ""

Test-Command "cargo"
Test-Command "rustc"
Test-Command "node"
Test-Command "bun.cmd"
Test-Command "sqlx"
Test-Protoc
Test-OpenSsl
Test-Command "docker"

Write-Host ""
Write-Check "Cargo.lock" (Test-Path "Cargo.lock")
Write-Check "frontend node_modules" (Test-Path "frontend-beta/node_modules")
Write-Check "frontend bun.lock" (Test-Path "frontend-beta/bun.lock")
Write-Check "docker-compose.yml" (Test-Path "docker-compose.yml")
Write-Check "postgres init script" (Test-Path "docker/postgres/init.sh")
Write-Check ".env.example" (Test-Path ".env.example")

if ($CheckDockerServices) {
    Write-Host ""
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        docker compose ps
    } else {
        Write-Host "Docker is not available; skipping service status."
    }
}
