# 阿里云效（Yunxiao）深度集成插件 for Antigravity

将阿里云效 **Codeup（代码管理）** 与 **Projex（项目协作）** 深度集成到 Antigravity 研发工作流中，提供 **Powertools 风格原生 Sidecar + MCP App 双模可视化工作台、图形化令牌配置、MR Diff 审查、需求/任务看板、本人日报一键补写、AI 智能开发/Review 与安全护栏**，支持团队一键分发安装。

---

## 核心特性

### 1. 原生 Sidecar + MCP App 可视化工作台
- **双模运行与热更新**：同时注册原生右侧辅助面板（`sidecars/codeup/sidecar.json`）与 MCP App 工作台（`aliyun-yunxiao-workbench`），自适应 Antigravity 浅色/深色主题（WCAG AA+ 对比度），并在本地热部署后自动刷新界面。
- **图形化令牌配置与实时校验**：内置「配置」页，一键跳转云效个人访问令牌控制台，粘贴保存后实时校验连通性并仅写入本机 `~/.yunxiao-plugin.env`（基于 `visibility: ["app"]` 内部工具，**令牌永不进入 AI 对话上下文**）。

### 2. Codeup 合并请求（MR）、代码仓库与分支
- **MR 看板与全量服务端分页**：支持 `开启中 / 已合并 / 已关闭`、`全部 / 我创建的 / 待我评审`、按仓库与关键词筛选；实时展示服务端真实总数与紧凑翻页条。
- **MR 详情与 Diff 视图**：查看评审人、富文本/Markdown 描述、评审评论、提交记录及文件级 Unified Diff，并支持一键 **「发起 AI Review」** 或 **「附加到对话」**。
- **新建 MR 弹窗**：支持选择仓库、源/目标分支、常用标题前缀、Markdown 预览、关联云效需求/任务（`workItemIds`）以及让 AI 根据本地改动自动起草。
- **仓库与分支管理**：支持「全部 / 与我相关」筛选、搜索、服务端分页与从任意分支一键发起 MR。

### 3. Projex 需求与任务协作
- **需求 / 任务看板**：按项目空间、`需求 / 任务`、`全部 / 我负责的 / 我创建的`、状态与关键词筛选，接入服务端真实分页。
- **双向代码关联**：工作项详情内直接查看 **「关联代码」**（点击跳入对应 MR 详情与 Diff）；MR 详情内查看 **「关联需求/任务」**（点击跳入工作项详情）。
- **新建、编辑与快捷流转**：支持新建任务 / 子任务（自动拉取项目必填字段如优先级、计划开始/完成时间、预计工时、迭代）、编辑已有需求/任务，以及在详情页顶部通过下拉菜单一键切换工作流状态。
- **一键 AI 开发**：点击 **「AI 开始开发」** 自动将工作项描述与关联代码上下文发送到 Antigravity 对话并触发 `yunxiao-projex-workitem` 规范分支开发流。

### 4. 本人日报看板与一键补写
- **全量任务自动同步**：自动按分页响应头并发拉取名下全部任务，杜绝单页截断导致的误报。
- **智能工作日与节假日识别**：内置 2025–2027 中国法定节假日与可选调休补班规则，支持 **本月 / 近 30 天 / 上月 / 本年 / 全部历史** 五种统计范围与本地「请假」忽略标记。
- **一键写今日 & 批量补齐**：按本人任务规范（标题 `YYYY-MM-DD`、8h 工时、优先级 `中`、完成后自动流转至 `已完成`）一键写入今日或缺失工作日日报，缺写与已写列表均支持分页浏览。

### 5. Skills 与安全护栏
- **内置 Skills**：`yunxiao-codeup-context`、`yunxiao-codeup-mr`、`yunxiao-codeup-review`、`yunxiao-projex-workitem`。
- **安全护栏（`rules/AGENTS.md` + `SessionStart` / `PreToolUse` Hooks）**：自动识别本地 Codeup 仓库上下文；默认只读，高危外部写操作二次确认；实时拦截 Codeup 仓库中的强推（`git push --force` / `-f`）与直接推送保护分支。

---

## 环境要求

- **Node.js ≥ 20.0.0**
- **Git**（已在 `PATH` 中）
- **阿里云效个人访问令牌（PAT）**：建议勾选
  - `组织管理`：只读
  - `代码管理（Codeup）`：读写
  - `项目协作（Projex）`：读写（如需查看/新建/更新需求任务与写日报）

---

## 快速安装

### Windows（PowerShell）

```powershell
.\scripts\install.ps1
```

### macOS / Linux

```bash
./scripts/install.sh
```

> 安装脚本支持直接回车跳过命令行输入令牌；安装完成后在 Antigravity 右侧插件面板打开 **「云效 Codeup」**，在图形界面内粘贴令牌并点击「验证并保存」即可。

---

## 开发、构建与校验

```bash
npm install      # 仅开发修改源码时需要；仓库已包含构建产物支持零依赖直接安装
npm run build    # 打包 ui/dist/workbench.html、ui/dist/sidecar.html 与 sidecars/workbench/dist/server.mjs
npm run verify   # 运行 13 项清单校验、单测、对比度校验与 MCP App 实时 stdio JSON-RPC 握手测试
```
