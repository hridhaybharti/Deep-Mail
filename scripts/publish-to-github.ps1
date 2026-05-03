<#
.SYNOPSIS
    Initialise the DeepMail beta-main repo, commit everything, and push to a
    fresh GitHub repository.

.DESCRIPTION
    Run this from PowerShell on the host that owns D:\Project\deep-mail\beta-main.
    The Linux sandbox can't be used for git here because the Windows-mount
    layer has read-after-write consistency issues that break git's metadata
    operations.

    What it does:
      1. cd to beta-main, run `git init` if needed, configure user.
      2. Sanity-check that nothing dangerous is staged
         (no target/, no .pem keys, no .env files).
      3. Create the initial commit.
      4. If `gh` is installed and you're authenticated, create the GitHub
         repo and push in one go. Otherwise, print the manual remote+push
         commands.

.PARAMETER RepoName
    Name of the repo on GitHub. Defaults to "deep-mail".

.PARAMETER Owner
    GitHub username or org. If omitted, gh uses your authenticated account.

.PARAMETER Visibility
    "public" or "private". Default "private".

.EXAMPLE
    pwsh ./scripts/publish-to-github.ps1
    pwsh ./scripts/publish-to-github.ps1 -RepoName deepmail -Visibility public
    pwsh ./scripts/publish-to-github.ps1 -Owner myorg -RepoName deepmail
#>

[CmdletBinding()]
param(
    [string]$RepoName = "deep-mail",
    [string]$Owner = "",
    [ValidateSet("public", "private", "internal")]
    [string]$Visibility = "private",
    [string]$CommitMessage = "Initial commit: deepmail-{ingest,parser,header,common} + tooling"
)

$ErrorActionPreference = "Stop"
$repoRoot = Join-Path $PSScriptRoot ".."
Set-Location $repoRoot
$repoRoot = (Get-Location).Path
Write-Host "→ Working directory: $repoRoot" -ForegroundColor Cyan

# ── 1. Ensure git is available ──────────────────────────────────────────
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "git is not installed or not on PATH. Install Git for Windows first."
}

# ── 2. Initialise repo if missing ───────────────────────────────────────
if (-not (Test-Path ".git")) {
    Write-Host "→ git init -b main" -ForegroundColor Cyan
    git init -b main | Out-Null
} else {
    Write-Host "→ existing .git present — using it" -ForegroundColor Yellow
}

# ── 3. Configure local identity if not set ──────────────────────────────
$cfgEmail = (git config user.email 2>$null)
$cfgName  = (git config user.name 2>$null)
if (-not $cfgEmail) {
    Write-Host "→ git config user.email is empty; using global / prompting"
    $email = Read-Host "Enter your git email"
    git config user.email "$email" | Out-Null
}
if (-not $cfgName) {
    $name = Read-Host "Enter your git author name"
    git config user.name "$name" | Out-Null
}

# ── 4. Verify .gitignore covers the dangerous stuff ─────────────────────
$gi = Get-Content .gitignore -Raw
$mustIgnore = @("**/target/", "*.pem", "*.key", ".env")
foreach ($pat in $mustIgnore) {
    if ($gi -notmatch [regex]::Escape($pat)) {
        Write-Warning "  .gitignore is missing pattern: $pat"
    }
}

# ── 5. Stage everything ─────────────────────────────────────────────────
Write-Host "→ git add -A" -ForegroundColor Cyan
git add -A

# ── 6. Sanity check the index ───────────────────────────────────────────
Write-Host "→ Sanity-checking the index for sensitive paths…" -ForegroundColor Cyan
$staged = git diff --cached --name-only
$bad = $staged | Where-Object {
    $_ -match '(^|/)(target|node_modules)/' `
    -or $_ -match '\.(pem|key|env|p12|pfx)$' `
    -or $_ -match '(^|/)\.env(\.|$)' `
    -or $_ -match '(^|/)dev-keys/'
}
if ($bad) {
    Write-Host ""
    Write-Host "❌ Refusing to commit — these files would leak secrets / build artefacts:" -ForegroundColor Red
    $bad | ForEach-Object { Write-Host "    $_" -ForegroundColor Red }
    Write-Host ""
    Write-Host "Fix: add the offending patterns to .gitignore, then" -ForegroundColor Yellow
    Write-Host "  git rm -r --cached <path>  for each one, and re-run this script." -ForegroundColor Yellow
    exit 1
}

$count = ($staged | Measure-Object).Count
$totalSize = (git ls-files | ForEach-Object {
    $f = $_
    if (Test-Path $f) { (Get-Item $f).Length } else { 0 }
} | Measure-Object -Sum).Sum
Write-Host "✓ $count files staged, $([math]::Round($totalSize/1MB,2)) MB total" -ForegroundColor Green

# ── 7. Create initial commit if there's nothing committed yet ───────────
$hasCommits = (git rev-parse --verify HEAD 2>$null)
if (-not $hasCommits) {
    Write-Host "→ git commit -m '$CommitMessage'" -ForegroundColor Cyan
    git commit -m "$CommitMessage" | Out-Null
} else {
    if ($staged) {
        Write-Host "→ git commit -m '$CommitMessage' (incremental)" -ForegroundColor Cyan
        git commit -m "$CommitMessage" | Out-Null
    } else {
        Write-Host "→ working tree clean — nothing to commit" -ForegroundColor Yellow
    }
}

# ── 8. Create GitHub repo via gh if available, else print manual steps ──
$gh = Get-Command gh -ErrorAction SilentlyContinue
if ($gh) {
    Write-Host ""
    Write-Host "→ gh detected. Checking auth…" -ForegroundColor Cyan
    $authed = (gh auth status 2>&1 | Out-String) -match "Logged in"
    if (-not $authed) {
        Write-Host "  Not authenticated. Running 'gh auth login' interactively…" -ForegroundColor Yellow
        gh auth login
    }

    $repoArg = if ($Owner) { "$Owner/$RepoName" } else { $RepoName }
    Write-Host ""
    Write-Host "→ gh repo create $repoArg --$Visibility --source=. --remote=origin --push" -ForegroundColor Cyan
    gh repo create $repoArg "--$Visibility" --source=. --remote=origin --push
    if ($LASTEXITCODE -eq 0) {
        Write-Host ""
        Write-Host "✓ Pushed. Repo URL:" -ForegroundColor Green
        gh repo view $repoArg --json url --jq .url
    } else {
        Write-Host "✗ gh repo create failed — see message above." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host ""
    Write-Host "⚠ gh CLI not found. Finish manually:" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "    1) Create the repo on GitHub (https://github.com/new)"
    Write-Host "       — name: $RepoName"
    Write-Host "       — visibility: $Visibility"
    Write-Host "       — DO NOT initialize with README, .gitignore, or license"
    Write-Host ""
    Write-Host "    2) Then in this same shell:"
    Write-Host ""
    Write-Host "       git remote add origin git@github.com:<your-username>/$RepoName.git" -ForegroundColor Cyan
    Write-Host "       git push -u origin main" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "    (Use https://...git instead of git@... if you don't have SSH set up.)"
}
