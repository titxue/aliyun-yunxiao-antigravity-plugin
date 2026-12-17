<#
.SYNOPSIS
  Install or update the Aliyun Yunxiao Antigravity plugin locally for the current user.
.PARAMETER Token
  Optional Alibaba Cloud Yunxiao Personal Access Token (YUNXIAO_ACCESS_TOKEN).
.PARAMETER Toolsets
  Optional DEVOPS_TOOLSETS value. Default: code-management,organization-management
.PARAMETER CodeupHosts
  Optional comma-separated custom enterprise Codeup hostnames.
#>
param(
  [string]$Token = "",
  [string]$Toolsets = "code-management,organization-management,project-management",
  [string]$CodeupHosts = "",
  [switch]$SkipTokenPrompt
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $scriptDir "..")
$targetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\aliyun-yunxiao"
$envFile = Join-Path $env:USERPROFILE ".yunxiao-plugin.env"

Write-Host "[aliyun-yunxiao] Installing plugin from $repoRoot -> $targetDir" -ForegroundColor Cyan

# Update files in-place so reinstalling works even while Antigravity holds a handle on the plugin directory
New-Item -ItemType Directory -Path $targetDir -Force | Out-Null

$itemsToCopy = @(
  "plugin.json",
  "mcp_config.json",
  "hooks.json",
  "package.json",
  "README.md",
  "CHANGELOG.md",
  "assets",
  "rules",
  "skills",
  "scripts",
  "sidecars",
  "ui"
)

# Ensure pre-built workbench artifacts exist before copying
$distHtml = Join-Path $repoRoot "ui\dist\workbench.html"
$distServer = Join-Path $repoRoot "sidecars\workbench\dist\server.mjs"
if (-not (Test-Path $distHtml) -or -not (Test-Path $distServer)) {
  Write-Host "[aliyun-yunxiao] Building MCP App workbench bundle..." -ForegroundColor Cyan
  Push-Location $repoRoot
  try {
    if (-not (Test-Path (Join-Path $repoRoot "node_modules"))) {
      npm install
    }
    npm run build
  } finally {
    Pop-Location
  }
}

foreach ($item in $itemsToCopy) {
  $src = Join-Path $repoRoot $item
  if (Test-Path $src) {
    Copy-Item -Path $src -Destination $targetDir -Recurse -Force
  }
}

if (-not $SkipTokenPrompt -and -not $Token -and -not (Test-Path $envFile) -and -not $env:YUNXIAO_ACCESS_TOKEN) {
  Write-Host ""
  Write-Host "[aliyun-yunxiao] 未检测到 YUNXIAO_ACCESS_TOKEN。" -ForegroundColor Yellow
  $inputToken = Read-Host "请输入阿里云效个人访问令牌（留空可稍后手动写入 $envFile）"
  if ($inputToken) {
    $Token = $inputToken.Trim()
  }
}

if ($Token) {
  $lines = @(
    "# Alibaba Cloud Yunxiao Antigravity Plugin Configuration",
    "YUNXIAO_ACCESS_TOKEN=$Token",
    "DEVOPS_TOOLSETS=$Toolsets"
  )
  if ($CodeupHosts) {
    $lines += "CODEUP_HOSTS=$CodeupHosts"
  }
  Set-Content -Path $envFile -Value $lines -Encoding UTF8
  Write-Host "[aliyun-yunxiao] Saved credentials to $envFile" -ForegroundColor Green
} elseif (Test-Path $envFile) {
  Write-Host "[aliyun-yunxiao] Keeping existing config file: $envFile" -ForegroundColor Green
} else {
  Write-Host "[aliyun-yunxiao] Skipped token setup. Create $envFile before using MCP tools." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "[aliyun-yunxiao] Installation complete!" -ForegroundColor Green
Write-Host "Next steps:"
Write-Host "  1. Ensure Node.js >= 20 is installed (current: $(node -v 2>$null))"
Write-Host "  2. In Antigravity, open Customizations / Plugins (or restart if newly installed) to verify 'aliyun-yunxiao' is enabled."
