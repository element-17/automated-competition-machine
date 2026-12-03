# Linux / Docker 部署与测试

## Docker 多阶段镜像部署

根目录 `Dockerfile` 采用**多阶段构建**：
- `builder` 阶段使用 `node:24-slim` 执行完整依赖安装与 TypeScript 编译；
- 运行阶段仅安装生产依赖（`npm ci --omit=dev`），内置 `libreoffice-writer`、`libreoffice-impress`、`poppler-utils` 与中文字体，并以**非 root 用户 `node`** 运行。

### 基础构建与运行

```sh
docker build -t competition-cli .

docker run --rm -v "$PWD/data:/data" \
  -e GEMINI_API_KEY \
  -e ANTHROPIC_API_KEY \
  -e OPENAI_API_KEY \
  -e BRAVE_SEARCH_API_KEY \
  competition-cli auto --limit 3 --budget 40
```

### 启用可选构建参数

- **预装 Chromium 浏览器（网页交互验收与无头抓取）**：
  ```sh
  docker build --build-arg WITH_BROWSER=1 -t competition-cli:browser .
  ```
- **预装外部 Agent 运行时**：
  ```sh
  docker build --build-arg AGENT_RUNTIMES="claude-code opencode" -t competition-cli:agents .
  ```

### 生产部署注意事项

1. **自定义配置与数据持久化**：挂载宿主机配置并传 `--config /config/config.json`，将 `/data` 挂载到本地支持标准 SQLite 锁的磁盘目录（切勿让多个容器并发挂载无锁语义的 NFS/SMB 共享目录）。
2. **Chromium 沙箱**：容器已切换为非 root 用户 `node`；浏览器无法在沙箱内启动时将保持未核实状态，不会关闭安全沙箱兜底。
3. **PDF 中文字体**：若容器字体路径不同，请通过 `COMPETE_PDF_FONT` 指定可嵌入的中文字体 TTF 文件。
4. **编码沙箱**：`codex` 使用 `workspace-write` 隔离沙箱且关闭网络，宿主机容器权限应按最小权限原则配置。
5. **定时调度**：可结合 Linux `cron` 或 `systemd timer` 定期运行 `auto` 与 `work`。

---

## 本地测试与质量基准

### 1. 类型检查与单元测试

```powershell
npm run typecheck                  # TypeScript 严格类型检查（tsc --noEmit）
npm test                           # 编译 dist/ 并运行全部 Node 内置测试（test/*.test.mjs）
node desktop/test/bridge.test.mjs  # 桌面端隔离沙箱桥接测试
pnpm --dir desktop run build       # 桌面端前端 TypeScript + Vite 生产打包检查
```

- 核心测试全部使用本地模拟模型与模拟搜索服务器，**不消耗任何真实 API 额度**。
- 浏览器相关测试在检测到本机 Chromium 时执行真实页面交互测试，否则自动跳过；可用 `npx playwright install chromium && node dist/cli.js browser-status` 单独验证浏览器环境。
- GitHub Actions 工作流见 [.github/workflows/test.yml](../.github/workflows/test.yml)，在每次 push / PR 上使用 Node 24 自动执行 `typecheck`、`npm test` 与桥接测试。

### 2. 固定样本评测（`bench`）

项目在 `scripts/bench.mjs` 与 `scripts/bench/cases/` 内置了 5 份标杆评测样本，用于固定赛事、来源与预算对照模型或提示词改动效果：

```powershell
npm run bench
```

> 自动化测试通过不代表真实模型作品的获奖竞争力提升；实际效果仍应结合人工修改时间与真实参赛结果做固定样本对照。
