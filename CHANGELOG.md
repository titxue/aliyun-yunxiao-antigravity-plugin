# Changelog

## [0.2.0] - 2026-12-17

### Added
- **Dual-Runtime Powertools Workbench**: Native Antigravity Sidecar aux pane (`sidecars/codeup/sidecar.json` + `sidecars/codeup/main.mjs` + `ui/dist/sidecar.html`) alongside MCP App server (`sidecars/workbench/server.mjs` + `ui/dist/workbench.html`) with automatic dark/light theme detection, WCAG AA+ contrast, and automatic hot-reload after local installs.
- **Graphical Token & Connection Settings**: Secure `visibility: ["app"]` config endpoints (`yunxiao_app_save_config`, `yunxiao_app_clear_token`) persisting to `~/.yunxiao-plugin.env` with live connectivity checks and zero token exposure to LLM context.
- **Codeup MR, Repositories & Branches**:
  - MR dashboard with state (`opened`/`merged`/`closed`), personal scope (`all`/`authored`/`reviewing`), repo filter, search, and server-side pagination.
  - In-pane MR detail view with reviewers, rich-text/Markdown description unwrapping, comments, commits, file-level unified Diff viewer, one-click **AI Review** and **Attach to Context**.
  - Create MR dialog with branch pickers, title prefix chips, Markdown preview, workitem linking (`workItemIds`), and AI draft handoff.
  - Repositories (`all`/`mine` scope + search + pagination) and Branches (pagination + one-click Create MR) views.
- **Projex Requirements & Tasks**:
  - Workitem board (`Req`/`Task`, `all`/`assigned`/`created`, project switcher, status filter, search, server-side pagination) and `yunxiao-projex-workitem` skill.
  - Bidirectional Codeup MR ↔ Projex workitem traceability (`关联代码` & `关联需求/任务`).
  - Create Task / Subtask modal (dynamic required project fields), Edit Task/Requirement modal, and one-click workflow status dropdown switcher.
- **Personal Daily Report Dashboard (`日报`)**:
  - Automatic multi-page full fetch of assigned tasks to prevent truncation.
  - Built-in 2025–2027 Chinese statutory holidays & optional make-up workdays, local leave-day ignore list, and 5 range views (`本月` / `近 30 天` / `上月` / `本年` / `全部历史`).
  - One-click Today writer, per-day backfill, guarded batch backfill, and pagination on both Missing and Written cards.
- **Server-Side Pagination Metadata**: Exposed `x-page`, `x-per-page`, `x-total`, `x-total-pages`, `x-prev-page`, `x-next-page` across MR, Workitem, Repository, and Branch list APIs.
- **Verification Suite (`npm run verify`)**: 13 automated checks covering manifests, hooks, skills, safety guards, contrast ratios, Sidecar config, and live MCP stdio JSON-RPC handshake.

## [0.1.0] - 2026-12-17

### Added
- Initial Antigravity plugin manifest (`plugin.json`), logo (`assets/logo.svg`), and cross-platform MCP launcher (`scripts/launch-yunxiao-mcp.mjs`) wrapping `alibabacloud-devops-mcp-server`.
- Local Git / Codeup repository auto-detector (`skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs`).
- Core Codeup skills (`yunxiao-codeup-context`, `yunxiao-codeup-mr`, `yunxiao-codeup-review`), collaboration rules (`rules/AGENTS.md`), and `SessionStart` / `PreToolUse` hooks.
