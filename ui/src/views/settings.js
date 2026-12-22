/**
 * Top header, tab router, token/connection settings form, and bootstrap hydration.
 */

import { $, actions, getRepoCatalog, isDailyEnabled, state } from '../core/state.js';
import { callTool, openExternal } from '../core/bridge.js';
import { escapeHtml, flashButtonLabel } from '../core/utils.js';
import { refreshPtSelect } from '../components/select.js';

export function renderHeader() {
  const statusPill = $('status-pill');
  const userBadge = $('user-badge');
  const orgBar = $('org-bar');
  const orgSelect = $('org-select');
  const authDot = $('tab-auth-dot');

  const configured = Boolean(state.config?.configured);
  const connected = configured && Boolean(state.user);

  if (connected) {
    statusPill.dataset.state = 'online';
    userBadge.textContent = state.user.name || state.user.username || '已连接';
    authDot.hidden = true;
  } else if (configured) {
    statusPill.dataset.state = 'error';
    userBadge.textContent = '令牌异常';
    authDot.hidden = false;
  } else {
    statusPill.dataset.state = 'warn';
    userBadge.textContent = '未配置';
    authDot.hidden = false;
  }

  if (state.organizations.length > 0) {
    orgSelect.innerHTML = state.organizations
      .map(
        (org) =>
          `<option value="${escapeHtml(org.id)}" ${org.id === state.selectedOrgId ? 'selected' : ''}>${escapeHtml(org.name)}</option>`
      )
      .join('');
    refreshPtSelect(orgSelect);
    orgBar.hidden = false;
  } else {
    orgBar.hidden = true;
  }

  const banner = $('local-repo-banner');
  if (state.localRepo?.isCodeup) {
    const r = state.localRepo;
    const branchSvg = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="6" r="1.5"/><path d="M4.5 5v6M11.5 7.5c0 2.1-1.6 3.2-7 3.2"/></svg>`;
    const extLinkSvg = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7 9"/><path d="M12.5 9.2v3.3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3.3"/></svg>`;
    banner.className = 'pt-context-chip-bar is-workspace';
    banner.innerHTML = `
      <div class="pt-ws-left">
        <span class="pt-ws-icon" title="当前工作区仓库" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h3l1.25 1.5h4.75a1.25 1.25 0 0 1 1.25 1.25v6A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"/>
          </svg>
        </span>
        <span class="pt-ws-repo" title="${escapeHtml(r.repoFullPath || r.repoName)}">${escapeHtml(r.repoName || r.repoFullPath)}</span>
        ${
          r.currentBranch
            ? `<button class="pt-ws-branch" type="button" id="btn-ws-branch-chip" title="当前分支：${escapeHtml(r.currentBranch)}（点击查看分支列表）">
                ${branchSvg}
                <span class="pt-ws-branch-text">${escapeHtml(r.currentBranch)}</span>
              </button>`
            : ''
        }
      </div>
      <div class="pt-ws-actions">
        <button class="pt-ws-action-btn" type="button" id="btn-ws-jump-branches" title="切换到当前工作区仓库的分支列表">分支</button>
        ${r.webUrl ? `<button class="pt-ws-icon-btn" type="button" id="btn-open-local-repo" title="在 Codeup 打开仓库" aria-label="在 Codeup 打开仓库">${extLinkSvg}</button>` : ''}
      </div>
    `;
    banner.hidden = false;
    const jumpToWorkspaceBranches = async () => {
      state.branchRepoManuallySelected = false;
      if (state.branchSearch) {
        state.branchSearch = '';
        const searchInput = $('branch-search');
        if (searchInput) searchInput.value = '';
      }
      setActiveTab('branches', { skipLoad: true });
      if (getRepoCatalog().length === 0) {
        await actions.loadAllRepositoriesForDropdowns();
      }
      const synced = actions.syncBranchRepoToWorkspace?.({ force: true, reloadIfActive: true });
      if (!synced) {
        const catalog = getRepoCatalog();
        if (!state.branchRepoId && catalog[0]) {
          state.branchRepoId = catalog[0].id;
          $('branch-repo-select').value = state.branchRepoId;
          refreshPtSelect($('branch-repo-select'));
        }
        if (state.branchRepoId) void actions.loadBranches(1);
      }
    };
    $('btn-ws-jump-branches')?.addEventListener('click', () => void jumpToWorkspaceBranches());
    $('btn-ws-branch-chip')?.addEventListener('click', () => void jumpToWorkspaceBranches());
    $('btn-open-local-repo')?.addEventListener('click', () => openExternal(r.webUrl));
  } else {
    banner.hidden = true;
  }
}

export function syncDailyFeatureVisibility() {
  const enabled = isDailyEnabled();
  const tabBtn = $('tab-btn-daily');
  if (tabBtn) tabBtn.hidden = !enabled;
  if (!enabled && state.activeTab === 'daily') {
    setActiveTab('pull-requests');
  }
}

export function setActiveTab(tabName, { skipLoad = false } = {}) {
  if (tabName === 'daily' && !isDailyEnabled()) {
    tabName = 'pull-requests';
  }
  state.activeTab = tabName;
  if (tabName !== 'pull-requests') {
    actions.closeMrDetail();
  }
  if (tabName !== 'workitems') {
    actions.closeWiDetail();
  }
  document.querySelectorAll('.pt-tab[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });
  for (const id of ['pull-requests', 'workitems', 'daily', 'repositories', 'branches', 'settings']) {
    $(`view-${id}`).hidden = id !== tabName;
  }
  if (tabName === 'settings') {
    populateSettingsForm();
  }
  if (skipLoad) return;
  if (tabName === 'pull-requests' && state.selectedOrgId && state.changeRequests.length === 0) {
    actions.loadChangeRequests();
  } else if (tabName === 'workitems' && state.selectedOrgId) {
    if (state.projects.length === 0) {
      actions.renderWorkitemList();
      actions.loadProjects().then(() => {
        if (state.wiProjectId && state.workitems.length === 0) actions.loadWorkitems(1);
      });
    } else if (state.workitems.length === 0 && state.wiProjectId) {
      actions.loadWorkitems(1);
    } else {
      actions.renderWorkitemList();
    }
  } else if (tabName === 'daily' && state.selectedOrgId) {
    actions.hydrateDailyFromSwrCache?.();
    if (state.projects.length === 0) {
      if (state.dailyTasks.length === 0) state.loading.daily = true;
      actions.renderDailyView();
      actions.loadProjects().then(() => {
        if (state.dailyProjectId) {
          void actions.loadDailyTasks();
        } else {
          state.loading.daily = false;
          actions.renderDailyView();
        }
      });
    } else if (state.dailyTasks.length === 0 && state.dailyProjectId) {
      void actions.loadDailyTasks();
    } else {
      actions.renderDailyView();
      if (state.dailyProjectId) void actions.loadDailyTasks();
    }
  } else if (tabName === 'repositories' && state.selectedOrgId && state.repositories.length === 0) {
    actions.loadRepositories(1);
  } else if (tabName === 'branches' && state.selectedOrgId) {
    const catalog = getRepoCatalog();
    const pickDefaultRepo = (list) => actions.findRepoMatchingLocalWorkspace?.(list) || list[0] || null;
    if (catalog.length === 0) {
      actions.loadAllRepositoriesForDropdowns().then(() => {
        const loaded = getRepoCatalog();
        const picked = pickDefaultRepo(loaded);
        if (!state.branchRepoId && picked) {
          state.branchRepoId = picked.id;
          $('branch-repo-select').value = state.branchRepoId;
          refreshPtSelect($('branch-repo-select'));
        }
        if (state.branchRepoId && state.branches.length === 0) actions.loadBranches(1);
      });
    } else {
      const workspaceRepo = actions.findRepoMatchingLocalWorkspace?.(catalog);
      if (workspaceRepo && !state.branchRepoManuallySelected && String(state.branchRepoId) !== String(workspaceRepo.id)) {
        state.branchRepoId = workspaceRepo.id;
        state.branches = [];
        state.branchPagination = null;
        $('branch-repo-select').value = state.branchRepoId;
        refreshPtSelect($('branch-repo-select'));
      } else if (!state.branchRepoId) {
        const picked = pickDefaultRepo(catalog);
        if (picked) {
          state.branchRepoId = picked.id;
          $('branch-repo-select').value = state.branchRepoId;
          refreshPtSelect($('branch-repo-select'));
        }
      }
      if (state.branchRepoId && state.branches.length === 0) {
        actions.loadBranches(1);
      } else {
        actions.renderBranchList();
      }
    }
  }
}

export function populateSettingsForm() {
  const cfg = state.config || {};
  $('cfg-token').value = '';
  $('cfg-token').placeholder = cfg.configured
    ? `已配置（${cfg.tokenMasked}），留空保留当前令牌`
    : '粘贴 pt- 开头的云效个人访问令牌...';
  const userSummary = state.user
    ? `已连接 ${state.user.name || state.user.username}（${state.organizations.length} 个组织） · `
    : '';
  $('cfg-token-hint').textContent = cfg.configured
    ? `${userSummary}已保存至 ${cfg.envFilePath}（${cfg.tokenMasked}）`
    : `保存位置：${cfg.envFilePath || '~/.yunxiao-plugin.env'}`;
  $('cfg-api-base').value = cfg.apiBase || 'https://openapi-rdc.aliyuncs.com';
  $('cfg-org-id').value = cfg.defaultOrgId || '';
  $('cfg-hosts').value = cfg.codeupHosts || '';
  $('btn-clear-token').hidden = !cfg.configured;

  const activeSet = new Set(
    String(cfg.toolsets || 'code-management,organization-management')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const allEnabled = activeSet.has('all');
  document.querySelectorAll('input[name="toolset"]').forEach((box) => {
    box.checked = allEnabled || activeSet.has(box.value);
  });
  const dailyToggle = $('cfg-enable-daily');
  if (dailyToggle) {
    dailyToggle.checked = isDailyEnabled();
  }
  const cloneDirInput = $('cfg-clone-dir');
  if (cloneDirInput) {
    cloneDirInput.value = cfg.cloneDir || '';
    if (cfg.defaultCloneDir) cloneDirInput.placeholder = cfg.defaultCloneDir;
  }
  actions.syncCloneControlsFromConfig?.();
}

export function showSettingsFeedback(message, isError = false) {
  const box = $('settings-feedback');
  box.textContent = message;
  box.className = `pt-inline-status ${isError ? 'is-error' : 'is-success'}`;
  box.hidden = false;
}

export async function hydrateFromBootstrap(data) {
  if (!data) return;
  state.config = data.config || state.config;
  state.user = data.user || null;
  state.organizations = data.organizations || [];
  state.selectedOrgId = data.selectedOrgId || state.organizations[0]?.id || '';
  state.localRepo = data.localRepo || null;
  if (data.initialStateFilter) state.mrStateFilter = data.initialStateFilter;
  if (data.initialSearch !== undefined) {
    state.mrSearch = data.initialSearch;
    $('mr-search').value = state.mrSearch;
  }

  renderHeader();
  syncDailyFeatureVisibility();
  populateSettingsForm();

  if (data.connectionError) {
    showSettingsFeedback(`连接校验失败：${data.connectionError}`, true);
  }

  const targetTab = data.initialTab || (state.user ? 'pull-requests' : 'settings');
  setActiveTab(targetTab, { skipLoad: true });

  if (state.user && state.selectedOrgId) {
    state.mrPage = 1;
    state.mrGroupsPage = 1;
    state.wiPage = 1;
    state.repoPage = 1;
    state.branchPage = 1;

    // Prioritize active tab + repo catalog so first screen paints immediately without competing with hidden tabs
    const primaryLoads = [actions.loadAllRepositoriesForDropdowns()];
    if (targetTab === 'pull-requests' || targetTab === 'settings') {
      primaryLoads.push(actions.loadChangeRequests(1));
      if (state.mrViewMode === 'grouped') primaryLoads.push(actions.loadMrGroups(true));
    } else if (targetTab === 'workitems' || targetTab === 'daily') {
      primaryLoads.push(actions.loadProjects());
    }
    await Promise.all(primaryLoads);

    if (targetTab === 'workitems' && state.wiProjectId) {
      await actions.loadWorkitems(1);
    } else if (targetTab === 'daily' && isDailyEnabled() && state.dailyProjectId) {
      await actions.loadDailyTasks();
    } else if (targetTab === 'branches' && state.branchRepoId) {
      await actions.loadBranches(1);
    } else {
      // Quietly warm projects + page-1 workitems in background after first screen is painted
      // so the 需求/任务 tab count badge is accurate immediately and switching tabs is instant.
      void (async () => {
        if (state.projects.length === 0) {
          await actions.loadProjects({ silent: true });
        }
        const bgTasks = [];
        if (state.wiProjectId && state.workitems.length === 0) {
          bgTasks.push(actions.loadWorkitems(1, { silent: true }));
        }
        if (isDailyEnabled() && state.dailyProjectId && state.dailyTasks.length === 0) {
          bgTasks.push(actions.loadDailyTasks({ silent: true }));
        }
        if (bgTasks.length > 0) await Promise.all(bgTasks);
      })();
    }
  } else {
    actions.renderMrList();
    actions.renderWorkitemList();
    actions.renderDailyView();
    actions.renderRepoList();
    actions.renderBranchList();
  }
}

export function collectSelectedToolsets() {
  const checked = Array.from(document.querySelectorAll('input[name="toolset"]:checked')).map((el) => el.value);
  return checked.length > 0 ? checked.join(',') : 'code-management,organization-management';
}

export async function handleSaveOrTestConfig(testOnly = false) {
  const saveBtn = $('btn-save-config');
  const testBtn = $('btn-test-config');
  saveBtn.disabled = true;
  testBtn.disabled = true;
  $('settings-feedback').hidden = true;

  try {
    const payload = {
      token: $('cfg-token').value.trim() || undefined,
      apiBase: $('cfg-api-base').value.trim() || undefined,
      defaultOrgId: $('cfg-org-id').value.trim(),
      toolsets: collectSelectedToolsets(),
      codeupHosts: $('cfg-hosts').value.trim(),
      enableDailyReport: Boolean($('cfg-enable-daily')?.checked),
      cloneDir: $('cfg-clone-dir')?.value.trim() ?? undefined,
      cloneProtocol: state.config?.cloneProtocol === 'https' ? 'https' : 'ssh',
      testOnly,
    };

    const res = await callTool('yunxiao_app_save_config', payload);
    state.user = res.user;
    state.organizations = res.organizations || [];
    state.config = res.config || state.config;
    if (!state.selectedOrgId && state.organizations[0]) {
      state.selectedOrgId = state.organizations[0].id;
    }

    renderHeader();
    populateSettingsForm();
    flashButtonLabel(testOnly ? testBtn : saveBtn, testOnly ? '连接正常 ✓' : '已保存 ✓', 1800);

    if (!testOnly && state.selectedOrgId) {
      state.repositories = [];
      state.allRepositories = [];
      state.allRepoTotal = 0;
      state.repoPagination = null;
      state.repoPage = 1;
      state.changeRequests = [];
      state.mrPagination = null;
      state.mrPage = 1;
      state.branches = [];
      state.branchPagination = null;
      state.branchPage = 1;
      state.projects = [];
      state.workitems = [];
      state.wiPagination = null;
      state.wiPage = 1;
      state.dailyTasks = [];
      state.dailyServerTotal = 0;
      state.dailyMissingPage = 1;
      state.dailyWrittenPage = 1;
      state.dailyFillAllArmed = false;
      state.dailyProjectId = '';
      state.orgMembers = [];
      state.orgMembersOrgId = '';
      state.taskCreateMeta = null;
      state.wiProjectId = '';
      state.wiStatusFilter = '';
      const orgLoads = [actions.loadAllRepositoriesForDropdowns(), actions.loadChangeRequests(1), actions.loadProjects()];
    if (state.mrViewMode === 'grouped') orgLoads.push(actions.loadMrGroups(true));
    await Promise.all(orgLoads);
      const postSaves = [];
      if (state.wiProjectId) postSaves.push(actions.loadWorkitems(1));
      if (isDailyEnabled() && state.dailyProjectId) postSaves.push(actions.loadDailyTasks());
      if (postSaves.length > 0) await Promise.all(postSaves);
    }
  } catch (err) {
    showSettingsFeedback(err.message, true);
  } finally {
    if (!saveBtn.textContent.includes('✓')) saveBtn.disabled = false;
    if (!testBtn.textContent.includes('✓')) testBtn.disabled = false;
  }
}
