# 高校竞赛自动化工作台 · Competition Studio

面向高校学科竞赛的一站式自动化工作台桌面端，覆盖赛事发现、规则核查、选题与作品制作、实测验收及交付管理。

> **说明**：本项目源码目前处于暂时闭源阶段，本公开仓库仅用于提供官方桌面端发行版下载与使用说明，后续将在合适时机重新开放源码。

---

## 下载发行版

请前往右侧 **[Releases](https://github.com/element-17/automated-competition-machine/releases)** 页面下载最新版本的 Windows 桌面端安装包（`competition-studio-win-x64-v*.zip`），并可对照同目录下的 `SHA256SUMS.txt` 校验文件完整性。

---

## 环境要求

- **操作系统**：Windows 10 / 11（64 位）
- **运行环境**：已安装 **Node.js >= 24 LTS**（前往 [nodejs.org](https://nodejs.org/) 下载安装，终端输入 `node -v` 确认显示 `v24.x` 或更高版本）

---

## 安装与密码解锁指南

1. 从 **Releases** 下载 `competition-studio-win-x64-v*.zip` 并完整解压至任意本地目录（例如 `D:\CompetitionStudio\`）。
   > 请勿拆分目录内的 `competition-desktop.exe` 与 `engine.vault`。
2. 双击启动 `competition-desktop.exe`。
3. 在解锁界面输入作者提供的**访问密码**完成校验。
   - 解锁后程序会通过 Windows DPAPI 绑定当前电脑与 Windows 账号自动记住授权，后续启动免重复输入；该授权缓存无法迁移到其他设备，也可随时在顶栏一键重新锁定。
4. 首次解锁成功后，程序会提示进行**运行依赖初始化**（支持一键切换国内镜像加速），自动安装所需第三方依赖，完成后即可进入主工作台。

---

## 获取访问密码与反馈

- 如需申请试用密码或反馈使用问题，请通过 **GitHub Issues** 或直接联系项目作者获取授权密码。
- 收到临时体验密码的用户请注意密码有效期；到期后请联系作者获取新密码。
