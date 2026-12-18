/**
 * In-pane MR Detail view: overview, sibling cross-repo MRs, unified Diff & commit history.
 */

import { $, actions, resolveMrRepoDisplay, state } from '../core/state.js';
import { attachAgentContext, callTool, openExternal, sendAgentMessage } from '../core/bridge.js';
import {
  buildDiffMeterHtml,
  escapeHtml,
  flashButtonLabel,
  formatRelativeTime,
  mrIconSvg,
  renderSimpleMarkdown,
  renderUnifiedDiffTable,
  showErrorNotice,
  skeletonHtml,
  wiCategoryIconSvg,
} from '../core/utils.js';
import {
  attachJointGroupContext,
  isGroupableBranch,
  renderReleaseBarHtml,
  renderReleaseStatusPill,
  triggerJointAiReview,
} from './mr.js';

export function closeMrDetail() {
  $('mr-drawer').hidden = true;
  $('mr-list-pane').hidden = false;
  state.activeMr = null;
  state.activeMrDiffs = null;
  state.activeMrDiffFilter = '';
}

export function setActiveDetailTab(tabName) {
  state.activeDetailTab = tabName;
  document.querySelectorAll('.pt-detail-tab').forEach((btn) => {
    btn.setAttribute('aria-current', btn.dataset.detailTab === tabName ? 'page' : 'false');
  });
  for (const id of ['overview', 'diffs', 'commits']) {
    $(`drawer-tab-${id}`).hidden = id !== tabName;
  }
}

export function renderDiffTab() {
  const container = $('drawer-tab-diffs');
  if (state.loading.diffs) {
    container.innerHTML = `<section class="pt-card">${skeletonHtml(4)}</section>`;
    return;
  }
  if (!state.activeMrDiffs) {
    container.innerHTML = `<section class="pt-card"><div class="pt-empty-state"><strong>未能加载变更差异</strong></div></section>`;
    return;
  }
  if (state.activeMrDiffs.error) {
    container.innerHTML = `<div class="pt-alert is-error">${escapeHtml(state.activeMrDiffs.error)}</div>`;
    return;
  }

  const allDiffs = state.activeMrDiffs.diffs || [];
  const stats = state.activeMrDiffs.stats || { fileCount: allDiffs.length, additions: 0, deletions: 0 };
  const filter = state.activeMrDiffFilter.toLowerCase();
  const filtered = filter
    ? allDiffs.filter(
        (f) => f.newPath.toLowerCase().includes(filter) || f.oldPath.toLowerCase().includes(filter)
      )
    : allDiffs;

  const canMessage = Boolean(state.capabilities?.message);
  const mr = state.activeMr;
  const repoDisp = mr ? resolveMrRepoDisplay(mr) : { fullPath: '' };

  const filesHtml =
    filtered.length === 0
      ? `<section class="pt-card"><div class="pt-empty-state"><strong>${allDiffs.length === 0 ? '该 MR 暂无文件变更' : '无匹配的文件路径'}</strong></div></section>`
      : filtered
          .map((f, idx) => {
            const pathStr = f.newPath || f.oldPath;
            const slashIdx = pathStr.lastIndexOf('/');
            const dirPart = slashIdx >= 0 ? pathStr.slice(0, slashIdx + 1) : '';
            const namePart = slashIdx >= 0 ? pathStr.slice(slashIdx + 1) : pathStr;
            const statusPill = f.newFile
              ? '<span class="pt-pill pt-pill-open">新增</span>'
              : f.deletedFile
                ? '<span class="pt-pill pt-pill-closed">删除</span>'
                : f.renamedFile
                  ? '<span class="pt-pill pt-pill-merged">重命名</span>'
                  : '<span class="pt-chip-tag">修改</span>';
            const autoOpen = !f.isBinary && idx < 6 && (f.additions + f.deletions) <= 400;
            const bodyHtml = f.isBinary
              ? '<div class="pt-prose-box pt-muted">二进制文件暂不支持行内预览，可在 Codeup 页面查看。</div>'
              : renderUnifiedDiffTable(f.diff);

            return `
              <details class="pt-card pt-diff-file" ${autoOpen ? 'open' : ''}>
                <summary class="pt-diff-file-head">
                  <div class="pt-diff-file-left">
                    <svg class="pt-diff-chev" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M6 3.5 10.5 8 6 12.5"/>
                    </svg>
                    ${statusPill}
                    <span class="pt-diff-path" title="${escapeHtml(pathStr)}">
                      ${dirPart ? `<span class="pt-diff-dir">${escapeHtml(dirPart)}</span>` : ''}<span class="pt-diff-name">${escapeHtml(namePart)}</span>
                    </span>
                  </div>
                  <div class="pt-diff-file-right">
                    <span class="pt-stat-add">+${f.additions}</span>
                    <span class="pt-stat-del">-${f.deletions}</span>
                    ${buildDiffMeterHtml(f.additions, f.deletions)}
                    ${canMessage ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-review-file="${idx}" title="让 AI 重点审查该文件">AI 审查</button>` : ''}
                  </div>
                </summary>
                ${bodyHtml}
              </details>
            `;
          })
          .join('');

  container.innerHTML = `
    <div class="pt-toolbar">
      <div class="pt-search">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
          <circle cx="7.2" cy="7.2" r="4.8"/>
          <path d="m10.8 10.8 2.8 2.8"/>
        </svg>
        <input id="diff-file-search" type="search" value="${escapeHtml(state.activeMrDiffFilter)}" placeholder="按路径过滤 ${stats.fileCount} 个变更文件..." />
      </div>
      <button id="btn-expand-all-diffs" class="pt-btn pt-btn-sm pt-btn-ghost" type="button">全部展开</button>
      <button id="btn-collapse-all-diffs" class="pt-btn pt-btn-sm pt-btn-ghost" type="button">全部折叠</button>
    </div>
    ${filesHtml}
  `;

  $('diff-file-search')?.addEventListener('input', (e) => {
    state.activeMrDiffFilter = e.target.value.trim();
    const pos = e.target.selectionStart;
    renderDiffTab();
    const nextInput = $('diff-file-search');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  $('btn-expand-all-diffs')?.addEventListener('click', () => {
    container.querySelectorAll('details.pt-diff-file').forEach((d) => (d.open = true));
  });
  $('btn-collapse-all-diffs')?.addEventListener('click', () => {
    container.querySelectorAll('details.pt-diff-file').forEach((d) => (d.open = false));
  });

  container.querySelectorAll('[data-review-file]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const file = filtered[Number(btn.dataset.reviewFile)];
      if (!file || !mr) return;
      try {
        await sendAgentMessage(
          `请重点审查阿里云效 Codeup MR !${mr.localId}（${repoDisp.fullPath}）中的单个文件 \`${file.newPath || file.oldPath}\`（+${file.additions} / -${file.deletions}），指出潜在 Bug、边界问题和安全隐患：\n\n\`\`\`diff\n${(file.diff || '').slice(0, 6000)}\n\`\`\``
        );
        flashButtonLabel(btn, '已发送 ✓');
      } catch (err) {
        showErrorNotice(`发送失败：${err.message}`);
      }
    });
  });
}

export function renderCommitsTab() {
  const container = $('drawer-tab-commits');
  if (state.loading.diffs) {
    container.innerHTML = `<section class="pt-card">${skeletonHtml(3)}</section>`;
    return;
  }
  const commits = state.activeMrDiffs?.commits || [];
  if (commits.length === 0) {
    container.innerHTML = `<section class="pt-card"><div class="pt-empty-state"><strong>暂无提交记录</strong></div></section>`;
    return;
  }

  container.innerHTML = `
    <section class="pt-card">
      <div class="pt-card-head">
        <h2>提交时间线</h2>
        <span class="pt-range-note">共 ${commits.length} 次提交</span>
      </div>
      <div class="pt-trail">
        ${commits
          .map(
            (c) => `
            <div class="pt-trail-node">
              <span class="pt-trail-dot-wrap"><span class="pt-trail-dot"></span></span>
              <div class="pt-trail-main">
                <div class="pt-trail-title">${escapeHtml(c.title || '(无提交说明)')}</div>
                <div class="pt-trail-meta">
                  <code>${escapeHtml(c.shortId)}</code>
                  ${c.authorName ? `<span>${escapeHtml(c.authorName)}</span>` : ''}
                  ${c.committedDate ? `<span>· ${escapeHtml(formatRelativeTime(c.committedDate))}</span>` : ''}
                </div>
              </div>
            </div>
          `
          )
          .join('')}
      </div>
    </section>
  `;
}

export async function openMrDrawer(mr) {
  state.activeMr = mr;
  state.activeMrDiffs = null;
  state.activeMrDiffFilter = '';
  state.loading.diffs = true;
  $('mr-list-pane').hidden = true;
  $('mr-drawer').hidden = false;
  setActiveDetailTab('overview');

  $('detail-comment-count').textContent = String(mr.commentCount || 0);
  $('detail-file-count').textContent = '…';
  $('detail-commit-count').textContent = '…';
  $('drawer-stats-bar').hidden = true;

  const pillClass =
    mr.state === 'merged' ? 'pt-pill-merged' : mr.state === 'closed' ? 'pt-pill-closed' : 'pt-pill-open';
  const stateLabel = mr.state === 'merged' ? '已合并' : mr.state === 'closed' ? '已关闭' : '开启中';
  const repoDisp = resolveMrRepoDisplay(mr);

  $('drawer-title-wrap').innerHTML = `
    <div class="pt-detail-title"><span class="pt-id-num">!${escapeHtml(mr.localId)}</span>${escapeHtml(mr.title)}</div>
    <div class="pt-row-sub">
      <span class="pt-pill ${pillClass}">${stateLabel}</span>
      ${mr.hasConflict ? '<span class="pt-pill pt-pill-closed">存在冲突</span>' : ''}
      <span class="pt-chip-tag" title="${escapeHtml(repoDisp.fullPath)}">${escapeHtml(repoDisp.shortName)}</span>
      <span class="pt-branch-tag">${escapeHtml(mr.sourceBranch)}</span>
      <span>→</span>
      <span class="pt-branch-tag">${escapeHtml(mr.targetBranch)}</span>
      ${mr.authorName ? `<span>· ${escapeHtml(mr.authorName)}</span>` : ''}
      ${mr.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(mr.updatedAt))}</span>` : ''}
    </div>
  `;

  const canMessage = Boolean(state.capabilities?.message);
  const canUpdateCtx = Boolean(state.capabilities?.updateModelContext);

  $('drawer-actions').innerHTML = `
    ${canMessage ? `<button id="btn-ai-review" class="pt-btn pt-btn-primary pt-btn-sm" type="button">发起 AI Review</button>` : ''}
    ${canUpdateCtx ? `<button id="btn-attach-mr" class="pt-btn pt-btn-sm" type="button">附加到对话</button>` : ''}
    ${mr.webUrl ? `<button id="btn-open-mr-web" class="pt-btn pt-btn-sm" type="button">Codeup ↗</button>` : ''}
  `;

  $('btn-open-mr-web')?.addEventListener('click', () => openExternal(mr.webUrl));
  $('btn-ai-review')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await sendAgentMessage(
        `请使用 yunxiao-codeup-review 技能对以下阿里云效 Codeup 合并请求执行高信号智能 Code Review：\n- 组织 ID：${mr.organizationId || state.selectedOrgId}\n- 仓库：${repoDisp.fullPath}（projectId: ${mr.projectId}）\n- MR：!${mr.localId}「${mr.title}」\n- 分支：${mr.sourceBranch} -> ${mr.targetBranch}\n${mr.webUrl ? `- 链接：${mr.webUrl}` : ''}\n请先输出分级评审报告，确认后再决定是否发布评论到 Codeup。`
      );
      flashButtonLabel(btn, '已发送 ✓');
    } catch (err) {
      showErrorNotice(`发送失败：${err.message}`);
    }
  });

  $('btn-attach-mr')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    try {
      await attachAgentContext({
        id: `codeup-mr-${mr.projectId}-${mr.localId}`,
        uri: mr.webUrl || `codeup://${mr.projectId}/change/${mr.localId}`,
        label: `Codeup MR !${mr.localId}: ${mr.title.slice(0, 28)}`,
        text: `Codeup MR 上下文：\norganizationId=${mr.organizationId || state.selectedOrgId}\nrepositoryId=${mr.projectId}\nlocalId=${mr.localId}\ntitle=${mr.title}\nbranches=${mr.sourceBranch} -> ${mr.targetBranch}\nwebUrl=${mr.webUrl}\n\n描述：\n${mr.description || '(无)'}`,
      });
      flashButtonLabel(btn, '已附加 ✓');
    } catch (err) {
      showErrorNotice(`附加失败：${err.message}`);
    }
  });

  $('drawer-tab-overview').innerHTML = `<section class="pt-card">${skeletonHtml(3)}</section>`;
  renderDiffTab();
  renderCommitsTab();

  // Fetch MR details + comments and cross-repo sibling MRs in parallel
  const orgId = mr.organizationId || state.selectedOrgId;
  const detailPromise = callTool('yunxiao_app_get_change_request', {
    orgId,
    repositoryId: mr.projectId,
    localId: mr.localId,
  });
  const siblingsPromise = isGroupableBranch(mr.sourceBranch)
    ? callTool('yunxiao_app_find_branch_mrs', {
        orgId,
        sourceBranch: mr.sourceBranch,
        targetBranch: mr.targetBranch,
      }).catch(() => null)
    : Promise.resolve(null);

  const renderSiblingsCard = (sibRes) => {
    const card = $('mr-siblings-card');
    if (!card) return;
    const allItems = sibRes?.items || [];
    const others = allItems.filter(
      (item) => !(String(item.projectId) === String(mr.projectId) && String(item.localId) === String(mr.localId))
    );
    if (others.length === 0) {
      card.hidden = true;
      card.innerHTML = '';
      return;
    }
    const summary = sibRes.summary || {};
    const groupObj = {
      sourceBranch: mr.sourceBranch,
      targetBranch: mr.targetBranch,
      summary,
      items: allItems,
    };
    const rowsHtml = others
      .map((s, idx) => {
        const sRepo = resolveMrRepoDisplay(s);
        const sPill =
          s.state === 'merged' ? 'pt-pill-merged' : s.state === 'closed' ? 'pt-pill-closed' : 'pt-pill-open';
        const sText = s.state === 'merged' ? '已合并' : s.state === 'closed' ? '已关闭' : '开启中';
        return `
          <div class="pt-list-row clickable" data-sibling-mr-idx="${idx}">
            <div class="pt-row-left">
              ${mrIconSvg(s.state)}
              <div class="pt-row-content">
                <div class="pt-row-title">
                  <span class="pt-id-num">!${escapeHtml(s.localId)}</span>${escapeHtml(s.title)}
                </div>
                <div class="pt-row-sub">
                  <span class="pt-pill ${sPill}">${sText}</span>
                  <span class="pt-chip-tag" title="${escapeHtml(sRepo.fullPath)}">${escapeHtml(sRepo.shortName)}</span>
                  ${s.authorName ? `<span>· ${escapeHtml(s.authorName)}</span>` : ''}
                  ${s.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(s.updatedAt))}</span>` : ''}
                  ${s.hasConflict && s.state === 'opened' ? `<span class="pt-pill pt-pill-closed">存在冲突</span>` : ''}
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

    card.hidden = false;
    card.innerHTML = `
      <div class="pt-card-head">
        <div class="pt-toolbar" style="gap:6px;">
          <h2>同分支兄弟 MR</h2>
          <span class="pt-pill pt-pill-info">共 ${summary.repoCount || allItems.length} 仓</span>
          ${renderReleaseStatusPill(summary)}
        </div>
        <div class="pt-toolbar" style="gap:6px;">
          <button id="btn-sib-refresh" class="pt-btn pt-btn-sm pt-btn-ghost" type="button" title="强制重新扫描同分支各仓库最新合并状态">刷新</button>
          ${canMessage ? `<button id="btn-sib-joint-review" class="pt-btn pt-btn-sm pt-btn-subtle" type="button">联合 AI Review (${allItems.length} 仓)</button>` : ''}
          ${canUpdateCtx ? `<button id="btn-sib-attach-all" class="pt-btn pt-btn-sm pt-btn-ghost" type="button">全部附加</button>` : ''}
        </div>
      </div>
      ${renderReleaseBarHtml(summary)}
      <div class="pt-list-body">${rowsHtml}</div>
    `;

    $('btn-sib-refresh')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '扫描中...';
      try {
        const fresh = await callTool('yunxiao_app_find_branch_mrs', {
          orgId,
          sourceBranch: mr.sourceBranch,
          targetBranch: mr.targetBranch,
          forceRefresh: true,
        });
        if (state.activeMr === mr) renderSiblingsCard(fresh);
      } catch (err) {
        showErrorNotice(err.message);
      }
    });
    $('btn-sib-joint-review')?.addEventListener('click', (e) => {
      void triggerJointAiReview(groupObj, e.currentTarget);
    });
    $('btn-sib-attach-all')?.addEventListener('click', (e) => {
      void attachJointGroupContext(groupObj, e.currentTarget);
    });
    card.querySelectorAll('[data-sibling-mr-idx]').forEach((row) => {
      row.addEventListener('click', () => {
        const targetMr = others[Number(row.dataset.siblingMrIdx)];
        if (targetMr) openMrDrawer(targetMr);
      });
    });
  };

  let resolvedDetail = mr;
  try {
    const res = await detailPromise;
    if (state.activeMr !== mr) return;
    resolvedDetail = res.detail || mr;
    const comments = res.comments || [];
    $('detail-comment-count').textContent = String(comments.length);

    const reviewersHtml =
      resolvedDetail.reviewers?.length > 0
        ? resolvedDetail.reviewers
            .map(
              (r) =>
                `<span class="pt-chip-tag">${escapeHtml(r.name)} ${r.hasReviewed ? '<span style="color:var(--pt-green);margin-left:3px;">✓</span>' : '<span style="color:var(--pt-muted);margin-left:3px;">待审</span>'}</span>`
            )
            .join('')
        : '<span class="pt-muted">未指定评审人</span>';

    const commentsHtml =
      comments.length > 0
        ? comments
            .map(
              (c) => `
              <div class="pt-comment-item">
                <div class="pt-comment-head">
                  <strong>${escapeHtml(c.authorName)}</strong>
                  <span>${c.filePath ? `<code>${escapeHtml(c.filePath)}${c.lineNumber ? `:${c.lineNumber}` : ''}</code> · ` : ''}${escapeHtml(formatRelativeTime(c.createdAt))}</span>
                </div>
                <div style="white-space:pre-wrap;font-size:12.5px;color:var(--pt-fg-sec);">${escapeHtml(c.content)}</div>
              </div>
            `
            )
            .join('')
        : '<div class="pt-prose-box pt-muted">暂无评审评论</div>';

    const relatedWorkItems = resolvedDetail.relatedWorkItems || [];
    const mrEditUrl = resolvedDetail.webUrl || mr.webUrl || '';
    const relatedWiRowsHtml =
      relatedWorkItems.length > 0
        ? relatedWorkItems
            .map(
              (w, idx) => `
            <div class="pt-list-row is-clickable" data-mr-wi-idx="${idx}">
              <div class="pt-row-left">
                ${wiCategoryIconSvg(/任务|task/i.test(w.category) ? 'Task' : 'Req')}
                <div class="pt-row-content">
                  <div class="pt-row-title" title="${escapeHtml(w.subject)}">${escapeHtml(w.subject || w.id)}</div>
                  ${w.category ? `<div class="pt-row-sub"><span class="pt-chip-tag">${escapeHtml(w.category.split('-Project-')[0])}</span></div>` : ''}
                </div>
              </div>
              <svg class="pt-row-chevron" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5 10.5 8 6 12.5"/></svg>
            </div>
          `
            )
            .join('')
        : '<div class="pt-prose-box pt-muted">暂未关联需求或任务</div>';

    const relatedWiCardHtml = `
      <section class="pt-card">
        <div class="pt-card-head">
          <div class="pt-toolbar" style="gap:8px;">
            <h2>关联需求/任务</h2>
            <span class="pt-range-note">${relatedWorkItems.length} 项</span>
          </div>
          <div class="pt-toolbar" style="gap:6px;">
            <button id="btn-mr-refresh-links" class="pt-btn pt-btn-sm pt-btn-ghost" type="button" title="同步云效最新关联状态">刷新</button>
            ${mrEditUrl ? `<button id="btn-mr-edit-links" class="pt-btn pt-btn-sm" type="button" title="云效 OpenAPI 暂未开放修改已有 MR 关联项接口，点击前往 Codeup 页面直接修改">修改关联 ↗</button>` : ''}
          </div>
        </div>
        <div class="pt-list-body">${relatedWiRowsHtml}</div>
      </section>`;

    $('drawer-tab-overview').innerHTML = `
      <section class="pt-card">
        <div class="pt-card-head"><h2>评审人</h2><span class="pt-range-note">${resolvedDetail.reviewers?.length || 0} 人</span></div>
        <div class="pt-card-section"><div class="pt-toolbar">${reviewersHtml}</div></div>
      </section>
      <section id="mr-siblings-card" class="pt-card" hidden></section>
      ${relatedWiCardHtml}
      <section class="pt-card">
        <div class="pt-card-head"><h2>变更描述</h2></div>
        <div class="pt-prose-box">${renderSimpleMarkdown(resolvedDetail.description)}</div>
      </section>
      <section class="pt-card">
        <div class="pt-card-head"><h2>评审讨论</h2><span class="pt-range-note">${comments.length} 条</span></div>
        <div class="pt-list-body">${commentsHtml}</div>
      </section>
    `;

    siblingsPromise.then((sibRes) => {
      if (state.activeMr === mr && sibRes) {
        renderSiblingsCard(sibRes);
      }
    });

    $('btn-mr-edit-links')?.addEventListener('click', () => openExternal(mrEditUrl));
    $('btn-mr-refresh-links')?.addEventListener('click', () => openMrDrawer(mr));

    $('drawer-tab-overview')
      .querySelectorAll('[data-mr-wi-idx]')
      .forEach((row) => {
        row.addEventListener('click', () => {
          const item = relatedWorkItems[Number(row.dataset.mrWiIdx)];
          if (!item?.id) return;
          const cat = /任务|task/i.test(item.category) ? 'Task' : 'Req';
          actions.setActiveTab('workitems');
          actions.openWorkitemDrawer({
            id: item.id,
            serialNumber: '',
            subject: item.subject || item.id,
            description: '',
            category: cat,
            workitemTypeName: item.category ? item.category.split('-Project-')[0] : cat === 'Task' ? '任务' : '需求',
            statusName: '加载中',
            statusTone: 'open',
            spaceId: item.projectId || state.wiProjectId,
            webUrl: item.projectId
              ? `https://devops.aliyun.com/projex/project/${item.projectId}/${cat === 'Task' ? 'task' : 'req'}#${item.id}`
              : '',
          });
        });
      });
  } catch (err) {
    if (state.activeMr !== mr) return;
    $('drawer-tab-overview').innerHTML = `<div class="pt-alert is-error">${escapeHtml(err.message)}</div>`;
  }

  // Load diffs + commits
  try {
    const diffRes = await callTool('yunxiao_app_get_mr_diffs', {
      orgId,
      repositoryId: mr.projectId,
      localId: mr.localId,
      sourceBranch: resolvedDetail.sourceBranch || mr.sourceBranch,
      targetBranch: resolvedDetail.targetBranch || mr.targetBranch,
      sourceCommitId: resolvedDetail.sourceCommitId || undefined,
      targetCommitId: resolvedDetail.targetCommitId || undefined,
    });
    if (state.activeMr !== mr) return;
    state.activeMrDiffs = diffRes;
    const stats = diffRes.stats || { fileCount: 0, additions: 0, deletions: 0 };
    const commitCount = (diffRes.commits || []).length;
    $('detail-file-count').textContent = String(stats.fileCount);
    $('detail-commit-count').textContent = String(commitCount);

    const statsBar = $('drawer-stats-bar');
    statsBar.innerHTML = `
      <div class="pt-toolbar" style="gap:10px;">
        <span><strong>${stats.fileCount}</strong> 个变更文件</span>
        <span><strong>${commitCount}</strong> 次提交</span>
      </div>
      <div class="pt-toolbar" style="gap:6px;">
        <span class="pt-stat-add">+${stats.additions}</span>
        <span class="pt-stat-del">-${stats.deletions}</span>
        ${buildDiffMeterHtml(stats.additions, stats.deletions)}
      </div>
    `;
    statsBar.hidden = false;
  } catch (err) {
    if (state.activeMr !== mr) return;
    state.activeMrDiffs = { diffs: [], commits: [], error: err.message };
    $('detail-file-count').textContent = '!';
    $('detail-commit-count').textContent = '!';
  } finally {
    if (state.activeMr === mr) {
      state.loading.diffs = false;
      renderDiffTab();
      renderCommitsTab();
    }
  }
}
