# 持久化、恢复与并发控制

## 数据目录结构

运行数据默认位于 `data/`（可通过 `COMPETE_DATA_DIR` 或配置 `dataDir` 修改，Git 忽略）：

```text
data/
├── competition.sqlite        # 赛事档案、证据、搜索记录、队列、任务、投递、审计血缘与租约
├── checkpoints.sqlite        # LangGraph SqliteSaver 检查点
├── browser-profiles/         # 交互式登录保存的站点 Cookie / StorageState
└── jobs/<任务ID>/
    ├── plan.json             # 规划结果与版本
    ├── orchestration.json    # 各任务状态与收据索引（原子替换写入）
    ├── deliverables.json     # 正式交付物清单与检查结论
    ├── requirements.json     # 规则实测结果与原文引用
    ├── resume-checks.json    # 断点恢复时每项复用/重做核验记录
    ├── runtime-progress.json # 最近一次进度快照（每 15 秒刷新）
    ├── progress.jsonl        # 历史进度事件流
    ├── model-calls.jsonl     # 每次模型/运行时调用的真实请求、重试、耗时与 token 用量
    ├── text-reuse.json       # 相似文本线索
    ├── claude-research/      # 研究运行时会话 ID 与事件流
    └── final/                # 通过验收的正式产物与 最终提交包.zip
```

---

## 断点续传与收据复用

- **按输入版本分目录存储**：每轮制作保存在独立轮次目录中，返工绝不覆盖上一轮文件。
- **原子写入**：`orchestration.json` 及关键 JSON 缓存均采用“同目录临时文件 + rename 替换”，避免中途崩盘写坏状态文件。
- **严格复用校验**：恢复任务前程序校验输入指纹（含规范化用户资料 `profile`）、产物路径与文件 SHA256，并在 `resume-checks.json` 中记录每项复用或重做原因：
  - 只有“评审通过且全部必检项通过”的结果才会被复用；
  - 修改 `profile` 中的姓名、学校等资料后恢复任务，受影响的旧缓存会自动失效重做；
  - 某轮评审中断时，恢复后可复用已完成的前序轮次，不必从第一轮重来；
  - 局部长文返工仅在共享设定、大纲顺序、要点、篇幅与前文依赖均未变化时复用未受影响章节。
- **打包隔离**：`final/` 与 `最终提交包.zip` 仅从已验证产物归档打包，不直接读取可变的软件工作区；待补资料和风险声明不会混入提交包。

---

## 暂停、继续与停止

长任务支持跨终端、跨界面控制：

- **交互控制**：TUI 运行队列期间按 `P` 或 `Ctrl+C` 请求暂停，按 `S` 请求停止；也可在另一终端运行 `pause <任务ID>` / `stop <任务ID>`。
- **安全边界生效**：暂停与停止请求持久化写入 `job_controls` 表，程序在当前模型调用完成后保存成果，再安全退出（已发出的外部 API 请求无法撤回）。
- **恢复语义**：
  - `resume <任务ID>` 对队列任务仅将其重新放回等待队列，由 `work` 领取并再次核对赛事审核；
  - 对独立任务（如 `research` / `produce`）直接从 LangGraph 检查点恢复；
  - 已停止（`stopped`）任务保留全部已有文件，普通 `retry` 不会重新领取；需重做请运行 `enqueue <赛事ID> --redo`。

---

## 进程感知执行租约

- 独立任务与队列任务均持有 SQLite 执行租约，防止多进程并发写入同一检查点。
- 租约包含执行进程 PID：
  - 正常 `Ctrl+C` 或终端退出时同步释放租约；
  - 进程异常崩溃且 PID 已不存在时，下次 `work` / `resume` 立即安全接管，无需等待 5 分钟租约过期；
  - 原进程仍存活时，其他进程尝试接管会被明确拒绝。
- **注意**：不要让多个容器共享不支持 SQLite 锁语义的网络文件系统目录。

---

## 预算单位与真实调用指标

- `--budget` / `maxCalls` 为**项目侧预算单位**：
  - 普通模型或图片调用预留 `1`；
  - 研究运行时每次执行预留 `maxTurns`；
  - 编码运行时：`claude-code` 预留 `maxTurns`，`codex` / `opencode` 预留 `8`；
  - 运行时重试会再次预留预算；普通 HTTP 请求的有限网络重试不重复扣减。
- 预算调整：`budget <任务ID> <新上限>`（或恢复时传 `--budget`）不能低于已消耗量，且不清零已用量。
- **真实观测指标**：`model-calls.jsonl` 逐次记录真实 HTTP/SDK 请求成功/失败次数、累计耗时与供应商返回的 token 用量；外部运行时内部调用量无法直接获知时标为“未知”，不把预算单位混充为 token 或费用。

---

## SQLite 版本化迁移

`src/core/store/schema.ts` 使用 SQLite 内置 `PRAGMA user_version` 管理数据库结构演进（当前 `SCHEMA_VERSION = 2`）：
- **v1**：初始化核心表（`competitions`、`evidence`、`searches`、`source_attempts`、`competition_queue`、`queue_reviews`、`jobs`、`job_controls`、`artifacts`、`deliveries`、`audit_events` 等）。
- **v2**：为 `job_controls` 幂等补齐 `prior_state` 列，兼容早期无版本号的旧库升级。
- 所有迁移在同一事务中顺序执行，打开旧库时自动升级且可安全重复执行。
