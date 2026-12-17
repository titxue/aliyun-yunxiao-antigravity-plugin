---
name: yunxiao-projex-workitem
description: Reads Alibaba Cloud Yunxiao Projex requirements (Req) and tasks (Task), plans requirement-driven implementation, creates compliant feature branches with workitem serial numbers, and links workitems to Codeup Merge Requests. Use when the user asks to view, analyze, or start developing a Yunxiao requirement or task (e.g. PROJ-123, 需求, 任务, Projex 工作项).
---

# 阿里云效 Projex 需求与任务驱动开发

当用户要求查看云效需求/任务，或从「云效 Codeup」工作台的「需求/任务」面板点击 **AI 开始开发** 时，按以下工作流执行：

## 1. 识别组织与工作项上下文

1. 若用户已提供工作项编号（如 `PROJ-123`）、ID 或详情内容，直接复用；否则优先调用 `yunxiao-codeup-context` 解析当前仓库的 `organizationId`，或通过云效官方 MCP 查询项目与工作项。
2. 如需浏览或切换项目中的需求与任务，可引导用户在「云效 Codeup」工作台的 `需求/任务` 标签页按项目、类型（需求 / 任务）、归属（全部 / 我负责的 / 我创建的）与状态快速筛选。

## 2. 需求分析与开发方案

1. 提炼工作项的核心验收标准、涉及的服务/模块、边界条件与风险点。
2. 结合当前本地代码库定位受影响的文件，向用户给出简洁的实现计划（复杂需求建议先确认方案再改代码）。

## 3. 规范分支命名与提交

1. 严禁直接在 `main` / `master` / `prod` / `release/*` 等保护分支修改并推送代码。
2. 切出携带工作项编号的新分支，例如：
   - 需求：`feat/<serialNumber>-<short-slug>`（如 `feat/PROJ-123-feature-slug`）
   - 任务/修复：`fix/<serialNumber>-<short-slug>` 或 `chore/<serialNumber>-<short-slug>`
3. Commit 信息尽量保留工作项编号，便于云效自动关联记录。

## 4. 关联 Codeup MR 与写操作安全确认

1. 开发并自测通过后，使用 `yunxiao-codeup-mr` 技能创建 Codeup 合并请求，在 MR 标题或描述中自动填入 `关联工作项：<serialNumber>` 与工作项链接。
2. **默认只读**：查询项目、需求/任务详情与评论可直接执行；若需要向云效工作项发表评论、修改状态或指派负责人，必须先列出变更摘要并经用户明确确认后再执行。
