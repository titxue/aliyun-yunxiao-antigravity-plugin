/**
 * Codeup Repositories & Branches views and shared repository dropdown catalog.
 */

import { $, actions, getRepoCatalog, state, stripOrgPrefix } from '../core/state.js';
import { callTool, openExternal } from '../core/bridge.js';
import { escapeHtml, flashButtonLabel, formatRelativeTime, showErrorNotice, skeletonHtml } from '../core/utils.js';
import { refreshPtSelect } from '../components/select.js';
import { renderNotConfiguredEmpty, renderPaginationBar } from '../components/pagination.js';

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

function getVisibleRepositoriesPage() {
  if (state.repoScopeFilter !== 'mine') {
    return {
      items: state.repositories,
      pagination: state.repoPagination,
      total: state.repoPagination?.total ?? state.repositories.length,
    };
  }
  const allMine = getMineRepositoriesAll();
  const perPage = state.repoPerPage;
  const totalPages = Math.max(1, Math.ceil(allMine.length / perPage));
  const page = Math.min(Math.max(1, state.repoPage), totalPages);
  const start = (page - 1) * perPage;
  return {
    items: allMine.slice(start, start + perPage),
    pagination: {
      page,
      perPage,
      total: allMine.length,
      totalPages,
      hasPrev: page > 1,
      hasNext: page < totalPages,
    },
    total: allMine.length,
  };
}

export function syncCloneControlsFromConfig() {
  const cfg = state.config || {};
  const dirInput = $('repo-clone-dir');
  if (dirInput) {
    dirInput.value = cfg.cloneDir || cfg.defaultCloneDir || '';
    if (cfg.defaultCloneDir) {
      dirInput.placeholder = `默认：${cfg.defaultCloneDir}`;
    }
  }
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
  const targetDir = $('repo-clone-dir')?.value.trim() || state.config?.cloneDir || '';
  const activeProtoBtn = document.querySelector('[data-clone-proto][aria-pressed="true"]');
  const protocol = activeProtoBtn?.dataset.cloneProto || state.config?.cloneProtocol || 'ssh';
  const origText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '拉取中...';
  try {
    const res = await callTool('yunxiao_app_clone_repository', {
      repoName: repo.name || stripOrgPrefix(repo.pathWithNamespace, state.selectedOrgId).split('/').pop(),
      sshUrl: repo.sshUrl || '',
      httpUrl: repo.httpUrl || '',
      webUrl: repo.webUrl || '',
      targetDir: targetDir || undefined,
      protocol,
    });
    const shortLabel = res.action === 'cloned' ? '已克隆 ✓' : res.action === 'pulled' ? '已更新 ✓' : '已同步 ✓';
    btn.textContent = origText;
    btn.disabled = false;
    flashButtonLabel(btn, shortLabel, 2200);
    showCloneStatusBar({
      message: res.message || shortLabel,
      repoDir: res.repoDir || '',
      isWarn: res.action === 'fetched_dirty' || res.action === 'fetched_diverged',
    });
  } catch (err) {
    btn.textContent = origText;
    btn.disabled = false;
    showErrorNotice(`拉取 ${repo.name} 失败：${err.message}`);
  }
}

export function renderRepoList() {
  const container = $('repo-list');
  const { items: visibleRepos, pagination: activePagination, total: activeTotal } = getVisibleRepositoriesPage();
  const catalogTotal = state.allRepoTotal || state.repoPagination?.total || getRepoCatalog().length;
  $('tab-repo-count').textContent = String(catalogTotal);
  $('repo-card-heading').textContent = state.repoScopeFilter === 'mine' ? '与我相关的代码仓库' : '代码仓库';
  if (state.repoScopeFilter === 'mine') {
    $('repo-card-sub').textContent =
      activePagination?.totalPages > 1
        ? `匹配 ${activeTotal} / ${catalogTotal} 个 · 第 ${activePagination.page} / ${activePagination.totalPages} 页`
        : `匹配 ${activeTotal} / ${catalogTotal} 个`;
  } else {
    $('repo-card-sub').textContent =
      activePagination?.totalPages > 1
        ? `共 ${activeTotal} 个仓库 · 第 ${activePagination.page} / ${activePagination.totalPages} 页`
        : `共 ${activeTotal} 个仓库`;
  }
  actions.updateMetrics();

  const onRepoPageChange = (targetPage) => {
    if (state.repoScopeFilter === 'mine') {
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
    container.innerHTML = `
      <div class="pt-empty-state">
        <strong>${state.repoScopeFilter === 'mine' ? '暂无与本人相关的仓库' : '未找到代码仓库'}</strong>
        <div class="pt-muted">${state.repoScopeFilter === 'mine' ? '可切换回「全部」或通过搜索框定位仓库。' : '尝试调整搜索关键词或切换组织。'}</div>
      </div>
    `;
    renderPaginationBar('repo-pagination', activePagination, onRepoPageChange, false);
    return;
  }

  container.innerHTML = visibleRepos
    .map((repo, idx) => {
      const cleanPath = stripOrgPrefix(repo.pathWithNamespace || repo.name, state.selectedOrgId);
      return `
      <div class="pt-list-row">
        <div class="pt-row-left">
          <div class="pt-row-content">
            <div class="pt-row-title" title="${escapeHtml(cleanPath)}">${escapeHtml(cleanPath)}</div>
            <div class="pt-row-sub">
              <span class="pt-chip-tag">${escapeHtml(repo.defaultBranch)}</span>
              ${repo.updatedAt ? `<span>更新于 ${escapeHtml(formatRelativeTime(repo.updatedAt))}</span>` : ''}
              ${repo.archived ? `<span class="pt-pill pt-pill-warn">已归档</span>` : ''}
            </div>
          </div>
        </div>
        <div class="pt-row-actions">
          <button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-repo-clone="${idx}" title="克隆到目标目录（已存在则自动拉取更新）">拉取</button>
          <button class="pt-btn pt-btn-sm" type="button" data-repo-mrs="${idx}">MR</button>
          <button class="pt-btn pt-btn-sm" type="button" data-repo-branches="${idx}">分支</button>
          ${repo.webUrl ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-repo-open="${idx}" title="在 Codeup 打开">↗</button>` : ''}
        </div>
      </div>
    `;
    })
    .join('');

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

export function renderBranchList() {
  const container = $('branch-list');
  const subEl = $('branch-card-sub');
  const branchTotal = state.branchPagination?.total ?? state.branches.length;
  if (subEl) {
    if (!state.branchRepoId || state.loading.branches) {
      subEl.textContent = '可一键发起 MR';
    } else if (state.branchPagination?.totalPages > 1) {
      subEl.textContent = `共 ${branchTotal} 个分支 · 第 ${state.branchPagination.page} / ${state.branchPagination.totalPages} 页`;
    } else {
      subEl.textContent = `共 ${branchTotal} 个分支 · 可一键发起 MR`;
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
  container.innerHTML = state.branches
    .map(
      (b, idx) => `
      <div class="pt-list-row">
        <div class="pt-row-left">
          <div class="pt-row-content">
            <div class="pt-row-title">
              <code>${escapeHtml(b.name)}</code>
              ${b.defaultBranch || b.name === repo?.defaultBranch ? `<span class="pt-pill pt-pill-open">默认</span>` : ''}
              ${b.protected ? `<span class="pt-pill pt-pill-warn">保护</span>` : ''}
            </div>
            <div class="pt-row-sub">
              ${b.commitId ? `<span>${escapeHtml(b.commitId)}</span>` : ''}
              ${b.commitTitle ? `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:200px;">${escapeHtml(b.commitTitle)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="pt-row-actions">
          ${
            b.name !== repo?.defaultBranch
              ? `<button class="pt-btn pt-btn-sm" type="button" data-branch-mr="${idx}">创建 MR</button>`
              : ''
          }
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-branch-mr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const branch = state.branches[Number(btn.dataset.branchMr)];
      actions.openCreateMrModal({
        repoId: state.branchRepoId,
        sourceBranch: branch.name,
        targetBranch: repo?.defaultBranch || 'master',
      });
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

function matchLocalRepoDefaultBranchSelect(repos) {
  if (!state.localRepo?.isCodeup || state.branchRepoId) return;
  const matched = (repos || []).find(
    (r) =>
      r.pathWithNamespace?.endsWith(state.localRepo.repoFullPath) ||
      r.name === state.localRepo.repoName
  );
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
  const targetPage = Math.max(1, Number(page) || 1);
  state.branchPage = targetPage;
  state.loading.branches = true;
  renderBranchList();
  try {
    const res = await callTool('yunxiao_app_list_branches', {
      orgId: state.selectedOrgId,
      repositoryId: state.branchRepoId,
      search: state.branchSearch || undefined,
      page: targetPage,
      perPage: state.branchPerPage,
    });
    state.branches = res.branches || [];
    state.branchPagination = res.pagination || null;
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.branches = false;
    renderBranchList();
  }
}
