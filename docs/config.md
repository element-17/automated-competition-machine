# 配置与环境变量总表

配置文件默认位于 `config/config.json`（从 [config.example.json](../config/config.example.json) 复制，Git 忽略）；所有密钥写入项目根目录 `.env`（Git 忽略，进程已有环境变量优先）。

---

## 配置文件结构（`config/config.json`）

### 1. 供应商与 Agent（`providers` / `agents`）

内置供应商：`google`（Gemini API）、`anthropic`（Anthropic Messages）、`deepseek`（OpenAI 兼容）、`openai`（OpenAI 兼容）。支持新增任意自定义供应商（`id`、`label`、`protocol`、`baseURL`、`apiKeyEnv`）。

| 协议 | 说明 | 兼容外部运行时 |
| --- | --- | --- |
| `gemini` | Google Gemini API | `opencode` |
| `anthropic` | Anthropic Messages（及兼容中转） | `claude-code`、`opencode` |
| `openai` | OpenAI 兼容（Chat Completions / Responses） | `codex`（需支持 Responses API）、`opencode` |

- 图片生成支持 `gemini` 协议与 OpenAI 兼容的 `images/generations` 接口。
- 外部运行时（`claude-code` / `codex` / `opencode`）不随 `npm ci` 预装，按需通过 `runtime-install` 安装到 `runtimes/`；本机已安装对应 CLI 时可仅下载轻量 SDK。
- 运行时主目录与用户全局配置隔离，仅注入当前 Agent 的密钥；编码运行时限定在工作区沙箱内，不执行任意 shell。
- 可通过 `prompts` 字段或 `prompt-set` 自定义 8 个 Agent 的系统提示词；防注入、禁编造与输出协议约束由代码强制附加，不会被覆盖。

### 2. 搜索与发现（`search` / `sources`）

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `search.provider` | `"brave"` | `"brave"` / `"searxng"` / `"sources"`（仅监测 `sources` 列表，无需搜索密钥） |
| `search.url` | — | SearXNG 服务地址（需在 `settings.yml` 开启 `json` 输出） |
| `search.pages` | `2` | 每个搜索词翻页数（1–5） |
| `search.timeRange` | `"year"` | `any` / `day` / `week` / `month` / `year`（仅用于发现，研究往届不限） |
| `search.language` | `"zh-CN"` | 搜索语言（仅 SearXNG） |
| `search.perHost` | `4` | 单站点每轮最多新增场数（1–50） |
| `search.queriesPerRun` | `8` | 每次发现使用搜索词数（1–30），优先自定义词，余量从 20 个内置方向轮换 |
| `search.queries` | `[]` | 自定义发现关键词列表 |
| `search.screen` | `true` | 入队前是否启用 `screener` 初筛（每批 20 条，有效结果缓存 7 天） |
| `search.socialPlatforms` | `false` | 研究阶段是否补充小红书/贴吧等社交平台查询（默认关闭避免登录墙） |
| `sources` | `[]` | 固定监测的高校/主办方通知列表页 URL |

### 3. 长任务执行与预算（`execution` / `maxCalls`）

| 字段 | 默认值 | 范围 | 说明 |
| --- | --- | --- | --- |
| `execution.productionRounds` | `4` | 1–8 | 单项交付物制作与验收轮数上限 |
| `execution.plannerRounds` | `3` | 1–5 | 规划生成与修正轮数上限 |
| `execution.researchRounds` | `3` | 1–6 | 按证据缺口追查搜索轮数上限 |
| `execution.requestTimeoutSeconds` | `300` | 30–1800 | 单次模型/图片请求超时秒数 |
| `execution.requestAttempts` | `3` | 1–5 | 单次调用最多尝试次数（重试共享总时限 `timeout × attempts`） |
| `execution.maxOutputTokens` | `32000` | 1024–200000 | 单次输出 token 上限 |
| `maxCalls` | `80` | ≥1 | 新任务默认预算单位（`--budget` 可覆盖） |

> 文本与看图响应必须包含完整正文与正常结束状态（SSE 须有结束事件与结束标记）；截断、拒绝或工具中断不会把残缺正文当作成功结果。

### 4. 冲奖质量控制（`quality`）

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `quality.rubricScoring` | `true` | 启用两级评委打分卡与低分维度精修 |
| `quality.minScore` | `82` | 冲奖最低目标分（50–98） |
| `quality.polishRounds` | `1` | 定向冲奖精修轮数（0–3） |
| `quality.simulation` | `true` | 启用数值仿真沙箱核验定量指标 |
| `quality.interactiveGates` | `false` | 是否默认开启人机协同确认卡点 |

### 5. 扩展用户资料（`profile`）

用于自动注入规划、写作、官方报名表填写与文件名解析：
- 个人与学籍：`school`、`college`、`major`、`identity`、`grade`、`className`、`name`、`studentId`、`idNumber`、`phone`、`email`、`qq`
- 团队与导师：`teamName`、`advisor`、`advisorPhone`、`advisorEmail`、`advisorDepartment`、`advisorTitle`
- 队员列表：`members[]`（`name`、`studentId`、`idNumber`、`phone`、`major`）

### 6. 浏览器与交付设置（`browser` / `delivery`）

- `browser`：`enabled`、`autoFallback`（静态抓取失败自动回退无头浏览器）、`downloadAttachments`、`headless`、`useVision`、`maxSteps`（3–40）。
- `delivery`：`defaultChannel`（`auto` / `email` / `browser`）、`confirmBeforeSubmit`（浏览器填表提交前默认暂停截图）、`email`（`host`、`port`、`secure`、`user`、`from`、`passwordEnv` 默认 `SMTP_PASS`、`maxAttachmentMb`）。

---

## 环境变量总表

以下为 `src/` 中实际读取的全部环境变量（含供应商密钥、路径覆盖、运行时与追踪）：

### 模型、搜索与投递密钥

| 变量名 | 用途 |
| --- | --- |
| `GEMINI_API_KEY` | 内置 Google Gemini 供应商密钥（按供应商 `apiKeyEnv` 动态读取） |
| `ANTHROPIC_API_KEY` | 内置 Anthropic Claude 供应商密钥 |
| `OPENAI_API_KEY` | 内置 OpenAI 供应商密钥 |
| `DEEPSEEK_API_KEY` | 内置 DeepSeek 供应商密钥 |
| `BRAVE_SEARCH_API_KEY` | Brave Search API 密钥 |
| `SMTP_PASS` | 邮箱投递 SMTP 授权码（可通过 `delivery.email.passwordEnv` 自定义变量名） |
| `<自定义 apiKeyEnv>` | 自定义模型供应商声明的密钥环境变量 |

### 模型与接口兼容覆盖

| 变量名 | 用途 |
| --- | --- |
| `GEMINI_MODEL` | 默认写作模型 ID 覆盖 |
| `GEMINI_RESEARCH_MODEL` | 默认研究模型 ID 覆盖 |
| `CLAUDE_MODEL` | 默认评审模型 ID 覆盖 |
| `CODEX_MODEL` | 默认编码模型 ID 覆盖 |
| `COMPETE_GEMINI_BASE_URL` | Gemini 接口默认 Base URL 覆盖 |
| `ANTHROPIC_BASE_URL` | Anthropic 接口默认 Base URL 覆盖 |

### 路径、依赖与运行期开关

| 变量名 | 用途 |
| --- | --- |
| `COMPETE_CONFIG` | 指定配置文件路径（默认 `config/config.json`） |
| `COMPETE_DATA_DIR` | 指定运行数据目录（覆盖配置中的 `dataDir`） |
| `COMPETE_ENV_FILE` | 桌面桥接层/测试覆写 `.env` 写入路径 |
| `COMPETE_RUNTIME_DIR` | 可选 Agent 运行时安装目录（默认 `runtimes/`） |
| `COMPETE_SYSTEM_RUNTIMES` | 设为 `0` 时禁止复用本机已安装的 Claude Code / Codex / OpenCode |
| `COMPETE_INSTALL_TIMEOUT_MS` | `runtime-install` 超时毫秒数（默认 15 分钟） |
| `COMPETE_NPM_GLOBAL_ROOT` | 手动指定 npm 全局包目录以检测本机运行时 |
| `COMPETE_SOFFICE` | 手动指定 LibreOffice (`soffice`) 可执行文件路径（用于 DOCX 转 PDF 验收） |
| `COMPETE_OFFICECLI` | 手动指定 `officecli` 可执行文件路径 |
| `COMPETE_PDF_FONT` | 指定可嵌入 PDF 的中文字体（TTF）路径 |
| `COMPETE_BROWSER_EXECUTABLE` | 手动指定 Chromium / Chrome / Edge 可执行文件路径 |
| `COMPETE_DISABLE_BROWSER` | 设为 `1` 时全局禁用浏览器相关检查与抓取 |
| `COMPETE_ADB_PATH` | 手动指定 Android `adb` 路径（用于短信验证码辅助登录） |
| `COMPETE_VERBOSE` | 设为 `1` 时命令行输出详细模型原始返回日志 |
| `EDITOR` / `VISUAL` | 交互界面编辑系统提示词时调用的外部编辑器 |

### LangSmith 追踪与 Studio

| 变量名 | 用途 |
| --- | --- |
| `LANGSMITH_TRACING` / `LANGSMITH_TRACING_V2` | 设为 `true` 开启 LangSmith 追踪上报 |
| `LANGSMITH_ENDPOINT` | LangSmith 上报端点（默认 `https://api.smith.langchain.com`） |
| `LANGSMITH_API_KEY` | LangSmith API Key |
| `LANGSMITH_PROJECT` | LangSmith 项目名 |
| `COMPETITION_TRACE_FLUSH_TIMEOUT_MS` | 退出前等待上报 flush 的最大毫秒数（默认 `3000`） |
| `COMPETITION_TRACE_TIMEOUT_MS` | 单次追踪上报请求超时毫秒数（默认 `10000`） |
| `BROWSER` | 运行 `npm run studio` 时设为 `none` 可禁止自动打开浏览器 |
