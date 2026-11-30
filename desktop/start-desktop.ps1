$ErrorActionPreference = "Stop"
$env:RUSTUP_HOME = "D:\caches\rust\rustup"
$env:CARGO_HOME = "D:\caches\rust\cargo"
$env:PATH = "D:\caches\rust\cargo\bin;D:\software\mingw64\bin;$env:PATH"
Set-Location $PSScriptRoot
pnpm tauri dev
