# 将远端 main 分支的最新提交单向同步到当前 desktop 分支（绝不反向推送到 main）
$ErrorActionPreference = "Stop"

$repoRoot = git rev-parse --show-toplevel
Set-Location $repoRoot

$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -ne "desktop") {
  throw "当前分支为 '$branch'，请先切换到 'desktop' 分支再执行同步。"
}

Write-Host "Fetching origin/main..."
git fetch origin main

Write-Host "Merging origin/main into desktop (one-way sync)..."
git merge origin/main --no-edit

Write-Host "Done! 如需推送更新后的 desktop 到远端，执行: git push origin desktop"
