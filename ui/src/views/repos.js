/**
 * Codeup Repositories & Branches views and shared repository dropdown catalog.
 */

import { $, actions, getRepoCatalog, state, stripOrgPrefix } from '../core/state.js';
import { callTool, isSidecarRuntime, openExternal } from '../core/bridge.js';
import { escapeHtml, flashButtonLabel, formatRelativeTime, showErrorNotice, skeletonHtml } from '../core/utils.js';
import { refreshPtSelect } from '../components/select.js';
import { renderNotConfiguredEmpty, renderPaginationBar } from '../components/pagination.js';

export function findLocalCloneForRepo(repo) {
  if (!repo) return null;
  const cleanPath = stripOrgPrefix(repo.pathWithNamespace || '', state.selectedOrgId).toLowerCase();
  if (cleanPath && state.localClonedByFullPath.has(cleanPath)) {
    return state.localClonedByFullPath.get(cleanPath);
  }
  const nameKey = String(repo.name || cleanPath.split('/').pop() || '').toLowerCase();
  if (nameKey && state.localClonedByName.has(nameKey)) {
    return state.localClonedByName.get(nameKey);
  }
  return null;
}

function scoreLocalCloneCandidate(item) {
  const folder = String(item?.path || '').split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() || '';
  const rn = String(item?.repoName || '').toLowerCase();
  return folder && rn && folder === rn ? 2 : 1;
}

function indexLocalClonedRepos(list) {
  const byFull = new Map();
  const byName = new Map();
  const upsert = (map, key, item) => {
    if (!key) return;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, allPaths: [item.path] });
      return;
    }
    const allPaths = prev.allPaths.includes(item.path) ? prev.allPaths : [...prev.allPaths, item.path];
    if (scoreLocalCloneCandidate(item) > scoreLocalCloneCandidate(prev)) {
      map.set(key, { ...item, allPaths });
    } else {
      prev.allPaths = allPaths;
    }
  };
  for (const item of list || []) {
    if (!item?.path) continue;
    const fp = stripOrgPrefix(item.repoFullPath || '', state.selectedOrgId).toLowerCase();
    const rn = String(item.repoName || fp.split('/').pop() || '').toLowerCase();
    upsert(byFull, fp, item);
    upsert(byName, rn, item);
  }
  state.localClonedRepos = list || [];
  state.localClonedByFullPath = byFull;
  state.localClonedByName = byName;
}

export async function scanLocalClonedRepos({ forceRefresh = false } = {}) {
  if (!state.selectedOrgId) return;
  if (!forceRefresh && state.localReposLoadedOrgId === state.selectedOrgId && state.localClonedRepos.length > 0) {
    return;
  }
  if (state.localReposScanning) return;
  const reqOrgId = state.selectedOrgId;
  state.localReposScanning = true;
  try {
    const workspaceUris =
      isSidecarRuntime && typeof window.sidecar?.getWorkspaceUris === 'function'
        ? await Promise.race([
            window.sidecar.getWorkspaceUris().catch(() => []),
            new Promise((resolve) => setTimeout(() => resolve([]), 800)),
          ])
        : [];
    const res = await callTool('yunxiao_app_scan_local_repos', {
      orgId: reqOrgId,
      workspaceUris,
      forceRefresh,
    });
    if (state.selectedOrgId === reqOrgId) {
      indexLocalClonedRepos(res.repos || []);
      state.localReposLoadedOrgId = reqOrgId;
    }
  } catch {
    // Non-fatal: keep repos list usable even if scan fails
  } finally {
    state.localReposScanning = false;
    renderRepoList();
  }
}

function getLocalRepositoriesAll() {
  const q = state.repoSearch.trim().toLowerCase();
  return getRepoCatalog().filter((repo) => {
    const localInfo = findLocalCloneForRepo(repo);
    if (!localInfo) return false;
    if (!q) return true;
    const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId).toLowerCase();
    return (
      cleanPath.includes(q) ||
      String(repo.name || '').toLowerCase().includes(q) ||
      String(localInfo.path || '').toLowerCase().includes(q)
    );
  });
}

function getMineRepositoriesAll() {
  const uid = String(state.user?.id || '');
  const q = state.repoSearch.trim().toLowerCase();
  return getRepoCatalog().filter((repo) => {
    const isMine =
      (uid && String(repo.creatorId) === uid) ||
      repo.starred ||
      state.myRelatedRepoIds.has(String(repo.id));
    if (!isMine) return false;
    if (!q) return true;
    const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId).toLowerCase();
    return cleanPath.includes(q) || String(repo.name || '').toLowerCase().includes(q);
  });
}

export function canFilterReposLocally() {
  return (
    state.allRepositories.length > 0 &&
    (state.allRepoTotal <= 0 || state.allRepositories.length >= state.allRepoTotal)
  );
}

function getAllRepositoriesFilteredLocally() {
  const q = state.repoSearch.trim().toLowerCase();
  if (!q) return state.allRepositories;
  return state.allRepositories.filter((repo) => {
    const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId).toLowerCase();
    const localInfo = findLocalCloneForRepo(repo);
    return (
      cleanPath.includes(q) ||
      String(repo.name || '').toLowerCase().includes(q) ||
      String(localInfo?.path || '').toLowerCase().includes(q)
    );
  });
}

function getVisibleRepositoriesPage() {
  if (state.repoScopeFilter === 'mine' || state.repoScopeFilter === 'local' || canFilterReposLocally()) {
    const allFiltered =
      state.repoScopeFilter === 'local'
        ? getLocalRepositoriesAll()
        : state.repoScopeFilter === 'mine'
          ? getMineRepositoriesAll()
          : getAllRepositoriesFilteredLocally();
    const perPage = state.repoPerPage;
    const totalPages = Math.max(1, Math.ceil(allFiltered.length / perPage));
    const page = Math.min(Math.max(1, state.repoPage), totalPages);
    const start = (page - 1) * perPage;
    return {
      items: allFiltered.slice(start, start + perPage),
      pagination: {
        page,
        perPage,
        total: allFiltered.length,
        totalPages,
        hasPrev: page > 1,
        hasNext: page < totalPages,
      },
      total: allFiltered.length,
    };
  }
  return {
    items: state.repositories,
    pagination: state.repoPagination,
    total: state.repoPagination?.total ?? state.repositories.length,
  };
}

export function syncCloneControlsFromConfig() {
  const cfg = state.config || {};
  const proto = cfg.cloneProtocol === 'https' ? 'https' : 'ssh';
  document.querySelectorAll('[data-clone-proto]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.cloneProto === proto));
  });
}

function showCloneStatusBar({ message, repoDir, isWarn = false }) {
  const bar = $('repo-clone-status');
  if (!bar) return;
  bar.hidden = false;
  bar.innerHTML = `
    <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
      <span style="color:${isWarn ? 'var(--pt-amber)' : 'var(--pt-green)'};font-weight:500;">${escapeHtml(message)}</span>
      ${repoDir ? ` · <code title="${escapeHtml(repoDir)}">${escapeHtml(repoDir)}</code>` : ''}
    </div>
    <div class="pt-toolbar" style="gap:6px;flex:none;">
      ${repoDir ? `<button id="btn-clone-open-dir" class="pt-link-btn" type="button">打开目录</button>` : ''}
      <button id="btn-clone-close-bar" class="pt-link-btn" type="button" style="color:var(--pt-muted);">关闭</button>
    </div>
  `;
  $('btn-clone-open-dir')?.addEventListener('click', async () => {
    try {
      await callTool('yunxiao_app_open_local_dir', { dirPath: repoDir });
    } catch (err) {
      showErrorNotice(err.message);
    }
  });
  $('btn-clone-close-bar')?.addEventListener('click', () => {
    bar.hidden = true;
  });
}

async function cloneOrPullRepoFromRow(repo, btn) {
  if (!repo || !btn) return;
  const localInfo = findLocalCloneForRepo(repo);
  const targetDir = state.config?.cloneDir || '';
  const protocol = state.config?.cloneProtocol === 'https' ? 'https' : 'ssh';
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = localInfo ? '更新中...' : '拉取中...';
  try {
    const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId);
    const repoShortName = repo.name || cleanPath.split('/').pop();
    const res = await callTool('yunxiao_app_clone_repository', {
      repoName: repoShortName,
      sshUrl: repo.sshUrl || '',
      httpUrl: repo.httpUrl || '',
      webUrl: repo.webUrl || '',
      targetDir: targetDir || undefined,
      existingRepoDir: localInfo?.path || undefined,
      protocol,
    });
    const shortLabel = res.action === 'cloned' ? '已克隆 ✓' : res.action === 'pulled' ? '已更新 ✓' : '已同步 ✓';
    btn.textContent = origText;
    btn.disabled = false;
    flashButtonLabel(btn, shortLabel, 2200);
    if (res.repoDir) {
      const updatedEntry = {
        path: res.repoDir,
        orgId: state.selectedOrgId,
        repoFullPath: cleanPath,
        repoName: repoShortName,
        branch: res.branch || localInfo?.branch || repo.defaultBranch || '',
      };
      if (cleanPath) state.localClonedByFullPath.set(cleanPath.toLowerCase(), updatedEntry);
      if (repoShortName) state.localClonedByName.set(repoShortName.toLowerCase(), updatedEntry);
      if (!state.localClonedRepos.some((r) => r.path === res.repoDir)) {
        state.localClonedRepos.push(updatedEntry);
      }
      if (res.action === 'cloned') {
        renderRepoList();
      }
    }
    showCloneStatusBar({
      message: res.message || shortLabel,
      repoDir: res.repoDir || '',
      isWarn: res.action === 'fetched_dirty' || res.action === 'fetched_diverged',
    });
  } catch (err) {
    btn.textContent = origText;
    btn.disabled = false;
    showErrorNotice(`${localInfo ? '更新' : '拉取'} ${repo.name} 失败：${err.message}`);
  }
}

export function renderRepoList() {
  const container = $('repo-list');
  const { items: visibleRepos, pagination: activePagination, total: activeTotal } = getVisibleRepositoriesPage();
  const catalogTotal = state.allRepoTotal || state.repoPagination?.total || getRepoCatalog().length;
  const localMatchedCount = getRepoCatalog().filter((r) => Boolean(findLocalCloneForRepo(r))).length;
  $('tab-repo-count').textContent = String(catalogTotal);
  $('repo-card-heading').textContent =
    state.repoScopeFilter === 'mine'
      ? '与我相关的代码仓库'
      : state.repoScopeFilter === 'local'
        ? '本地已拉取的代码仓库'
        : '代码仓库';
  if (state.repoScopeFilter === 'mine' || state.repoScopeFilter === 'local') {
    $('repo-card-sub').textContent =
      activePagination?.totalPages > 1
        ? `匹配 ${activeTotal} / ${catalogTotal} 个 · 第 ${activePagination.page} / ${activePagination.totalPages} 页`
        : `匹配 ${activeTotal} / ${catalogTotal} 个`;
  } else {
    const localSuffix = state.localReposScanning
      ? ' · 扫描本地中...'
      : localMatchedCount > 0
        ? ` · 本地已有 ${localMatchedCount} 个`
        : '';
    $('repo-card-sub').textContent =
      activePagination?.totalPages > 1
        ? `共 ${activeTotal} 个仓库${localSuffix} · 第 ${activePagination.page} / ${activePagination.totalPages} 页`
        : `共 ${activeTotal} 个仓库${localSuffix}`;
  }
  actions.updateMetrics();

  const onRepoPageChange = (targetPage) => {
    if (state.repoScopeFilter === 'mine' || state.repoScopeFilter === 'local' || canFilterReposLocally()) {
      state.repoPage = targetPage;
      renderRepoList();
    } else {
      loadRepositories(targetPage);
    }
  };

  if (!state.config?.configured || !state.selectedOrgId) {
    renderNotConfiguredEmpty(container);
    renderPaginationBar('repo-pagination', null, () => {});
    return;
  }
  if (state.loading.repos) {
    container.innerHTML = skeletonHtml(4);
    renderPaginationBar('repo-pagination', activePagination, onRepoPageChange, true);
    return;
  }
  if (visibleRepos.length === 0) {
    const emptyTitle =
      state.repoScopeFilter === 'local'
        ? '本机暂未检测到已拉取的云效仓库'
        : state.repoScopeFilter === 'mine'
          ? '暂无与本人相关的仓库'
          : '未找到代码仓库';
    const emptySub =
      state.repoScopeFilter === 'local'
        ? '可切换回「全部」点击「拉取」克隆代码到本地，或点右上角刷新重新扫描。'
        : state.repoScopeFilter === 'mine'
          ? '可切换回「全部」或通过搜索框定位仓库。'
          : '尝试调整搜索关键词或切换组织。';
    container.innerHTML = `
      <div class="pt-empty-state">
        <strong>${emptyTitle}</strong>
        <div class="pt-muted">${emptySub}</div>
      </div>
    `;
    renderPaginationBar('repo-pagination', activePagination, onRepoPageChange, false);
    return;
  }

  container.innerHTML = visibleRepos
    .map((repo, idx) => {
      const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId);
      const localInfo = findLocalCloneForRepo(repo);
      const extraCopies = localInfo?.allPaths?.length > 1 ? `（共 ${localInfo.allPaths.length} 处本地目录）` : '';
      const localTitle = localInfo ? `本地路径：${localInfo.path}${extraCopies}` : '';
      const localBadge = localInfo
        ? `<span class="pt-pill pt-pill-open" title="${escapeHtml(localTitle)}">已拉取${localInfo.branch ? ` · ${escapeHtml(localInfo.branch)}` : ''}</span>`
        : '';
      const cloneActions = localInfo
        ? `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-repo-open-local="${idx}" title="打开本地目录：${escapeHtml(localInfo.path)}">打开</button>
           <button class="pt-btn pt-btn-sm" type="button" data-repo-clone="${idx}" title="在已有目录拉取最新代码：${escapeHtml(localInfo.path)}">更新</button>`
        : `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-repo-clone="${idx}" title="克隆到目标目录">拉取</button>`;
      return `
      <div class="pt-list-row">
        <div class="pt-row-left">
          <div class="pt-row-content">
            <div class="pt-row-title" title="${escapeHtml(cleanPath)}">${escapeHtml(cleanPath)}</div>
            <div class="pt-row-sub">
              <span class="pt-chip-tag">${escapeHtml(repo.defaultBranch)}</span>
              ${localBadge}
              ${repo.updatedAt ? `<span>更新于 ${escapeHtml(formatRelativeTime(repo.updatedAt))}</span>` : ''}
              ${repo.archived ? `<span class="pt-pill pt-pill-warn">已归档</span>` : ''}
            </div>
          </div>
        </div>
        <div class="pt-row-actions">
          ${cloneActions}
          <button class="pt-btn pt-btn-sm" type="button" data-repo-mrs="${idx}">MR</button>
          <button class="pt-btn pt-btn-sm" type="button" data-repo-branches="${idx}">分支</button>
          ${repo.webUrl ? `<button class="pt-ws-icon-btn" type="button" data-repo-open="${idx}" title="在 Codeup 打开" aria-label="在 Codeup 打开"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7 9"/><path d="M12.5 9.2v3.3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3.3"/></svg></button>` : ''}
        </div>
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-repo-open-local]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const repo = visibleRepos[Number(btn.dataset.repoOpenLocal)];
      const localInfo = findLocalCloneForRepo(repo);
      if (!localInfo?.path) return;
      try {
        await callTool('yunxiao_app_open_local_dir', { dirPath: localInfo.path });
      } catch (err) {
        showErrorNotice(err.message);
      }
    });
  });
  container.querySelectorAll('[data-repo-clone]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoClone)];
      if (repo) void cloneOrPullRepoFromRow(repo, btn);
    });
  });
  container.querySelectorAll('[data-repo-mrs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoMrs)];
      state.mrRepoFilter = repo.id;
      $('mr-repo-filter').value = repo.id;
      refreshPtSelect($('mr-repo-filter'));
      actions.setActiveTab('pull-requests');
      actions.loadChangeRequests(1);
    });
  });
  container.querySelectorAll('[data-repo-branches]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoBranches)];
      state.branchRepoId = repo.id;
      state.branchRepoManuallySelected = true;
      $('branch-repo-select').value = repo.id;
      refreshPtSelect($('branch-repo-select'));
      actions.setActiveTab('branches');
      loadBranches(1);
    });
  });
  container.querySelectorAll('[data-repo-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoOpen)];
      openExternal(repo.webUrl);
    });
  });

  renderPaginationBar('repo-pagination', activePagination, onRepoPageChange, false);
}

function getLocalRepoDirForBranch(repo) {
  if (!repo) return '';
  if (state.localRepo?.isCodeup && state.localRepo.repoRoot) {
    const cleanRepoPath = stripOrgPrefix(repo.pathWithNamespace || '', state.selectedOrgId).toLowerCase();
    const localFull = String(state.localRepo.repoFullPath || '').toLowerCase();
    const localName = String(state.localRepo.repoName || '').toLowerCase();
    if (
      (localFull && cleanRepoPath && (cleanRepoPath === localFull || cleanRepoPath.endsWith(`/${localFull}`))) ||
      (localName && String(repo.name || '').toLowerCase() === localName)
    ) {
      return String(state.localRepo.repoRoot).trim();
    }
  }
  return String(findLocalCloneForRepo(repo)?.path || '').trim();
}

function getCurrentBranchForRepo(repo) {
  if (!repo) return '';
  if (state.localRepo?.isCodeup && state.localRepo.currentBranch) {
    const cleanRepoPath = stripOrgPrefix(repo.pathWithNamespace || '', state.selectedOrgId).toLowerCase();
    const localFull = String(state.localRepo.repoFullPath || '').toLowerCase();
    const localName = String(state.localRepo.repoName || '').toLowerCase();
    if (
      (localFull && cleanRepoPath && (cleanRepoPath === localFull || cleanRepoPath.endsWith(`/${localFull}`))) ||
      (localName && String(repo.name || '').toLowerCase() === localName)
    ) {
      return String(state.localRepo.currentBranch).trim();
    }
  }
  const localClone = findLocalCloneForRepo(repo);
  return String(localClone?.branch || '').trim();
}

function getDefaultBranchName(repo, branches = state.branches) {
  return (
    (branches || []).find((x) => x.defaultBranch)?.name ||
    repo?.defaultBranch ||
    'master'
  );
}

let worktreeDirtyForcePath = '';
let worktreeDirtyForceTimer = null;

function clearWorktreeDirtyForce() {
  worktreeDirtyForcePath = '';
  if (worktreeDirtyForceTimer) {
    clearTimeout(worktreeDirtyForceTimer);
    worktreeDirtyForceTimer = null;
  }
}

function getOccupyingWorktreeForBranch(branchName) {
  if (!branchName || !Array.isArray(state.branchWorktrees)) return null;
  return (
    state.branchWorktrees.find(
      (wt) => !wt.isCurrentRepoDir && wt.branch && wt.branch === branchName
    ) || null
  );
}

async function handleRemoveWorktreeClick(
  repo,
  wtPath,
  triggerBtn,
  { defaultLabel = '删除', thenCheckoutBranch = '' } = {}
) {
  const localRepoDir = getLocalRepoDirForBranch(repo);
  if (!localRepoDir || !wtPath) return;

  const useForce = worktreeDirtyForcePath === wtPath;
  clearWorktreeDirtyForce();

  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = thenCheckoutBranch
      ? useForce
        ? '强删并切换中...'
        : '释放并切换中...'
      : useForce
        ? '强删中...'
        : '删除中...';
  }
  try {
    const res = await callTool('yunxiao_app_remove_worktree', {
      repoDir: localRepoDir,
      worktreePath: wtPath,
      force: useForce || undefined,
    });
    if (Array.isArray(res.worktrees)) {
      state.branchWorktrees = res.worktrees;
    } else {
      state.branchWorktrees = state.branchWorktrees.filter((w) => w.path !== wtPath);
    }

    if (thenCheckoutBranch) {
      await callTool('yunxiao_app_checkout_branch', {
        repoDir: localRepoDir,
        branch: thenCheckoutBranch,
      });
      if (state.localRepo?.isCodeup && findRepoMatchingLocalWorkspace([repo])) {
        state.localRepo = { ...state.localRepo, currentBranch: thenCheckoutBranch };
        actions.renderHeader?.();
      }
      const localClone = findLocalCloneForRepo(repo);
      if (localClone) {
        localClone.branch = thenCheckoutBranch;
        renderRepoList();
      }
      await loadBranches(1);
    } else {
      renderBranchWorktrees();
      renderBranchList();
    }
    // Refresh local clone index in background so Repos tab stays in sync
    void scanLocalClonedRepos({ forceRefresh: true });
  } catch (err) {
    if (err?.code === 'WORKTREE_DIRTY' && !useForce) {
      worktreeDirtyForcePath = wtPath;
      renderBranchWorktrees();
      renderBranchList();
      showErrorNotice(err.message);
      worktreeDirtyForceTimer = setTimeout(() => {
        clearWorktreeDirtyForce();
        renderBranchWorktrees();
        renderBranchList();
      }, 8000);
      return;
    }
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = defaultLabel;
    }
    showErrorNotice(`${thenCheckoutBranch ? '释放并切换失败' : '删除 worktree 失败'}：${err.message}`);
  }
}

async function runBatchWorktreeCleanup(repo, { mode, paths = [], force = false, triggerBtn = null } = {}) {
  const localRepoDir = getLocalRepoDirForBranch(repo);
  if (!localRepoDir) return;
  const origText = triggerBtn?.textContent || '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = force ? '强制清理中...' : '清理中...';
  }
  try {
    const res = await callTool('yunxiao_app_batch_cleanup_worktrees', {
      repoDir: localRepoDir,
      mode,
      paths,
      force: force || undefined,
    });
    if (Array.isArray(res.worktrees)) {
      state.branchWorktrees = res.worktrees;
    }
    const existingPaths = new Set((state.branchWorktrees || []).map((w) => w.path));
    for (const p of [...state.branchWorktreeSelected]) {
      if (!existingPaths.has(p)) state.branchWorktreeSelected.delete(p);
    }
    const dirtyList = Array.isArray(res.skippedDirty) ? res.skippedDirty : [];
    state.branchWorktreeNotice = {
      message: res.message || '清理完成',
      isWarn: dirtyList.length > 0 || (res.failed || []).length > 0,
      dirtyPaths: dirtyList.map((d) => d.path).filter(Boolean),
    };
    renderBranchWorktrees();
    renderBranchList();
    void scanLocalClonedRepos({ forceRefresh: true });
  } catch (err) {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = origText;
    }
    showErrorNotice(`批量清理 worktree 失败：${err.message}`);
  }
}

export function renderBranchWorktrees() {
  const card = $('branch-worktree-card');
  const listEl = $('branch-worktree-list');
  const subEl = $('branch-worktree-sub');
  const headActions = $('branch-worktree-head-actions');
  const feedbackEl = $('branch-worktree-feedback');
  if (!card || !listEl) return;

  const repo = getRepoCatalog().find((r) => r.id === state.branchRepoId);
  const worktrees =
    state.branchWorktreesRepoId === state.branchRepoId ? state.branchWorktrees || [] : [];
  const linked = worktrees.filter((w) => !w.isMain);
  const removable = worktrees.filter((w) => !w.isMain && !w.isCurrentRepoDir);
  const prunable = removable.filter((w) => w.prunable);

  // Prune stale selections
  const removablePathSet = new Set(removable.map((w) => w.path));
  for (const p of [...state.branchWorktreeSelected]) {
    if (!removablePathSet.has(p)) state.branchWorktreeSelected.delete(p);
  }

  if (!repo || linked.length === 0) {
    card.hidden = true;
    listEl.innerHTML = '';
    if (feedbackEl) feedbackEl.hidden = true;
    return;
  }

  card.hidden = false;
  if (subEl) {
    const prunableNote = prunable.length > 0 ? ` · ${prunable.length} 个失效` : '';
    subEl.textContent = `共 ${worktrees.length} 个目录 · ${linked.length} 个附加${prunableNote}`;
  }

  if (headActions) {
    headActions.innerHTML = `
      ${
        prunable.length > 0
          ? `<button id="btn-wt-prune" class="pt-btn pt-btn-sm pt-btn-subtle" type="button" title="执行 git worktree prune 清理所有已失效目录">清理失效 (${prunable.length})</button>`
          : ''
      }
      ${
        removable.length > 0
          ? `<button id="btn-wt-clean-all" class="pt-btn pt-btn-sm pt-btn-subtle" type="button" title="一键删除所有无未提交改动的附加 worktree（自动跳过脏目录）">清理干净</button>`
          : ''
      }
      <button id="btn-toggle-worktrees" class="pt-link-btn" type="button">${state.branchWorktreesCollapsed ? '展开' : '收起'}</button>
    `;
    $('btn-wt-prune')?.addEventListener('click', (e) => {
      void runBatchWorktreeCleanup(repo, { mode: 'prunable', triggerBtn: e.currentTarget });
    });
    $('btn-wt-clean-all')?.addEventListener('click', (e) => {
      void runBatchWorktreeCleanup(repo, { mode: 'clean', triggerBtn: e.currentTarget });
    });
    $('btn-toggle-worktrees')?.addEventListener('click', () => {
      state.branchWorktreesCollapsed = !state.branchWorktreesCollapsed;
      renderBranchWorktrees();
    });
  }

  if (feedbackEl) {
    const notice = state.branchWorktreeNotice;
    if (notice) {
      feedbackEl.hidden = false;
      const dirtyCount = notice.dirtyPaths?.length || 0;
      feedbackEl.innerHTML = `
        <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          <span style="color:${notice.isWarn ? 'var(--pt-amber)' : 'var(--pt-green)'};font-weight:500;">${escapeHtml(notice.message)}</span>
        </div>
        <div class="pt-toolbar" style="gap:8px;flex:none;">
          ${
            dirtyCount > 0
              ? `<button id="btn-wt-force-dirty" class="pt-btn pt-btn-sm pt-btn-danger" type="button" title="强制删除这 ${dirtyCount} 个包含未提交改动的 worktree">强删剩余 (${dirtyCount})</button>`
              : ''
          }
          <button id="btn-wt-close-notice" class="pt-link-btn" type="button" style="color:var(--pt-muted);">关闭</button>
        </div>
      `;
      $('btn-wt-force-dirty')?.addEventListener('click', (e) => {
        void runBatchWorktreeCleanup(repo, {
          mode: 'selected',
          paths: notice.dirtyPaths,
          force: true,
          triggerBtn: e.currentTarget,
        });
      });
      $('btn-wt-close-notice')?.addEventListener('click', () => {
        state.branchWorktreeNotice = null;
        renderBranchWorktrees();
      });
    } else {
      feedbackEl.hidden = true;
    }
  }

  listEl.hidden = Boolean(state.branchWorktreesCollapsed);
  if (state.branchWorktreesCollapsed) {
    listEl.innerHTML = '';
    return;
  }

  const selectedCount = state.branchWorktreeSelected.size;
  const allRemovableSelected = removable.length > 0 && selectedCount === removable.length;
  const batchBarHtml =
    removable.length > 1
      ? `
        <div class="pt-list-row" style="padding-top:7px;padding-bottom:7px;background:color-mix(in srgb, var(--pt-sec) 35%, transparent);">
          <label class="pt-row-left" style="gap:8px;cursor:pointer;font-size:12px;color:var(--pt-fg-sec);">
            <input id="wt-select-all" type="checkbox" ${allRemovableSelected ? 'checked' : ''} style="accent-color:var(--pt-primary);cursor:pointer;" />
            <span>全选附加 (${removable.length})${selectedCount > 0 ? ` · 已选 ${selectedCount} 项` : ''}</span>
          </label>
          <div class="pt-row-actions">
            <button id="btn-wt-batch-remove" class="pt-btn pt-btn-sm ${selectedCount > 0 ? 'pt-btn-danger' : ''}" type="button" ${selectedCount === 0 ? 'disabled' : ''}>批量删除${selectedCount > 0 ? ` (${selectedCount})` : ''}</button>
          </div>
        </div>
      `
      : '';

  listEl.innerHTML =
    batchBarHtml +
    worktrees
      .map((wt, idx) => {
        const canRemove = !wt.isMain && !wt.isCurrentRepoDir;
        const checked = canRemove && state.branchWorktreeSelected.has(wt.path);
        const needForce = worktreeDirtyForcePath === wt.path;
        const rmLabel = needForce ? '强删' : '删除';
        const rmClass = needForce ? 'pt-btn pt-btn-sm pt-btn-danger' : 'pt-btn pt-btn-sm';
        const branchDisplay = wt.branch || (wt.detached ? `detached (${wt.head || 'HEAD'})` : wt.head || '(未知)');
        return `
        <div class="pt-list-row">
          <div class="pt-row-left" style="gap:8px;">
            ${
              removable.length > 1
                ? canRemove
                  ? `<input type="checkbox" data-wt-check="${idx}" ${checked ? 'checked' : ''} aria-label="选择 ${escapeHtml(wt.path)}" style="accent-color:var(--pt-primary);cursor:pointer;flex:none;" />`
                  : `<span style="width:13px;flex:none;"></span>`
                : ''
            }
            <div class="pt-row-content">
              <div class="pt-row-title">
                <code>${escapeHtml(branchDisplay)}</code>
                ${wt.isMain ? `<span class="pt-pill pt-pill-open">主目录</span>` : ''}
                ${wt.isCurrentRepoDir ? `<span class="pt-pill pt-pill-info">当前工作区</span>` : ''}
                ${wt.prunable ? `<span class="pt-pill pt-pill-warn">目录已失效</span>` : ''}
                ${wt.locked ? `<span class="pt-pill pt-pill-warn">已锁定</span>` : ''}
              </div>
              <div class="pt-row-sub">
                <span style="font-family:var(--mono);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:420px;" title="${escapeHtml(wt.path)}">${escapeHtml(wt.path)}</span>
              </div>
            </div>
          </div>
          <div class="pt-row-actions">
            ${!wt.prunable ? `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-wt-open="${idx}" title="打开目录：${escapeHtml(wt.path)}">打开</button>` : ''}
            ${
              canRemove
                ? `<button class="${rmClass}" type="button" data-wt-remove="${idx}" title="删除该 worktree 并释放其分支占用">${rmLabel}</button>`
                : ''
            }
          </div>
        </div>
      `;
      })
      .join('');

  $('wt-select-all')?.addEventListener('change', (e) => {
    if (e.currentTarget.checked) {
      for (const w of removable) state.branchWorktreeSelected.add(w.path);
    } else {
      state.branchWorktreeSelected.clear();
    }
    renderBranchWorktrees();
  });

  $('btn-wt-batch-remove')?.addEventListener('click', (e) => {
    const paths = [...state.branchWorktreeSelected];
    if (paths.length === 0) return;
    void runBatchWorktreeCleanup(repo, { mode: 'selected', paths, triggerBtn: e.currentTarget });
  });

  listEl.querySelectorAll('[data-wt-check]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const wt = worktrees[Number(cb.dataset.wtCheck)];
      if (!wt?.path) return;
      if (cb.checked) state.branchWorktreeSelected.add(wt.path);
      else state.branchWorktreeSelected.delete(wt.path);
      renderBranchWorktrees();
    });
  });

  listEl.querySelectorAll('[data-wt-open]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wt = worktrees[Number(btn.dataset.wtOpen)];
      if (!wt?.path) return;
      try {
        await callTool('yunxiao_app_open_local_dir', { dirPath: wt.path });
      } catch (err) {
        showErrorNotice(err.message);
      }
    });
  });

  listEl.querySelectorAll('[data-wt-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wt = worktrees[Number(btn.dataset.wtRemove)];
      if (wt?.path) void handleRemoveWorktreeClick(repo, wt.path, btn, { defaultLabel: '删除' });
    });
  });
}

export async function loadBranchWorktrees(repo) {
  const reqRepoId = repo?.id || '';
  const localRepoDir = getLocalRepoDirForBranch(repo);
  if (!reqRepoId || !localRepoDir) {
    state.branchWorktrees = [];
    state.branchWorktreesRepoId = reqRepoId;
    renderBranchWorktrees();
    return;
  }
  try {
    const res = await callTool('yunxiao_app_list_worktrees', { repoDir: localRepoDir });
    if (state.branchRepoId !== reqRepoId) return;
    state.branchWorktrees = res.worktrees || [];
    state.branchWorktreesRepoId = reqRepoId;
  } catch {
    if (state.branchRepoId !== reqRepoId) return;
    state.branchWorktrees = [];
    state.branchWorktreesRepoId = reqRepoId;
  }
  renderBranchWorktrees();
  if (!state.loading.branches && state.branches.length > 0) {
    renderBranchList();
  }
}

export function renderBranchList() {
  const container = $('branch-list');
  const subEl = $('branch-card-sub');
  const branchTotal = state.branchPagination?.total ?? state.branches.length;
  if (subEl) {
    if (!state.branchRepoId || state.loading.branches) {
      subEl.textContent = '按最近更新排序 · 可一键发起 MR';
    } else if (state.branchPagination?.totalPages > 1) {
      subEl.textContent = `共 ${branchTotal} 个分支 · 按最近更新排序 · 第 ${state.branchPagination.page} / ${state.branchPagination.totalPages} 页`;
    } else {
      subEl.textContent = `共 ${branchTotal} 个分支 · 按最近更新排序`;
    }
  }

  if (!state.config?.configured || !state.selectedOrgId) {
    renderNotConfiguredEmpty(container);
    renderPaginationBar('branch-pagination', null, () => {});
    return;
  }
  if (!state.branchRepoId) {
    container.innerHTML = `<div class="pt-empty-state"><strong>请选择代码仓库</strong><div class="pt-muted">从上方下拉框选择一个仓库查看分支。</div></div>`;
    renderPaginationBar('branch-pagination', null, () => {});
    return;
  }
  if (state.loading.branches) {
    container.innerHTML = skeletonHtml(4);
    renderPaginationBar('branch-pagination', state.branchPagination, (p) => loadBranches(p), true);
    return;
  }
  if (state.branches.length === 0) {
    container.innerHTML = `<div class="pt-empty-state"><strong>暂无匹配分支</strong></div>`;
    renderPaginationBar('branch-pagination', state.branchPagination, (p) => loadBranches(p), false);
    return;
  }

  const repo = getRepoCatalog().find((r) => r.id === state.branchRepoId);
  const currentBranch = getCurrentBranchForRepo(repo);
  const localRepoDir = getLocalRepoDirForBranch(repo);
  const defaultBranchName = getDefaultBranchName(repo, state.branches);
  renderBranchWorktrees();

  container.innerHTML = state.branches
    .map((b, idx) => {
      const isCurrent = Boolean(b._isCurrent || (currentBranch && b.name === currentBranch));
      const isDefault = Boolean(b.defaultBranch || b.name === defaultBranchName);
      const occupiedWt = !isCurrent ? getOccupyingWorktreeForBranch(b.name) : null;
      const canRemoveOccupied = Boolean(occupiedWt && !occupiedWt.isMain && !occupiedWt.isCurrentRepoDir);
      const needForceOccupied = Boolean(occupiedWt && worktreeDirtyForcePath === occupiedWt.path);
      const rmOccupiedLabel = needForceOccupied ? '强删并切换' : '释放并切换';
      const rmOccupiedClass = needForceOccupied ? 'pt-btn pt-btn-sm pt-btn-danger' : 'pt-btn pt-btn-sm pt-btn-subtle';
      const canCheckout = !isCurrent && Boolean(localRepoDir) && !occupiedWt;
      const canPush = isCurrent && !isDefault;
      const canCreateMr = !isDefault && !b._localOnly;
      const showDisabledCreateMr = !isDefault && Boolean(b._localOnly);
      const subParts = b._localOnly
        ? [`<span>当前本地工作区分支，尚未推送到远端</span>`]
        : [
            b.commitId ? `<span>${escapeHtml(b.commitId)}</span>` : '',
            b.commitTitle
              ? `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px;" title="${escapeHtml(b.commitTitle)}">${escapeHtml(b.commitTitle)}</span>`
              : '',
            b.authorName ? `<span>· ${escapeHtml(b.authorName)}</span>` : '',
            b.committedDate ? `<span>· 更新于 ${escapeHtml(formatRelativeTime(b.committedDate))}</span>` : '',
          ].filter(Boolean);
      return `
      <div class="pt-list-row">
        <div class="pt-row-left">
          <div class="pt-row-content">
            <div class="pt-row-title">
              <code>${escapeHtml(b.name)}</code>
              ${isCurrent ? `<span class="pt-pill pt-pill-info">当前分支</span>` : ''}
              ${b._localOnly ? `<span class="pt-pill pt-pill-warn">仅本地</span>` : ''}
              ${isDefault ? `<span class="pt-pill pt-pill-open">默认</span>` : ''}
              ${b.protected ? `<span class="pt-pill pt-pill-warn">保护</span>` : ''}
              ${occupiedWt ? `<span class="pt-pill pt-pill-warn" title="已被 worktree 占用：${escapeHtml(occupiedWt.path)}">Worktree 占用</span>` : ''}
            </div>
            <div class="pt-row-sub">
              ${subParts.join('')}
            </div>
          </div>
        </div>
        <div class="pt-row-actions">
          ${
            canRemoveOccupied
              ? `<button class="${rmOccupiedClass}" type="button" data-branch-rm-wt="${idx}" title="删除占用此分支的 worktree（${escapeHtml(occupiedWt.path)}）后即可切换">${rmOccupiedLabel}</button>`
              : ''
          }
          ${
            canCheckout
              ? `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-branch-checkout="${idx}" title="在本地目录切换到此分支：${escapeHtml(localRepoDir)}">切换</button>`
              : ''
          }
          ${
            canPush
              ? `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-branch-push="${idx}" title="推送当前本地分支到 origin">推送</button>`
              : ''
          }
          ${
            canCreateMr
              ? `<button class="pt-btn pt-btn-sm" type="button" data-branch-mr="${idx}">创建 MR</button>`
              : showDisabledCreateMr
                ? `<button class="pt-btn pt-btn-sm" type="button" disabled title="请先点击「推送」将分支推到远端后再创建 MR">创建 MR</button>`
                : ''
          }
        </div>
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-branch-rm-wt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const branch = state.branches[Number(btn.dataset.branchRmWt)];
      const occupiedWt = getOccupyingWorktreeForBranch(branch?.name);
      if (occupiedWt?.path) {
        void handleRemoveWorktreeClick(repo, occupiedWt.path, btn, {
          defaultLabel: '释放并切换',
          thenCheckoutBranch: branch.name,
        });
      }
    });
  });

  container.querySelectorAll('[data-branch-checkout]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const branch = state.branches[Number(btn.dataset.branchCheckout)];
      if (!branch?.name || !localRepoDir) return;
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '切换中...';
      try {
        await callTool('yunxiao_app_checkout_branch', { repoDir: localRepoDir, branch: branch.name });
        // Update active workspace banner & local clone index immediately
        if (state.localRepo?.isCodeup && findRepoMatchingLocalWorkspace([repo])) {
          state.localRepo = { ...state.localRepo, currentBranch: branch.name };
          actions.renderHeader?.();
        }
        const localClone = findLocalCloneForRepo(repo);
        if (localClone) {
          localClone.branch = branch.name;
          renderRepoList();
        }
        await loadBranches(1);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = origText;
        showErrorNotice(`切换分支失败：${err.message}`);
      }
    });
  });

  container.querySelectorAll('[data-branch-mr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const branch = state.branches[Number(btn.dataset.branchMr)];
      actions.openCreateMrModal({
        repoId: state.branchRepoId,
        sourceBranch: branch.name,
        targetBranch: defaultBranchName,
      });
    });
  });

  container.querySelectorAll('[data-branch-push]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const branch = state.branches[Number(btn.dataset.branchPush)];
      const repoDir = getLocalRepoDirForBranch(repo);
      if (!branch?.name) return;
      if (!repoDir) {
        showErrorNotice('未找到该仓库的本地目录，请在终端执行 git push。');
        return;
      }
      const origText = btn.textContent;
      btn.disabled = true;
      btn.textContent = '推送中...';
      try {
        await callTool('yunxiao_app_push_branch', { repoDir, branch: branch.name });
        btn.disabled = false;
        btn.textContent = origText;
        flashButtonLabel(btn, '已推送 ✓', 1800);
        await loadBranches(1);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = origText;
        showErrorNotice(`推送分支失败：${err.message}`);
      }
    });
  });

  renderPaginationBar('branch-pagination', state.branchPagination, (p) => loadBranches(p), false);
}

export function syncRepoDropdowns() {
  const mrFilter = $('mr-repo-filter');
  const branchSelect = $('branch-repo-select');
  const newMrRepo = $('new-mr-repo');

  const options = getRepoCatalog()
    .map((r) => {
      const cleanPath = stripOrgPrefix(r.pathWithNamespace || r.name, state.selectedOrgId);
      return `<option value="${escapeHtml(r.id)}">${escapeHtml(cleanPath)}</option>`;
    })
    .join('');

  mrFilter.innerHTML = `<option value="">全部仓库</option>${options}`;
  mrFilter.value = state.mrRepoFilter;
  refreshPtSelect(mrFilter);

  branchSelect.innerHTML = `<option value="">选择代码仓库...</option>${options}`;
  if (state.branchRepoId) branchSelect.value = state.branchRepoId;
  refreshPtSelect(branchSelect);

  newMrRepo.innerHTML = options || `<option value="">暂无仓库</option>`;
  refreshPtSelect(newMrRepo);
}

export function findRepoMatchingLocalWorkspace(repos = getRepoCatalog()) {
  if (!state.localRepo?.isCodeup) return null;
  const localFull = String(state.localRepo.repoFullPath || '').toLowerCase();
  const localName = String(state.localRepo.repoName || '').toLowerCase();
  return (
    (repos || []).find((r) => {
      const cleanPath = stripOrgPrefix(r.pathWithNamespace || '', state.selectedOrgId).toLowerCase();
      if (localFull && cleanPath && (cleanPath === localFull || cleanPath.endsWith(`/${localFull}`))) {
        return true;
      }
      return Boolean(localName && String(r.name || '').toLowerCase() === localName);
    }) || null
  );
}

export function syncBranchRepoToWorkspace({ force = false, reloadIfActive = false } = {}) {
  const matched = findRepoMatchingLocalWorkspace(getRepoCatalog());
  if (!matched) return false;
  if (!force && state.branchRepoId && state.branchRepoManuallySelected) {
    return false;
  }
  const changed = String(state.branchRepoId) !== String(matched.id);
  state.branchRepoId = matched.id;
  const selectEl = $('branch-repo-select');
  if (selectEl) {
    selectEl.value = matched.id;
    refreshPtSelect(selectEl);
  }
  if (changed) {
    state.branches = [];
    state.branchPagination = null;
  }
  if (reloadIfActive && state.activeTab === 'branches') {
    void loadBranches(1);
  }
  return true;
}

function matchLocalRepoDefaultBranchSelect(repos) {
  if (!state.localRepo?.isCodeup) return;
  if (state.branchRepoId && state.branchRepoManuallySelected) return;
  const matched = findRepoMatchingLocalWorkspace(repos);
  if (matched) {
    state.branchRepoId = matched.id;
    $('branch-repo-select').value = matched.id;
    refreshPtSelect($('branch-repo-select'));
  }
}

export async function loadAllRepositoriesForDropdowns() {
  if (!state.selectedOrgId) return;
  state.loading.repos = true;
  renderRepoList();
  try {
    const res = await callTool('yunxiao_app_list_repositories', {
      orgId: state.selectedOrgId,
      page: 1,
      perPage: 100,
    });
    const list = res.repositories || [];
    const total = res.pagination?.total ?? list.length;
    state.allRepositories = list;
    state.allRepoTotal = total;
    if (!state.repoSearch && state.repoPage === 1) {
      state.repositories = list.slice(0, state.repoPerPage);
      state.repoPagination = {
        page: 1,
        perPage: state.repoPerPage,
        total,
        totalPages: Math.max(1, Math.ceil(total / state.repoPerPage)),
        hasPrev: false,
        hasNext: total > state.repoPerPage,
      };
    }
    syncRepoDropdowns();
    matchLocalRepoDefaultBranchSelect(list);
    void scanLocalClonedRepos();
    if (state.changeRequests.length > 0) {
      actions.renderMrList();
    }
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.repos = false;
    renderRepoList();
  }
}

export async function loadRepositories(page = 1) {
  if (!state.selectedOrgId) return;
  const targetPage = Math.max(1, Number(page) || 1);
  state.repoPage = targetPage;
  state.loading.repos = true;
  renderRepoList();
  try {
    const res = await callTool('yunxiao_app_list_repositories', {
      orgId: state.selectedOrgId,
      search: state.repoSearch || undefined,
      page: targetPage,
      perPage: state.repoPerPage,
    });
    state.repositories = res.repositories || [];
    state.repoPagination = res.pagination || null;
    if (!state.repoSearch && res.pagination?.total != null) {
      state.allRepoTotal = res.pagination.total;
    }
    if (state.allRepositories.length === 0 && !state.repoSearch) {
      syncRepoDropdowns();
      matchLocalRepoDefaultBranchSelect(state.repositories);
    }
    if (state.changeRequests.length > 0) {
      actions.renderMrList();
    }
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.repos = false;
    renderRepoList();
  }
}

export async function ensureMyRelatedReposLoaded() {
  if (!state.selectedOrgId || !state.user?.id) return;
  if (state.myRelatedLoadedOrgId === state.selectedOrgId) return;
  try {
    const [authoredRes, reviewRes] = await Promise.all([
      callTool('yunxiao_app_list_change_requests', {
        orgId: state.selectedOrgId,
        authorIds: state.user.id,
        state: '',
        perPage: 50,
      }).catch(() => ({ changeRequests: [] })),
      callTool('yunxiao_app_list_change_requests', {
        orgId: state.selectedOrgId,
        reviewerIds: state.user.id,
        state: '',
        perPage: 50,
      }).catch(() => ({ changeRequests: [] })),
    ]);
    const ids = new Set();
    for (const mr of [...(authoredRes.changeRequests || []), ...(reviewRes.changeRequests || [])]) {
      if (mr.projectId) ids.add(String(mr.projectId));
    }
    state.myRelatedRepoIds = ids;
    state.myRelatedLoadedOrgId = state.selectedOrgId;
  } catch {
    // Non-fatal fallback: creatorId / starred still work
  }
}

export async function loadBranches(page = 1) {
  if (!state.selectedOrgId || !state.branchRepoId) return;
  const reqOrgId = state.selectedOrgId;
  const reqRepoId = state.branchRepoId;
  const targetPage = Math.max(1, Number(page) || 1);
  state.branchPage = targetPage;
  state.loading.branches = true;
  renderBranchList();
  try {
    const [, res] = await Promise.all([
      state.localReposLoadedOrgId !== reqOrgId ? scanLocalClonedRepos() : Promise.resolve(),
      callTool('yunxiao_app_list_branches', {
        orgId: reqOrgId,
        repositoryId: reqRepoId,
        search: state.branchSearch || undefined,
        page: targetPage,
        perPage: state.branchPerPage,
      }),
    ]);
    if (state.selectedOrgId !== reqOrgId || state.branchRepoId !== reqRepoId) return;

    // Sort by latest commit date descending as client-side guarantee
    const list = [...(res.branches || [])].sort((a, b) => {
      const ta = Date.parse(a.committedDate || '') || 0;
      const tb = Date.parse(b.committedDate || '') || 0;
      return tb - ta;
    });

    // Pin current local branch to the very top on page 1
    const repo = getRepoCatalog().find((r) => r.id === reqRepoId);
    void loadBranchWorktrees(repo);
    const currentBranch = getCurrentBranchForRepo(repo);
    const q = state.branchSearch.trim().toLowerCase();
    const shouldPinCurrent =
      targetPage === 1 &&
      Boolean(currentBranch) &&
      (!q || currentBranch.toLowerCase().includes(q));

    if (shouldPinCurrent) {
      const existingIdx = list.findIndex((b) => b.name === currentBranch);
      if (existingIdx >= 0) {
        const [cur] = list.splice(existingIdx, 1);
        list.unshift({ ...cur, _isCurrent: true });
      } else {
        // Not on page 1: try exact remote lookup, else pin as local-only branch
        let pinned = null;
        try {
          const exactRes = await callTool('yunxiao_app_list_branches', {
            orgId: reqOrgId,
            repositoryId: reqRepoId,
            search: currentBranch,
            page: 1,
            perPage: 5,
          });
          const match = (exactRes.branches || []).find((b) => b.name === currentBranch);
          if (match) pinned = { ...match, _isCurrent: true };
        } catch {
          // Fallback to local-only row below
        }
        if (state.selectedOrgId !== reqOrgId || state.branchRepoId !== reqRepoId) return;
        list.unshift(
          pinned || {
            name: currentBranch,
            protected: false,
            defaultBranch: false,
            commitId: '',
            commitTitle: '',
            committedDate: '',
            authorName: '',
            _isCurrent: true,
            _localOnly: true,
          }
        );
      }
    }

    state.branches = list;
    state.branchPagination = res.pagination || null;
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.branches = false;
    renderBranchList();
  }
}
