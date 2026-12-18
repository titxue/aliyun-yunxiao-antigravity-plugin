---
name: yunxiao-codeup-review
description: >-
  Performs structured, high-signal Code Review on Alibaba Cloud Yunxiao Codeup
  Merge Requests (Change Requests). Use when the user shares a Codeup MR link or
  ID, asks to review the current branch's MR or latest open MRs, or wants AI
  review comments posted back to Codeup.
---

# Yunxiao Codeup Smart Code Review

Deliver focused, actionable, GitHub-Copilot-grade Code Reviews on Codeup Merge Requests — prioritizing real bugs, security risks, and behavioral regressions over style nitpicks.

## Step 1: Identify Target MR

Resolve the MR using whichever clue the user provided:

1. **Codeup MR URL** (e.g., `https://codeup.aliyun.com/<org>/<group>/<repo>/change/<localId>`): parse `organizationId`, `repoFullPath`, and `localId`.
2. **MR ID / number** (e.g., `!42` or `MR 42`): resolve `organizationId` + `repositoryId` via `yunxiao-codeup-context`, then call `get_change_request`.
3. **"Review current branch / latest MR"**: resolve repo context via `yunxiao-codeup-context`, call `list_change_requests` (open), match `currentBranch` first, or present the top open MRs if ambiguous.

## Step 2: Gather Full Diff & Surrounding Context

1. Fetch MR details via `get_change_request` (title, description, source/target branch, author, status).
2. Fetch patch sets via `list_change_request_patch_sets` to identify the latest patch set / commit SHAs.
3. Fetch diff via `get_compare` (target branch/SHA → source branch/SHA).
   - If the target repo is also checked out locally, read surrounding unchanged code in affected files so findings are grounded in real callers, types, and invariants rather than guessing from diff hunks alone.
4. Check existing MR comments if available so you do not repeat already-resolved discussions.

## Step 3: Execute Structured Review

Read [review-checklist.md](./references/review-checklist.md) and evaluate the diff across:

1. **正确性与边界条件（Correctness）**：逻辑缺陷、空值/异常分支、状态不一致、并发竞态、向后兼容性破坏。
2. **安全与敏感信息（Security）**：硬编码密钥/Token、SQL/命令注入、越权校验缺失、敏感日志脱敏。
3. **性能与资源管理（Performance）**：N+1 查询、无界循环/大内存分配、连接/句柄未释放、阻塞热点路径。
4. **可维护性与测试覆盖（Maintainability & Tests）**：关键改动缺少测试、错误处理吞异常、过度耦合。

Classify every finding strictly by severity:
- **`[Blocker]`**：合并前必须修复（功能错误、数据损坏、安全漏洞、必现崩溃）。
- **`[Major]`**：强烈建议修复（边界缺陷、明显性能问题、缺失关键容错或测试）。
- **`[Minor]`**：可选优化（可读性、结构微调）。
- **`[Nit]`**：微小风格建议（数量控制在 2 条以内，避免噪音）。

**High-signal rule**: Never invent issues just to appear thorough. If the MR is solid, explicitly say it looks ready to merge and note what you verified.

## Step 4: Cross-Repo Joint Review (When Reviewing Linked Microservice MRs)

When reviewing a multi-repo change set (e.g., triggered by **「联合 AI Review」** on sibling MRs sharing the same `sourceBranch -> targetBranch`):

1. Fetch details and diffs for **every** MR in the group before drawing conclusions.
2. In addition to per-repo issues, explicitly evaluate cross-service concerns:
   - **接口契约与字段对齐**：上下游 URL 路径、请求/响应字段名、数据类型、枚举值、错误码是否两端完全一致。
   - **发版顺序与灰度兼容性**：是否存在「必须先发服务 A 再发服务 B」的硬依赖，以及发版窗口期内旧版调用新版或新版调用旧版是否会报错。
   - **防漏合与回滚安全性**：核对同分支各仓库的合并状态（提示哪些已合、哪些仍未合或存在冲突），评估单个服务回滚时是否会破坏另一个服务。
3. In the report, output a **跨仓联动总览表** (repo / MR / state / risk level / recommended rollout order) before listing per-repo findings.

## Step 5: Present Report First, Post Comments Only on Confirmation

1. Output the structured review report directly to the user:
   - **总体结论**：`建议合入` / `建议修改后合入` / `阻塞（存在 Blocker）`
   - **变更摘要**：2–3 句概括 MR 真实做了什么
   - **问题清单**：每条包含 `级别`、`文件:行号`、`问题描述`、`复现/影响`、`具体修改建议（含代码片段）`
   - **亮点与验证观察**：指出做得好的地方或建议补充的测试场景
2. **Publishing to Codeup**:
   - **Never auto-post comments** unless the user explicitly instructed to publish them to Codeup.
   - Ask the user whether they want to post the summary comment or selected inline comments via `create_change_request_comment` (with exact patch set / file / line metadata when supported by the MCP tool).
   - After posting, report the posted comment count and the MR link.
