# 桌面端工作台（Tauri v2 Desktop）

仓库内的 `desktop/` 目录提供基于 **Tauri v2 (Rust) + React 19 + TypeScript + Vite** 的原生桌面工作台，与核心 CLI 引擎通过零侵入桥接层协同运行。

## 架构特点

- **原生桌面体验**：复用系统 WebView2，支持系统文件/目录选择框、资源管理器定位、默认程序打开交付产物，以及内置图片、Markdown、JSON 与日志预览。
- **零侵入 Node 桥接层（`desktop/bridge/`）**：
  - `engine-bridge.mjs` 按 action 分发至 `handlers/queue.mjs`、`handlers/jobs.mjs`、`handlers/config.mjs`；
  - `context.mjs` 封装运行时动态导入核心仓库构建后的 `dist/` 模块（SQLite `Store`、`loadConfig`、`loadJobView`、交付与浏览器模块），`provider-probe.mjs` 负责在线模型列表拉取（`provider_models`）与可用性连通测试（`test_model`）。
- **流式后台 CLI 运行器（`desktop/src-tauri/src/commands.rs`）**：将 `scan`、`queue-review`、`work`、`auto`、`research`、`produce`、`deliver`、`browser-login`、`browser-agent`、`agents-test`、`runtime-install` 等长耗时命令放在隐藏子进程中运行，底部终端抽屉实时流式输出日志，支持一键终止进程树。
- **独立数据隔离**：可在「设置 → 外观与隔离」中指定独立的 `COMPETE_CONFIG` 与 `COMPETE_DATA_DIR`，避免干扰线上或测试数据。
- **模块化前端结构（Liquid Glass v3）**：
  - `desktop/src/components/ui/`：可复用无障碍 UI 原语（`TabBar`、`ToastStack`、`Panel`、`PasswordInput`、`AlertBanner`、`EmptyState`、`FileRow`、`KvItem`）；
  - `desktop/src/components/layout/`：应用外壳布局组件（`AmbientBackdrop`、`AppSidebar`、`AppTopbar`）与通用组件（`LiquidGlassSurface`、`MetricTile`、`ModalDialog`、`StatusBadge`、`FilePreviewModal`、`TerminalDrawer`）；
  - `desktop/src/pages/`：6 个业务页面按功能域拆分子模块（`dashboard/`、`queue/`、`jobs/`、`delivery/`、`agents/`、`settings/`）；
  - `desktop/src/types/`：按领域拆分 TypeScript 类型契约（`app.ts`、`queue.ts`、`jobs.ts`、`agents.ts`、`settings.ts`）；
  - `desktop/src/styles/`：按语义拆分为 `tokens.css`、`glass.css`、`shell.css`、`dashboard.css`、`controls.css`、`forms.css`、`overlays.css`（由 `app.css` 统一引入）。

## 安装、验证与构建

先确保根目录已执行 `npm run build` 生成 `dist/`，再进入 `desktop/` 目录：

```powershell
cd desktop
pnpm install

# 1. 运行隔离沙箱下的桥接单元测试（不触碰核心数据目录）
pnpm test:bridge

# 2. 前端类型检查与生产构建
pnpm build

# 3. 启动桌面端开发模式（热重载）
./start-desktop.ps1

# 4. 构建桌面端原生可执行文件（需已安装 Rust 与 MinGW/MSVC 工具链）
pnpm tauri build --no-bundle
```

> 更多分支同步与桌面端专属脚本说明见 [desktop/README.md](../desktop/README.md)。
