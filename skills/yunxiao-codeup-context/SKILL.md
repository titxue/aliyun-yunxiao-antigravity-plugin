---
name: yunxiao-codeup-context
description: >-
  Automatically detects and resolves the Alibaba Cloud Yunxiao Codeup repository
  context from the current local Git workspace (organizationId, repositoryId,
  repoFullPath, currentBranch, defaultBranch, open MRs, and work-item IDs).
  Use before running any Codeup operation when organizationId or repositoryId is
  not explicitly provided, or when the user asks to inspect the current Codeup
  repo, branches, or open Merge Requests.
---

# Yunxiao Codeup Context Resolver

Resolve the active Codeup repository metadata automatically from local Git state so the user never has to look up `organizationId` or `repositoryId` manually.

## Workflow

1. **Run the local detector script** against the current workspace root:
   ```bash
   node ./scripts/detect-codeup-repo.mjs "<workspace_path>"
   ```
   (When invoked from another working directory, resolve the script path relative to this skill's directory.)

2. **Interpret the JSON output**:
   - If `isGitRepo` is `false`: tell the user the current folder is not a Git repository and ask which Codeup organization/repository they want to inspect.
   - If `isCodeup` is `false`: report the detected `remoteUrl` and ask whether this repository uses a custom Codeup enterprise domain (which can be added to `CODEUP_HOSTS` in `~/.yunxiao-plugin.env`) or if they want to query another Codeup repo directly.
   - If `isCodeup` is `true`, capture:
     - `organizationId` (from remote path prefix)
     - `repoFullPath` and `repoName`
     - `currentBranch`, `defaultBranch`, `ahead`, `behind`, `isDirty`
     - `workItemIds` (parsed from branch name and recent commit messages)

3. **Resolve `repositoryId` via the `aliyun-yunxiao-devops` MCP server**:
   - If `organizationId` is missing or looks like a namespace slug rather than an organization ID, list accessible organizations first (`list_organizations` or equivalent organization tool) and match.
   - Query `list_repositories` using `organizationId` and filter by `repoFullPath` (exact path match first, then `repoName` fallback).
   - If multiple repositories share the same `repoName`, disambiguate using `repoFullPath` / `remoteUrl`; if still ambiguous, ask the user before proceeding.

4. **Check active Merge Requests (when helpful)**:
   - Call `list_change_requests` for the resolved `organizationId` + `repositoryId` (state: open/opened) to identify whether `currentBranch` already has an open MR.

## Output Summary Format

Present a compact summary block when reporting context to the user:

- **组织 ID**：`<organizationId>`
- **仓库**：`<repoFullPath>`（ID: `<repositoryId>`）
- **当前分支**：`<currentBranch>` → 默认基线 `<defaultBranch>`（领先 `ahead` / 落后 `behind`，工作区干净或有未提交改动）
- **识别到的工作项**：`<workItemIds 或 无>`
- **关联 MR**：`<已有 MR 标题与链接，或 无>`

## Troubleshooting

- **MCP tools unavailable / auth error**: Check whether `YUNXIAO_ACCESS_TOKEN` is configured in environment variables or `~/.yunxiao-plugin.env`, and confirm the token has `code-management` and `organization-management` read permissions.
- **Custom Codeup domain**: Add `CODEUP_HOSTS=codeup.your-company.com` to `~/.yunxiao-plugin.env`.
