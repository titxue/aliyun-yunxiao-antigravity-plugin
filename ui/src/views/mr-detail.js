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

import { closeActivePtMenu, enhancePtSelect, getActivePtMenu, refreshPtSelect } from '../components/select.js';
import { ensureOrgMembersLoaded } from '../components/modals.js';

export function closeMrDetail() {
  if (getActivePtMenu()?.selectEl.id === 'mr-reviewer-picker') closeActivePtMenu();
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

function fitReviewerAvatar(img) {
  if (!img.src.startsWith('data:image/jpeg;') || img.naturalWidth !== 200 || img.naturalHeight !== 200) return;
  const size = img.naturalWidth;
  const source = document.createElement('canvas');
  source.width = source.height = size;
  const ctx = source.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, size, size);
  const data = pixels.data;
  const queue = [];

  // Follow only near-white areas connected to the perimeter. Fade the JPEG
  // transition pixels, leaving interior highlights and dark contours intact.
  function visit(index) {
    const i = index * 4;
    if (data[i + 3] !== 255) return;
    const tone = Math.min(data[i], data[i + 1], data[i + 2] + 12);
    if (tone < 183) return;
    data[i + 3] = Math.max(0, (247 - tone) * 3.9);
    if (tone >= 221) queue.push(index);
  }
  for (let n = 0; n < size; n++) {
    visit(n);
    visit(n * size);
    visit((n + 1) * size - 1);
    visit((size - 1) * size + n);
  }
  if (queue.length < size * 3) return;
  for (const index of queue) {
    if (index % size) visit(index - 1);
    if (index % size !== size - 1) visit(index + 1);
    if (index >= size) visit(index - size);
    if (index < size * (size - 1)) visit(index + size);
  }
  if (queue.length > size * size * 0.95) return;
  ctx.putImageData(pixels, 0, 0);

  const result = document.createElement('canvas');
  result.width = result.height = Math.round((img.clientWidth || 22) * window.devicePixelRatio);
  const out = result.getContext('2d');
  out.imageSmoothingQuality = 'high';
  out.drawImage(source, 0, 0, result.width, result.height);
  img.replaceWith(result);
}

function reviewerHtml(reviewer) {
  const name = reviewer.name.trim() || '未知用户';
  const passed = reviewer.status === 'PASS';
  const rejected = reviewer.status === 'NOT_PASS';
  const status = passed ? '已通过' : rejected ? '不通过' : '待评审';
  const mark = passed ? 'M3 8l3 3 7-7' : rejected ? 'M4 4l8 8M12 4l-8 8' : 'M8 4v4l3 2';
  return `<span class="mr-reviewer" title="${escapeHtml(name)} · ${status}">
    <span class="mr-avatar">
      <span aria-hidden="true">${escapeHtml(Array.from(name)[0].toUpperCase())}</span>
      ${/^(https:\/\/|data:image\/jpeg;base64,)/i.test(reviewer.avatarUrl) ? `<img hidden data-src="${escapeHtml(reviewer.avatarUrl)}" alt="" referrerpolicy="no-referrer">` : ''}
      <svg class="mr-verdict ${passed ? 'passed' : rejected ? 'rejected' : ''}" role="img" aria-label="${status}" viewBox="0 0 16 16">
        <path d="${mark}" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </span>
    <span class="mr-reviewer-name">${escapeHtml(name)}</span>
  </span>`;
}

function bindMrActions(mr, detail) {
  const actions = $('mr-actions');
  const form = $('mr-action-form');
  const orgId = mr.organizationId || state.selectedOrgId;
  const identity = { orgId, repositoryId: mr.projectId, localId: mr.localId };
  const mine = detail.reviewers.find(r => r.userId === state.user?.id);
  const approved = mine?.status === 'PASS';
  const labels = { addReviewers: '添加评审人', approve: '通过评审', reject: '不通过', merge: '合并' };
  const refresh = async () => {
    const result = await callTool('yunxiao_app_get_change_request', identity);
    if (state.activeMr !== mr) return;
    const next = { ...mr, ...result.detail, projectId: mr.projectId, organizationId: orgId };
    const scrollTop = $('pt-content').scrollTop;
    const opening = openMrDrawer(next, result);
    $('pt-content').scrollTop = scrollTop;
    await opening;
  };
  const status = detail.canMerge ? '允许合并' : detail.hasConflict ? '存在代码冲突' :
    !detail.requirementsPassed ? '合并条件未满足' : '等待云效合并检查';
  actions.innerHTML = `
    ${detail.state === 'opened' ? `
      <button type="button" class="pt-btn pt-btn-sm" data-action="addReviewers">＋ 添加评审人</button>
      <button type="button" class="pt-btn pt-btn-sm" data-action="reject">不通过</button>
      <button type="button" class="pt-btn pt-btn-sm" data-action="approve" ${approved ? 'disabled' : ''}>${approved ? '已通过' : '通过'}</button>
      <button type="button" class="pt-btn pt-btn-primary pt-btn-sm" data-action="merge" ${detail.canMerge ? '' : 'disabled'}>合并</button>
    ` : ''}
  `;
  if (detail.state === 'opened') {
    $('mr-merge-status').textContent = status;
    $('mr-merge-status').className = detail.canMerge ? 'pt-inline-status is-success' : 'pt-muted';
  }
  let action;
  actions.onclick = async event => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    action = button.dataset.action;
    form.hidden = true;
    const merge = action === 'merge';
    const adding = action === 'addReviewers';
    const heading = merge ? '合并到 ' + detail.targetBranch : labels[action];
    form.innerHTML = `
      ${adding ? `
        <select id="mr-reviewer-picker" aria-label="选择评审人" disabled><option value="">正在加载成员…</option></select>
        <div class="pt-linked-chips" hidden></div>
      ` : merge ? `
        <label>提交标题<input name="subject" class="pt-text-input" required maxlength="256" /></label>
        <label>提交信息<textarea name="message" class="pt-textarea" rows="3"></textarea></label>
        <label><input name="remove" type="checkbox"> 合并后删除源分支 ${escapeHtml(detail.sourceBranch)}</label>
      ` : `
        <label>评审意见（可选）<textarea name="comment" class="pt-textarea" rows="3"></textarea></label>
      `}
      <div class="pt-toolbar">
        <button type="button" class="pt-btn pt-btn-sm">取消</button>
        <button type="submit" class="pt-btn pt-btn-primary pt-btn-sm" ${adding ? 'disabled' : ''}>确认${escapeHtml(heading)}</button>
      </div>`;
    form.hidden = false;
    form.querySelector('[type=button]').onclick = () => { form.hidden = true; };
    if (merge) {
      form.elements.subject.value = `Merge #${mr.localId} into ${detail.targetBranch} from ${detail.sourceBranch}`;
      form.elements.message.value = detail.title;
    }
    if (adding) {
      const picker = $('mr-reviewer-picker');
      const chips = form.querySelector('.pt-linked-chips');
      enhancePtSelect(picker, { wrapClass: 'is-full', searchThreshold: 0 });
      const members = await ensureOrgMembersLoaded();
      if (!picker.isConnected) return;
      const available = members.filter(m => !detail.reviewers.some(r => r.userId === m.id));
      const selected = new Set();
      function renderPicker() {
        const remaining = available.filter(m => !selected.has(m.id));
        picker.disabled = !remaining.length;
        const empty = members.length ? '没有可添加的成员' : '未获取到组织成员，请检查权限';
        picker.replaceChildren(new Option(remaining.length ? '选择评审人，可搜索姓名或邮箱' : empty, ''));
        for (const member of remaining) {
          picker.add(new Option([member.name, member.email].filter(Boolean).join(' · '), member.id));
        }
        refreshPtSelect(picker);
        chips.hidden = !selected.size;
        chips.innerHTML = available.filter(m => selected.has(m.id)).map(m => `
          <span class="pt-linked-chip">
            <input type="hidden" name="member" value="${escapeHtml(m.id)}">
            <span class="pt-linked-chip-label">${escapeHtml(m.name)}</span>
            <button type="button" class="pt-linked-chip-rm" data-remove="${escapeHtml(m.id)}" aria-label="移除 ${escapeHtml(m.name)}">×</button>
          </span>`).join('');
        form.querySelector('[type=submit]').disabled = !selected.size;
      }
      picker.onchange = () => {
        if (picker.value) selected.add(picker.value);
        renderPicker();
      };
      chips.onclick = event => {
        const remove = event.target.closest('[data-remove]');
        if (remove) selected.delete(remove.dataset.remove);
        renderPicker();
      };
      renderPicker();
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.hidden || form.inert || state.activeMr !== mr) return;
    const data = new FormData(form);
    const args = { ...identity, action, expectedUpdate: detail.updatedAt, targetBranch: detail.targetBranch };
    if (action === 'merge') {
      if (!data.get('subject').trim()) return showErrorNotice('请填写提交标题。');
      args.mergeMessage = data.get('subject').trim() + '\n\n' + data.get('message').trim();
      args.removeSourceBranch = data.has('remove');
    } else if (action === 'addReviewers') {
      args.userIds = data.getAll('member');
      if (!args.userIds.length) return;
    } else {
      args.comment = data.get('comment');
    }
    form.inert = actions.inert = true;
    const submit = form.querySelector('[type=submit]');
    submit.textContent = '提交中…';
    submit.disabled = true;
    let submitted = false;
    try {
      const result = await callTool('yunxiao_app_mr_action', args);
      if (!result?.ok) throw new Error('请刷新详情核对操作结果。');
      submitted = true;
      if (state.activeMr !== mr) return;
      void actions.loadChangeRequests(state.mrPage);
      await refresh();
    } catch (err) {
      showErrorNotice((submitted ? '操作已提交，刷新失败：' : '') + err.message);
    } finally {
      form.inert = actions.inert = false;
      submit.textContent = '请刷新后再操作';
    }
  };
}

export async function openMrDrawer(mr, loadedDetail) {
  if (getActivePtMenu()?.selectEl.id === 'mr-reviewer-picker') closeActivePtMenu();
  $('mr-review').hidden = true;
  $('mr-review').replaceChildren();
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
  const stateLabel = mr.state === 'merged' ? '已合并' : mr.state === 'closed' ? '已关闭' :
    mr.rawState === 'TO_BE_MERGED' ? '待合并' : '开启中';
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
  const detailPromise = loadedDetail || callTool('yunxiao_app_get_change_request', {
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
        ? resolvedDetail.reviewers.map(reviewerHtml).join('')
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

    $('mr-review').innerHTML = `
      <div class="pt-row">
        <div class="pt-toolbar"><strong>评审人</strong>${reviewersHtml}</div>
        <div class="pt-toolbar"><span id="mr-merge-status"></span><div class="pt-toolbar" id="mr-actions"></div></div>
      </div>
      <form id="mr-action-form" class="pt-stack" hidden></form>`;
    $('mr-review').hidden = false;
    $('mr-review').querySelectorAll('.mr-avatar img').forEach(img => {
      img.onload = () => {
        img.previousElementSibling.hidden = true;
        img.hidden = false;
        fitReviewerAvatar(img);
      };
      img.src = img.dataset.src;
    });
    $('drawer-tab-overview').innerHTML = `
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

    bindMrActions(mr, resolvedDetail);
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
