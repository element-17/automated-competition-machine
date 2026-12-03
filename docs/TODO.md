# 工程路线图与待办（TODO）

所有改动必须遵守“**验收不兜底**”原则：实测失败（`failed`）必须阻塞；无法自动核对（`unverified`）交人工终审，并保持 `npm test` 与类型检查全绿。

## A. 质量体系升级（已完成）

- [x] **A1. DOCX 排版样式升级**：完整 Markdown 表格（`w:tbl`）、有序/无序列表、LaTeX 公式清理、黑体标题/宋体小四/1.5 倍行距/2.54cm 页边距/页码、署名行不缩进、嵌入式图片与离线 Mermaid/Chart 高清渲染。
- [x] **A2. PDF 导出与 DOCX 同等排版**：支持正式文档同源转 PDF 与画册 `portfolio` 模式，并将 PDF 纳入 `checkLayout` 逐页视觉验收与实测图片数拦截。
- [x] **A3. 固定样本评测脚本**：建成 `scripts/bench.mjs` 及 5 份标杆样本，新增 `npm run bench` 与 `npm run typecheck`。
- [x] **A4. 报名表与扩展用户资料**：补齐身份证号、年级、班级、QQ、指导教师扩展信息与队员列表 `members`。
- [x] **A5. 社交平台查询可配置**：新增 `search.socialPlatforms`（默认 `false`），避免默认研究触发登录墙。
- [x] **A6. PPT 语义化版式引擎与程序化检查**：10 套语义化答辩母版 + 5 套主题，自动校验字号、字数红线与 WCAG 对比度。
- [x] **冲奖质量增强**：数值仿真沙箱、两级评委打分卡与定向精修、Project Spec 单一事实源、防撞题记忆、赛道可胜率前置拦截与人机协同卡点。

## B. 工程规范与清理

- [x] **B1. 拆分 `src/workflows/orchestrator.ts`**：拆分为 `src/workflows/orchestrator/{shared,plan,produce-template,produce,verify,package,run-task,index}.ts`，保留原导出路径兼容。
- [x] **B2. 拆分 `src/ui.ts`**：按菜单拆分为 `src/ui/{shared,jobs,execution,profile,queue,queue-actions,providers-prompts,agents,search,browser-delivery,index}.ts`，并同步拆分 `src/cli.ts`、`src/artifacts/artifacts.ts`、`src/core/store.ts`、`src/core/gateway.ts`、`src/artifacts/diagrams.ts`、`src/artifacts/slide-templates.ts`、`src/artifacts/delivery-checks.ts`、`src/workflows/workflow.ts` 及 `desktop/` 桥接层、超大页面与样式文件。
- [x] **B3. CI 持续集成**：新增 `.github/workflows/test.yml`（Node 24、`npm run typecheck`、`npm test`、桌面桥接测试）。
- [x] **B4. 依赖与版本清理**：移除未使用的 `lodash`（保留仍在使用的 `cheerio`），`engines.node` 统一更新为 `>=24`。
- [x] **B5. Dockerfile 升级**：多阶段构建、`npm ci --omit=dev`、新增 `libreoffice-writer`、可选 `ARG WITH_BROWSER=0`、非 root 用户 `node`。
- [x] **B6. SQLite 版本化迁移**：`src/core/store/schema.ts` 改为基于 `PRAGMA user_version` 的递增迁移（当前 v2），并新增 `test/store-migrations.test.mjs` 验证旧库升级与幂等性。
- [x] **B7. 清理空 `catch {}`**：补全 `src/competition/screening.ts` 与 `src/competition/sources.ts` 中可忽略异常的原因注释。
- [x] **B8. 文档整理与去矛盾**：精简根目录 `README.md`，新建 `docs/` 分主题文档（含完整环境变量总表），修正“八大角色 / 两个 Studio 图 / DOCX 转 PDF 验收 / `unverified` 交人工终审 / 禁留占位符”等表述，删除过时的 `OPTIMIZATION_SUMMARY.md`。
- [ ] **B9. 预算显示成本估算**：
  - 位置：`src/core/model-metrics.ts`、`src/core/job-view.ts`、`src/core/config.ts`。
  - 做法：在配置中增加可选单价表 `pricing: { "<provider>/<model>": { inputPerMTok, outputPerMTok } }`；`status` 和任务详情在已有 token 用量旁显示估算费用，未配置单价时显示“未配置单价”。
