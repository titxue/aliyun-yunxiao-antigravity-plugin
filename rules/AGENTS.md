# 阿里云效 Codeup 深度集成协作规范

本规则在 `aliyun-yunxiao` 插件启用期间自动生效，适用于所有与阿里云效 Codeup（代码管理）相关的开发、提交、MR 与评审操作。

## 1. 上下文优先自动识别

- 在调用任何云效 Codeup MCP 工具前，若会话尚未确定 `organizationId` 或 `repositoryId`，必须优先复用 `SessionStart` 注入的仓库上下文或运行 `yunxiao-codeup-context` 技能自动解析本地 Git 信息，禁止要求用户手动翻找 ID。
- 若存在多个同名仓库，必须按 `repoFullPath` 与 `remoteUrl` 精确匹配后再执行任何操作。

## 2. 默认只读与高危写操作二次确认

- **默认只读**：查询仓库、分支、MR 列表、Diff、补丁集、评审评论等只读操作可直接执行。
- **以下写操作必须先向用户展示影响摘要并获得明确确认后才能执行**：
  1. 合并（Merge）或关闭（Close）Codeup MR。
  2. 向 Codeup MR 发表正式评审评论或行内评论（应先在对话中输出完整评审报告）。
  3. 对远端分支执行强推（`git push --force` / `-f` / `--force-with-lease`）或直接推送到 `main` / `master` / `release/*` 等保护分支。
  4. 删除远端分支或标签。

## 3. 分支、提交与 MR 规范

- 禁止直接在 `main` / `master` 分支上发起 MR；若用户在默认分支直接修改代码，先提醒并建议切出规范分支（如 `feat/<desc>`、`fix/<desc>`、`refactor/<desc>`）。
- 若分支名或最近提交中包含云效工作项编号（如 `#12345`、`REQ-123`、`BUG-456`），创建/更新 MR 时应自动关联并在描述中标明。
- 创建 MR 前先检查 `currentBranch → targetBranch` 是否已存在开启状态的 MR，避免重复创建；已存在时改为询问是否更新原 MR 描述。

## 4. 凭证与敏感信息保护

- 严禁在对话输出、Commit、MR 描述、评审评论或代码文件中打印或提交 `YUNXIAO_ACCESS_TOKEN` 等任何真实访问令牌。
- 若发现尚未配置令牌或 MCP 鉴权失败，优先调用 `open_yunxiao_workbench`（参数 `{"tab": "settings"}`）在侧边栏打开图形化「令牌与连接」配置页，让用户在前端直接填写并实时验证保存（令牌不经过模型上下文）；切勿要求用户把明文令牌贴到对话里。
