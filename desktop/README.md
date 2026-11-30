# 高校竞赛自动化工作台（Tauri v2 Desktop）

本目录是 `automated-competition-machine` 的独立桌面端工程，位于工作区同级 `desktop/` 目录下，**完全不修改核心仓库内的任何文件**，可与核心后端的并行开发与测试零冲突运行。

## 架构特点

- **Tauri v2 (Rust) + React 19 + TypeScript + Vite**：轻量原生桌面窗口（复用系统 WebView2），支持原生文件选择框、资源管理器定位、默认应用打开产物文件以及内置图片/文本/JSON/日志预览。
- **零侵入桥接层 (`bridge/engine-bridge.mjs`)**：运行时动态加载 `../automated-competition-machine/dist/` 中的模块（SQLite `Store`、`loadConfig`、`loadJobView`、多通道交付与浏览器模块），实时兼容核心仓库的新增表结构与字段。
- **流式后台 CLI 运行器 (`src-tauri/src/commands.rs`)**：所有耗时命令（`scan`、`queue-review`、`work`、`auto`、`research`、`produce`、`deliver`、`browser-login`、`browser-agent`、`agents-test`、`runtime-install`）均在隐藏子进程中运行，实时向底部终端抽屉流式输出 stdout/stderr，并支持一键终止整个子进程树。
- **数据隔离支持**：可在「资料与系统设置 → 外观与引擎隔离配置」中指定独立的 `COMPETE_DATA_DIR` / `COMPETE_CONFIG`，与并行测试彻底隔离。

## 分支与单向同步说明（`main → desktop`）

`desktop` 分支已配置为**单向跟踪 `origin/main`**：
- **本地单向绑定**：`branch.desktop.merge = refs/heads/main` 且 `push.default = current`。在 `desktop` 分支上运行 `git pull` 会自动拉取并合并 `origin/main` 的最新代码；运行 `git push` 只会推送到 `origin/desktop`，永远不会推送到 `main`。也可直接执行 `desktop/scripts/sync-main.ps1`。
- **云端全自动同步模板**：见 `desktop/ci/sync-main-to-desktop.yml`（放入 `main` 分支的 `.github/workflows/` 后，每次 `main` 有新提交都会在 GitHub Actions 中自动合并到 `desktop`）。

## 启动与构建

确保已配置 Rust (`D:\caches\rust\cargo\bin`) 与 MinGW-w64 (`D:\software\mingw64\bin`)：

```powershell
# 1. 开发模式启动桌面端（热重载）
./start-desktop.ps1

# 2. 运行隔离沙箱下的桥接单元测试（不触碰核心仓库数据）
pnpm test:bridge

# 3. 前端类型检查与生产打包
pnpm build

# 4. 构建桌面端可执行文件
$env:RUSTUP_HOME = "D:\caches\rust\rustup"
$env:CARGO_HOME  = "D:\caches\rust\cargo"
$env:PATH        = "D:\caches\rust\cargo\bin;D:\software\mingw64\bin;$env:PATH"
pnpm tauri build --no-bundle
```
