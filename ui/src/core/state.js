/**
 * Shared reactive UI state, DOM selector helper, and cross-view action registry.
 */

export const $ = (id) => document.getElementById(id);

/**
 * Cross-view navigation & refresh registry populated once in app.js
 * to keep view modules acyclic.
 */
export const actions = {};

export const MR_TEMPLATE = `## 变更背景与目标
- 简要说明本次改动解决的问题或实现的需求。
- 关联工作项：

## 核心改动
- 

## 验证方式
- [ ] 本地自测 / 单元测试

## 风险与回滚说明
- 无破坏性变更，可直接回滚。`;

export const state = {
  config: null,
  user: null,
  organizations: [],
  selectedOrgId: '',
  localRepo: null,
  activeTab: 'pull-requests',
  mrStateFilter: 'opened',
  mrScopeFilter: 'all', // 'all' | 'authored' | 'reviewing'
  mrViewMode: 'list', // 'list' | 'grouped'
  mrRepoFilter: '',
  mrSearch: '',
  mrPage: 1,
  mrPerPage: 20,
  mrPagination: null,
  mrGroups: [],
  mrGroupsSummary: null,
  mrGroupsPage: 1,
  mrGroupsPerPage: 15,
  projects: [],
  wiProjectId: '',
  wiCategory: 'Req', // 'Req' | 'Task'
  wiScope: 'all', // 'all' | 'assigned' | 'created'
  wiStatusFilter: '', // '' | '__active__' | exact statusName
  wiSearch: '',
  wiPage: 1,
  wiPerPage: 20,
  wiPagination: null,
  workitems: [],
  activeWorkitem: null,
  repoScopeFilter: 'all', // 'all' | 'mine' | 'local'
  repoSearch: '',
  repoPage: 1,
  repoPerPage: 20,
  repoPagination: null,
  allRepositories: [],
  allRepoTotal: 0,
  myRelatedRepoIds: new Set(),
  myRelatedLoadedOrgId: '',
  localClonedRepos: [],
  localClonedByFullPath: new Map(),
  localClonedByName: new Map(),
  localReposLoadedOrgId: '',
  localReposScanning: false,
  branchRepoId: '',
  branchRepoManuallySelected: false,
  branchSearch: '',
  branchPage: 1,
  branchPerPage: 30,
  branchPagination: null,
  branchWorktrees: [],
  branchWorktreesRepoId: '',
  branchWorktreesCollapsed: true,
  branchWorktreeSelected: new Set(),
  branchWorktreeNotice: null,
  repositories: [],
  changeRequests: [],
  branches: [],
  activeMr: null,
  activeDetailTab: 'overview',
  activeMrDiffs: null,
  activeMrDiffFilter: '',
  newMrWorkitems: [],
  newMrWiCategory: 'Req',
  newMrWiPool: [],
  orgMembers: [],
  orgMembersOrgId: '',
  taskCreateMeta: null,
  newTaskPriority: '',
  editingWorkitem: null,
  workflowCache: new Map(),
  dailyProjectId: '',
  dailyRange: 'month', // 'month' | '30d' | 'prev-month' | 'year' | 'all'
  dailyIncludeMakeup: false,
  dailyTasks: [],
  dailyLoadedOnce: false,
  dailyServerTotal: 0,
  dailyMissingPage: 1,
  dailyWrittenPage: 1,
  dailyPerPage: 20,
  dailyFillAllArmed: false,
  dailyIgnoredDates: new Set(),
  dailyBusy: false,
  dailyAiPending: new Map(), // Map<isoDate, { date, startedAt, mode, prevUpdatedAt, stats }>
  dailyAiNotice: null, // { type: 'done' | 'timeout', date, message, task }
  bootUiVersion: '',
  capabilities: {},
  loading: { mrs: false, mrGroups: false, repos: false, branches: false, diffs: false, projects: false, workitems: false, daily: false },
};

export function isDailyEnabled() {
  return Boolean(state.config?.enableDailyReport);
}

export function stripOrgPrefix(rawPath, orgId = '') {
  const str = String(rawPath || '').trim();
  if (!str) return '';
  if (orgId && str.startsWith(`${orgId}/`)) {
    return str.slice(orgId.length + 1);
  }
  return str.replace(/^[0-9a-f]{20,32}\//i, '');
}

export function getRepoCatalog() {
  return state.allRepositories.length > 0 ? state.allRepositories : state.repositories;
}

export function resolveMrRepoDisplay(mr) {
  const matched = getRepoCatalog().find((r) => String(r.id) === String(mr.projectId));
  if (matched) {
    const cleanPath = stripOrgPrefix(matched.pathWithNamespace || matched.name, state.selectedOrgId);
    const shortName = matched.name || cleanPath.split('/').pop() || cleanPath;
    return { shortName, fullPath: cleanPath };
  }
  const fallback = stripOrgPrefix(mr.repoName, state.selectedOrgId);
  return { shortName: fallback, fullPath: fallback };
}
