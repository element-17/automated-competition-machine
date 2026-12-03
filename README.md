# Competition CLI

高校赛事发现、规则研究、作品制作、实测验收与桌面工作台。项目基于 TypeScript、Node.js 24（内置 `node:sqlite`）、LangGraph.js 与可选 Tauri v2 桌面端构建；坚持**“验收不兜底”**原则——实测失败直接阻塞返工或报错，无法自动核对的事项交由人工终审，不自动替用户做最终报名或提交（显式授权投递模式除外）。

## 主工作流

```mermaid
flowchart TD
    A["scan / auto：搜索或导入赛事公告"] --> B["保存赛事档案与待审队列"]
    B --> C["队列审核：读取公告并核对资格与截止信息"]
    C -->|valid| D["领取持久任务"]
    C -->|"invalid / needs_review"| X["留在队列等待人工裁决，不制作"]
    D --> E["research：收集当届规则、附件和往届标杆"]
    E --> F["按证据缺口追查并逐字核对引用"]
    F --> G{"需要自主选题？"}
    G -->|是| H["多视角并行候选 + 相似检索 + 评审比选"]
    G -->|否| I["使用赛事指定赛题或材料"]
    H --> J["按交付格式制作（DOCX / PDF / PPTX / XLSX / 图片 / 网页）"]
    I --> J
    J --> K["格式 / 排版视觉 / 浏览器交互 / 内容全项实测验收"]
    K --> L["汇总 final/ 与 最终提交包.zip + 人工终审清单"]
    L --> M["人工终审后自助提交或使用 deliver 演练/投递"]
    D -. "失败后 retry / resume" .-> E
```

## 快速开始

需要 **Node.js >= 24**（使用 `node:sqlite`）。

```powershell
npm ci
npm run build
Copy-Item config/config.example.json config/config.json

# 启动交互式终端界面（配置供应商、密钥、运行时与个人资料）
npm start

# 检查配置与关键环境变量
node dist/cli.js doctor
```

如需启用网页作品交互验收或无头浏览器抓取，先安装 Chromium：

```powershell
npx playwright install chromium
node dist/cli.js browser-status
```

## 常用命令

```powershell
# 1. 发现与审核赛事
node dist/cli.js scan --query "全国大学生 设计大赛 作品征集"
node dist/cli.js scan --url "https://主办方公告地址"
node dist/cli.js queue
node dist/cli.js queue-review --limit 10
node dist/cli.js queue-decision <赛事ID> valid --reason "已人工核实当届要求"

# 2. 处理队列与任务控制
node dist/cli.js work --limit 3
node dist/cli.js auto --limit 3 --budget 120
node dist/cli.js status <任务ID>
node dist/cli.js pause <任务ID>
node dist/cli.js resume <任务ID>
node dist/cli.js stop <任务ID>

# 3. 演练与作品投递（默认预览不外发）
node dist/cli.js deliver <任务ID>

# 4. Agent、测试与基准评测
node dist/cli.js agents
npm run typecheck
npm test
npm run bench
```

## 项目目录概览

```text
├── src/                      # 核心引擎 TypeScript 源码（cli / ui / agents / competition / core / workflows / artifacts / browser / delivery）
├── desktop/                  # Tauri v2 + React 19 桌面工作台与零侵入 Node 桥接层
├── docs/                     # 完整架构、验收、配置、CLI、桌面端与部署文档
├── config/                   # config.example.json（本地 config.json 被 Git 忽略）
├── scripts/                  # 固定样本评测脚本 bench.mjs 及标杆用例
├── deploy/                   # Docker 容器入口脚本
├── test/                     # Node 内置测试套件（基于模拟服务，不消耗 API 额度）
└── data/                     # 运行时 SQLite、检查点、登录态与任务产物（Git 忽略）
```

## 详细文档

所有架构细节、验收口径、持久化恢复、完整环境变量表、命令参考与部署指南已整理至 [`docs/`](docs/README.md)：

- [文档目录总览](docs/README.md)
- [架构与模块说明](docs/architecture.md)（八大 Agent 分工、三段式队列、LangGraph 工作流与源码地图）
- [质量与验收体系](docs/acceptance.md)（DOCX/PDF/PPTX/XLSX/图片/网页实测验收、官方模板与命名解析）
- [持久化、恢复与并发控制](docs/resume.md)（检查点、收据复用、暂停/停止、进程感知租约、预算与 SQLite 迁移）
- [配置与环境变量总表](docs/config.md)（完整配置说明与全部 `process.env` 环境变量参考）
- [CLI 命令、TUI 与可观测性](docs/cli-and-ui.md)（完整子命令速查、交互终端、LangSmith 与 LangGraph Studio）
- [桌面端工作台](docs/desktop.md)（Tauri v2 桌面端启动、桥接测试与打包）
- [Linux / Docker 部署与测试](docs/deployment.md)（多阶段 Dockerfile、Chromium 沙箱、CI 与 `bench`）
- [工程路线图与待办](docs/TODO.md)
