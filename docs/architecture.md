# 架构与模块说明

## 项目定位与边界

项目定位是**高校赛事领域的持久执行与验收系统**，底层 Agent 是可替换的模型与运行时执行能力。持续处理多场比赛时，系统承担以下可检查约束：

| 能力 | 程序承担的约束 | 当前边界 |
| --- | --- | --- |
| 持久执行 | SQLite 原子领取、进程感知租约、预算计数与 LangGraph 检查点 | 成熟通用 Agent 也可实现；并非独有能力 |
| 证据记录 | 保存实际获取的网页与附件，逐字核对来源引用 | 引用出现不代表来源权威或推论正确 |
| 交付约束 | 规划校验格式、数量、ZIP 归属；从实际导出文件核对体积、页数、分辨率、命名与附件名 | 模糊规则保留为 `unverified` 交人工终审 |
| 验收状态 | `deliverables.json` 分项记录格式、内容、视觉与交互检查；模型 `pass` 不能替代未执行的程序检查 | 内容评审仍是模型判断，最终仍需人工终审 |
| 恢复完整性 | 复用前校验输入指纹、产物路径与 SHA256；变更或缺失自动重做 | 不会自动重拉上游公告，不充当外部事实实时监控 |

---

## 八大内置 Agent 与分工

系统内置 **8 个 Agent 角色**，每个角色都可在 `config/config.json` 中独立指定供应商和模型；`planner`、`screener`、`layout`、`research` 未单独配置时默认沿用规则见下表：

| Agent ID | 中文角色 | 职责 | 默认回退 | 可选外部运行时 |
| --- | --- | --- | --- | --- |
| `writer` | 写作 | 文档、译文、语义化 PPT、配图设计 | 独立配置 | — |
| `reviewer` | 评审与审核 | 规则提取、选题比较、作品验收、资格审核 | 独立配置 | — |
| `planner` | 调度规划 | 将交付物拆分为带验收标准的任务计划 | 沿用 `reviewer` | — |
| `screener` | 搜索结果评估 | 发现入队前按批初筛明显无关条目 | 沿用 `reviewer` | — |
| `layout` | 排版审查 | 逐页看图检查 DOCX/PDF/PPTX 排版与视觉质量 | 沿用 `reviewer` | — |
| `research` | 研究 | 多步追查往届获奖名单、标杆与补充规则 | 独立 Gemini 研究模型（旧配置兼容沿用 `reviewer`） | `claude-code` / `opencode` |
| `coder` | 软件制作 | 在隔离工作区制作离线可运行网页/软件作品 | 独立配置 | `codex` / `claude-code` / `opencode` |
| `image` | 图片生成 | 按设计稿生成高清配图与海报素材 | 独立配置 | — |

---

## 中心调度与作品制作流程

1. **规划**：`planner` 输出结构化计划（任务拆分、产物类型、格式、验收标准、打包方式）；程序做确定性规则校验，不满足可制作范围时在消耗多轮制作前即阻断失败。
2. **分派**：按产物类型固定路由（文档/PPT/翻译/数据表 → `writer`，软件 → `coder`，图片 → `image`）。
3. **验证与返工**：评审意见或确定性检查失败时带具体实测反馈进入下一轮（单项默认最多 4 轮）。
4. **打包**：通过验收的正式产物复制到 `jobs/<任务ID>/final/` 并生成 `最终提交包.zip`；待补资料与风险声明单列，不混入提交包。
5. **官方手写/亲笔件处理**：不伪造手写扫描件；终止前生成排版参考稿与风险点声明，登记在任务产物中且不进入提交包。

---

## 三段式队列与去重机制

队列全部落在 `competition_queue` 一张表上，通过**状态机 + 独立审核结果**实现“寻找 → 审核 → 处理”三段流水线：

1. **寻找（`candidate`）**：关键词搜索、监测来源页、`scan --url` 导入的赛事一律先进入候选状态。
2. **审核（`unreviewed` / `valid` / `invalid` / `needs_review`）**：审核 Agent 核实公告原文与引用后三选一；截止日期已过或依据不足的“通过”会被系统自动降级为 `needs_review` 交人工裁决。
3. **处理（`queued` → `processing` → `completed` / `failed` / `paused` / `stopped`）**：`work` 仅领取 `state = 'queued'` 且 `review_status = 'valid'` 的赛事。

**双层防重复入队守卫**（发现与入队同时生效）：
- 同 URL 仅入库一次；
- 含“第 X 届……大赛”的标题按“届次 + 核心赛名”归并；
- 无届次标题剥离“关于举办……的通知”“转发：”及落款外壳后按核心名归并；
- 单站点每轮最多新增 `perHost` 场；活跃队列已有同核心名赛事或已完成（未传 `--redo`）时不再重复入队。

---

## LangGraph 工作流

- **`src/workflows/autonomous.ts`（`autonomous`）**：完整的自主研究 → 选题/防撞题 → 规划 → 制作/验收 → 打包图。
- **`src/workflows/research-graph.ts`（`research`）**：独立研究图，支持按证据缺口多轮追查与来源核对，被 `autonomous` 复用。
- **`src/workflows/workflow.ts`**：额外包含手动 `translationGraph`、`reportGraph`（供 `produce` 子命令调用）及统一任务执行器 `runJob`。
- **`src/studio.ts`**：LangGraph Studio 入口，导出 `autonomous` 与 `research` 两个可调试图（配置见根目录 `langgraph.json`）。

---

## 模块化源码目录

```text
src/
├── cli.ts                    # CLI 入口（注册所有命令组）
├── cli/                      # 按领域拆分的命令模块（context、queue-discovery、work-jobs、agents-prompts、browser-delivery）
├── ui.ts                     # 交互式 TUI 入口（薄导出层）
├── ui/                       # 交互式终端界面模块（jobs、execution、profile、queue、queue-actions、providers-prompts、agents、search、browser-delivery）
├── studio.ts                 # LangGraph Studio 入口（导出 autonomous、research）
├── agents/                   # Agent 调度、供应商与模型配置、可选运行时管理、系统提示词
├── competition/              # 赛事发现、来源抓取与证据、初筛、资格审核、队列管理、可胜率评估
├── core/
│   ├── config.ts             # 配置 Schema、默认值与持久化
│   ├── gateway.ts            # 模型与搜索网关（薄导出层 -> core/gateway/）
│   ├── store.ts              # SQLite 数据层与版本迁移（薄导出层 -> core/store/）
│   ├── job-control.ts        # 暂停/停止控制与状态校验
│   ├── job-progress.ts       # 运行期进度文件（runtime-progress.json / progress.jsonl）
│   ├── job-view.ts           # 任务验收总览视图构建
│   ├── lineage.ts            # 审计与血缘追踪
│   ├── model-metrics.ts      # model-calls.jsonl 指标记录与汇总
│   ├── tracing.ts            # LangSmith 追踪封装
│   └── types.ts              # 共享核心类型
├── workflows/
│   ├── autonomous.ts         # 自主参赛主图
│   ├── research-graph.ts     # 独立研究图
│   ├── workflow.ts           # 翻译/报告图与 runJob
│   ├── orchestrator.ts       # 中央制作编排（薄导出层 -> workflows/orchestrator/）
│   ├── judge-rubric.ts       # 两级评委打分卡与定向精修
│   └── project-spec.ts       # Project Spec 单一事实源
├── artifacts/
│   ├── artifacts.ts          # DOCX/PDF/PPTX/XLSX/图片导出（薄导出层 -> artifacts/render/）
│   ├── delivery-checks.ts    # 交付物实测与硬约束校验（薄导出层 -> artifacts/delivery/）
│   ├── slide-templates.ts    # 10 套语义化 PPT 母版与 5 套主题（薄导出层 -> artifacts/slides/）
│   ├── diagrams.ts           # 离线 Chart / Mermaid 高清渲染（薄导出层 -> artifacts/diagrams/）
│   ├── doc-render.ts         # Word/LibreOffice 转 PDF 与逐页渲染
│   ├── layout-check.ts       # 逐页视觉与全文覆盖排版验收
│   ├── browser-checks.ts     # 网页交付物隔离 Playwright 交互验收
│   ├── templates.ts          # 官方 DOCX 模板占位符与表格单元格定位填写
│   ├── xlsx.ts               # OOXML 工作簿读写校验
│   └── simulation.ts         # 数值仿真沙箱
├── browser/                  # 内置无头浏览器驱动、持久登录态管理、Computer-Use 代理与 ADB 短信辅助
└── delivery/                 # 邮箱 SMTP / 浏览器表单多通道交付与提交目标识别

desktop/                      # Tauri v2 + React 19 独立桌面端工作台
├── bridge/                   # 零侵入 Node 桥接层（按 queue / jobs / config 分模块）
├── src/                      # React 前端（pages 按模块拆分，styles 分层组织）
└── src-tauri/                # Rust 后端与流式 CLI 子进程管理

docs/                         # 项目文档目录
config/                       # config.example.json（本地 config.json 被 Git 忽略）
deploy/                       # Docker 入口脚本
scripts/                      # 固定样本评测脚本 bench.mjs 及用例
test/                         # Node 内置测试套件（针对 dist/ 运行）
```
