---
name: yunxiao-codeup-mr
description: >-
  Creates, updates, inspects, and manages Alibaba Cloud Yunxiao Codeup Merge
  Requests (Change Requests) end-to-end from the local Git branch. Use when the
  user asks to create a Codeup MR / PR, update an MR title or description,
  check MR status, or prepare a branch for review on Codeup.
---

# Yunxiao Codeup Merge Request Workflow

Drive a GitHub-PR-style end-to-end Merge Request workflow on Alibaba Cloud Codeup while keeping remote writes safe and reviewable.

## Step 1: Resolve Codeup Repository Context

1. Follow `yunxiao-codeup-context` (or reuse `SessionStart` context if already present) to obtain `organizationId`, `repositoryId`, `currentBranch`, `defaultBranch`, `workItemIds`, and any existing open MR for `currentBranch`.
2. Guardrails before creating an MR:
   - If `currentBranch` equals `defaultBranch` (e.g., `main` / `master`), **stop** and recommend creating a feature/fix branch first.
   - Check `git status --short`. If there are uncommitted changes, tell the user and ask whether to commit them first or create the MR from already-committed changes only.

## Step 2: Inspect Diff & Verify Local Quality

1. Inspect commits and diff against the target branch (`targetBranch`, defaulting to `defaultBranch` unless the user specifies another branch):
   - `git log --oneline <remote>/<targetBranch>..HEAD`
   - `git diff --stat <remote>/<targetBranch>...HEAD`
2. Check if the local branch is pushed and up to date with `<remote>/<currentBranch>`:
   - If not pushed or local commits are ahead of the remote tracking branch, confirm with the user before running `git push -u <remote> <currentBranch>`.
3. If the project has a fast test/lint script and the user hasn't run checks yet, recommend running verification before opening the MR (do not run heavy or destructive commands unasked).

## Step 3: Draft Structured MR Metadata

Read [mr-template.md](./references/mr-template.md) and draft:

- **Title**: Conventional style matching the actual diff (e.g., `feat(order): 支持导出超时自动重试`), concise (≤ 72 chars).
- **Description**: Fill out background/summary, key changes grouped by module, verification evidence, risk/rollback notes, and linked work items (`workItemIds`).
- **Source & Target Branches**: `currentBranch` → `targetBranch`.
- **Reviewers**: Include reviewers only if the user named them or if team conventions specify them.

## Step 4: Create or Update the Codeup MR

1. **Always preview** the drafted title, source → target branch, work-item links, and summary to the user before creating or updating the MR if there is any ambiguity (e.g., target branch choice, draft vs. ready, reviewer list). When the user explicitly says "直接帮我创建 MR", still confirm target branch if it is not obvious, otherwise execute `create_change_request`.
2. If an open MR already exists for `currentBranch` → `targetBranch`:
   - Do **not** create a duplicate MR.
   - Offer to update its title/description via `update_change_request` based on the latest commits.
3. Call `create_change_request` (or `update_change_request`) via the `aliyun-yunxiao-devops` MCP server.

## Step 5: Verify & Hand Back

1. Confirm the response returned a valid MR `localId` / URL.
2. Return:
   - Clickable Codeup MR link (`webUrl` or `<repoWebUrl>/change/<localId>`)
   - Source → Target branch and commit count
   - Suggested next actions (e.g., run `yunxiao-codeup-review` for self-review before notifying teammates).

## Safety Rules

- **Never merge or close an MR** without explicit user confirmation in the current turn.
- **Never force-push** (`git push --force` / `-f`) to shared or protected branches without explicit approval.
