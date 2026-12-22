/**
 * Antigravity Yunxiao Workbench Entrypoint.
 * Wires modular core, components, and views, binds UI events, and boots dual-runtime lifecycle.
 */

import { $, MR_TEMPLATE, actions, isDailyEnabled, state } from './core/state.js';
import { app, applyTheme, callTool, isSidecarRuntime, openExternal, sendAgentMessage, syncHostThemePolarity } from './core/bridge.js';
import { formatLocalDate, flashButtonLabel, renderSimpleMarkdown, showErrorNotice } from './core/utils.js';
import { closeActivePtMenu, enhancePtSelect, refreshPtSelect } from './components/select.js';
import {
  closeCreateMrModal,
  closeCreateTaskModal,
  getEditWorkitemOnSaved,
  openCreateMrModal,
  openCreateTaskModal,
  populateModalBranches,
  populateModalWorkitems,
  populateTaskCreateMeta,
  populateTaskParentReqs,
  renderNewMrLinkedChips,
  setNewMrDescMode,
  setNewTaskDescMode,
} from './components/modals.js';
import {
  clearMrSwrSnapshot,
  loadChangeRequests,
  loadMrGroups,
  renderMrList,
  setMrViewMode,
  updateMetrics,
} from './views/mr.js';
import { closeMrDetail, openMrDrawer, setActiveDetailTab } from './views/mr-detail.js';
import {
  closeWiDetail,
  loadProjects,
  loadWorkitems,
  openWorkitemDrawer,
  renderWorkitemList,
  syncUpdatedWorkitemInList,
} from './views/workitems.js';
import {
  loadDailyIgnoredDates,
  hydrateDailyFromSwrCache,
  loadDailyTasks,
  renderDailyView,
  submitBatchMissingDailyReports,
  submitSingleDailyReport,
  triggerAiDailyReport,
  updateDailyTabBadge,
} from './views/daily.js';
import {
  canFilterReposLocally,
  ensureMyRelatedReposLoaded,
  findRepoMatchingLocalWorkspace,
  loadAllRepositoriesForDropdowns,
  loadBranches,
  loadRepositories,
  renderBranchList,
  renderRepoList,
  scanLocalClonedRepos,
  syncBranchRepoToWorkspace,
  syncCloneControlsFromConfig,
  syncRepoDropdowns,
} from './views/repos.js';
import {
  handleSaveOrTestConfig,
  hydrateFromBootstrap,
  populateSettingsForm,
  renderHeader,
  setActiveTab,
  showSettingsFeedback,
  syncDailyFeatureVisibility,
} from './views/settings.js';

// Register cross-view actions to keep view modules acyclic
Object.assign(actions, {
  setActiveTab,
  renderHeader,
  syncDailyFeatureVisibility,
  populateSettingsForm,
  openMrDrawer,
  closeMrDetail,
  renderMrList,
  loadChangeRequests,
  loadMrGroups,
  updateMetrics,
  openWorkitemDrawer,
  closeWiDetail,
  renderWorkitemList,
  loadProjects,
  loadWorkitems,
  hydrateDailyFromSwrCache,
  renderDailyView,
  loadDailyTasks,
  updateDailyTabBadge,
  renderRepoList,
  renderBranchList,
  syncCloneControlsFromConfig,
  syncRepoDropdowns,
  findRepoMatchingLocalWorkspace,
  syncBranchRepoToWorkspace,
  loadAllRepositoriesForDropdowns,
  loadRepositories,
  loadBranches,
  openCreateMrModal,
  openCreateTaskModal,
});

function bindEvents() {
  // Upgrade all native <select> elements to Powertools pill/field popover selects
  enhancePtSelect($('org-select'), { variant: 'pill', wrapClass: 'is-org', placeholder: '选择组织' });
  enhancePtSelect($('mr-repo-filter'), { variant: 'pill', wrapClass: 'is-repo-filter', placeholder: '全部仓库' });
  enhancePtSelect($('wi-project-select'), { variant: 'pill', wrapClass: 'is-repo-filter', placeholder: '选择项目' });
  enhancePtSelect($('daily-project-select'), { variant: 'pill', wrapClass: 'is-repo-filter', placeholder: '选择日报项目' });
  enhancePtSelect($('wi-status-filter'), { variant: 'pill', wrapClass: 'is-repo-filter', placeholder: '全部状态' });
  enhancePtSelect($('branch-repo-select'), { variant: 'pill', wrapClass: 'is-grow', placeholder: '选择代码仓库...' });
  enhancePtSelect($('new-mr-repo'), { variant: 'field', wrapClass: 'is-full', placeholder: '选择目标仓库' });
  enhancePtSelect($('new-mr-source'), { variant: 'field', wrapClass: 'is-full', placeholder: '源分支' });
  enhancePtSelect($('new-mr-target'), { variant: 'field', wrapClass: 'is-full', placeholder: '目标分支' });
  enhancePtSelect($('new-mr-workitem-picker'), {
    variant: 'field',
    wrapClass: 'is-full',
    placeholder: '搜索并添加关联需求/任务...',
    searchThreshold: 1,
  });
  enhancePtSelect($('new-task-project'), { variant: 'field', wrapClass: 'is-full', placeholder: '选择所属项目' });
  enhancePtSelect($('new-task-assignee'), {
    variant: 'field',
    wrapClass: 'is-full',
    placeholder: '选择负责人',
    searchThreshold: 1,
  });
  enhancePtSelect($('new-task-type'), { variant: 'field', wrapClass: 'is-full', placeholder: '任务类型' });
  enhancePtSelect($('new-task-status'), { variant: 'field', wrapClass: 'is-full', placeholder: '选择状态' });
  enhancePtSelect($('new-task-parent'), {
    variant: 'field',
    wrapClass: 'is-full',
    placeholder: '不关联父需求',
    searchThreshold: 1,
  });
  enhancePtSelect($('new-task-sprint'), { variant: 'field', wrapClass: 'is-full', placeholder: '暂不指定迭代' });

  // Delegated click handler for Markdown external links
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-ext-link]');
    if (!link) return;
    e.preventDefault();
    const url = link.dataset.extLink;
    if (url && /^https?:\/\//i.test(url)) {
      openExternal(url);
    }
  });

  // Powertools sticky header hairline on scroll
  const scroller = $('pt-content');
  const headerWrap = $('pt-header-wrap');
  scroller?.addEventListener('scroll', () => {
    headerWrap.setAttribute('data-scrolled', scroller.scrollTop > 4 ? 'true' : 'false');
    closeActivePtMenu(false);
  });

  document.querySelectorAll('.pt-tab[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
  });

  document.querySelectorAll('.pt-detail-tab').forEach((btn) => {
    btn.addEventListener('click', () => setActiveDetailTab(btn.dataset.detailTab));
  });

  $('btn-open-settings').addEventListener('click', () => setActiveTab('settings'));
  $('btn-open-pat-console').addEventListener('click', () => {
    openExternal(state.config?.patConsoleUrl || 'https://account-devops.aliyun.com/settings/personalAccessToken');
  });

  $('btn-toggle-token').addEventListener('click', () => {
    const input = $('cfg-token');
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    $('btn-toggle-token').textContent = isHidden ? '隐藏' : '显示';
  });

  $('settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleSaveOrTestConfig(false);
  });
  $('cfg-enable-daily')?.addEventListener('change', async (e) => {
    const toggle = e.currentTarget;
    const enabled = Boolean(toggle.checked);
    toggle.disabled = true;
    try {
      const res = await callTool('yunxiao_app_save_preferences', { enableDailyReport: enabled });
      state.config = res.config || { ...(state.config || {}), enableDailyReport: enabled };
      syncDailyFeatureVisibility();
      if (enabled && state.selectedOrgId && state.user?.id) {
        if (state.projects.length === 0) {
          await loadProjects();
        }
        if (state.dailyProjectId) {
          void loadDailyTasks();
        }
      } else if (!enabled) {
        state.dailyTasks = [];
        state.dailyServerTotal = 0;
        updateDailyTabBadge();
      }
    } catch (err) {
      toggle.checked = !enabled;
      showSettingsFeedback(`保存失败：${err.message}`, true);
    } finally {
      toggle.disabled = false;
    }
  });
  $('btn-test-config').addEventListener('click', () => handleSaveOrTestConfig(true));
  $('btn-clear-token').addEventListener('click', async () => {
    try {
      const res = await callTool('yunxiao_app_clear_token', {});
      state.config = res.config;
      state.user = null;
      state.organizations = [];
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
      closeMrDetail();
      closeWiDetail();
      renderHeader();
      populateSettingsForm();
      renderMrList();
      renderWorkitemList();
      renderDailyView();
      renderRepoList();
      renderBranchList();
      $('settings-feedback').hidden = true;
    } catch (err) {
      showSettingsFeedback(err.message, true);
    }
  });

  $('org-select').addEventListener('change', async (e) => {
    state.selectedOrgId = e.target.value;
    state.mrRepoFilter = '';
    state.branchRepoId = '';
    state.wiProjectId = '';
    state.wiStatusFilter = '';
    state.projects = [];
    state.workitems = [];
    state.dailyTasks = [];
    state.dailyServerTotal = 0;
    state.dailyMissingPage = 1;
    state.dailyWrittenPage = 1;
    state.dailyFillAllArmed = false;
    state.dailyProjectId = '';
    state.orgMembers = [];
    state.orgMembersOrgId = '';
    state.taskCreateMeta = null;
    state.repositories = [];
    state.allRepositories = [];
    state.allRepoTotal = 0;
    state.repoPagination = null;
    state.repoPage = 1;
    state.changeRequests = [];
    state.mrPagination = null;
    state.mrPage = 1;
    state.mrGroups = [];
    state.mrGroupsSummary = null;
    state.mrGroupsPage = 1;
    state.branches = [];
    state.branchPagination = null;
    state.branchPage = 1;
    state.wiPagination = null;
    state.wiPage = 1;
    state.myRelatedRepoIds = new Set();
    state.myRelatedLoadedOrgId = '';
    closeMrDetail();
    closeWiDetail();
    const orgLoads = [loadAllRepositoriesForDropdowns(), loadChangeRequests(1), loadProjects()];
    if (state.mrViewMode === 'grouped') orgLoads.push(loadMrGroups(true));
    await Promise.all(orgLoads);
    const postOrgLoads = [];
    if (state.wiProjectId) postOrgLoads.push(loadWorkitems(1));
    if (isDailyEnabled() && state.dailyProjectId) postOrgLoads.push(loadDailyTasks());
    if (postOrgLoads.length > 0) await Promise.all(postOrgLoads);
  });

  $('btn-refresh').addEventListener('click', async () => {
    const btn = $('btn-refresh');
    btn.classList.add('is-spinning');
    btn.disabled = true;
    try {
      if (await checkSidecarHotReload()) return;
      clearMrSwrSnapshot();
      const uris = isSidecarRuntime ? await window.sidecar.getWorkspaceUris().catch(() => []) : [];
      const res = await callTool('yunxiao_app_get_state', { workspaceUris: uris, forceRefresh: true });
      if (res?.uiVersion && state.bootUiVersion && res.uiVersion !== state.bootUiVersion) {
        window.location.reload();
        return;
      }
      await hydrateFromBootstrap(res);
      void scanLocalClonedRepos({ forceRefresh: true });
      if (state.activeMr) await openMrDrawer(state.activeMr);
    } catch (err) {
      showErrorNotice(err.message);
    } finally {
      btn.classList.remove('is-spinning');
      btn.disabled = false;
    }
  });

  const reloadMrActiveView = () => {
    loadChangeRequests(1);
    if (state.mrViewMode === 'grouped') loadMrGroups(false);
  };

  document.querySelectorAll('[data-mr-state]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mr-state]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.mrStateFilter = btn.dataset.mrState;
      reloadMrActiveView();
    });
  });

  document.querySelectorAll('[data-mr-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mr-scope]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.mrScopeFilter = btn.dataset.mrScope;
      reloadMrActiveView();
    });
  });

  document.querySelectorAll('[data-mr-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setMrViewMode(btn.dataset.mrView);
    });
  });

  document.querySelectorAll('[data-repo-scope]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      document.querySelectorAll('[data-repo-scope]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.repoScopeFilter = btn.dataset.repoScope;
      state.repoPage = 1;
      if (state.repoScopeFilter === 'mine' || state.repoScopeFilter === 'local') {
        state.loading.repos = true;
        renderRepoList();
        await Promise.all([
          state.repoScopeFilter === 'mine' ? ensureMyRelatedReposLoaded() : scanLocalClonedRepos(),
          state.allRepositories.length === 0 ? loadAllRepositoriesForDropdowns() : Promise.resolve(),
        ]);
        state.loading.repos = false;
        renderRepoList();
      } else if (canFilterReposLocally()) {
        renderRepoList();
      } else {
        await loadRepositories(1);
      }
    });
  });

  $('mr-repo-filter').addEventListener('change', (e) => {
    state.mrRepoFilter = e.target.value;
    reloadMrActiveView();
  });

  let mrSearchTimer = null;
  $('mr-search').addEventListener('input', (e) => {
    state.mrSearch = e.target.value.trim();
    clearTimeout(mrSearchTimer);
    mrSearchTimer = setTimeout(() => reloadMrActiveView(), 300);
  });

  let repoSearchTimer = null;
  $('repo-search').addEventListener('input', (e) => {
    state.repoSearch = e.target.value.trim();
    clearTimeout(repoSearchTimer);
    const isLocalFilter =
      state.repoScopeFilter === 'mine' || state.repoScopeFilter === 'local' || canFilterReposLocally();
    repoSearchTimer = setTimeout(() => {
      if (isLocalFilter) {
        state.repoPage = 1;
        renderRepoList();
      } else {
        loadRepositories(1);
      }
    }, isLocalFilter ? 80 : 300);
  });

  $('btn-save-clone-dir')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const cloneDir = $('cfg-clone-dir')?.value.trim() || '';
    const activeProto = document.querySelector('[data-clone-proto][aria-pressed="true"]')?.dataset.cloneProto || 'ssh';
    btn.disabled = true;
    try {
      const res = await callTool('yunxiao_app_save_preferences', { cloneDir, cloneProtocol: activeProto });
      state.config = res.config || { ...(state.config || {}), cloneDir, cloneProtocol: activeProto };
      syncCloneControlsFromConfig();
      populateSettingsForm();
      btn.disabled = false;
      flashButtonLabel(btn, '已保存 ✓', 1600);
    } catch (err) {
      btn.disabled = false;
      showSettingsFeedback(`保存目录失败：${err.message}`, true);
    }
  });

  document.querySelectorAll('[data-clone-proto]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const proto = btn.dataset.cloneProto === 'https' ? 'https' : 'ssh';
      document.querySelectorAll('[data-clone-proto]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.cloneProto === proto));
      });
      try {
        const res = await callTool('yunxiao_app_save_preferences', { cloneProtocol: proto });
        state.config = res.config || { ...(state.config || {}), cloneProtocol: proto };
      } catch (err) {
        showErrorNotice(`保存协议失败：${err.message}`);
      }
    });
  });

  $('branch-repo-select').addEventListener('change', (e) => {
    state.branchRepoId = e.target.value;
    state.branchRepoManuallySelected = true;
    loadBranches(1);
  });

  let branchSearchTimer = null;
  $('branch-search').addEventListener('input', (e) => {
    state.branchSearch = e.target.value.trim();
    clearTimeout(branchSearchTimer);
    branchSearchTimer = setTimeout(() => loadBranches(1), 200);
  });
  $('branch-search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(branchSearchTimer);
      state.branchSearch = e.currentTarget.value.trim();
      loadBranches(1);
    }
  });

  document.querySelectorAll('[data-close-drawer]').forEach((el) => {
    el.addEventListener('click', closeMrDetail);
  });

  // Workitems (Projex) events
  document.querySelectorAll('[data-wi-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-wi-category]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.wiCategory = btn.dataset.wiCategory;
      state.wiStatusFilter = '';
      loadWorkitems();
    });
  });

  document.querySelectorAll('[data-wi-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-wi-scope]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.wiScope = btn.dataset.wiScope;
      loadWorkitems();
    });
  });

  $('wi-project-select').addEventListener('change', (e) => {
    state.wiProjectId = e.target.value;
    state.wiStatusFilter = '';
    loadWorkitems();
  });

  $('wi-status-filter').addEventListener('change', (e) => {
    state.wiStatusFilter = e.target.value;
    renderWorkitemList();
  });

  let wiSearchTimer = null;
  $('wi-search').addEventListener('input', (e) => {
    state.wiSearch = e.target.value.trim();
    clearTimeout(wiSearchTimer);
    wiSearchTimer = setTimeout(() => loadWorkitems(), 300);
  });

  document.querySelectorAll('[data-close-wi-drawer]').forEach((el) => {
    el.addEventListener('click', closeWiDetail);
  });

  // Daily Reports Tab events
  loadDailyIgnoredDates();
  document.querySelectorAll('[data-daily-range]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-daily-range]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.dailyRange = btn.dataset.dailyRange;
      state.dailyMissingPage = 1;
      state.dailyWrittenPage = 1;
      state.dailyFillAllArmed = false;
      renderDailyView();
    });
  });
  $('daily-project-select')?.addEventListener('change', (e) => {
    state.dailyProjectId = e.target.value;
    state.dailyMissingPage = 1;
    state.dailyWrittenPage = 1;
    state.dailyFillAllArmed = false;
    void loadDailyTasks();
  });
  $('btn-daily-makeup')?.addEventListener('click', (e) => {
    state.dailyIncludeMakeup = !state.dailyIncludeMakeup;
    state.dailyMissingPage = 1;
    state.dailyFillAllArmed = false;
    e.currentTarget.setAttribute('aria-pressed', String(state.dailyIncludeMakeup));
    renderDailyView();
  });
  $('btn-daily-ai-today')?.addEventListener('click', (e) => {
    const todayIso = formatLocalDate(0);
    const existingTask = state.dailyTasks.find(
      (t) => String(t.subject || '').trim() === todayIso || String(t.planStartDate || '') === todayIso
    ) || null;
    void triggerAiDailyReport(todayIso, e.currentTarget, { existingTask });
  });
  $('btn-daily-write-today')?.addEventListener('click', (e) => {
    void submitSingleDailyReport(formatLocalDate(0), e.currentTarget);
  });
  $('btn-daily-fill-all')?.addEventListener('click', () => {
    void submitBatchMissingDailyReports();
  });

  // Create Task Modal events
  $('btn-new-task')?.addEventListener('click', () => openCreateTaskModal());
  document.querySelectorAll('[data-close-task-modal]').forEach((el) => {
    el.addEventListener('click', closeCreateTaskModal);
  });
  $('create-task-modal')?.addEventListener('click', (e) => {
    if (e.target === $('create-task-modal')) closeCreateTaskModal();
  });
  $('new-task-project')?.addEventListener('change', (e) => {
    const spaceId = e.target.value;
    void Promise.all([populateTaskCreateMeta(spaceId), populateTaskParentReqs(spaceId, null)]);
  });
  $('new-task-type')?.addEventListener('change', (e) => {
    void populateTaskCreateMeta($('new-task-project').value, e.target.value);
  });
  document.querySelectorAll('[data-task-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const days = Number(btn.dataset.taskDays || 0);
      $('new-task-start').value = formatLocalDate(0);
      $('new-task-end').value = formatLocalDate(days);
    });
  });
  document.querySelectorAll('[data-task-desc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setNewTaskDescMode(btn.dataset.taskDescMode));
  });
  $('create-task-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = $('btn-submit-task');
    const errBox = $('create-task-error');
    errBox.hidden = true;
    submitBtn.disabled = true;

    try {
      const spaceId = $('new-task-project').value;
      const assignedTo = $('new-task-assignee').value;
      const subject = $('new-task-subject').value.trim();
      const description = $('new-task-desc').value;
      const parentId = $('new-task-parent').value || undefined;
      const sprint = !$('new-task-sprint-wrap').hidden ? $('new-task-sprint').value || undefined : undefined;
      const workitemTypeId =
        $('new-task-type').value || state.taskCreateMeta?.selectedTypeId || '';

      if (!workitemTypeId) {
        throw new Error('当前项目未配置「任务」工作项类型，请切换到支持任务的项目。');
      }
      if (!subject) throw new Error('请填写任务标题。');
      if (!assignedTo) throw new Error('请选择任务负责人。');

      const fields = state.taskCreateMeta?.fields || {};
      const customFieldValues = {};
      if (fields.priority) {
        if (fields.priority.required && !state.newTaskPriority) {
          throw new Error('请选择任务优先级。');
        }
        if (state.newTaskPriority) {
          customFieldValues[fields.priority.id] = state.newTaskPriority;
        }
      }

      const startDate = $('new-task-start').value.trim();
      const endDate = $('new-task-end').value.trim();
      if (fields.startDate) {
        if (fields.startDate.required && !startDate) throw new Error('请选择计划开始时间。');
        if (startDate) customFieldValues[fields.startDate.id] = startDate;
      }
      if (fields.endDate) {
        if (fields.endDate.required && !endDate) throw new Error('请选择计划完成时间。');
        if (endDate) customFieldValues[fields.endDate.id] = endDate;
      }
      if (startDate && endDate && endDate < startDate) {
        throw new Error('计划完成时间不能早于计划开始时间。');
      }

      const hoursVal = $('new-task-hours').value.trim();
      if (fields.estimatedHours && hoursVal) {
        customFieldValues[fields.estimatedHours.id] = hoursVal;
      }

      if (state.editingWorkitem?.id) {
        const editTarget = state.editingWorkitem;
        const nextStatus = !$('new-task-status-wrap').hidden ? $('new-task-status').value || undefined : undefined;
        const res = await callTool('yunxiao_app_update_workitem', {
          orgId: state.selectedOrgId,
          workitemId: editTarget.id,
          subject,
          description,
          status: nextStatus,
          assignedTo,
          sprint,
          customFieldValues: Object.keys(customFieldValues).length > 0 ? customFieldValues : undefined,
          category: editTarget.category || 'Task',
        });
        const updated = res.updated || { ...editTarget, subject, description };
        syncUpdatedWorkitemInList(updated);
        closeCreateTaskModal();
        const onSaved = getEditWorkitemOnSaved();
        if (onSaved) {
          onSaved(updated);
        }
        return;
      }

      await callTool('yunxiao_app_create_workitem', {
        orgId: state.selectedOrgId,
        spaceId,
        workitemTypeId,
        subject,
        assignedTo,
        description: description || undefined,
        parentId,
        sprint,
        customFieldValues: Object.keys(customFieldValues).length > 0 ? customFieldValues : undefined,
        category: 'Task',
      });

      closeCreateTaskModal();
      // Switch to the Task list of the created project so the user immediately sees the new task
      state.wiProjectId = spaceId;
      $('wi-project-select').value = spaceId;
      refreshPtSelect($('wi-project-select'));
      state.wiCategory = 'Task';
      state.wiStatusFilter = '';
      document.querySelectorAll('[data-wi-category]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.wiCategory === 'Task'));
      });
      closeWiDetail();
      setActiveTab('workitems');
      await loadWorkitems();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  $('btn-new-mr').addEventListener('click', () => openCreateMrModal());
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', closeCreateMrModal);
  });
  $('create-mr-modal').addEventListener('click', (e) => {
    if (e.target === $('create-mr-modal')) closeCreateMrModal();
  });
  $('new-mr-repo').addEventListener('change', (e) => populateModalBranches(e.target.value));
  document.querySelectorAll('[data-new-mr-wi-cat]').forEach((btn) => {
    btn.addEventListener('click', () => populateModalWorkitems(btn.dataset.newMrWiCat));
  });
  $('new-mr-workitem-picker').addEventListener('change', (e) => {
    const pickedId = e.target.value;
    if (!pickedId) return;
    if (!state.newMrWorkitems.some((w) => w.id === pickedId)) {
      const found = state.newMrWiPool.find((w) => w.id === pickedId);
      if (found) {
        state.newMrWorkitems.push({
          id: found.id,
          serialNumber: found.serialNumber || '',
          subject: found.subject || found.id,
        });
        renderNewMrLinkedChips();
      }
    }
    e.target.value = '';
    refreshPtSelect(e.target);
  });
  $('btn-fill-template').addEventListener('click', () => {
    $('new-mr-desc').value = MR_TEMPLATE;
    if (!$('new-mr-desc-preview').hidden) {
      $('new-mr-desc-preview').innerHTML = renderSimpleMarkdown(MR_TEMPLATE);
    }
  });

  document.querySelectorAll('[data-desc-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setNewMrDescMode(btn.dataset.descMode));
  });

  document.querySelectorAll('[data-title-prefix]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = $('new-mr-title');
      const prefix = btn.dataset.titlePrefix || '';
      const stripped = input.value.replace(/^(?:feat|fix|refactor|chore|docs|perf)(?:\([^)]*\))?:\s*/i, '');
      input.value = `${prefix}${stripped}`;
      input.focus();
    });
  });

  $('btn-ai-draft-mr').addEventListener('click', async () => {
    try {
      await sendAgentMessage(
        '请使用 yunxiao-codeup-mr 技能检查当前本地 Git 分支改动，为我起草规范的 Codeup MR 标题和描述，并确认后创建合并请求。'
      );
      closeCreateMrModal();
    } catch (err) {
      showErrorNotice(`发送失败：${err.message}`);
    }
  });

  $('create-mr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = $('btn-submit-mr');
    const errBox = $('create-mr-error');
    errBox.hidden = true;
    submitBtn.disabled = true;

    try {
      const repoId = $('new-mr-repo').value;
      const sourceBranch = $('new-mr-source').value;
      const targetBranch = $('new-mr-target').value;
      const title = $('new-mr-title').value.trim();
      const description = $('new-mr-desc').value;

      if (sourceBranch === targetBranch) {
        throw new Error('源分支与目标分支不能相同。');
      }

      const workItemIds = state.newMrWorkitems.map((w) => w.id).filter(Boolean).join(',') || undefined;
      const res = await callTool('yunxiao_app_create_change_request', {
        orgId: state.selectedOrgId,
        repositoryId: repoId,
        title,
        description,
        sourceBranch,
        targetBranch,
        workItemIds,
      });

      closeCreateMrModal();
      clearMrSwrSnapshot();
      setActiveTab('pull-requests');
      await loadChangeRequests(1, { forceRefresh: true });
      if (state.mrViewMode === 'grouped') await loadMrGroups(true);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });
}

async function checkSidecarHotReload() {
  if (!isSidecarRuntime) return false;
  try {
    const res = await callTool('yunxiao_app_ui_version', {});
    if (res?.uiVersion) {
      if (!state.bootUiVersion) {
        state.bootUiVersion = res.uiVersion;
        return false;
      }
      if (res.uiVersion !== state.bootUiVersion) {
        window.location.reload();
        return true;
      }
    }
  } catch {
    // Backend may be restarting during hot-update; ignore transient fetch failure
  }
  return false;
}

function listenForOverviewMr() {
  let lastRequest;
  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(event.origin)) return;
    if (event.data?.type !== 'yunxiao-open-mr') return;
    const { requestId, orgId, repositoryId, localId } = event.data;
    if (!requestId || !/^\d+$/.test(repositoryId) || !/^\d+$/.test(localId)) return;
    event.source.postMessage({ type: 'yunxiao-mr-received', requestId }, event.origin);
    if (lastRequest === requestId) return;
    lastRequest = requestId;
    if (!state.organizations.some(org => String(org.id) === orgId)) {
      showErrorNotice('当前账号无法访问该 MR 所属组织，请检查云效配置。');
      return;
    }
    if (String(state.selectedOrgId) !== orgId) {
      $('org-select').value = orgId;
      $('org-select').dispatchEvent(new Event('change'));
    }
    setActiveTab('pull-requests');
    closeMrDetail();
    try {
      const result = await callTool('yunxiao_app_get_change_request', { orgId, repositoryId, localId });
      if (lastRequest !== requestId || state.activeMr || state.activeTab !== 'pull-requests' ||
          String(state.selectedOrgId) !== orgId) return;
      $('pt-content').scrollTop = 0;
      await openMrDrawer({ ...result.detail, organizationId: orgId, projectId: repositoryId, localId }, result);
    } catch (err) {
      if (lastRequest === requestId) showErrorNotice(`打开 MR !${localId} 失败：${err.message}`);
    }
  });
}

async function init() {
  bindEvents();

  if (isSidecarRuntime) {
    syncHostThemePolarity();
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'theme-change') {
        requestAnimationFrame(() => syncHostThemePolarity());
      }
    });

    state.capabilities = {
      openLinks: true,
      newConversation: typeof window.sidecar?.agent?.startConversation === 'function',
      message: Boolean(window.sidecar?.conversationId && window.sidecar?.agent?.sendMessage),
      updateModelContext: Boolean(window.sidecar?.ui?.addArtifactComment),
    };

    let lastWorkspaceKey = '';
    const loadWithWorkspaces = async (workspaceUris = [], { workspaceOnly = false } = {}) => {
      const nextKey = Array.isArray(workspaceUris) ? [...workspaceUris].sort().join('|') : '';
      if (workspaceOnly && nextKey === lastWorkspaceKey) return;
      lastWorkspaceKey = nextKey;
      try {
        const bootstrap = await callTool('yunxiao_app_get_state', { workspaceUris });
        if (bootstrap?.uiVersion) {
          if (state.bootUiVersion && bootstrap.uiVersion !== state.bootUiVersion) {
            window.location.reload();
            return;
          }
          state.bootUiVersion = bootstrap.uiVersion;
        }
        // When switching conversations within the same org, only update the workspace banner
        // without resetting active tab, open detail drawers, pagination, or refetching all lists.
        if (
          workspaceOnly &&
          state.user &&
          state.selectedOrgId &&
          (!bootstrap?.selectedOrgId || bootstrap.selectedOrgId === state.selectedOrgId)
        ) {
          const prevKey = `${state.localRepo?.repoFullPath || ''}:${state.localRepo?.currentBranch || ''}`;
          state.localRepo = bootstrap?.localRepo || null;
          const nextKey = `${state.localRepo?.repoFullPath || ''}:${state.localRepo?.currentBranch || ''}`;
          renderHeader();
          if (prevKey !== nextKey && state.localRepo?.isCodeup) {
            state.branchRepoManuallySelected = false;
            syncBranchRepoToWorkspace({ force: true, reloadIfActive: true });
          }
          return;
        }
        await hydrateFromBootstrap(bootstrap);
      } catch (err) {
        if (!workspaceOnly) {
          showErrorNotice(`初始化失败：${err.message}`);
          setActiveTab('settings');
        }
      }
    };

    const initialUris = await Promise.race([
      window.sidecar.getWorkspaceUris().catch(() => []),
      new Promise((resolve) => setTimeout(() => resolve([]), 1200)),
    ]);
    await loadWithWorkspaces(initialUris, { workspaceOnly: false });
    listenForOverviewMr();

    window.sidecar.onWorkspaceChange?.((nextUris) => {
      void loadWithWorkspaces(nextUris, { workspaceOnly: true });
    });

    // Hot-reload watcher: auto-reloads iframe whenever sidecar.html is rebuilt & installed
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void checkSidecarHotReload();
      }
    });
    window.addEventListener('focus', () => {
      void checkSidecarHotReload();
    });
    setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkSidecarHotReload();
      }
    }, 3000);
    return;
  }

  app.ontoolinput = () => {
    $('user-badge').textContent = '加载中...';
  };
  app.ontoolresult = (result) => {
    if (result?.structuredContent) {
      hydrateFromBootstrap(result.structuredContent);
    }
  };
  app.onhostcontextchanged = (ctx) => {
    applyTheme(ctx);
  };

  await app.connect();
  state.capabilities = app.getHostCapabilities() || {};
  applyTheme(app.getHostContext());

  if (!state.config) {
    try {
      const bootstrap = await callTool('yunxiao_app_get_state', {});
      await hydrateFromBootstrap(bootstrap);
    } catch (err) {
      showErrorNotice(`初始化失败：${err.message}`);
      setActiveTab('settings');
    }
  }
}

init().catch((err) => {
  showErrorNotice(`启动异常：${err.message}`);
});
