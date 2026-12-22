/**
 * Projex Requirements & Tasks board, detail drawer, workflow status menu & linked Codeup code.
 */

import { $, actions, state, stripOrgPrefix } from '../core/state.js';
import { attachAgentContext, callTool, openExternal, sendAgentMessage } from '../core/bridge.js';
import {
  escapeHtml,
  flashButtonLabel,
  formatRelativeTime,
  iconArrowRight,
  iconExternalLink,
  mrIconSvg,
  renderSimpleMarkdown,
  showErrorNotice,
  skeletonHtml,
  wiCategoryIconSvg,
  wiStatusPillClass,
} from '../core/utils.js';
import { closeActivePtMenu, getActivePtMenu, refreshPtSelect, setActivePtMenu } from '../components/select.js';
import { renderNotConfiguredEmpty, renderPaginationBar } from '../components/pagination.js';

export function closeWiDetail() {
  $('wi-drawer').hidden = true;
  $('wi-list-pane').hidden = false;
  state.activeWorkitem = null;
}

export function getVisibleWorkitems() {
  let list = state.workitems || [];
  if (state.wiStatusFilter === '__active__') {
    list = list.filter((w) => w.statusTone !== 'done');
  } else if (state.wiStatusFilter) {
    list = list.filter((w) => w.statusName === state.wiStatusFilter);
  }
  const q = state.wiSearch.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (w) =>
        w.subject.toLowerCase().includes(q) ||
        w.serialNumber.toLowerCase().includes(q) ||
        w.assignedToName.toLowerCase().includes(q)
    );
  }
  return list;
}

export function syncWorkitemStatusOptions() {
  const select = $('wi-status-filter');
  const uniqueStatuses = Array.from(new Set((state.workitems || []).map((w) => w.statusName).filter(Boolean)));
  select.innerHTML = [
    '<option value="">全部状态</option>',
    '<option value="__active__">未完成</option>',
    ...uniqueStatuses.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`),
  ].join('');
  select.value = state.wiStatusFilter;
  refreshPtSelect(select);
}

export function renderWorkitemList() {
  const container = $('wi-list');
  const visible = getVisibleWorkitems();
  const wiServerTotal = state.wiPagination?.total ?? state.workitems.length;
  $('tab-wi-count').textContent = String(wiServerTotal);

  const metricsWrap = $('wi-metrics');
  if (state.user && state.selectedOrgId) {
    metricsWrap.hidden = false;
    $('metric-wi-total').textContent = String(state.wiStatusFilter ? visible.length : wiServerTotal);
    $('metric-wi-active').textContent = String(visible.filter((w) => w.statusTone === 'progress' || w.statusTone === 'open').length);
    $('metric-wi-done').textContent = String(visible.filter((w) => w.statusTone === 'done').length);
  } else {
    metricsWrap.hidden = true;
  }

  const catLabel = state.wiCategory === 'Task' ? '任务' : '需求';
  const scopeLabel =
    state.wiScope === 'assigned'
      ? '我负责的 · '
      : state.wiScope === 'created'
        ? '我创建的 · '
        : '';
  $('wi-card-heading').textContent = `${scopeLabel}${catLabel}`;
  if (state.wiStatusFilter) {
    $('wi-card-sub').textContent = `本页筛选 ${visible.length} 条 · 总计 ${wiServerTotal} 条`;
  } else if (state.wiPagination?.totalPages > 1) {
    $('wi-card-sub').textContent = `共 ${wiServerTotal} 条 · 第 ${state.wiPagination.page} / ${state.wiPagination.totalPages} 页`;
  } else {
    $('wi-card-sub').textContent = `共 ${wiServerTotal} 条`;
  }

  if (!state.config?.configured || !state.selectedOrgId) {
    renderNotConfiguredEmpty(container);
    renderPaginationBar('wi-pagination', null, () => {});
    return;
  }
  if (state.loading.projects || state.loading.workitems) {
    container.innerHTML = skeletonHtml(4);
    renderPaginationBar('wi-pagination', state.wiPagination, (p) => loadWorkitems(p), true);
    return;
  }
  if (!state.wiProjectId) {
    container.innerHTML = `
      <div class="pt-empty-state">
        <strong>未找到云效项目空间</strong>
        <div class="pt-muted">请确认当前令牌已勾选「项目协作」读取权限，或在配置页更新令牌。</div>
      </div>
    `;
    renderPaginationBar('wi-pagination', null, () => {});
    return;
  }
  if (visible.length === 0) {
    container.innerHTML = `
      <div class="pt-empty-state">
        <strong>暂无匹配的${catLabel}</strong>
        <div class="pt-muted">尝试切换「全部 / 我负责的 / 我创建的」或清除状态与搜索筛选。</div>
      </div>
    `;
    renderPaginationBar('wi-pagination', state.wiPagination, (p) => loadWorkitems(p), false);
    return;
  }

  container.innerHTML = visible
    .map(
      (wi, idx) => `
      <div class="pt-list-row clickable" data-wi-index="${idx}">
        <div class="pt-row-left">
          ${wiCategoryIconSvg(wi.category, wi.statusTone)}
          <div class="pt-row-content">
            <div class="pt-row-title">
              ${wi.serialNumber ? `<span class="pt-id-num">${escapeHtml(wi.serialNumber)}</span>` : ''}${escapeHtml(wi.subject)}
            </div>
            <div class="pt-row-sub">
              <span class="${wiStatusPillClass(wi.statusTone).startsWith('pt-pill') ? `pt-pill ${wiStatusPillClass(wi.statusTone)}` : 'pt-chip-tag'}">${escapeHtml(wi.statusName)}</span>
              ${wi.workitemTypeName ? `<span class="pt-chip-tag">${escapeHtml(wi.workitemTypeName)}</span>` : ''}
              ${wi.assignedToName ? `<span>· ${escapeHtml(wi.assignedToName)}</span>` : ''}
              ${wi.sprintName ? `<span>· ${escapeHtml(wi.sprintName)}</span>` : ''}
              ${wi.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(wi.updatedAt))}</span>` : ''}
            </div>
          </div>
        </div>
        <svg class="pt-drill-chev" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5"/>
        </svg>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-wi-index]').forEach((row) => {
    row.addEventListener('click', () => {
      const wi = visible[Number(row.dataset.wiIndex)];
      if (wi) openWorkitemDrawer(wi);
    });
  });

  renderPaginationBar('wi-pagination', state.wiPagination, (p) => loadWorkitems(p), false);
}

const WI_SWR_STORAGE_KEY = 'yunxiao_workitems_swr_v1';
const WI_SWR_TTL_MS = 60_000;

function buildWiSwrKey(page) {
  return `${state.selectedOrgId || ''}::${state.wiProjectId || ''}::${state.wiCategory || 'Req'}::${state.wiScope || 'all'}::${page}`;
}

function readWiSwrSnapshot(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(WI_SWR_STORAGE_KEY) || '{}');
    const entry = raw?.[key];
    if (!entry || !Array.isArray(entry.items)) return null;
    if (Date.now() - Number(entry.savedAt || 0) > WI_SWR_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeWiSwrSnapshot(key, items, pagination) {
  try {
    const raw = JSON.parse(localStorage.getItem(WI_SWR_STORAGE_KEY) || '{}');
    raw[key] = { savedAt: Date.now(), items, pagination };
    const keys = Object.keys(raw);
    if (keys.length > 8) {
      keys
        .sort((a, b) => (raw[b]?.savedAt || 0) - (raw[a]?.savedAt || 0))
        .slice(8)
        .forEach((k) => delete raw[k]);
    }
    localStorage.setItem(WI_SWR_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore storage quota errors
  }
}

let projectsLoadPromise = null;
let projectsLoadOrgId = '';

export async function loadProjects({ silent = false } = {}) {
  if (!state.selectedOrgId) return;
  if (projectsLoadPromise && projectsLoadOrgId === state.selectedOrgId) {
    return projectsLoadPromise;
  }
  const reqOrgId = state.selectedOrgId;
  projectsLoadOrgId = reqOrgId;
  state.loading.projects = true;
  if (state.workitems.length === 0) renderWorkitemList();

  const run = (async () => {
    try {
      const res = await callTool('yunxiao_app_list_projects', {
        orgId: reqOrgId,
        perPage: 50,
      });
      if (state.selectedOrgId !== reqOrgId) return;
      state.projects = res.projects || [];
      const projSelect = $('wi-project-select');
      projSelect.innerHTML =
        state.projects.length > 0
          ? state.projects.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')
          : '<option value="">暂无项目</option>';
      if (!state.wiProjectId || !state.projects.some((p) => p.id === state.wiProjectId)) {
        state.wiProjectId = state.projects[0]?.id || '';
      }
      if (state.wiProjectId) projSelect.value = state.wiProjectId;
      refreshPtSelect(projSelect);

      const dailySelect = $('daily-project-select');
      if (dailySelect) {
        dailySelect.innerHTML =
          state.projects.length > 0
            ? state.projects.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')
            : '<option value="">暂无项目</option>';
        if (!state.dailyProjectId || !state.projects.some((p) => p.id === state.dailyProjectId)) {
          state.dailyProjectId = state.wiProjectId || state.projects[0]?.id || '';
        }
        if (state.dailyProjectId) dailySelect.value = state.dailyProjectId;
        refreshPtSelect(dailySelect);
      }
    } catch (err) {
      if (!silent) showErrorNotice(err.message);
    } finally {
      state.loading.projects = false;
      renderWorkitemList();
    }
  })();

  projectsLoadPromise = run;
  try {
    await run;
  } finally {
    if (projectsLoadPromise === run) projectsLoadPromise = null;
  }
}

let wiLoadSeq = 0;

export async function loadWorkitems(page = 1, { forceRefresh = false, silent = false } = {}) {
  if (!state.selectedOrgId || !state.wiProjectId) return;
  const targetPage = Math.max(1, Number(page) || 1);
  const reqSeq = ++wiLoadSeq;
  state.wiPage = targetPage;

  const canUseSwr = !forceRefresh && !state.wiSearch;
  const swrKey = canUseSwr ? buildWiSwrKey(targetPage) : '';
  const snapshot = swrKey ? readWiSwrSnapshot(swrKey) : null;

  if (snapshot) {
    state.workitems = snapshot.items;
    state.wiPagination = snapshot.pagination || null;
    state.loading.workitems = false;
    syncWorkitemStatusOptions();
    renderWorkitemList();
  } else {
    state.loading.workitems = true;
    renderWorkitemList();
  }

  try {
    const res = await callTool('yunxiao_app_list_workitems', {
      orgId: state.selectedOrgId,
      spaceId: state.wiProjectId,
      category: state.wiCategory,
      scope: state.wiScope,
      userId: state.user?.id || '',
      search: state.wiSearch || undefined,
      page: targetPage,
      perPage: state.wiPerPage,
    });
    if (reqSeq !== wiLoadSeq) return;
    state.workitems = res.workitems || [];
    state.wiPagination = res.pagination || null;
    if (swrKey) {
      writeWiSwrSnapshot(swrKey, state.workitems, state.wiPagination);
    }
    syncWorkitemStatusOptions();
  } catch (err) {
    if (!snapshot && !silent) {
      showErrorNotice(err.message);
    }
  } finally {
    if (reqSeq === wiLoadSeq) {
      state.loading.workitems = false;
      renderWorkitemList();
    }
  }
}

export function syncUpdatedWorkitemInList(updated) {
  if (!updated?.id) return;
  const idx = state.workitems.findIndex((item) => item.id === updated.id);
  if (idx >= 0) {
    state.workitems[idx] = { ...state.workitems[idx], ...updated };
    syncWorkitemStatusOptions();
    renderWorkitemList();
  }
  const dIdx = state.dailyTasks.findIndex((item) => item.id === updated.id);
  if (dIdx >= 0) {
    state.dailyTasks[dIdx] = { ...state.dailyTasks[dIdx], ...updated };
    actions.renderDailyView();
  }
}

async function fetchWorkflowStatusesCached(spaceId, workitemTypeId) {
  if (!state.selectedOrgId || !spaceId || !workitemTypeId) return [];
  const key = `${state.selectedOrgId}:${spaceId}:${workitemTypeId}`;
  if (state.workflowCache.has(key)) return state.workflowCache.get(key);
  try {
    const res = await callTool('yunxiao_app_get_workitem_workflow', {
      orgId: state.selectedOrgId,
      spaceId,
      workitemTypeId,
    });
    const list = res.statuses || [];
    if (list.length > 0) state.workflowCache.set(key, list);
    return list;
  } catch {
    return [];
  }
}

export function openWorkitemStatusMenu(triggerBtn, detail, onUpdated) {
  if (!detail?.id || !detail.spaceId || !detail.workitemTypeId) return;
  if (getActivePtMenu()?.trigger === triggerBtn) {
    closeActivePtMenu(false);
    return;
  }
  closeActivePtMenu(false);

  const renderMenu = (statuses) => {
    if (!statuses.length) {
      showErrorNotice('未能获取该工作项的可用流转状态。');
      return;
    }
    const menu = document.createElement('div');
    menu.className = 'pt-dd-menu';
    menu.setAttribute('role', 'listbox');

    const listEl = document.createElement('div');
    listEl.className = 'pt-dd-list';

    statuses.forEach((st) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'option');
      btn.className = 'pt-dd-item';
      const isCur = String(st.id) === String(detail.statusId) || st.name === detail.statusName;
      btn.setAttribute('aria-selected', String(isCur));
      btn.innerHTML = `<span class="pt-dd-item-text pt-status-opt-text"><span class="pt-status-dot tone-${escapeHtml(st.tone || 'open')}"></span><span>${escapeHtml(st.name)}</span></span><svg class="pt-dd-check" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.6 11.6 12.8 4.8"/></svg>`;
      btn.addEventListener('click', async () => {
        closeActivePtMenu(false);
        if (isCur) return;
        triggerBtn.disabled = true;
        try {
          const res = await callTool('yunxiao_app_update_workitem', {
            orgId: state.selectedOrgId,
            workitemId: detail.id,
            status: st.id,
            category: detail.category || 'Task',
          });
          const updated = res.updated || { ...detail, statusId: st.id, statusName: st.name, statusTone: st.tone };
          syncUpdatedWorkitemInList(updated);
          onUpdated(updated);
        } catch (err) {
          showErrorNotice(`修改状态失败：${err.message}`);
          triggerBtn.disabled = false;
        }
      });
      listEl.appendChild(btn);
    });

    menu.appendChild(listEl);
    document.body.appendChild(menu);

    const rect = triggerBtn.getBoundingClientRect();
    const minW = Math.max(150, Math.round(rect.width + 24));
    const maxW = Math.min(240, window.innerWidth - 16);
    menu.style.minWidth = `${minW}px`;
    menu.style.maxWidth = `${maxW}px`;
    const menuRect = menu.getBoundingClientRect();
    let left = rect.left;
    if (left + menuRect.width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuRect.width - 8);
    }
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const top =
      spaceBelow >= Math.min(menuRect.height, 200) || spaceBelow >= rect.top
        ? rect.bottom + 5
        : Math.max(8, rect.top - menuRect.height - 5);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    triggerBtn.setAttribute('aria-expanded', 'true');

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeActivePtMenu(true);
      }
    };
    const onPointerDown = (e) => {
      if (!menu.contains(e.target) && !triggerBtn.contains(e.target)) {
        closeActivePtMenu(false);
      }
    };
    const onViewportChange = () => closeActivePtMenu(false);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onViewportChange);

    setActivePtMenu({
      selectEl: null,
      menu,
      trigger: triggerBtn,
      cleanup: () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('resize', onViewportChange);
      },
    });
  };

  triggerBtn.disabled = true;
  fetchWorkflowStatusesCached(detail.spaceId, detail.workitemTypeId)
    .then((statuses) => {
      triggerBtn.disabled = false;
      renderMenu(statuses);
    })
    .catch((err) => {
      triggerBtn.disabled = false;
      showErrorNotice(`加载流转状态失败：${err.message}`);
    });
}

export function renderWorkitemHeader(detail, onUpdated) {
  const titleWrap = $('wi-drawer-title-wrap');
  if (!titleWrap || !detail) return;
  const pillCls = wiStatusPillClass(detail.statusTone).startsWith('pt-pill')
    ? `pt-pill ${wiStatusPillClass(detail.statusTone)}`
    : 'pt-pill pt-chip-tag';
  const canSwitchStatus = Boolean(detail.spaceId && detail.workitemTypeId);
  const dateRange =
    detail.planStartDate || detail.planEndDate
      ? detail.planStartDate && detail.planEndDate && detail.planStartDate !== detail.planEndDate
        ? `${detail.planStartDate} ~ ${detail.planEndDate}`
        : detail.planStartDate || detail.planEndDate
      : '';

  titleWrap.innerHTML = `
    <div class="pt-detail-title">${detail.serialNumber ? `<span class="pt-id-num">${escapeHtml(detail.serialNumber)}</span>` : ''}${escapeHtml(detail.subject)}</div>
    <div class="pt-row-sub">
      ${
        canSwitchStatus
          ? `<button id="btn-wi-status-picker" class="${pillCls} pt-status-trigger" type="button" aria-haspopup="listbox" aria-expanded="false" title="点击切换状态"><span>${escapeHtml(detail.statusName)}</span><svg viewBox="0 0 16 16" width="10" height="10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4.2 6.2 3.8 3.8 3.8-3.8"/></svg></button>`
          : `<span class="${pillCls}">${escapeHtml(detail.statusName)}</span>`
      }
      <span class="pt-chip-tag">${escapeHtml(detail.workitemTypeName)}</span>
      ${detail.priorityName ? `<span class="pt-chip-tag">优先级 ${escapeHtml(detail.priorityName)}</span>` : ''}
      ${dateRange ? `<span class="pt-chip-tag">${escapeHtml(dateRange)}</span>` : ''}
      ${detail.estimatedHours ? `<span class="pt-chip-tag">${escapeHtml(detail.estimatedHours)}h</span>` : ''}
      ${detail.assignedToName ? `<span>负责人：${escapeHtml(detail.assignedToName)}</span>` : ''}
      ${detail.creatorName ? `<span>· 创建人：${escapeHtml(detail.creatorName)}</span>` : ''}
      ${detail.sprintName ? `<span>· 迭代：${escapeHtml(detail.sprintName)}</span>` : ''}
      ${detail.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(detail.updatedAt))}</span>` : ''}
    </div>
  `;

  $('btn-wi-status-picker')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openWorkitemStatusMenu(e.currentTarget, detail, onUpdated);
  });
}

export async function openWorkitemDrawer(wi) {
  state.activeWorkitem = wi;
  $('wi-list-pane').hidden = true;
  $('wi-drawer').hidden = false;

  let fullDetail = wi;
  let fullComments = [];
  let relatedCodeItems = [];

  const applyUpdatedDetail = (updated) => {
    fullDetail = updated;
    state.activeWorkitem = updated;
    renderWorkitemHeader(fullDetail, applyUpdatedDetail);
    const descCard = $('wi-desc-card');
    if (descCard) {
      const labelsHtml =
        fullDetail.labels?.length > 0
          ? `<div class="pt-toolbar" style="margin-top:6px;">${fullDetail.labels.map((l) => `<span class="pt-chip-tag">${escapeHtml(l)}</span>`).join('')}</div>`
          : '';
      descCard.innerHTML = `
        <div class="pt-card-head"><h2>${fullDetail.category === 'Task' ? '任务' : '需求'}描述</h2></div>
        <div class="pt-prose-box">${renderSimpleMarkdown(fullDetail.description)}${labelsHtml}</div>
      `;
    }
  };

  renderWorkitemHeader(fullDetail, applyUpdatedDetail);

  const canMessage = Boolean(state.capabilities?.message);
  const canUpdateCtx = Boolean(state.capabilities?.updateModelContext);

  $('wi-drawer-actions').innerHTML = `
    ${canMessage ? `<button id="btn-wi-start-dev" class="pt-btn pt-btn-primary pt-btn-sm" type="button">AI 开始开发</button>` : ''}
    <button id="btn-wi-edit" class="pt-btn pt-btn-sm" type="button">编辑</button>
    ${wi.category === 'Req' ? `<button id="btn-wi-create-subtask" class="pt-btn pt-btn-sm" type="button">+ 子任务</button>` : ''}
    <button id="btn-wi-create-mr" class="pt-btn pt-btn-sm" type="button">创建关联 MR</button>
    ${canUpdateCtx ? `<button id="btn-wi-attach" class="pt-btn pt-btn-sm" type="button">附加到对话</button>` : ''}
    ${wi.webUrl ? `<button id="btn-wi-open-web" class="pt-btn pt-btn-sm" type="button">云效 ${iconExternalLink(12)}</button>` : ''}
  `;

  $('wi-drawer-body').innerHTML = `
    <section id="wi-desc-card" class="pt-card">${skeletonHtml(2)}</section>
    <section id="wi-code-card" class="pt-card">
      <div class="pt-card-head"><h2>关联代码</h2><span id="wi-code-count" class="pt-range-note">加载中...</span></div>
      <div id="wi-code-list" class="pt-list-body">${skeletonHtml(2)}</div>
    </section>
    <section id="wi-comments-card" class="pt-card">${skeletonHtml(2)}</section>
  `;

  const formatRelatedCodeContext = () => {
    if (!relatedCodeItems.length) return '';
    const lines = relatedCodeItems.map((item) => {
      if (item.kind === 'mr') {
        const repoShort = item.repoName ? stripOrgPrefix(item.repoName, state.selectedOrgId) : '';
        const br = item.sourceBranch && item.targetBranch ? ` (${item.sourceBranch} -> ${item.targetBranch})` : '';
        return `- [MR !${item.localId}] ${item.title}${repoShort ? ` · ${repoShort}` : ''}${br} · ${item.state}`;
      }
      return `- [${item.kind}] ${item.title}`;
    });
    return `\n关联代码：\n${lines.join('\n')}\n`;
  };

  $('btn-wi-open-web')?.addEventListener('click', () => openExternal(fullDetail.webUrl || wi.webUrl));
  $('btn-wi-edit')?.addEventListener('click', () => {
    actions.openCreateTaskModal({
      editWorkitem: fullDetail,
      onSaved: (updated) => applyUpdatedDetail(updated),
    });
  });
  $('btn-wi-create-subtask')?.addEventListener('click', () => {
    actions.openCreateTaskModal({
      spaceId: fullDetail.spaceId || state.wiProjectId,
      parentWorkitem: {
        id: fullDetail.id,
        serialNumber: fullDetail.serialNumber || '',
        subject: fullDetail.subject || fullDetail.id,
      },
    });
  });
  $('btn-wi-create-mr')?.addEventListener('click', () => {
    actions.openCreateMrModal({
      title: fullDetail.serialNumber ? `feat(${fullDetail.serialNumber}): ${fullDetail.subject}` : fullDetail.subject,
      description: `关联工作项：${fullDetail.serialNumber || fullDetail.id} ${fullDetail.subject}${fullDetail.webUrl ? `\n${fullDetail.webUrl}` : ''}\n`,
      workitems: [
        {
          id: fullDetail.id,
          serialNumber: fullDetail.serialNumber || '',
          subject: fullDetail.subject || fullDetail.id,
        },
      ],
    });
  });
  $('btn-wi-start-dev')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      const descText = (fullDetail.description || '').slice(0, 3000) || '（无详细描述）';
      await sendAgentMessage(
        `请使用 yunxiao-projex-workitem 技能基于以下阿里云效${fullDetail.category === 'Task' ? '任务' : '需求'}开展分析与开发（分支名和后续 Codeup MR 请关联工作项编号 ${fullDetail.serialNumber || fullDetail.id}）：\n- 编号：${fullDetail.serialNumber || fullDetail.id}\n- 标题：${fullDetail.subject}\n- 类型：${fullDetail.workitemTypeName} · 当前状态：${fullDetail.statusName}\n- 负责人：${fullDetail.assignedToName || '未指派'}\n${fullDetail.webUrl ? `- 链接：${fullDetail.webUrl}\n` : ''}${formatRelatedCodeContext()}\n描述：\n${descText}`
      );
      flashButtonLabel(btn, '已发送 ✓');
    } catch (err) {
      showErrorNotice(`发送失败：${err.message}`);
    }
  });
  $('btn-wi-attach')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await attachAgentContext({
        id: `yunxiao-wi-${fullDetail.id}`,
        uri: fullDetail.webUrl || `yunxiao://workitem/${fullDetail.id}`,
        label: `${fullDetail.serialNumber || fullDetail.workitemTypeName}: ${fullDetail.subject.slice(0, 26)}`,
        text: `云效工作项上下文：\nserialNumber=${fullDetail.serialNumber}\nid=${fullDetail.id}\ncategory=${fullDetail.category}\nsubject=${fullDetail.subject}\nstatus=${fullDetail.statusName}\nassignedTo=${fullDetail.assignedToName}\nwebUrl=${fullDetail.webUrl}\n${formatRelatedCodeContext()}\n描述：\n${fullDetail.description || '(无)'}`,
      });
      flashButtonLabel(btn, '已附加 ✓');
    } catch (err) {
      showErrorNotice(`附加失败：${err.message}`);
    }
  });

  const renderRelatedCodeCard = (items, errorMsg = '') => {
    const countEl = $('wi-code-count');
    const listEl = $('wi-code-list');
    if (!countEl || !listEl) return;
    if (errorMsg) {
      countEl.textContent = '加载失败';
      listEl.innerHTML = `<div class="pt-prose-box pt-muted">${escapeHtml(errorMsg)}</div>`;
      return;
    }
    countEl.textContent = `${items.length} 条`;
    if (items.length === 0) {
      listEl.innerHTML = '<div class="pt-prose-box pt-muted">暂无关联代码（合并请求或分支）</div>';
      return;
    }
    listEl.innerHTML = items
      .map((item, idx) => {
        const cleanPath = stripOrgPrefix(item.repoName || '', state.selectedOrgId);
        const shortRepo = cleanPath ? cleanPath.split('/').pop() || cleanPath : '';
        const pillCls =
          item.state === 'merged'
            ? 'pt-pill pt-pill-merged'
            : item.state === 'closed'
              ? 'pt-pill pt-pill-closed'
              : item.state === 'opened'
                ? 'pt-pill pt-pill-open'
                : 'pt-chip-tag';
        const stateText =
          item.state === 'merged'
            ? '已合并'
            : item.state === 'closed'
              ? '已关闭'
              : item.state === 'opened'
                ? '开启中'
                : item.kind === 'branch'
                  ? '分支'
                  : item.kind === 'commit'
                    ? '提交'
                    : '关联';
        const clickable = Boolean(item.mr && !item.unresolved);
        return `
          <div class="pt-list-row ${clickable ? 'is-clickable' : ''}" ${clickable ? `data-wi-code-idx="${idx}"` : ''}>
            <div class="pt-row-left">
              ${mrIconSvg(item.state === 'unknown' ? 'opened' : item.state)}
              <div class="pt-row-content">
                <div class="pt-row-title" title="${escapeHtml(item.title)}">
                  ${item.kind === 'mr' ? `<span class="pt-id-num">!${escapeHtml(item.localId)}</span>` : ''}${escapeHtml(item.title)}
                </div>
                <div class="pt-row-sub">
                  <span class="${pillCls}">${stateText}</span>
                  ${shortRepo ? `<span class="pt-chip-tag" title="${escapeHtml(cleanPath)}">${escapeHtml(shortRepo)}</span>` : ''}
                  ${item.sourceBranch ? `<span class="pt-branch-tag">${escapeHtml(item.sourceBranch)}</span>` : ''}
                  ${item.sourceBranch && item.targetBranch ? `${iconArrowRight(11)}<span class="pt-branch-tag">${escapeHtml(item.targetBranch)}</span>` : ''}
                  ${item.authorName ? `<span>· ${escapeHtml(item.authorName)}</span>` : ''}
                  ${item.updatedAt || item.associatedAt ? `<span>· ${escapeHtml(formatRelativeTime(item.updatedAt || item.associatedAt))}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="pt-row-actions">
              ${item.webUrl ? `<button class="pt-ws-icon-btn" type="button" data-wi-code-open="${idx}" title="在 Codeup 打开" aria-label="在 Codeup 打开">${iconExternalLink(12)}</button>` : ''}
              ${
                clickable
                  ? `<svg class="pt-row-chevron" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-wi-code-open]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = items[Number(btn.dataset.wiCodeOpen)];
        if (item?.webUrl) openExternal(item.webUrl);
      });
    });

    listEl.querySelectorAll('[data-wi-code-idx]').forEach((row) => {
      row.addEventListener('click', () => {
        const item = items[Number(row.dataset.wiCodeIdx)];
        if (item?.mr) {
          actions.setActiveTab('pull-requests');
          actions.openMrDrawer(item.mr);
        }
      });
    });
  };

  // Load detail+comments and linked Codeup code in parallel
  const detailPromise = callTool('yunxiao_app_get_workitem', {
    orgId: state.selectedOrgId,
    workitemId: wi.id,
    category: wi.category,
  })
    .then((res) => {
      if (state.activeWorkitem?.id !== wi.id) return;
      fullDetail = res.detail || wi;
      fullComments = res.comments || [];
      state.activeWorkitem = fullDetail;
      renderWorkitemHeader(fullDetail, applyUpdatedDetail);

      const labelsHtml =
        fullDetail.labels?.length > 0
          ? `<div class="pt-toolbar" style="margin-top:6px;">${fullDetail.labels.map((l) => `<span class="pt-chip-tag">${escapeHtml(l)}</span>`).join('')}</div>`
          : '';

      const commentsHtml =
        fullComments.length > 0
          ? fullComments
              .map(
                (c) => `
                <div class="pt-comment-item">
                  <div class="pt-comment-head">
                    <strong>${escapeHtml(c.authorName)}</strong>
                    <span>${escapeHtml(formatRelativeTime(c.createdAt))}</span>
                  </div>
                  <div style="white-space:pre-wrap;font-size:12.5px;color:var(--pt-fg-sec);">${escapeHtml(c.content)}</div>
                </div>
              `
              )
              .join('')
          : '<div class="pt-prose-box pt-muted">暂无评论讨论</div>';

      const descCard = $('wi-desc-card');
      if (descCard) {
        descCard.innerHTML = `
          <div class="pt-card-head"><h2>${fullDetail.category === 'Task' ? '任务' : '需求'}描述</h2></div>
          <div class="pt-prose-box">${renderSimpleMarkdown(fullDetail.description)}${labelsHtml}</div>
        `;
      }
      const commentsCard = $('wi-comments-card');
      if (commentsCard) {
        commentsCard.innerHTML = `
          <div class="pt-card-head"><h2>评论讨论</h2><span class="pt-range-note">${fullComments.length} 条</span></div>
          <div class="pt-list-body">${commentsHtml}</div>
        `;
      }
    })
    .catch((err) => {
      if (state.activeWorkitem?.id !== wi.id) return;
      const descCard = $('wi-desc-card');
      if (descCard) {
        descCard.innerHTML = `<div class="pt-alert is-error">${escapeHtml(err.message)}</div>`;
      }
    });

  const codePromise = callTool('yunxiao_app_list_workitem_code', {
    orgId: state.selectedOrgId,
    workitemId: wi.id,
  })
    .then((res) => {
      if (state.activeWorkitem?.id !== wi.id) return;
      relatedCodeItems = res.relatedCode || [];
      renderRelatedCodeCard(relatedCodeItems);
    })
    .catch((err) => {
      if (state.activeWorkitem?.id !== wi.id) return;
      renderRelatedCodeCard([], err.message);
    });

  await Promise.all([detailPromise, codePromise]);
}
