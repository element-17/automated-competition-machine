# 文档目录

本目录集中存放 Competition CLI（含 Tauri 桌面工作台）的架构、验收、配置、命令行与部署文档。

| 文档 | 内容摘要 |
| --- | --- |
| [架构与模块说明](architecture.md) | 八大 Agent 分工、三段式队列与去重、LangGraph 工作流与模块化源码结构 |
| [质量与验收体系](acceptance.md) | “验收不兜底”原则、DOCX/PDF/PPTX/XLSX/图片/网页实测验收、官方模板与命名核对 |
| [持久化、恢复与并发控制](resume.md) | LangGraph 检查点、任务收据与指纹复用、暂停/继续/停止、租约、预算与 SQLite 迁移 |
| [配置与环境变量总表](config.md) | 供应商/运行时、搜索源、长任务与冲奖质量参数、用户资料、浏览器/投递及全部环境变量 |
| [CLI 命令、TUI 与可观测性](cli-and-ui.md) | 全部命令行子命令速查、交互式终端界面、LangSmith 追踪与 LangGraph Studio 调试 |
| [桌面端工作台](desktop.md) | Tauri v2 + React 19 桌面端架构、隔离桥接层与构建运行说明 |
| [Linux / Docker 部署与测试](deployment.md) | 多阶段 Dockerfile、Chromium 沙箱、定时任务、测试与固定样本评测 (`bench`) |
| [工程路线图与待办](TODO.md) | 已完成项（质量升级 A1–A6、工程清理 B1–B8）与后续待办 |
