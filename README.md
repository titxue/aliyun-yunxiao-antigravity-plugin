<div align="center">
  <img src="assets/logo.svg" width="64" height="64" alt="阿里云效 Antigravity 插件 Logo" />
  <h1>阿里云效（Yunxiao）深度集成插件 for Antigravity</h1>
  <p><strong>Codeup 代码管理 · Projex 需求/任务协作 · 本人日报一键补写 · AI 智能 Review &amp; 开发</strong></p>
  <p>v0.2.0 | Node.js &ge; 20 | Windows / macOS / Linux | 零依赖构建产物，克隆即装</p>
  <p>
    <a href="#-ai-agent-一键安装推荐">AI Agent 一键安装</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#手动安装">手动安装</a> ·
    <a href="#配置个人访问令牌pat">配置令牌</a> ·
    <a href="#常用对话示例">常用示例</a> ·
    <a href="#开发构建与卸载">开发与卸载</a>
  </p>
</div>

---

将阿里云效 **Codeup（代码管理）** 与 **Projex（项目协作）** 深度集成到 Antigravity 研发工作流中，提供 **Powertools 风格原生 Sidecar + MCP App 双模可视化工作台、图形化令牌配置、MR Diff 审查、需求/任务双向追溯、本人日报一键补写、AI 智能开发/Review 与安全护栏**。

---

## 🤖 AI Agent 一键安装（推荐）

将下方提示词直接复制发送给 Antigravity（支持首次安装与后续拉取更新，Windows / macOS / Linux 通用）：

```text
请帮我安装或更新阿里云效 Antigravity 插件（aliyun-yunxiao）：

1. 仓库地址：https://github.com/titxue/aliyun-yunxiao-antigravity-plugin.git
2. 先检查本机 Node.js（需 >= 20）和 Git 是否可用。
3. 将仓库克隆到本地目录（如 ~/.gemini/antigravity/scratch/aliyun-yunxiao-plugin；如果目录已存在则执行 git pull 拉取最新代码）。
4. 使用非交互模式执行对应平台的安装脚本（跳过命令行令牌输入）：
   - Windows (PowerShell): powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -SkipTokenPrompt
   - macOS / Linux: bash ./scripts/install.sh --skip-token-prompt
5. 在仓库目录运行 npm run verify，确认 13 项校验全部通过（若未安装 devDependencies，可跳过或仅校验安装目录文件完整）。
6. 严禁在对话中向我索要或打印 YUNXIAO_ACCESS_TOKEN。安装完成后告诉我结果，并提供以下两个链接引导我在界面中完成启用和图形化令牌配置：
   - 插件管理页：[aliyun-yunxiao](customization://aliyun-yunxiao)
   - 右侧工作台：[云效 Codeup](sidecar://aliyun-yunxiao/codeup/)
```

> **提示**：由于仓库为私有仓库，执行前请确保本机已配置 GitHub 访问权限（`gh auth login`、SSH Key 或 Git Credential Manager）。安装完成后，首次加载若右侧插件菜单未出现，重启一次 Antigravity 即可。

---

## 核心特性

### 1. 原生 Sidecar + MCP App 可视化工作台
- **双模运行与热更新**：同时注册原生右侧辅助面板（`sidecars/codeup/sidecar.json`）与 MCP App 工作台（`aliyun-yunxiao-workbench`），自适应 Antigravity 浅色/深色主题（WCAG AA+ 对比度），并在本地热部署后自动刷新界面。
- **图形化令牌配置与实时校验**：内置「配置」页，一键跳转云效个人访问令牌控制台，粘贴保存后实时校验连通性并仅写入本机 `~/.yunxiao-plugin.env`（基于 `visibility: ["app"]` 内部工具，**令牌永不进入 AI 对话上下文**）。

### 2. Codeup 合并请求（MR）、代码仓库与分支
- **MR 看板与全量服务端分页**：支持 `开启中 / 已合并 / 已关闭`、`全部 / 我创建的 / 待我评审`、按仓库与关键词筛选；实时展示服务端真实总数与紧凑翻页条。
- **MR 详情与 Diff 视图**：查看评审人、富文本/Markdown 描述、评审评论、提交记录及文件级 Unified Diff，并支持一键 **「发起 AI Review」**、**「AI 审查此文件」** 或 **「附加到对话」**。
- **新建 MR 弹窗**：支持选择仓库、源/目标分支、常用标题前缀、Markdown 预览、关联云效需求/任务（`workItemIds`）以及让 AI 根据本地改动自动起草。
- **仓库与分支管理**：支持「全部 / 与我相关」筛选、搜索、服务端分页与从任意分支一键发起 MR。

### 3. Projex 需求与任务协作
- **需求 / 任务看板**：按项目空间、`需求 / 任务`、`全部 / 我负责的 / 我创建的`、状态与关键词筛选，接入服务端真实分页。
- **双向代码关联**：工作项详情内直接查看 **「关联代码」**（点击跳入对应 MR 详情与 Diff）；MR 详情内查看 **「关联需求/任务」**（点击跳入工作项详情）。
- **新建、编辑与快捷流转**：支持新建任务 / 子任务（自动拉取项目必填字段如优先级、计划开始/完成时间、预计工时、迭代）、编辑已有需求/任务，以及在详情页顶部通过下拉菜单一键切换工作流状态。
- **一键 AI 开发**：点击 **「AI 开始开发」** 自动将工作项描述与关联代码上下文发送到 Antigravity 对话并触发 `yunxiao-projex-workitem` 规范分支开发流。

### 4. 本人日报看板与一键补写
- **全量任务自动同步**：自动按分页响应头并发拉取名下全部任务，杜绝单页截断导致的漏算。
- **智能工作日与节假日识别**：内置 2025–2027 中国法定节假日与可选调休补班规则，支持 **本月 / 近 30 天 / 上月 / 本年 / 全部历史** 五种统计范围与本地「请假」忽略标记。
- **一键写今日 & 批量补齐**：按本人任务规范（标题 `YYYY-MM-DD`、8h 工时、优先级 `中`、完成后自动流转至 `已完成`）一键写入今日或缺失工作日日报，缺写与已写列表均支持分页浏览，批量超过 10 天时内置二次点击防误触确认。

### 5. 内置 Skills 与安全护栏
- **内置 Skills**：
  - `yunxiao-codeup-context`：自动识别本地 Git / Codeup 仓库组织、路径、分支与工作项编号。
  - `yunxiao-codeup-mr`：端到端起草、防重复检查并创建/更新 Codeup MR。
  - `yunxiao-codeup-review`：按 `Blocker / Major / Minor / Nit` 分级审查代码，先输出报告、确认后再评论。
  - `yunxiao-projex-workitem`：读取需求/任务并驱动规范分支开发与 MR 关联。
- **安全护栏（`rules/AGENTS.md` + `SessionStart` / `PreToolUse` Hooks）**：默认只读，合并/关闭 MR、发表外部评论、删除远端分支等均需二次确认；实时拦截 Codeup 仓库中的 `git push --force / -f` 及直接推送 `main` / `master` / `release/*` 保护分支。

---

## 环境要求

- **Node.js &ge; 20.0.0**
- **Git**（已在 `PATH` 中）
- **阿里云效个人访问令牌（PAT）**

---

## 手动安装

```bash
git clone https://github.com/titxue/aliyun-yunxiao-antigravity-plugin.git
cd aliyun-yunxiao-antigravity-plugin
```

### Windows（PowerShell）

```powershell
# 跳过命令行输入令牌，装完在 Antigravity 图形界面里填（推荐）
.\scripts\install.ps1 -SkipTokenPrompt

# 或者按提示交互安装
.\scripts\install.ps1
```

### macOS / Linux

```bash
# 跳过命令行输入令牌，装完在 Antigravity 图形界面里填（推荐）
./scripts/install.sh --skip-token-prompt

# 或者按提示交互安装
./scripts/install.sh
```

安装完成后插件会被部署到 `~/.gemini/config/plugins/aliyun-yunxiao/`：
1. 在 Antigravity 打开 **插件（Customizations / Plugins）** 确认 `aliyun-yunxiao` 已启用；
2. 点击右侧辅助栏的 **`+` 菜单**（或插件入口）打开 **「云效 Codeup」**；首次安装如未立即出现，重启一次 Antigravity 即可。

---

## 配置个人访问令牌（PAT）

打开 **「云效 Codeup」** 工作台 → 切换到 **「配置」** 标签页 → 点击 **「前往云效生成 ↗」**，创建令牌后粘贴并点击 **「验证并保存」**。

| 权限模块 | 建议权限 | 用途 |
| :--- | :--- | :--- |
| **组织管理** | 只读 | 识别当前账号、所属组织列表与仓库归属 |
| **代码管理（Codeup）** | 读写 | 浏览/筛选/创建 MR、查看 Diff、仓库/分支、评审评论 |
| **项目协作（Projex）** | 读写 | 浏览需求/任务、新建/编辑任务、流转状态、一键写日报 |

> **安全说明**：令牌仅以受限权限写入本机 `~/.yunxiao-plugin.env`，界面通过 `visibility: ["app"]` 内部工具校验和落盘，**不会进入 AI 对话上下文**。

---

## 常用对话示例

- `打开阿里云效 Codeup 可视化工作台`
- `基于当前分支改动，帮我起草并创建一份规范的 Codeup MR`
- `对当前仓库最新的 Codeup MR 进行智能 Code Review 并输出评审报告`
- `查看工作项 PROJ-123 的需求详情，帮我规划开发方案并切出规范分支`

---

## 开发、构建与卸载

### 本地开发与校验

```bash
npm install      # 仅修改源码构建时需要；仓库已包含构建产物支持零依赖直接安装
npm run build    # 打包 ui/dist/workbench.html、ui/dist/sidecar.html 与 sidecars/workbench/dist/server.mjs
npm run verify   # 运行 13 项清单校验、单测、对比度校验与 MCP App 实时 stdio JSON-RPC 握手测试
```

### 卸载插件

1. 在 Antigravity **插件（Customizations / Plugins）** 页面禁用或卸载 `aliyun-yunxiao`，或手动删除插件目录：
   - Windows (PowerShell): `Remove-Item -Recurse -Force "$env:USERPROFILE\.gemini\config\plugins\aliyun-yunxiao"`
   - macOS / Linux: `rm -rf ~/.gemini/config/plugins/aliyun-yunxiao`
2. 如需同时清除本机保存的云效令牌，删除 `~/.yunxiao-plugin.env` 即可。
