# CLI 命令、交互界面与可观测性

所有命令可通过 `node dist/cli.js <子命令>` 执行（支持全局 `--config <路径>` 覆盖配置文件路径）；直接运行 `npm start` 或 `node dist/cli.js ui` 进入交互式终端界面。

---

## 交互式终端界面（TUI）

交互界面基于 `@clack/prompts` 和 `cli-table3` 构建：
- **查看队列**：按终端高度自动分页（每页最多 30 条），支持 `n` 下一页、`p` 上一页、`j` 跳页、`s` 筛选、`i` 选中当前页赛事、`q` 返回。
- **任务进度与验收**：查看当前动作、轮次、预算消耗、每轮产物、返工意见、规则实测、选题证据、文本相似线索、恢复记录与浏览器截图路径，并支持暂停/继续/停止/调预算。
- **Agent 设置**：管理 8 个内置角色、自定义供应商、`.env` 密钥、可选运行时下载及系统提示词编辑（支持 `EDITOR` 外部编辑器）。
- **用户资料 / 搜索设置 / 长任务设置 / 投递与浏览器**：完整图形化终端配置，保存即校验落盘。
- **运行日志显示**：默认输出简洁进度；可在本次会话切换原始模型返回，命令行模式可设置 `COMPETE_VERBOSE=1`。

---

## CLI 子命令速查

### 1. 赛事发现与队列管理

```powershell
node dist/cli.js scan [--query '关键词'] [--url 'https://公告地址'] [--browser] [--profile <会话>]
node dist/cli.js list                                 # 查看已收录赛事档案
node dist/cli.js show <赛事ID>                         # 查看赛事档案、规则与来源
node dist/cli.js queue                                # 查看三段式赛事队列
node dist/cli.js queue-add <公告URL> [--title '名称']  # 手动加入队列
node dist/cli.js queue-edit <赛事ID> --title '...'     # 修改队列赛事名称或 URL（有任务前）
node dist/cli.js queue-delete <赛事ID>                 # 从队列移除（保留档案与历史）
node dist/cli.js queue-review [赛事ID] [--limit 10] [--force]
node dist/cli.js queue-decision <赛事ID> <valid|invalid|needs_review> --reason '理由'
node dist/cli.js queue-history <赛事ID>                # 查看审核历史记录
node dist/cli.js materials <赛事ID> <文件...>           # 导入本地补充资料（txt/md/docx/pdf）
node dist/cli.js enqueue [赛事ID] [--all] [--redo]     # 重新入队或重做
node dist/cli.js retry [赛事ID]                        # 将失败队列项重新排队
```

### 2. 任务执行、恢复与控制

```powershell
node dist/cli.js work [--limit 3] [--budget 80] [--concurrency 1]
node dist/cli.js auto [--limit 3] [--url 'https://...'] [--budget 120]
node dist/cli.js research <赛事ID>                     # 单独运行研究图
node dist/cli.js produce <赛事ID> --source <文件> [--type auto|report|translation] [--format docx|md|txt]
node dist/cli.js status <任务ID>                       # 查看任务状态、规则实测与调用统计
node dist/cli.js pause <任务ID>                        # 请求在安全边界暂停
node dist/cli.js stop <任务ID>                         # 请求停止并保留已有产物
node dist/cli.js budget <任务ID> <新总上限>            # 调高任务预算（不低于已消耗）
node dist/cli.js resume <任务ID> [--budget 120]        # 恢复独立任务或重新排队队列任务
node dist/cli.js trace <任务ID>                        # 查看任务血缘与审计事件时间线
node dist/cli.js rename-jobs                          # 按可读规则整理历史任务目录名
```

### 3. Agent、运行时与系统诊断

```powershell
node dist/cli.js doctor                               # 检查配置与关键环境变量存在性
node dist/cli.js execution                            # 查看当前有效长任务与质量设置
node dist/cli.js agents                               # 列出 8 个 Agent 的配置与就绪状态
node dist/cli.js agents-test [agent名]                 # 实测全部或单个 Agent 连通性
node dist/cli.js runtimes                             # 查看可选运行时状态与本机路径
node dist/cli.js runtime-install <claude-code|codex|opencode> [--full]
node dist/cli.js runtime-remove <claude-code|codex|opencode>
node dist/cli.js prompts                              # 查看全部系统提示词状态
node dist/cli.js prompt-set <agent> --file <文本路径>
node dist/cli.js prompt-reset <agent>
```

### 4. 内置浏览器、ADB 短信辅助与作品交付

```powershell
node dist/cli.js browser-status                       # 检查 Playwright / Chromium 可用性
node dist/cli.js browser-check <文件或目录> [--suite <用例JSON>]
node dist/cli.js browser-login <网址> [--profile <名>] # 人工弹出窗口登录并保存 Cookie
node dist/cli.js browser-sms-login <网址>              # 结合 Android ADB 读取短信验证码登录
node dist/cli.js adb-status                           # 检查本机 ADB 与已连接手机
node dist/cli.js browser-sessions                     # 列出已保存登录态
node dist/cli.js browser-agent <网址> --goal '任务目标' [--profile <名>] [--no-vision]
node dist/cli.js deliver <任务ID> [--channel auto|email|browser] [--to <目标>] [--send] [--submit]
node dist/cli.js deliveries [任务ID]                   # 查看历史交付回执
```

> `deliver` 默认采用演练预览模式（不对外发送邮件、不点击官网最终提交）；只有显式传入 `--send` / `--submit` 才会执行真实外发。

---

## LangSmith 追踪与 LangGraph Studio

### LangSmith 追踪
在 `.env` 中配置后自动启用，关闭后不联网：

```dotenv
LANGSMITH_TRACING=true
LANGSMITH_ENDPOINT=https://api.smith.langchain.com
LANGSMITH_API_KEY=lsv2_pt_...
LANGSMITH_PROJECT=competition-cli
```

- 每次任务对应一个根 trace；`core/gateway/` 额外记录 `run_type=llm` 的模型调用（含系统提示词、用户提示词与原文）和 `run_type=tool` 的检索记录（图片仅记录 mime 与字节数，不上传二进制内容）。
- 上报采用退出前手动 flush，受 `COMPETITION_TRACE_FLUSH_TIMEOUT_MS`（默认 3000ms）与 `COMPETITION_TRACE_TIMEOUT_MS`（默认 10000ms）约束，LangSmith 不可用时不会卡死 CLI。

### LangGraph Studio 本地调试

```powershell
npm run studio     # 启动本地 LangGraph API 服务（默认 http://127.0.0.1:2024）
```

在浏览器打开 Studio UI 并填入 LangSmith Key：
```text
https://smith.langchain.com/studio?baseUrl=http://localhost:2024
```
- 界面顶部会显示 `src/studio.ts` 导出的 **`autonomous`** 与 **`research`** 两个图（注意：`http://127.0.0.1:2024/` 根路径本身无前端页面，返回 404 属正常）。
- Studio 调试由自带检查点托管，不写 `data/checkpoints.sqlite`，也不扣减 `jobs` 预算；若需禁止自动弹出浏览器，可设置 `BROWSER=none`。
