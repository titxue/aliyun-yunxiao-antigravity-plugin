#!/usr/bin/env node
/**
 * Antigravity MCP App Server for Alibaba Cloud Yunxiao Codeup Workbench.
 *
 * Exposes:
 * - UI resource: ui://yunxiao/workbench.html (text/html;profile=mcp-app)
 * - Entrypoint tool: open_yunxiao_workbench (aux_pane + global sidebar + inline)
 * - App-only tools (visibility: ["app"]) for token config/verification & Codeup data
 *   so tokens never enter the LLM conversation context.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { detectCodeupRepo } from '../../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';
import {
  DEFAULT_API_BASE,
  batchCleanupWorktrees,
  checkoutLocalBranch,
  clearApiCaches,
  cloneOrPullRepository,
  createClientFromConfig,
  getSafeConfigStatus,
  isPlaceholderToken,
  listLocalWorktrees,
  openLocalDirectory,
  pushLocalFeatureBranch,
  removeLocalWorktree,
  saveEnvConfig,
  scanLocalCodeupRepos,
} from './yunxiao-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const APP_URI = 'ui://yunxiao/workbench.html';
export const APP_MIME_TYPE = 'text/html;profile=mcp-app';

function resolvePluginRoot() {
  if (process.env.PLUGIN_ROOT && fs.existsSync(process.env.PLUGIN_ROOT)) {
    return process.env.PLUGIN_ROOT;
  }
  const candidates = [
    path.resolve(__dirname, '..', '..', '..'), // from sidecars/workbench/dist/
    path.resolve(__dirname, '..', '..'), // from sidecars/workbench/
    process.cwd(),
    path.join(os.homedir(), '.gemini', 'config', 'plugins', 'aliyun-yunxiao'),
  ];
  return candidates.find((p) => fs.existsSync(path.join(p, 'plugin.json'))) || process.cwd();
}

function loadWorkbenchHtml(pluginRoot) {
  const override = process.env.YUNXIAO_APP_HTML;
  const candidates = [
    override,
    path.join(pluginRoot, 'ui', 'dist', 'workbench.html'),
    path.resolve(__dirname, '..', '..', '..', 'ui', 'dist', 'workbench.html'),
    path.resolve(__dirname, '..', '..', 'ui', 'dist', 'workbench.html'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, 'utf8');
    }
  }
  throw new Error(`workbench.html not found. Run "npm run build" first. Checked: ${candidates.join(', ')}`);
}

async function buildBootstrapState(pluginRoot, { workspacePath = '', tab = '', state = 'opened', search = '' } = {}) {
  const config = getSafeConfigStatus(pluginRoot);
  const localRepo = workspacePath ? detectCodeupRepo(workspacePath, { pluginRoot }) : null;

  let user = null;
  let organizations = [];
  let connectionError = '';

  if (config.configured) {
    try {
      const client = createClientFromConfig(pluginRoot);
      const verified = await client.verifyConnection();
      user = verified.user;
      organizations = verified.organizations;
    } catch (err) {
      connectionError = err.message || String(err);
    }
  }

  const preferredOrgId =
    (localRepo?.isCodeup && localRepo.organizationId) ||
    config.defaultOrgId ||
    organizations[0]?.id ||
    '';

  const initialTab = tab || (config.configured && !connectionError ? 'pull-requests' : 'settings');

  return {
    config,
    user,
    organizations,
    selectedOrgId: preferredOrgId,
    localRepo: localRepo?.isGitRepo ? localRepo : null,
    connectionError,
    initialTab,
    initialStateFilter: state || 'opened',
    initialSearch: search || '',
  };
}

function appResult(payload, summaryText = 'OK') {
  return {
    content: [{ type: 'text', text: summaryText }],
    structuredContent: payload,
  };
}

function appError(err) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
    structuredContent: { ok: false, error: message },
  };
}

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

export function createWorkbenchServer() {
  const pluginRoot = resolvePluginRoot();
  const server = new McpServer(
    {
      name: 'aliyun-yunxiao-workbench',
      version: '1.0.0',
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    }
  );

  // 1. Register MCP App HTML resource
  server.registerResource(
    'yunxiao-workbench-ui',
    APP_URI,
    {
      title: '阿里云效 Codeup 工作台',
      description: 'GitHub 风格的阿里云效 Codeup 可视化工作台，含令牌配置、MR 看板、代码仓库与分支管理。',
      mimeType: APP_MIME_TYPE,
      _meta: {
        ui: { prefersBorder: false, csp: { resourceDomains: ['https://tcs-devops.aliyuncs.com'] } },
        'com.google.antigravity/ui': { scrollable: false },
      },
    },
    async () => {
      const html = loadWorkbenchHtml(pluginRoot);
      return {
        contents: [
          {
            uri: APP_URI,
            mimeType: APP_MIME_TYPE,
            text: html,
            _meta: {
              ui: { prefersBorder: false, csp: { resourceDomains: ['https://tcs-devops.aliyuncs.com'] } },
              'com.google.antigravity/ui': { scrollable: false },
            },
          },
        ],
      };
    }
  );

  // 2. Register Entrypoint Tool (visible to both model and UI; launches side pane & sidebar)
  server.registerTool(
    'open_yunxiao_workbench',
    {
      title: '云效 Codeup 工作台',
      description:
        '打开阿里云效 Codeup 可视化工作台（支持在界面中填写并校验云效个人访问令牌、浏览/筛选/创建合并请求 MR、查看代码仓库与分支，并一键发起 AI 智能 Code Review）。',
      inputSchema: {
        workspacePath: z.string().optional().describe('可选：本地项目路径，用于自动识别当前 Codeup 仓库上下文'),
        tab: z
          .enum(['pull-requests', 'workitems', 'daily', 'repositories', 'branches', 'settings'])
          .optional()
          .describe('可选：初始打开的标签页'),
        state: z.enum(['opened', 'merged', 'closed']).optional().describe('可选：MR 初始状态筛选'),
        search: z.string().optional().describe('可选：初始搜索关键词'),
      },
      _meta: {
        ui: {
          resourceUri: APP_URI,
        },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: '云效 Codeup', hideFloatingComposer: true },
            { type: 'global', title: '云效 Codeup' },
          ],
        },
      },
    },
    async (args = {}) => {
      const state = await buildBootstrapState(pluginRoot, args);
      const summary = state.config.configured
        ? state.connectionError
          ? `已打开阿里云效 Codeup 工作台（当前令牌校验失败：${state.connectionError}，请在工作台设置页检查令牌）。`
          : `已打开阿里云效 Codeup 工作台：当前账号 ${state.user?.name || state.user?.username || '已认证'}，可访问 ${state.organizations.length} 个组织。`
        : '已打开阿里云效 Codeup 工作台：尚未配置个人访问令牌，请在界面引导页中粘贴并验证保存。';

      return appResult(state, summary);
    }
  );

  // 3. App-only: Refresh bootstrap state
  server.registerTool(
    'yunxiao_app_get_state',
    {
      title: '获取工作台状态',
      description: '内部工具：供工作台前端刷新配置状态、用户信息与组织列表。',
      inputSchema: {
        workspacePath: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const state = await buildBootstrapState(pluginRoot, args);
        return appResult({ ok: true, ...state }, 'State refreshed');
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4. App-only: Verify & Save Token / Settings (token NEVER passes through model context)
  server.registerTool(
    'yunxiao_app_save_config',
    {
      title: '校验并保存云效配置',
      description: '内部工具：实时测试云效个人访问令牌有效性，并将其安全保存到 ~/.yunxiao-plugin.env。',
      inputSchema: {
        token: z.string().optional(),
        apiBase: z.string().optional(),
        defaultOrgId: z.string().optional(),
        toolsets: z.string().optional(),
        codeupHosts: z.string().optional(),
        enableDailyReport: z.boolean().optional(),
        cloneDir: z.string().optional(),
        cloneProtocol: z.enum(['ssh', 'https']).optional(),
        testOnly: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const inputToken = (args.token || '').trim();
        const apiBase = (args.apiBase || '').trim() || DEFAULT_API_BASE;
        const client = createClientFromConfig(pluginRoot, {
          token: inputToken !== '' ? inputToken : undefined,
          apiBase,
        });

        if (isPlaceholderToken(client.token)) {
          throw new Error('请输入有效的阿里云效个人访问令牌（通常以 pt- 开头）。');
        }

        const verified = await client.verifyConnection();

        let savedPath = '';
        if (!args.testOnly) {
          savedPath = saveEnvConfig({
            token: inputToken !== '' ? inputToken : undefined,
            apiBase,
            defaultOrgId: args.defaultOrgId,
            toolsets: args.toolsets,
            codeupHosts: args.codeupHosts,
            enableDailyReport: args.enableDailyReport,
            cloneDir: args.cloneDir,
            cloneProtocol: args.cloneProtocol,
          });
        }

        const safeConfig = getSafeConfigStatus(pluginRoot);
        return appResult(
          {
            ok: true,
            testOnly: Boolean(args.testOnly),
            savedPath,
            user: verified.user,
            organizations: verified.organizations,
            config: safeConfig,
          },
          args.testOnly ? '连接测试成功' : '令牌验证通过并已保存'
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4b. App-only: Save UI feature preferences immediately without re-verifying token
  server.registerTool(
    'yunxiao_app_save_preferences',
    {
      title: '保存工作台功能偏好',
      description: '内部工具：即时保存工作台可选功能开关（如是否启用个人日报看板）到 ~/.yunxiao-plugin.env。',
      inputSchema: {
        enableDailyReport: z.boolean().optional(),
        cloneDir: z.string().optional(),
        cloneProtocol: z.enum(['ssh', 'https']).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const savedPath = saveEnvConfig({
          enableDailyReport: typeof args.enableDailyReport === 'boolean' ? args.enableDailyReport : undefined,
          cloneDir: typeof args.cloneDir === 'string' ? args.cloneDir : undefined,
          cloneProtocol: typeof args.cloneProtocol === 'string' ? args.cloneProtocol : undefined,
        });
        return appResult(
          {
            ok: true,
            savedPath,
            config: getSafeConfigStatus(pluginRoot),
          },
          '已保存工作台偏好设置'
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4c. App-only: Clone or fast-forward pull repository into local target directory
  server.registerTool(
    'yunxiao_app_clone_repository',
    {
      title: '拉取或克隆 Codeup 仓库到本地',
      description: '内部工具：将指定 Codeup 仓库克隆到目标目录（默认用户应用目录），若已存在则执行安全 fetch/pull。',
      inputSchema: {
        repoName: z.string(),
        sshUrl: z.string().optional(),
        httpUrl: z.string().optional(),
        webUrl: z.string().optional(),
        targetDir: z.string().optional(),
        existingRepoDir: z.string().optional(),
        protocol: z.enum(['ssh', 'https']).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await cloneOrPullRepository({ pluginRoot, ...args });
        return appResult({ ok: true, ...result }, result.message);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4d. App-only: Open local cloned directory in OS file manager
  server.registerTool(
    'yunxiao_app_open_local_dir',
    {
      title: '在系统文件管理器打开本地目录',
      description: '内部工具：打开已克隆的本地仓库文件夹。',
      inputSchema: {
        dirPath: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const openedPath = openLocalDirectory(args.dirPath);
        return appResult({ ok: true, openedPath }, `已打开 ${openedPath}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4d2. App-only: Push local feature branch to origin before creating MR
  server.registerTool(
    'yunxiao_app_push_branch',
    {
      title: '推送本地特性分支到远端',
      description: '内部工具：将未推送的本地特性分支安全推送到 origin（禁止强推与保护分支）。',
      inputSchema: {
        repoDir: z.string(),
        branch: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await pushLocalFeatureBranch(args);
        return appResult({ ok: true, ...result }, result.message);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4d3. App-only: Checkout a local or remote branch safely in local repo
  server.registerTool(
    'yunxiao_app_checkout_branch',
    {
      title: '切换本地仓库分支',
      description: '内部工具：安全切换本地仓库到指定分支（存在未提交修改时拒绝覆盖；远端分支自动 fetch 并建跟踪分支）。',
      inputSchema: {
        repoDir: z.string(),
        branch: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await checkoutLocalBranch(args);
        return appResult({ ok: true, ...result }, result.message);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4d4. App-only: List Git worktrees for a local repository
  server.registerTool(
    'yunxiao_app_list_worktrees',
    {
      title: '列出本地仓库 Git Worktree',
      description: '内部工具：检测并列出本地仓库关联的所有 Git worktree 目录及检出分支。',
      inputSchema: {
        repoDir: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await listLocalWorktrees(args);
        return appResult({ ok: true, ...result }, `Found ${result.worktrees.length} worktrees`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4d5. App-only: Safely remove a linked Git worktree
  server.registerTool(
    'yunxiao_app_remove_worktree',
    {
      title: '删除指定 Git Worktree',
      description: '内部工具：安全删除附加的 Git worktree 目录以释放分支占用（禁止删除主目录与当前工作区）。',
      inputSchema: {
        repoDir: z.string(),
        worktreePath: z.string(),
        force: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await removeLocalWorktree(args);
        return appResult({ ok: true, ...result }, result.message);
      } catch (err) {
        return appResult({ ok: false, error: err?.message || String(err), code: err?.code || '' }, err?.message || String(err));
      }
    }
  );

  // 4d6. App-only: Batch cleanup or prune linked Git worktrees
  server.registerTool(
    'yunxiao_app_batch_cleanup_worktrees',
    {
      title: '批量清理或裁剪 Git Worktree',
      description: '内部工具：一键清理失效 worktree、清理所有干净的附加 worktree 或批量删除勾选的 worktree。',
      inputSchema: {
        repoDir: z.string(),
        mode: z.enum(['prunable', 'clean', 'selected']).optional(),
        paths: z.array(z.string()).optional(),
        force: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const result = await batchCleanupWorktrees(args);
        return appResult({ ok: true, ...result }, result.message);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 4e. App-only: Scan local folders & drives for already-cloned Codeup repositories
  server.registerTool(
    'yunxiao_app_scan_local_repos',
    {
      title: '扫描本机已拉取的 Codeup 仓库',
      description: '内部工具：快速扫描本机工作区、拉取目录、用户目录及本地盘符，识别已克隆的云效 Codeup 仓库。',
      inputSchema: {
        orgId: z.string().optional(),
        workspaceUris: z.array(z.string()).optional(),
        forceRefresh: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args = {}) => {
      try {
        const workspacePaths = Array.isArray(args.workspaceUris)
          ? args.workspaceUris.map((u) => {
              if (typeof u !== 'string') return '';
              if (u.startsWith('file:///')) {
                const decoded = decodeURIComponent(u.slice('file:///'.length));
                return /^[A-Za-z]:/.test(decoded) ? decoded.replace(/\//g, '\\') : `/${decoded}`;
              }
              return u;
            }).filter(Boolean)
          : [];
        const result = await scanLocalCodeupRepos({
          orgId: args.orgId || '',
          pluginRoot,
          workspacePaths,
          forceRefresh: Boolean(args.forceRefresh),
        });
        return appResult({ ok: true, ...result }, `扫描完成，发现 ${result.repos.length} 个本地 Codeup 仓库`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 5. App-only: Clear saved token (sign out)
  server.registerTool(
    'yunxiao_app_clear_token',
    {
      title: '清除已保存令牌',
      description: '内部工具：从 ~/.yunxiao-plugin.env 移除个人访问令牌。',
      inputSchema: {},
      _meta: APP_ONLY_META,
    },
    async () => {
      try {
        const savedPath = saveEnvConfig({ clearToken: true });
        return appResult(
          {
            ok: true,
            savedPath,
            config: getSafeConfigStatus(pluginRoot),
          },
          '已清除本地保存的令牌'
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 6. App-only: List repositories
  server.registerTool(
    'yunxiao_app_list_repositories',
    {
      title: '列出 Codeup 仓库',
      description: '内部工具：查询指定组织的 Codeup 代码仓库列表。',
      inputSchema: {
        orgId: z.string(),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(100).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const { items: repositories, pagination } = await client.listRepositoriesPaged(args);
        return appResult({ ok: true, repositories, pagination }, `Loaded ${repositories.length} repositories`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 7. App-only: List Change Requests (MRs)
  server.registerTool(
    'yunxiao_app_list_change_requests',
    {
      title: '列出 Codeup 合并请求',
      description: '内部工具：查询指定组织或仓库的 Codeup MR 列表。',
      inputSchema: {
        orgId: z.string(),
        projectIds: z.string().optional(),
        authorIds: z.string().optional(),
        reviewerIds: z.string().optional(),
        state: z.enum(['opened', 'merged', 'closed', '']).optional(),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(50).optional(),
        forceRefresh: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const { items: changeRequests, pagination } = await client.listChangeRequestsPaged(args);
        return appResult({ ok: true, changeRequests, pagination }, `Loaded ${changeRequests.length} MRs`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 7b. App-only: List Cross-Repo MR Groups (by same sourceBranch -> targetBranch)
  server.registerTool(
    'yunxiao_app_list_mr_groups',
    {
      title: '列出跨仓联动 MR 分组',
      description: '内部工具：按相同源分支和目标分支聚合跨仓库联动 MR，并返回防漏合跨状态摘要。',
      inputSchema: {
        orgId: z.string(),
        state: z.enum(['opened', 'merged', 'closed', '']).optional(),
        projectIds: z.string().optional(),
        authorIds: z.string().optional(),
        reviewerIds: z.string().optional(),
        search: z.string().optional(),
        forceRefresh: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const result = await client.listCrossRepoChangeRequestGroups(args);
        return appResult({ ok: true, ...result }, `Loaded ${result.groups.length} cross-repo MR groups`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 7c. App-only: Find Sibling MRs on the same branch across repos (all states)
  server.registerTool(
    'yunxiao_app_find_branch_mrs',
    {
      title: '查询同分支兄弟 MR 与防漏合状态',
      description: '内部工具：跨仓库与跨状态查询共享同一源分支与目标分支的关联 MR。',
      inputSchema: {
        orgId: z.string(),
        sourceBranch: z.string(),
        targetBranch: z.string().optional(),
        forceRefresh: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const result = await client.findBranchRelatedChangeRequests(args);
        return appResult({ ok: true, ...result }, `Found ${result.items.length} branch MRs`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 8. App-only: Get MR detail + comments
  server.registerTool(
    'yunxiao_app_get_change_request',
    {
      title: '获取 MR 详情与评论',
      description: '内部工具：获取单条 Codeup MR 的详情与评审评论。',
      inputSchema: {
        orgId: z.string(),
        repositoryId: z.string(),
        localId: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const [detail, comments] = await Promise.all([
          client.getChangeRequestForDisplay(args),
          client.listChangeRequestComments(args).catch(() => []),
        ]);
        return appResult({ ok: true, detail, comments }, `Loaded MR !${args.localId}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  server.registerTool(
    'yunxiao_app_mr_action',
    {
      title: '处理合并请求',
      description: '工作台确认后添加评审人、提交评审或合并 MR。',
      inputSchema: {
        orgId: z.string(), repositoryId: z.string(), localId: z.string(),
        action: z.enum(['addReviewers', 'approve', 'reject', 'merge']),
        expectedUpdate: z.string(), targetBranch: z.string(),
        userIds: z.array(z.string()).optional(), comment: z.string().optional(),
        mergeMessage: z.string().optional(), removeSourceBranch: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const result = await createClientFromConfig(pluginRoot).performMrAction(args);
        return appResult(result, `已提交 MR !${args.localId} 操作`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 9. App-only: List branches
  server.registerTool(
    'yunxiao_app_list_branches',
    {
      title: '列出仓库分支',
      description: '内部工具：获取指定 Codeup 仓库的分支列表。',
      inputSchema: {
        orgId: z.string(),
        repositoryId: z.string(),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(100).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const { items: branches, pagination } = await client.listBranchesPaged(args);
        return appResult({ ok: true, branches, pagination }, `Loaded ${branches.length} branches`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 10. App-only: Get MR diffs & commits
  server.registerTool(
    'yunxiao_app_get_mr_diffs',
    {
      title: '获取 MR 文件变更 Diff',
      description: '内部工具：查询指定 Codeup MR 的变更文件列表、Unified Diff 与提交记录。',
      inputSchema: {
        orgId: z.string(),
        repositoryId: z.string(),
        localId: z.string(),
        sourceBranch: z.string().optional(),
        targetBranch: z.string().optional(),
        sourceCommitId: z.string().optional(),
        targetCommitId: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const result = await client.getChangeRequestDiffs(args);
        return appResult({ ok: true, ...result }, `Loaded ${result.diffs.length} changed files`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 11. App-only: Create Change Request (MR)
  server.registerTool(
    'yunxiao_app_create_change_request',
    {
      title: '创建 Codeup MR',
      description: '内部工具：在工作台直接创建 Codeup 合并请求。',
      inputSchema: {
        orgId: z.string(),
        repositoryId: z.string(),
        title: z.string().min(1),
        description: z.string().optional(),
        sourceBranch: z.string().min(1),
        targetBranch: z.string().min(1),
        workItemIds: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const created = await client.createChangeRequest(args);
        return appResult({ ok: true, created }, `Created MR !${created.localId}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 12. App-only: List Projex Projects
  server.registerTool(
    'yunxiao_app_list_projects',
    {
      title: '列出云效项目',
      description: '内部工具：查询指定组织的云效项目协作（Projex）项目列表。',
      inputSchema: {
        orgId: z.string(),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(100).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const projects = await client.listProjects(args);
        return appResult({ ok: true, projects }, `Loaded ${projects.length} projects`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 13. App-only: List Projex Workitems (Req / Task)
  server.registerTool(
    'yunxiao_app_list_workitems',
    {
      title: '列出云效需求与任务',
      description: '内部工具：查询指定项目的需求（Req）或任务（Task）列表，支持本人筛选与搜索。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string(),
        category: z.enum(['Req', 'Task']).optional(),
        scope: z.enum(['all', 'assigned', 'created']).optional(),
        userId: z.string().optional(),
        search: z.string().optional(),
        page: z.number().int().min(1).optional(),
        perPage: z.number().int().min(1).max(100).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const { items: workitems, pagination } = await client.listWorkitemsPaged(args);
        return appResult({ ok: true, workitems, pagination }, `Loaded ${workitems.length} workitems`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 14. App-only: Get Projex Workitem Detail + Comments
  server.registerTool(
    'yunxiao_app_get_workitem',
    {
      title: '获取需求/任务详情与评论',
      description: '内部工具：查询单条云效需求或任务的详情与评论。',
      inputSchema: {
        orgId: z.string(),
        workitemId: z.string(),
        category: z.enum(['Req', 'Task']).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const [detail, comments] = await Promise.all([
          client.getWorkitem(args),
          client.listWorkitemComments(args).catch(() => []),
        ]);
        return appResult({ ok: true, detail, comments }, `Loaded workitem ${detail.serialNumber || args.workitemId}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 15. App-only: List Projex Workitem Related Code (Codeup MRs / Branches)
  server.registerTool(
    'yunxiao_app_list_workitem_code',
    {
      title: '获取需求/任务关联代码',
      description: '内部工具：查询云效需求或任务关联的 Codeup 合并请求与分支记录。',
      inputSchema: {
        orgId: z.string(),
        workitemId: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const relatedCode = await client.listWorkitemRelatedCode(args);
        return appResult({ ok: true, relatedCode }, `Loaded ${relatedCode.length} related code items`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 16. App-only: List organization members (for task assignee picker)
  server.registerTool(
    'yunxiao_app_list_org_members',
    {
      title: '列出云效组织成员',
      description: '内部工具：查询指定组织的成员列表，用于选择任务负责人。',
      inputSchema: {
        orgId: z.string(),
        perPage: z.number().int().min(1).max(200).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const members = await client.listOrgMembers(args);
        return appResult({ ok: true, members }, `Loaded ${members.length} members`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 17. App-only: Get workitem creation metadata (types, required fields, sprints)
  server.registerTool(
    'yunxiao_app_get_workitem_create_meta',
    {
      title: '获取创建任务字段配置',
      description: '内部工具：查询项目下任务类型、优先级/日期字段配置及迭代列表。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string(),
        category: z.enum(['Req', 'Task']).optional(),
        workitemTypeId: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const meta = await client.getWorkitemCreateMeta(args);
        return appResult({ ok: true, ...meta }, `Loaded workitem create meta`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 18. App-only: Create Projex workitem (Task / Subtask)
  server.registerTool(
    'yunxiao_app_create_workitem',
    {
      title: '创建云效任务',
      description: '内部工具：在云效 Projex 项目中创建任务或子任务。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string(),
        workitemTypeId: z.string(),
        subject: z.string().min(1),
        assignedTo: z.string().min(1),
        description: z.string().optional(),
        parentId: z.string().optional(),
        sprint: z.string().optional(),
        customFieldValues: z.record(z.string()).optional(),
        category: z.enum(['Req', 'Task']).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const created = await client.createWorkitem(args);
        return appResult({ ok: true, created }, `Created workitem ${created.serialNumber || created.id}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 19. App-only: Get workitem workflow statuses
  server.registerTool(
    'yunxiao_app_get_workitem_workflow',
    {
      title: '获取工作项流转状态列表',
      description: '内部工具：查询指定工作项类型的所有可用工作流状态。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string(),
        workitemTypeId: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const statuses = await client.getWorkitemWorkflow(args);
        return appResult({ ok: true, statuses }, `Loaded ${statuses.length} workflow statuses`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 20. App-only: Update Projex workitem (status / fields / description)
  server.registerTool(
    'yunxiao_app_update_workitem',
    {
      title: '更新云效任务或需求',
      description: '内部工具：修改云效工作项状态、标题、负责人、优先级、计划排期与描述。',
      inputSchema: {
        orgId: z.string(),
        workitemId: z.string(),
        subject: z.string().min(1).optional(),
        description: z.string().optional(),
        status: z.string().optional(),
        assignedTo: z.string().optional(),
        priority: z.string().optional(),
        sprint: z.string().optional(),
        customFieldValues: z.record(z.string()).optional(),
        category: z.enum(['Req', 'Task']).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const updated = await client.updateWorkitem(args);
        return appResult({ ok: true, updated }, `Updated workitem ${updated.serialNumber || args.workitemId}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 21. App-only: One-click create daily report task (YYYY-MM-DD, 8h, auto-done)
  server.registerTool(
    'yunxiao_app_create_daily_report',
    {
      title: '一键创建云效日报',
      description: '内部工具：按本人规范（YYYY-MM-DD、8小时、默认优先级中）创建或更新当天/指定日期日报任务并自动标记为已完成。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        assignedTo: z.string().min(1),
        description: z.string().optional(),
        hours: z.string().optional(),
        markDone: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const result = await client.createDailyReport(args);
        return appResult(
          { ok: true, ...result },
          result.updated
            ? `Updated daily report ${result.workitem?.serialNumber || args.date}`
            : result.alreadyExisted
              ? `Daily report for ${args.date} already exists`
              : `Created daily report ${result.workitem?.serialNumber || args.date}`
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 22. App-only: Collect real work evidence for a date (Codeup MRs + Projex workitems + local Git commits)
  server.registerTool(
    'yunxiao_app_collect_daily_evidence',
    {
      title: '采集指定日期工作素材',
      description: '内部工具：汇总指定日期本人的 Codeup MR、Projex 需求/任务与本机 Git 提交记录，供 AI 自动生成真实日报。',
      inputSchema: {
        orgId: z.string(),
        spaceId: z.string().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        userId: z.string().optional(),
        userName: z.string().optional(),
        userEmail: z.string().optional(),
        workspacePaths: z.array(z.string()).optional(),
        allowedRepoNames: z.array(z.string()).optional(),
        allowedRepoPaths: z.array(z.string()).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const evidence = await client.collectDailyEvidence({ ...args, pluginRoot });
        return appResult({ ok: true, ...evidence }, `Collected evidence for ${args.date}`);
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 23. Model-callable: Collect daily evidence directly from chat
  server.registerTool(
    'collect_yunxiao_daily_evidence',
    {
      title: '采集云效当日工作素材',
      description:
        '采集当前用户在指定日期（YYYY-MM-DD）的真实工作记录：Codeup 本人 MR、Projex 需求/任务更新及本机 Git 仓库提交记录，用于 AI 自动撰写工作日报。',
      inputSchema: {
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('目标日期 YYYY-MM-DD'),
        orgId: z.string().optional().describe('可选：云效组织 ID，留空自动使用默认组织'),
        spaceId: z.string().optional().describe('可选：云效 Projex 项目 ID'),
        workspacePaths: z.array(z.string()).optional().describe('可选：本地 Git 工作区路径列表'),
      },
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const cfg = getSafeConfigStatus(pluginRoot);
        const verified = await client.verifyConnection();
        const orgId = args.orgId || cfg.defaultOrgId || verified.organizations?.[0]?.id || '';
        if (!orgId) throw new Error('未找到可用的云效组织 ID。');
        let spaceId = args.spaceId || '';
        if (!spaceId) {
          const projects = await client.listProjects({ orgId, perPage: 20 }).catch(() => []);
          spaceId = projects[0]?.id || '';
        }
        const evidence = await client.collectDailyEvidence({
          orgId,
          spaceId,
          date: args.date,
          userId: verified.user?.id || '',
          userName: verified.user?.name || verified.user?.username || '',
          userEmail: verified.user?.email || '',
          workspacePaths: args.workspacePaths || [],
          pluginRoot,
        });
        return appResult(
          { ok: true, orgId, spaceId, user: verified.user, ...evidence },
          JSON.stringify({
            date: evidence.date,
            orgId,
            spaceId,
            user: verified.user?.name || verified.user?.username,
            stats: evidence.stats,
            mrs: evidence.mrs,
            workitems: evidence.workitems,
            gitCommits: evidence.gitCommits,
          })
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  // 24. Model-callable: Save AI-written daily report directly to Yunxiao Projex
  server.registerTool(
    'save_yunxiao_daily_report',
    {
      title: '写入云效工作日报',
      description:
        '将 AI 撰写的真实 Markdown 日报正文直接创建或更新到云效 Projex 当天日报任务（标题 YYYY-MM-DD、预计工时 8h、优先级中、自动标记已完成）。若当天日报已存在，自动更新其正文内容。',
      inputSchema: {
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('日报日期 YYYY-MM-DD'),
        description: z.string().min(1).describe('Markdown 格式的真实日报正文内容（如 ## 今日完成 / ## 进行中 / ## 明日计划）'),
        orgId: z.string().optional().describe('可选：云效组织 ID，留空自动使用默认组织'),
        spaceId: z.string().optional().describe('可选：云效 Projex 项目 ID，留空自动使用首个支持任务的项目'),
        assignedTo: z.string().optional().describe('可选：负责人 ID，留空自动使用当前登录用户'),
        hours: z.string().optional().describe('可选：预计工时，默认 8'),
        markDone: z.boolean().optional().describe('可选：是否自动流转到已完成，默认 true'),
      },
    },
    async (args) => {
      try {
        const client = createClientFromConfig(pluginRoot);
        const cfg = getSafeConfigStatus(pluginRoot);
        let orgId = args.orgId || cfg.defaultOrgId || '';
        let assignedTo = args.assignedTo || '';
        if (!orgId || !assignedTo) {
          const verified = await client.verifyConnection();
          orgId = orgId || verified.organizations?.[0]?.id || '';
          assignedTo = assignedTo || verified.user?.id || '';
        }
        if (!orgId) throw new Error('未找到可用的云效组织 ID。');
        if (!assignedTo) throw new Error('未能识别当前云效用户 ID。');
        let spaceId = args.spaceId || '';
        if (!spaceId) {
          const projects = await client.listProjects({ orgId, perPage: 20 });
          spaceId = projects[0]?.id || '';
        }
        if (!spaceId) throw new Error('未找到可用的云效 Projex 项目空间。');

        const result = await client.createDailyReport({
          orgId,
          spaceId,
          date: args.date,
          assignedTo,
          description: args.description,
          hours: args.hours || '8',
          markDone: args.markDone !== false,
        });
        const wi = result.workitem || {};
        const actionLabel = result.updated ? '已更新' : result.alreadyExisted ? '已存在' : '已创建';
        return appResult(
          { ok: true, ...result },
          `${actionLabel}云效日报 ${wi.serialNumber || args.date}（${wi.statusName || '已完成'}）${wi.webUrl ? `\n链接：${wi.webUrl}` : ''}`
        );
      } catch (err) {
        return appError(err);
      }
    }
  );

  return server;
}

let started = false;

export async function startWorkbenchServer() {
  if (started) return;
  started = true;
  const server = createWorkbenchServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntrypoint =
  process.argv[1] &&
  (path.resolve(process.argv[1]) === path.resolve(__filename) ||
    process.argv[1].endsWith('server.mjs'));

if (isEntrypoint) {
  startWorkbenchServer().catch((err) => {
    process.stderr.write(`[aliyun-yunxiao-workbench] Fatal error: ${err.message}\n`);
    process.exit(1);
  });
}
