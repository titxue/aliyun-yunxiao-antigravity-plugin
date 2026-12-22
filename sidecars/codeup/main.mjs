#!/usr/bin/env node
/**
 * Antigravity Native Sidecar UI Backend for Alibaba Cloud Yunxiao Codeup.
 * Appears natively inside the right-hand "Plugins" (插件) menu alongside
 * Colab 算力面板 / Powertools / Swarm, and supports sidecar://aliyun-yunxiao/codeup/ pills.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Response, SidecarApp } from 'sidecar_sdk';
import { startSidebar } from './sidebar.mjs';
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
} from '../workbench/yunxiao-client.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = path.resolve(__dirname, '..', '..');

function normalizeWorkspaceUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  if (uri.startsWith('file:///')) {
    const decoded = decodeURIComponent(uri.slice('file:///'.length));
    if (/^[A-Za-z]:/.test(decoded)) {
      return decoded.replace(/\//g, '\\');
    }
    return `/${decoded}`;
  }
  return uri;
}

function resolveSidecarHtmlPath() {
  const candidates = [
    process.env.YUNXIAO_SIDECAR_HTML,
    path.join(pluginRoot, 'ui', 'dist', 'sidecar.html'),
    path.join(os.homedir(), '.gemini', 'config', 'plugins', 'aliyun-yunxiao', 'ui', 'dist', 'sidecar.html'),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function getUiVersion() {
  const p = resolveSidecarHtmlPath();
  if (!p) return 'missing';
  try {
    const st = fs.statSync(p);
    return `${Math.floor(st.mtimeMs)}-${st.size}`;
  } catch {
    return 'unknown';
  }
}

function loadSidecarHtml() {
  const p = resolveSidecarHtmlPath();
  if (p) {
    return fs.readFileSync(p, 'utf8');
  }
  return '<!doctype html><html><body><p>sidecar.html not built. Run npm run build.</p></body></html>';
}

async function buildBootstrapState({
  workspaceUris = [],
  workspacePath = '',
  tab = '',
  state = 'opened',
  search = '',
  forceRefresh = false,
} = {}) {
  const config = getSafeConfigStatus(pluginRoot);

  const candidates = [];
  if (workspacePath) candidates.push(normalizeWorkspaceUri(workspacePath));
  if (Array.isArray(workspaceUris)) {
    for (const u of workspaceUris) {
      const p = normalizeWorkspaceUri(u);
      if (p && !candidates.includes(p)) candidates.push(p);
    }
  }

  let localRepo = null;
  for (const dir of candidates) {
    const detected = detectCodeupRepo(dir, { pluginRoot });
    if (detected.isGitRepo && detected.isCodeup) {
      localRepo = detected;
      break;
    }
    if (!localRepo && detected.isGitRepo) {
      localRepo = detected;
    }
  }

  let user = null;
  let organizations = [];
  let connectionError = '';

  if (config.configured) {
    try {
      if (forceRefresh) clearApiCaches();
      const client = createClientFromConfig(pluginRoot);
      const verified = await client.verifyConnection({ forceRefresh: Boolean(forceRefresh) });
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
    ok: true,
    uiVersion: getUiVersion(),
    config,
    user,
    organizations,
    selectedOrgId: preferredOrgId,
    localRepo,
    connectionError,
    initialTab,
    initialStateFilter: state || 'opened',
    initialSearch: search || '',
  };
}

const app = new SidecarApp();

app.page('/', () => new Response(loadSidecarHtml(), {
  contentType: 'text/html; charset=utf-8',
  headers: {
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
  },
}));

app.api('/api/yunxiao_app_ui_version', async () => {
  return { ok: true, uiVersion: getUiVersion() };
});

app.api('/api/yunxiao_app_get_state', async (data = {}) => {
  return await buildBootstrapState(data);
});

app.api('/api/yunxiao_app_save_config', async (data = {}) => {
  const inputToken = (data.token || '').trim();
  const apiBase = (data.apiBase || '').trim() || DEFAULT_API_BASE;
  const client = createClientFromConfig(pluginRoot, {
    token: inputToken !== '' ? inputToken : undefined,
    apiBase,
  });

  if (isPlaceholderToken(client.token)) {
    throw new Error('请输入有效的阿里云效个人访问令牌（通常以 pt- 开头）。');
  }

  const verified = await client.verifyConnection({ forceRefresh: true });
  clearApiCaches();
  let savedPath = '';
  if (!data.testOnly) {
    savedPath = saveEnvConfig({
      token: inputToken !== '' ? inputToken : undefined,
      apiBase,
      defaultOrgId: data.defaultOrgId,
      toolsets: data.toolsets,
      codeupHosts: data.codeupHosts,
      enableDailyReport: typeof data.enableDailyReport === 'boolean' ? data.enableDailyReport : undefined,
      cloneDir: typeof data.cloneDir === 'string' ? data.cloneDir : undefined,
      cloneProtocol: typeof data.cloneProtocol === 'string' ? data.cloneProtocol : undefined,
    });
  }

  return {
    ok: true,
    testOnly: Boolean(data.testOnly),
    savedPath,
    user: verified.user,
    organizations: verified.organizations,
    config: getSafeConfigStatus(pluginRoot),
  };
});

app.api('/api/yunxiao_app_save_preferences', async (data = {}) => {
  const savedPath = saveEnvConfig({
    enableDailyReport: typeof data.enableDailyReport === 'boolean' ? data.enableDailyReport : undefined,
    cloneDir: typeof data.cloneDir === 'string' ? data.cloneDir : undefined,
    cloneProtocol: typeof data.cloneProtocol === 'string' ? data.cloneProtocol : undefined,
  });
  return {
    ok: true,
    savedPath,
    config: getSafeConfigStatus(pluginRoot),
  };
});

app.api('/api/yunxiao_app_clone_repository', async (data = {}) => {
  const result = await cloneOrPullRepository({ pluginRoot, ...data });
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_open_local_dir', async (data = {}) => {
  const openedPath = openLocalDirectory(data.dirPath);
  return { ok: true, openedPath };
});

app.api('/api/yunxiao_app_push_branch', async (data = {}) => {
  const result = await pushLocalFeatureBranch(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_checkout_branch', async (data = {}) => {
  const result = await checkoutLocalBranch(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_list_worktrees', async (data = {}) => {
  const result = await listLocalWorktrees(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_remove_worktree', async (data = {}) => {
  try {
    const result = await removeLocalWorktree(data);
    return { ok: true, ...result };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), code: err?.code || '' };
  }
});

app.api('/api/yunxiao_app_batch_cleanup_worktrees', async (data = {}) => {
  const result = await batchCleanupWorktrees(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_scan_local_repos', async (data = {}) => {
  const workspacePaths = Array.isArray(data.workspaceUris)
    ? data.workspaceUris.map(normalizeWorkspaceUri).filter(Boolean)
    : [];
  const result = await scanLocalCodeupRepos({
    orgId: data.orgId || '',
    pluginRoot,
    workspacePaths,
    forceRefresh: Boolean(data.forceRefresh),
  });
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_clear_token', async () => {
  clearApiCaches();
  const savedPath = saveEnvConfig({ clearToken: true });
  return {
    ok: true,
    savedPath,
    config: getSafeConfigStatus(pluginRoot),
  };
});

app.api('/api/yunxiao_app_list_repositories', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const { items: repositories, pagination } = await client.listRepositoriesPaged(data);
  return { ok: true, repositories, pagination };
});

app.api('/api/yunxiao_app_list_change_requests', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const { items: changeRequests, pagination } = await client.listChangeRequestsPaged(data);
  return { ok: true, changeRequests, pagination };
});

app.api('/api/yunxiao_app_list_mr_groups', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const result = await client.listCrossRepoChangeRequestGroups(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_find_branch_mrs', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const result = await client.findBranchRelatedChangeRequests(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_get_change_request', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const [detail, comments] = await Promise.all([
    client.getChangeRequestForDisplay(data),
    client.listChangeRequestComments(data).catch(() => []),
  ]);
  return { ok: true, detail, comments };
});

app.api('/api/yunxiao_app_mr_action', async (data = {}) => {
  return createClientFromConfig(pluginRoot).performMrAction(data);
});

app.api('/api/yunxiao_app_list_branches', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const { items: branches, pagination } = await client.listBranchesPaged(data);
  return { ok: true, branches, pagination };
});

app.api('/api/yunxiao_app_get_mr_diffs', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const result = await client.getChangeRequestDiffs(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_create_change_request', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const created = await client.createChangeRequest(data);
  return { ok: true, created };
});

app.api('/api/yunxiao_app_list_projects', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const projects = await client.listProjects(data);
  return { ok: true, projects };
});

app.api('/api/yunxiao_app_list_workitems', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const { items: workitems, pagination } = await client.listWorkitemsPaged(data);
  return { ok: true, workitems, pagination };
});

app.api('/api/yunxiao_app_get_workitem', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const [detail, comments] = await Promise.all([
    client.getWorkitem(data),
    client.listWorkitemComments(data).catch(() => []),
  ]);
  return { ok: true, detail, comments };
});

app.api('/api/yunxiao_app_list_workitem_code', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const relatedCode = await client.listWorkitemRelatedCode(data);
  return { ok: true, relatedCode };
});

app.api('/api/yunxiao_app_list_org_members', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const members = await client.listOrgMembers(data);
  return { ok: true, members };
});

app.api('/api/yunxiao_app_get_workitem_create_meta', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const meta = await client.getWorkitemCreateMeta(data);
  return { ok: true, ...meta };
});

app.api('/api/yunxiao_app_create_workitem', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const created = await client.createWorkitem(data);
  return { ok: true, created };
});

app.api('/api/yunxiao_app_get_workitem_workflow', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const statuses = await client.getWorkitemWorkflow(data);
  return { ok: true, statuses };
});

app.api('/api/yunxiao_app_update_workitem', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const updated = await client.updateWorkitem(data);
  return { ok: true, updated };
});

app.api('/api/yunxiao_app_create_daily_report', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const result = await client.createDailyReport(data);
  return { ok: true, ...result };
});

app.api('/api/yunxiao_app_collect_daily_evidence', async (data = {}) => {
  const client = createClientFromConfig(pluginRoot);
  const workspacePaths = Array.isArray(data.workspaceUris)
    ? data.workspaceUris.map(normalizeWorkspaceUri).filter(Boolean)
    : Array.isArray(data.workspacePaths)
      ? data.workspacePaths
      : [];
  const evidence = await client.collectDailyEvidence({
    ...data,
    workspacePaths,
    pluginRoot,
  });
  return { ok: true, ...evidence };
});

app.api('/api/yunxiao_app_find_conversation', async (data = {}) => {
  const titleQuery = String(data.title || '').trim();
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS || '';
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
  if (!titleQuery || !addr) {
    return { ok: true, conversationId: '' };
  }
  try {
    const res = await fetch(`http://${addr}/product.v1.ConversationService/ListConversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        ...(csrf ? { 'x-antigravity-csrf-token': csrf } : {}),
      },
      body: JSON.stringify({ pageSize: 20, includeArchived: false }),
    });
    if (!res.ok) return { ok: true, conversationId: '' };
    const json = await res.json();
    const list = Array.isArray(json?.conversations) ? json.conversations : [];
    const hit = list.find((c) => {
      const t = String(c?.annotations?.title || c?.state?.summary || '');
      return t.includes(titleQuery) || (titleQuery.includes('云效日报') && /日报/.test(t));
    });
    return { ok: true, conversationId: hit?.id ? String(hit.id) : '' };
  } catch {
    return { ok: true, conversationId: '' };
  }
});

// Auto-restart backend when installed JS files are updated on disk (paired with restart_policy: "always")
const watchedBackendFiles = [
  __filename,
  path.join(__dirname, 'sidebar.mjs'),
  path.join(__dirname, 'conversation-ui.mjs'),
  path.join(__dirname, 'conversation-mrs.mjs'),
  path.join(pluginRoot, 'sidecars', 'workbench', 'yunxiao-client.mjs'),
  path.join(pluginRoot, 'skills', 'yunxiao-codeup-context', 'scripts', 'detect-codeup-repo.mjs'),
];
const readFileFingerprint = (f) => {
  try {
    const st = fs.statSync(f);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '';
  }
};
const initialBackendFingerprints = new Map(
  watchedBackendFiles.map((f) => [f, readFileFingerprint(f)])
);
let restarting = false;
setInterval(() => {
  if (restarting) return;
  for (const [file, prevFp] of initialBackendFingerprints.entries()) {
    const curFp = readFileFingerprint(file);
    if (prevFp && curFp && curFp !== prevFp) {
      restarting = true;
      console.log(`[aliyun-yunxiao-sidecar] Backend updated (${path.basename(file)}), restarting...`);
      // Debounce 600ms so install.ps1 finishes copying all files before exit
      setTimeout(() => {
        // Keep-alive sockets can keep app.close() pending indefinitely; force exit after 300ms
        setTimeout(() => process.exit(0), 300);
        Promise.resolve()
          .then(() => (typeof app.close === 'function' ? app.close() : undefined))
          .catch(() => {})
          .finally(() => process.exit(0));
      }, 600).unref();
      return;
    }
  }
}, 2500).unref();

startSidebar();
app.run().catch((err) => {
  console.error('[aliyun-yunxiao-sidecar] Fatal error:', err);
  process.exit(1);
});
