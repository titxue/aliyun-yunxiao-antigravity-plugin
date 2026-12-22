/**
 * Codeup Merge Requests list, cross-repo branch grouping, merge-gap checks & joint AI Review.
 */

import { $, actions, getRepoCatalog, resolveMrRepoDisplay, state } from '../core/state.js';
import { attachAgentContext, callTool, isSidecarRuntime, sendAgentMessage, startReviewConversation } from '../core/bridge.js';
import { escapeHtml, flashButtonLabel, formatRelativeTime, iconArrowRight, mrIconSvg, showErrorNotice, skeletonHtml } from '../core/utils.js';
import { renderNotConfiguredEmpty, renderPaginationBar } from '../components/pagination.js';

export function updateMetrics() {
  const wrap = $('mr-metrics');
  if (!state.user || !state.selectedOrgId) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  const mrTotal = state.mrPagination?.total ?? state.changeRequests.length;
  const repoTotal = state.allRepoTotal || state.repoPagination?.total || getRepoCatalog().length;
  $('metric-mr-total').textContent = String(mrTotal);
  $('metric-repo-total').textContent = String(repoTotal);
  const conflicts = state.changeRequests.filter((m) => m.hasConflict).length;
  $('metric-conflict-total').textContent = String(conflicts);
}

const GENERIC_BRANCH_NAMES = new Set([
  'main',
  'master',
  'prod',
  'production',
  'test',
  'testing',
  'stage',
  'staging',
  'pre',
  'preprod',
  'dev',
  'develop',
  'development',
  'release',
  'uat',
  'beta',
  'alpha',
  'hotfix',
  'trunk',
]);

export function isGroupableBranch(branch) {
  const b = String(branch || '').trim().toLowerCase();
  return Boolean(b && !GENERIC_BRANCH_NAMES.has(b));
}

export function renderReleaseStatusPill(summary) {
  if (!summary || summary.total === 0) return '';
  if (summary.status === 'partial_merged') {
    return `<span class="pt-pill pt-pill-warn" title="同分支有仓库已合并、有仓库仍开启，请注意防漏合">已合 ${summary.merged} / 未合 ${summary.opened} · 防漏合</span>`;
  }
  if (summary.status === 'has_conflict') {
    return `<span class="pt-pill pt-pill-closed">存在 ${summary.conflicts} 处冲突</span>`;
  }
  if (summary.status === 'all_merged') {
    return `<span class="pt-pill pt-pill-merged">全部已合并 (${summary.merged})</span>`;
  }
  if (summary.status === 'all_opened') {
    return `<span class="pt-pill pt-pill-open">待协同合并 (${summary.opened})</span>`;
  }
  return `<span class="pt-chip-tag">共 ${summary.total} 仓</span>`;
}

export function renderReleaseBarHtml(summary) {
  if (!summary || summary.total < 2) return '';
  const total = summary.total;
  const conflictCount = Math.min(summary.conflicts || 0, summary.opened || 0);
  const cleanOpened = Math.max(0, (summary.opened || 0) - conflictCount);
  const mergedPct = Math.round(((summary.merged || 0) / total) * 100);
  const openPct = Math.round((cleanOpened / total) * 100);
  const conflictPct = Math.round((conflictCount / total) * 100);
  const closedPct = Math.max(0, 100 - mergedPct - openPct - conflictPct);
  const parts = [];
  if (summary.merged > 0) parts.push(`已合并 ${summary.merged}`);
  if (summary.opened > 0) parts.push(`开启中 ${summary.opened}`);
  if (summary.conflicts > 0) parts.push(`冲突 ${summary.conflicts}`);
  if (summary.closed > 0) parts.push(`已关闭 ${summary.closed}`);
  return `
    <div class="pt-release-bar">
      <span style="white-space:nowrap;">上线合并进度：${escapeHtml(parts.join(' · '))}</span>
      <div class="pt-release-track" aria-hidden="true">
        ${mergedPct > 0 ? `<span class="pt-release-seg merged" style="width:${mergedPct}%"></span>` : ''}
        ${openPct > 0 ? `<span class="pt-release-seg opened" style="width:${openPct}%"></span>` : ''}
        ${conflictPct > 0 ? `<span class="pt-release-seg conflict" style="width:${conflictPct}%"></span>` : ''}
        ${closedPct > 0 ? `<span class="pt-release-seg closed" style="width:${closedPct}%"></span>` : ''}
      </div>
    </div>
  `;
}

export function buildJointGroupLines(items) {
  return (items || []).map((mr, i) => {
    const repoDisp = resolveMrRepoDisplay(mr);
    const st = mr.state === 'merged' ? '已合并' : mr.state === 'closed' ? '已关闭' : mr.hasConflict ? '开启中(有冲突)' : '开启中';
    return `${i + 1}. [${st}] ${repoDisp.fullPath}（projectId: ${mr.projectId}）!${mr.localId}「${mr.title}」(${mr.sourceBranch} -> ${mr.targetBranch}${mr.authorName ? `, 作者: ${mr.authorName}` : ''})${mr.webUrl ? `\n   链接: ${mr.webUrl}` : ''}`;
  });
}

function buildJointReviewPrompt(group) {
  const orgId = group.items[0]?.organizationId || state.selectedOrgId;
  const summary = group.summary || {};
  const statusNote =
    summary.status === 'partial_merged'
      ? `注意防漏合：该分支已有 ${summary.merged} 个仓库合并，仍有 ${summary.opened} 个仓库开启中`
      : `共 ${group.items.length} 个仓库联动（开启中 ${summary.opened || 0} / 已合并 ${summary.merged || 0} / 冲突 ${summary.conflicts || 0}）`;
  const lines = buildJointGroupLines(group.items);
  return `请使用 yunxiao-codeup-review 技能的「跨仓库联合 Review（Step 4）」流程，对以下共享同一分支（${group.sourceBranch} -> ${group.targetBranch}）的跨仓库联动 MR 进行联合代码审查：\n- 组织 ID：${orgId}\n- 联动状态：${statusNote}\n\n涉及的合并请求：\n${lines.join('\n')}\n\n请拉取上述所有仓库 MR 的完整 Diff，先输出「跨仓联动总览表」并重点交叉核对：1) 上下游接口路径/入参/出参/字段枚举是否两边对齐；2) 是否有发版先后顺序或灰度兼容隐患；3) 防漏合与单仓回滚风险；4) 各仓库自身 Bug/边界问题。确认后再决定是否发布评论到 Codeup。`;
}

async function attachJointGroupContext(group) {
  const orgId = group.items[0]?.organizationId || state.selectedOrgId;
  const lines = buildJointGroupLines(group.items);
  await attachAgentContext({
    id: `codeup-group-${group.sourceBranch}-${group.targetBranch}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
    uri: `codeup://group/${encodeURIComponent(group.sourceBranch)}`,
    label: `跨仓联动 (${group.items.length} 仓): ${group.sourceBranch.slice(0, 24)}`,
    text: `阿里云效 Codeup 跨仓联动 MR 组：\norganizationId=${orgId}\nsourceBranch=${group.sourceBranch}\ntargetBranch=${group.targetBranch}\nstatus=${group.summary?.status || ''}\n\nMR 清单：\n${lines.join('\n')}`,
  });
}

function jointReviewOptions() {
  const options = [];
  if (state.capabilities?.newConversation) options.push(['new', '在新会话中评审']);
  if (state.capabilities?.message) options.push(['current', '在当前会话中评审']);
  if (state.capabilities?.updateModelContext) options.push(['attach', '仅附加上下文']);
  return options;
}

export function jointReviewHtml(index, count) {
  const options = jointReviewOptions();
  if (!options.length) return '';
  const [mode, title] = options[0];
  const label = mode === 'new' ? '联合 AI Review' : mode === 'current' ? '当前会话评审' : '仅附加上下文';
  const id = 'joint-menu-' + index;
  return `
    <div class="joint-review" data-joint-index="${index}">
      <button type="button" class="pt-btn pt-btn-sm pt-btn-subtle" data-review-mode="${mode}" title="${title}">${label} (${count} 仓)</button>
      ${options.length > 1 ? `
        <button type="button" class="pt-btn pt-btn-sm pt-btn-subtle joint-toggle" popovertarget="${id}" aria-label="选择联合评审方式">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
        </button>
        <div id="${id}" popover="auto" class="pt-dd-menu joint-menu">
          ${options.map(([value, text]) => `<button class="pt-dd-item" type="button" data-review-mode="${value}">${text}</button>`).join('')}
        </div>` : ''}
    </div>`;
}

export function bindJointReview(control, group) {
  if (!control || !group?.items?.length) return;
  const primary = control.querySelector('[data-review-mode]');
  const menu = control.querySelector('.joint-menu');
  menu?.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const rect = control.getBoundingClientRect();
    menu.style.right = Math.max(8, Math.min(innerWidth - rect.right, innerWidth - 188)) + 'px';
    const above = innerHeight - rect.bottom < 130 && rect.top > innerHeight - rect.bottom;
    menu.style.top = above ? 'auto' : rect.bottom + 5 + 'px';
    menu.style.bottom = above ? innerHeight - rect.top + 5 + 'px' : 'auto';
    menu.dataset.side = above ? 'top' : 'bottom';
  });
  control.addEventListener('click', async event => {
    const button = event.target.closest('[data-review-mode]');
    if (!button || primary.disabled) return;
    event.stopPropagation();
    if (menu?.matches(':popover-open')) menu.hidePopover();
    const mode = button.dataset.reviewMode;
    const toggle = control.querySelector('.joint-toggle');
    primary.disabled = true;
    if (toggle) toggle.disabled = true;
    try {
      if (mode === 'attach') {
        await attachJointGroupContext(group);
      } else {
        const message = buildJointReviewPrompt(group);
        if (mode === 'new') {
          await startReviewConversation(message, `联合评审 · ${group.sourceBranch} → ${group.targetBranch}`);
        } else {
          await sendAgentMessage(message);
        }
      }
      const feedback = { new: '已发起新会话', current: '已发送', attach: '已附加' };
      flashButtonLabel(primary, feedback[mode] + ' ✓');
    } catch (err) {
      primary.disabled = false;
      showErrorNotice(`联合评审操作失败：${err.message}`);
    } finally {
      if (toggle) toggle.disabled = false;
    }
  });
}

let pendingScrollGroupKey = '';

export function setMrViewMode(mode, { forceRefresh = false, focusGroupKey = '' } = {}) {
  const next = mode === 'grouped' ? 'grouped' : 'list';
  state.mrViewMode = next;
  pendingScrollGroupKey = focusGroupKey || '';
  document.querySelectorAll('[data-mr-view]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.mrView === next));
  });
  const flatCard = $('mr-flat-card');
  const groupedWrap = $('mr-grouped-wrap');
  if (flatCard) flatCard.hidden = next !== 'list';
  if (groupedWrap) groupedWrap.hidden = next !== 'grouped';

  if (next === 'grouped') {
    void loadMrGroups(forceRefresh);
  } else {
    renderMrList();
  }
}

export async function loadMrGroups(forceRefresh = false) {
  if (!state.selectedOrgId) return;
  state.mrGroupsPage = 1;
  state.loading.mrGroups = true;
  renderMrGroups();
  try {
    const uid = state.user?.id || '';
    const res = await callTool('yunxiao_app_list_mr_groups', {
      orgId: state.selectedOrgId,
      state: state.mrStateFilter,
      projectIds: state.mrRepoFilter || undefined,
      authorIds: state.mrScopeFilter === 'authored' && uid ? uid : undefined,
      reviewerIds: state.mrScopeFilter === 'reviewing' && (state.user?.name || uid) ? (state.user?.name || uid) : undefined,
      search: state.mrSearch || undefined,
      forceRefresh: Boolean(forceRefresh),
    });
    state.mrGroups = res.groups || [];
    state.mrGroupsSummary = res.summary || null;
  } catch (err) {
    showErrorNotice(`加载跨仓联动分组失败：${err.message}`);
  } finally {
    state.loading.mrGroups = false;
    renderMrGroups();
  }
}

export function renderMrGroups() {
  const listEl = $('mr-grouped-list');
  const summaryEl = $('mr-grouped-summary');
  const pagerCard = $('mr-grouped-pager-card');
  if (!listEl) return;

  if (!state.config?.configured || !state.selectedOrgId) {
    if (summaryEl) summaryEl.hidden = true;
    if (pagerCard) pagerCard.hidden = true;
    listEl.innerHTML = `<section class="pt-card"><div id="mr-group-unauth"></div></section>`;
    renderNotConfiguredEmpty($('mr-group-unauth'));
    return;
  }
  if (state.loading.mrGroups) {
    if (summaryEl) summaryEl.hidden = true;
    if (pagerCard) pagerCard.hidden = true;
    listEl.innerHTML = `<section class="pt-card">${skeletonHtml(4)}</section>`;
    return;
  }

  const groups = state.mrGroups || [];
  const meta = state.mrGroupsSummary || {};
  if (summaryEl) {
    summaryEl.hidden = false;
    const warnPart =
      meta.partialMergedGroups > 0
        ? ` · <span style="color:var(--pt-amber);font-weight:500;">${meta.partialMergedGroups} 组部分已合并（注意防漏合）</span>`
        : '';
    summaryEl.innerHTML = `
      <div style="min-width:0;">
        <span>已按同源分支聚合 <strong>${groups.length}</strong> 组跨仓变更（共 ${meta.totalMrsInGroups || 0} 个 MR）${warnPart}</span>
      </div>
      <button id="btn-mr-groups-refresh" class="pt-link-btn" type="button">重新扫描</button>
    `;
    $('btn-mr-groups-refresh')?.addEventListener('click', () => loadMrGroups(true));
  }

  if (groups.length === 0) {
    if (pagerCard) pagerCard.hidden = true;
    listEl.innerHTML = `
      <section class="pt-card">
        <div class="pt-empty-state">
          <strong>当前筛选下暂无跨仓库联动 MR</strong>
          <div class="pt-muted">当 ≥ 2 个仓库共享相同的功能分支与目标分支时，会自动归为一组；你也可以切回「列表」查看单仓 MR。</div>
        </div>
      </section>
    `;
    return;
  }

  // If jumped from a flat row badge, switch to the page containing that group
  const perPage = state.mrGroupsPerPage;
  if (pendingScrollGroupKey) {
    const foundIdx = groups.findIndex((g) => g.key === pendingScrollGroupKey);
    if (foundIdx >= 0) {
      state.mrGroupsPage = Math.floor(foundIdx / perPage) + 1;
    }
  }

  const totalPages = Math.max(1, Math.ceil(groups.length / perPage));
  state.mrGroupsPage = Math.min(Math.max(1, state.mrGroupsPage), totalPages);
  const start = (state.mrGroupsPage - 1) * perPage;
  const slice = groups.slice(start, start + perPage);

  listEl.innerHTML = slice
    .map((group, gIdx) => {
      const authorsText = group.authors?.length > 0 ? group.authors.slice(0, 3).join('、') : '';
      const rowsHtml = group.items
        .map((mr, mIdx) => {
          const repoDisp = resolveMrRepoDisplay(mr);
          const pillCls =
            mr.state === 'merged' ? 'pt-pill-merged' : mr.state === 'closed' ? 'pt-pill-closed' : 'pt-pill-open';
          const stateText = mr.state === 'merged' ? '已合并' : mr.state === 'closed' ? '已关闭' : '开启中';
          return `
            <div class="pt-list-row clickable" data-group-idx="${gIdx}" data-group-mr-idx="${mIdx}">
              <div class="pt-row-left">
                ${mrIconSvg(mr.state)}
                <div class="pt-row-content">
                  <div class="pt-row-title">
                    <span class="pt-id-num">!${escapeHtml(mr.localId)}</span>${escapeHtml(mr.title)}
                  </div>
                  <div class="pt-row-sub">
                    <span class="pt-pill ${pillCls}">${stateText}</span>
                    <span class="pt-chip-tag" title="${escapeHtml(repoDisp.fullPath)}">${escapeHtml(repoDisp.shortName)}</span>
                    ${mr.authorName ? `<span>· ${escapeHtml(mr.authorName)}</span>` : ''}
                    ${mr.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(mr.updatedAt))}</span>` : ''}
                    ${mr.hasConflict && mr.state === 'opened' ? `<span class="pt-pill pt-pill-closed">存在冲突</span>` : ''}
                  </div>
                </div>
              </div>
              <svg class="pt-drill-chev" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5"/>
              </svg>
            </div>
          `;
        })
        .join('');

      return `
        <section class="pt-card" data-group-key="${escapeHtml(group.key)}">
          <div class="pt-group-head">
            <div class="pt-group-head-main">
              <div class="pt-group-branch-row">
                <span class="pt-pill pt-pill-info">联动 ${group.summary.repoCount || group.items.length} 仓</span>
                <span class="pt-group-branch" title="${escapeHtml(group.sourceBranch)}">${escapeHtml(group.sourceBranch)}</span>
                ${iconArrowRight(11)}
                <span class="pt-branch-tag" title="${escapeHtml(group.targetBranch)}">${escapeHtml(group.targetBranch)}</span>
              </div>
              <div class="pt-row-sub" style="margin-top:0;">
                ${renderReleaseStatusPill(group.summary)}
                ${authorsText ? `<span>· ${escapeHtml(authorsText)}</span>` : ''}
                ${group.latestUpdatedAt ? `<span>· ${escapeHtml(formatRelativeTime(group.latestUpdatedAt))}</span>` : ''}
              </div>
            </div>
            ${jointReviewHtml(gIdx, group.items.length)}
          </div>
          ${renderReleaseBarHtml(group.summary)}
          <div class="pt-list-body">${rowsHtml}</div>
        </section>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-group-mr-idx]').forEach((row) => {
    row.addEventListener('click', () => {
      const group = slice[Number(row.dataset.groupIdx)];
      const mr = group?.items?.[Number(row.dataset.groupMrIdx)];
      if (mr) actions.openMrDrawer(mr);
    });
  });
  listEl.querySelectorAll('[data-joint-index]').forEach(control => {
    bindJointReview(control, slice[Number(control.dataset.jointIndex)]);
  });

  if (pagerCard) {
    pagerCard.hidden = totalPages <= 1;
    renderPaginationBar(
      'mr-grouped-pagination',
      {
        page: state.mrGroupsPage,
        perPage,
        total: groups.length,
        totalPages,
        hasPrev: state.mrGroupsPage > 1,
        hasNext: state.mrGroupsPage < totalPages,
      },
      (p) => {
        state.mrGroupsPage = p;
        renderMrGroups();
      },
      false
    );
  }

  if (pendingScrollGroupKey) {
    const targetCard = listEl.querySelector(`[data-group-key="${CSS.escape(pendingScrollGroupKey)}"]`);
    pendingScrollGroupKey = '';
    if (targetCard) {
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

export function renderMrList() {
  const flatCard = $('mr-flat-card');
  const groupedWrap = $('mr-grouped-wrap');
  if (flatCard) flatCard.hidden = state.mrViewMode !== 'list';
  if (groupedWrap) groupedWrap.hidden = state.mrViewMode !== 'grouped';

  const container = $('mr-list');
  const mrTotal = state.mrPagination?.total ?? state.changeRequests.length;
  $('tab-mr-count').textContent = String(mrTotal);
  updateMetrics();

  if (isSidecarRuntime && window.sidecar?.ui?.setTabTitle) {
    const count = state.mrStateFilter === 'opened' ? mrTotal : 0;
    window.sidecar.ui.setTabTitle(count > 0 ? `云效 Codeup (${count})` : '云效 Codeup');
  }

  if (state.mrViewMode === 'grouped') {
    renderMrGroups();
    return;
  }

  const headingMap = { opened: '开启中的合并请求', merged: '已合并的合并请求', closed: '已关闭的合并请求' };
  const scopePrefix =
    state.mrScopeFilter === 'authored'
      ? '我创建的 · '
      : state.mrScopeFilter === 'reviewing'
        ? '待我评审 · '
        : '';
  $('mr-card-heading').textContent = `${scopePrefix}${headingMap[state.mrStateFilter] || '合并请求'}`;
  $('mr-card-sub').textContent =
    state.mrPagination?.totalPages > 1
      ? `共 ${mrTotal} 条 · 第 ${state.mrPagination.page} / ${state.mrPagination.totalPages} 页`
      : `共 ${mrTotal} 条`;

  if (!state.config?.configured || !state.selectedOrgId) {
    renderNotConfiguredEmpty(container);
    renderPaginationBar('mr-pagination', null, () => {});
    return;
  }
  if (state.loading.mrs) {
    container.innerHTML = skeletonHtml(3);
    renderPaginationBar('mr-pagination', state.mrPagination, (p) => loadChangeRequests(p), true);
    return;
  }
  if (state.changeRequests.length === 0) {
    container.innerHTML = `
      <div class="pt-empty-state">
        <div class="pt-empty-icon">
          <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <circle cx="8" cy="8" r="5.5"/>
            <path d="M5.5 8.2 7.2 9.8 10.6 6.2"/>
          </svg>
        </div>
        <strong>暂无匹配的合并请求</strong>
        <div class="pt-muted">切换状态筛选，或点击右上角「新建 MR」。</div>
      </div>
    `;
    renderPaginationBar('mr-pagination', state.mrPagination, (p) => loadChangeRequests(p), false);
    return;
  }

  // Detect on-page multi-repo groups so users spot linked MRs even in flat list view
  const branchRepoMap = new Map();
  for (const mr of state.changeRequests) {
    if (!isGroupableBranch(mr.sourceBranch)) continue;
    const key = `${mr.sourceBranch}::${mr.targetBranch}`;
    if (!branchRepoMap.has(key)) branchRepoMap.set(key, new Set());
    branchRepoMap.get(key).add(String(mr.projectId || mr.repoName || mr.id));
  }

  container.innerHTML = state.changeRequests
    .map((mr, idx) => {
      const repoDisp = resolveMrRepoDisplay(mr);
      const groupKey = isGroupableBranch(mr.sourceBranch) ? `${mr.sourceBranch}::${mr.targetBranch}` : '';
      const linkedCount = groupKey ? branchRepoMap.get(groupKey)?.size || 0 : 0;
      return `
      <div class="pt-list-row clickable" data-mr-index="${idx}">
        <div class="pt-row-left">
          ${mrIconSvg(mr.state)}
          <div class="pt-row-content">
            <div class="pt-row-title">
              <span class="pt-id-num">!${escapeHtml(mr.localId)}</span>${escapeHtml(mr.title)}
            </div>
            <div class="pt-row-sub">
              <span class="pt-chip-tag" title="${escapeHtml(repoDisp.fullPath)}">${escapeHtml(repoDisp.shortName)}</span>
              ${linkedCount >= 2 ? `<button class="pt-pill pt-pill-info" type="button" data-jump-group="${escapeHtml(groupKey)}" title="点击切换到跨仓聚合视图查看同分支全部 ${linkedCount} 个仓库">联动 ${linkedCount} 仓</button>` : ''}
              <span class="mr-branches">
                <span class="pt-branch-tag" title="${escapeHtml(mr.sourceBranch)}">${escapeHtml(mr.sourceBranch)}</span>
                ${iconArrowRight(11)}
                <span class="pt-branch-tag" title="${escapeHtml(mr.targetBranch)}">${escapeHtml(mr.targetBranch)}</span>
              </span>
              ${mr.authorName ? `<span class="mr-author">${escapeHtml(mr.authorName)}</span>` : ''}
              ${mr.updatedAt ? `<span class="mr-updated">${escapeHtml(formatRelativeTime(mr.updatedAt))}</span>` : ''}
              ${mr.hasConflict ? `<span class="pt-pill pt-pill-closed">存在冲突</span>` : ''}
            </div>
          </div>
        </div>
        <svg class="pt-drill-chev" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 3.5 10.5 8 6 12.5"/>
        </svg>
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-jump-group]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMrViewMode('grouped', { focusGroupKey: btn.dataset.jumpGroup });
    });
  });

  container.querySelectorAll('[data-mr-index]').forEach((row) => {
    row.addEventListener('click', () => {
      const mr = state.changeRequests[Number(row.dataset.mrIndex)];
      if (mr) actions.openMrDrawer(mr);
    });
  });

  renderPaginationBar('mr-pagination', state.mrPagination, (p) => loadChangeRequests(p), false);
}

const MR_SWR_STORAGE_KEY = 'yunxiao_mr_list_swr_v1';
const MR_SWR_TTL_MS = 30_000;

function buildMrSwrKey(page) {
  return `${state.selectedOrgId || ''}::${state.mrStateFilter || 'opened'}::${state.mrScopeFilter || 'all'}::${state.mrRepoFilter || ''}::${page}`;
}

function readMrSwrSnapshot(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(MR_SWR_STORAGE_KEY) || '{}');
    const entry = raw?.[key];
    if (!entry || !Array.isArray(entry.list)) return null;
    if (Date.now() - Number(entry.savedAt || 0) > MR_SWR_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeMrSwrSnapshot(key, list, pagination) {
  try {
    const raw = JSON.parse(localStorage.getItem(MR_SWR_STORAGE_KEY) || '{}');
    raw[key] = { savedAt: Date.now(), list, pagination };
    const keys = Object.keys(raw);
    if (keys.length > 8) {
      keys
        .sort((a, b) => (raw[b]?.savedAt || 0) - (raw[a]?.savedAt || 0))
        .slice(8)
        .forEach((k) => delete raw[k]);
    }
    localStorage.setItem(MR_SWR_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearMrSwrSnapshot() {
  try {
    localStorage.removeItem(MR_SWR_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

let mrLoadSeq = 0;

export async function loadChangeRequests(page = 1, { forceRefresh = false } = {}) {
  if (!state.selectedOrgId) return;
  const targetPage = Math.max(1, Number(page) || 1);
  const reqSeq = ++mrLoadSeq;
  state.mrPage = targetPage;

  const canUseSwr = !forceRefresh && !state.mrSearch;
  const swrKey = canUseSwr ? buildMrSwrKey(targetPage) : '';
  const snapshot = swrKey ? readMrSwrSnapshot(swrKey) : null;

  if (snapshot) {
    // Instant 0ms render from 30s SWR snapshot while revalidating silently in background
    state.changeRequests = snapshot.list;
    state.mrPagination = snapshot.pagination || null;
    state.loading.mrs = false;
    renderMrList();
  } else {
    state.loading.mrs = true;
    renderMrList();
  }

  try {
    const uid = state.user?.id || '';
    const res = await callTool('yunxiao_app_list_change_requests', {
      orgId: state.selectedOrgId,
      projectIds: state.mrRepoFilter || undefined,
      authorIds: state.mrScopeFilter === 'authored' && uid ? uid : undefined,
      reviewerIds: state.mrScopeFilter === 'reviewing' && uid ? uid : undefined,
      state: state.mrStateFilter,
      search: state.mrSearch || undefined,
      page: targetPage,
      perPage: state.mrPerPage,
      forceRefresh: forceRefresh || undefined,
    });
    if (reqSeq !== mrLoadSeq) return;
    let list = res.changeRequests || [];
    // Client-side guard in case an older background Sidecar process has not restarted yet
    if (state.mrScopeFilter === 'authored' && (uid || state.user?.name)) {
      list = list.filter(
        (mr) =>
          (uid && String(mr.authorId) === String(uid)) ||
          (state.user?.name && mr.authorName === state.user.name)
      );
    } else if (state.mrScopeFilter === 'reviewing' && state.user?.name) {
      list = list.filter(
        (mr) =>
          Array.isArray(mr.reviewers) &&
          mr.reviewers.some((r) => r.name === state.user.name)
      );
    }
    state.changeRequests = list;
    state.mrPagination = res.pagination || null;
    if (swrKey) {
      writeMrSwrSnapshot(swrKey, list, state.mrPagination);
    }
    // Record user's own MR repos opportunistically
    if (uid) {
      for (const mr of state.changeRequests) {
        if (mr.projectId && (String(mr.authorId) === String(uid) || mr.authorName === state.user?.name)) {
          state.myRelatedRepoIds.add(String(mr.projectId));
        }
      }
    }
  } catch (err) {
    if (!snapshot) {
      showErrorNotice(err.message);
    }
  } finally {
    if (reqSeq === mrLoadSeq) {
      state.loading.mrs = false;
      renderMrList();
    }
  }
}
