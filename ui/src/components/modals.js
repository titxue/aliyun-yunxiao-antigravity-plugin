/**
 * Create MR and Create/Edit Workitem (Task & Req) modal dialogs.
 */

import { $, actions, getRepoCatalog, state } from '../core/state.js';
import { callTool } from '../core/bridge.js';
import { escapeHtml, formatLocalDate, iconClose, renderSimpleMarkdown } from '../core/utils.js';
import { closeActivePtMenu, ptSelectControllers, refreshPtSelect } from './select.js';

export function renderNewMrLinkedChips() {
  const wrap = $('new-mr-linked-chips');
  const countEl = $('new-mr-wi-count');
  if (!wrap) return;
  const items = state.newMrWorkitems || [];
  if (countEl) countEl.textContent = items.length > 0 ? `已关联 ${items.length} 项` : '';
  if (items.length === 0) {
    wrap.hidden = true;
    wrap.innerHTML = '';
    return;
  }
  wrap.hidden = false;
  wrap.innerHTML = items
    .map(
      (w, idx) => `
      <span class="pt-linked-chip" title="${escapeHtml(`${w.serialNumber ? `${w.serialNumber} ` : ''}${w.subject}`)}">
        <span class="pt-linked-chip-label">${w.serialNumber ? `<strong>${escapeHtml(w.serialNumber)}</strong> ` : ''}${escapeHtml(w.subject)}</span>
        <button class="pt-linked-chip-rm" type="button" data-rm-new-mr-wi="${idx}" aria-label="移除关联">${iconClose(11)}</button>
      </span>
    `
    )
    .join('');

  wrap.querySelectorAll('[data-rm-new-mr-wi]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rmNewMrWi);
      state.newMrWorkitems.splice(idx, 1);
      renderNewMrLinkedChips();
    });
  });
}

export async function populateModalWorkitems(category = state.newMrWiCategory) {
  const picker = $('new-mr-workitem-picker');
  if (!picker || !state.selectedOrgId) return;
  state.newMrWiCategory = category;
  document.querySelectorAll('[data-new-mr-wi-cat]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.newMrWiCat === category));
  });

  if (!state.wiProjectId && state.projects.length === 0) {
    await actions.loadProjects().catch(() => {});
  }
  const spaceId = state.wiProjectId || state.projects[0]?.id || '';
  if (!spaceId) {
    picker.innerHTML = '<option value="">暂无可用云效项目</option>';
    refreshPtSelect(picker);
    return;
  }

  picker.innerHTML = '<option value="">加载工作项中...</option>';
  refreshPtSelect(picker);
  try {
    const res = await callTool('yunxiao_app_list_workitems', {
      orgId: state.selectedOrgId,
      spaceId,
      category,
      scope: 'all',
      perPage: 50,
    });
    state.newMrWiPool = res.workitems || [];
    const opts = state.newMrWiPool
      .map(
        (w) =>
          `<option value="${escapeHtml(w.id)}">${escapeHtml(`${w.serialNumber ? `${w.serialNumber} · ` : ''}${w.subject}`)}</option>`
      )
      .join('');
    picker.innerHTML = `<option value="">搜索并添加关联${category === 'Task' ? '任务' : '需求'}...</option>${opts}`;
    picker.value = '';
    refreshPtSelect(picker);
  } catch {
    picker.innerHTML = '<option value="">加载失败，可跳过或稍后重试</option>';
    refreshPtSelect(picker);
  }
}

export async function openCreateMrModal(prefill = {}) {
  if (!state.selectedOrgId) {
    actions.setActiveTab('settings');
    return;
  }
  if (getRepoCatalog().length === 0) {
    await actions.loadAllRepositoriesForDropdowns();
  }
  actions.syncRepoDropdowns();

  const repoSelect = $('new-mr-repo');
  const chosenRepoId = prefill.repoId || state.mrRepoFilter || state.branchRepoId || getRepoCatalog()[0]?.id || '';
  if (chosenRepoId) {
    repoSelect.value = chosenRepoId;
    refreshPtSelect(repoSelect);
  }

  $('create-mr-error').hidden = true;
  $('new-mr-title').value = prefill.title || '';
  $('new-mr-desc').value = prefill.description || '';
  state.newMrWorkitems = Array.isArray(prefill.workitems) ? [...prefill.workitems] : [];
  renderNewMrLinkedChips();
  setNewMrDescMode('edit');
  $('btn-ai-draft-mr').hidden = !state.capabilities?.message;

  const dialog = $('create-mr-modal');
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  await Promise.all([
    populateModalBranches(repoSelect.value, prefill.sourceBranch, prefill.targetBranch),
    populateModalWorkitems(state.newMrWiCategory),
  ]);
}

export function closeCreateMrModal() {
  closeActivePtMenu(false);
  const dialog = $('create-mr-modal');
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

export async function populateModalBranches(repoId, prefillSource = '', prefillTarget = '') {
  const srcEl = $('new-mr-source');
  const tgtEl = $('new-mr-target');
  if (!repoId) {
    srcEl.innerHTML = '';
    tgtEl.innerHTML = '';
    return;
  }
  srcEl.innerHTML = '<option value="">加载分支中...</option>';
  tgtEl.innerHTML = '<option value="">加载分支中...</option>';
  refreshPtSelect(srcEl);
  refreshPtSelect(tgtEl);
  try {
    const res = await callTool('yunxiao_app_list_branches', {
      orgId: state.selectedOrgId,
      repositoryId: repoId,
      perPage: 50,
    });
    const list = res.branches || [];
    const repo = getRepoCatalog().find((r) => r.id === repoId);
    const defaultTarget = prefillTarget || repo?.defaultBranch || 'master';
    const opts = list.map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join('');
    srcEl.innerHTML = opts;
    tgtEl.innerHTML = opts;
    if (prefillSource) srcEl.value = prefillSource;
    else {
      const nonDefault = list.find((b) => b.name !== defaultTarget);
      if (nonDefault) srcEl.value = nonDefault.name;
    }
    if (defaultTarget) tgtEl.value = defaultTarget;
    refreshPtSelect(srcEl);
    refreshPtSelect(tgtEl);
  } catch (err) {
    $('create-mr-error').textContent = `加载分支失败：${err.message}`;
    $('create-mr-error').hidden = false;
  }
}

export function setNewMrDescMode(mode) {
  const isPreview = mode === 'preview';
  document.querySelectorAll('[data-desc-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.descMode === mode));
  });
  $('new-mr-desc').hidden = isPreview;
  const previewEl = $('new-mr-desc-preview');
  previewEl.hidden = !isPreview;
  if (isPreview) {
    previewEl.innerHTML = renderSimpleMarkdown($('new-mr-desc').value);
  }
}

export function setNewTaskDescMode(mode) {
  const isPreview = mode === 'preview';
  document.querySelectorAll('[data-task-desc-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.taskDescMode === mode));
  });
  $('new-task-desc').hidden = isPreview;
  const previewEl = $('new-task-desc-preview');
  previewEl.hidden = !isPreview;
  if (isPreview) {
    previewEl.innerHTML = renderSimpleMarkdown($('new-task-desc').value);
  }
}

export function closeCreateTaskModal() {
  closeActivePtMenu(false);
  const dialog = $('create-task-modal');
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

export async function ensureOrgMembersLoaded() {
  if (!state.selectedOrgId) return [];
  if (state.orgMembersOrgId === state.selectedOrgId && state.orgMembers.length > 0) {
    return state.orgMembers;
  }
  try {
    const res = await callTool('yunxiao_app_list_org_members', {
      orgId: state.selectedOrgId,
      perPage: 100,
    });
    state.orgMembers = res.members || [];
    state.orgMembersOrgId = state.selectedOrgId;
  } catch {
    state.orgMembers = [];
  }
  return state.orgMembers;
}

export function renderTaskPriorityOptions(priorityField, preselectId = '') {
  const wrap = $('new-task-priority-wrap');
  const group = $('new-task-priority-group');
  const reqStar = $('new-task-priority-req');
  if (!priorityField || !priorityField.options?.length) {
    wrap.hidden = true;
    state.newTaskPriority = '';
    return;
  }
  wrap.hidden = false;
  reqStar.hidden = !priorityField.required;
  const defaultId =
    (preselectId && priorityField.options.some((o) => o.id === preselectId) ? preselectId : '') ||
    priorityField.defaultValue ||
    priorityField.options.find((o) => o.label === '中')?.id ||
    priorityField.options[0].id;
  state.newTaskPriority = defaultId;

  group.innerHTML = priorityField.options
    .map(
      (opt) =>
        `<button class="pt-price-mode-btn" type="button" data-task-priority="${escapeHtml(opt.id)}" aria-pressed="${String(opt.id === defaultId)}">${escapeHtml(opt.label)}</button>`
    )
    .join('');

  group.querySelectorAll('[data-task-priority]').forEach((btn) => {
    btn.addEventListener('click', () => {
      group.querySelectorAll('[data-task-priority]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      btn.setAttribute('aria-pressed', 'true');
      state.newTaskPriority = btn.dataset.taskPriority;
    });
  });
}

export async function populateTaskCreateMeta(spaceId, requestedTypeId = '', options = {}) {
  const { category = 'Task', editItem = null } = options;
  const errBox = $('create-task-error');
  const typeWrap = $('new-task-type-wrap');
  const typeSelect = $('new-task-type');
  const statusWrap = $('new-task-status-wrap');
  const statusSelect = $('new-task-status');
  const metaSec = $('new-task-meta-section');
  const sprintWrap = $('new-task-sprint-wrap');
  const sprintSelect = $('new-task-sprint');
  const hoursWrap = $('new-task-hours-wrap');
  const datesWrap = $('new-task-dates-wrap');
  const datesReq = $('new-task-dates-req');
  const submitBtn = $('btn-submit-task');

  state.taskCreateMeta = null;
  errBox.hidden = true;

  if (!spaceId || !state.selectedOrgId) return;

  try {
    const meta = await callTool('yunxiao_app_get_workitem_create_meta', {
      orgId: state.selectedOrgId,
      spaceId,
      category,
      workitemTypeId: requestedTypeId || undefined,
    });
    state.taskCreateMeta = meta;
    const types = meta.workitemTypes || [];
    if (types.length === 0) {
      typeWrap.hidden = true;
      statusWrap.hidden = true;
      metaSec.hidden = true;
      submitBtn.disabled = true;
      errBox.textContent = '当前项目未配置「任务」工作项类型，请切换到支持任务的项目（如技术部项目大盘）。';
      errBox.hidden = false;
      return;
    }

    submitBtn.disabled = false;
    metaSec.hidden = false;
    typeSelect.innerHTML = types.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
    typeSelect.value = meta.selectedTypeId || types[0].id;
    refreshPtSelect(typeSelect);
    typeWrap.hidden = Boolean(editItem) || types.length <= 1;

    const statuses = meta.statuses || [];
    if (editItem && statuses.length > 0) {
      statusWrap.hidden = false;
      statusSelect.innerHTML = statuses
        .map((st) => `<option value="${escapeHtml(st.id)}">${escapeHtml(st.name)}</option>`)
        .join('');
      if (editItem.statusId && statuses.some((st) => st.id === editItem.statusId)) {
        statusSelect.value = editItem.statusId;
      }
      refreshPtSelect(statusSelect);
      const wfKey = `${state.selectedOrgId}:${spaceId}:${meta.selectedTypeId || types[0].id}`;
      state.workflowCache.set(wfKey, statuses);
    } else {
      statusWrap.hidden = true;
    }

    const fields = meta.fields || {};
    renderTaskPriorityOptions(fields.priority, editItem?.priorityId || '');

    const hasDates = Boolean(fields.startDate || fields.endDate);
    datesWrap.hidden = !hasDates;
    if (hasDates) {
      datesReq.hidden = !(fields.startDate?.required || fields.endDate?.required);
      if (editItem) {
        $('new-task-start').value = editItem.planStartDate || '';
        $('new-task-end').value = editItem.planEndDate || '';
      } else {
        if (!$('new-task-start').value) $('new-task-start').value = formatLocalDate(0);
        if (!$('new-task-end').value) $('new-task-end').value = formatLocalDate(0);
      }
    }

    hoursWrap.hidden = !fields.estimatedHours;
    if (editItem && fields.estimatedHours) {
      $('new-task-hours').value = editItem.estimatedHours || '';
    }

    const sprints = meta.sprints || [];
    if (sprints.length > 0) {
      sprintWrap.hidden = false;
      sprintSelect.innerHTML =
        '<option value="">暂不指定迭代</option>' +
        sprints.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join('');
      sprintSelect.value = editItem?.sprintId || '';
      refreshPtSelect(sprintSelect);
    } else {
      sprintWrap.hidden = true;
    }
  } catch (err) {
    errBox.textContent = `加载字段配置失败：${err.message}`;
    errBox.hidden = false;
  }
}

export async function populateTaskParentReqs(spaceId, prefillParent = null) {
  const parentSelect = $('new-task-parent');
  if (!parentSelect || !spaceId || !state.selectedOrgId) return;
  parentSelect.innerHTML = '<option value="">加载父需求中...</option>';
  refreshPtSelect(parentSelect);
  try {
    const res = await callTool('yunxiao_app_list_workitems', {
      orgId: state.selectedOrgId,
      spaceId,
      category: 'Req',
      scope: 'all',
      perPage: 50,
    });
    const list = res.workitems || [];
    const items = [...list];
    if (prefillParent?.id && !items.some((r) => r.id === prefillParent.id)) {
      items.unshift(prefillParent);
    }
    parentSelect.innerHTML =
      '<option value="">不关联父需求</option>' +
      items
        .map(
          (r) =>
            `<option value="${escapeHtml(r.id)}">${escapeHtml(`${r.serialNumber ? `${r.serialNumber} · ` : ''}${r.subject}`)}</option>`
        )
        .join('');
    parentSelect.value = prefillParent?.id || '';
    refreshPtSelect(parentSelect);
  } catch {
    parentSelect.innerHTML = prefillParent?.id
      ? `<option value="">不关联父需求</option><option value="${escapeHtml(prefillParent.id)}">${escapeHtml(`${prefillParent.serialNumber ? `${prefillParent.serialNumber} · ` : ''}${prefillParent.subject}`)}</option>`
      : '<option value="">不关联父需求</option>';
    parentSelect.value = prefillParent?.id || '';
    refreshPtSelect(parentSelect);
  }
}

let editWorkitemOnSaved = null;

export async function openCreateTaskModal(prefill = {}) {
  if (!state.selectedOrgId) {
    actions.setActiveTab('settings');
    return;
  }
  if (state.projects.length === 0) {
    await actions.loadProjects();
  }

  const editItem = prefill.editWorkitem || null;
  state.editingWorkitem = editItem;
  editWorkitemOnSaved = typeof prefill.onSaved === 'function' ? prefill.onSaved : null;

  const projSelect = $('new-task-project');
  projSelect.innerHTML =
    state.projects.length > 0
      ? state.projects.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')
      : '<option value="">暂无项目</option>';
  const chosenSpaceId = editItem?.spaceId || prefill.spaceId || state.wiProjectId || state.projects[0]?.id || '';
  if (chosenSpaceId) projSelect.value = chosenSpaceId;
  projSelect.disabled = Boolean(editItem);
  const projTrigger = ptSelectControllers.get(projSelect)?.trigger;
  if (projTrigger) projTrigger.disabled = Boolean(editItem);
  refreshPtSelect(projSelect);

  const isReqEdit = editItem?.category === 'Req';
  $('create-task-modal-title').textContent = editItem
    ? `编辑${isReqEdit ? '需求' : '任务'}${editItem.serialNumber ? ` · ${editItem.serialNumber}` : ''}`
    : prefill.parentWorkitem
      ? '新建子任务'
      : '新建任务';
  $('btn-submit-task').textContent = editItem ? '保存修改' : '创建任务';
  $('new-task-parent-wrap').hidden = Boolean(editItem);
  $('new-task-status-wrap').hidden = !editItem;
  $('create-task-error').hidden = true;
  $('new-task-subject').value = editItem ? editItem.subject || '' : prefill.subject || '';
  $('new-task-desc').value = editItem ? editItem.description || '' : prefill.description || '';
  $('new-task-start').value = editItem ? editItem.planStartDate || '' : formatLocalDate(0);
  $('new-task-end').value = editItem ? editItem.planEndDate || '' : formatLocalDate(0);
  $('new-task-hours').value = editItem ? editItem.estimatedHours || '' : '';
  setNewTaskDescMode('edit');

  const dialog = $('create-task-modal');
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  const membersPromise = ensureOrgMembersLoaded().then((members) => {
    const assigneeSelect = $('new-task-assignee');
    const items = [...members];
    if (state.user?.id && !items.some((m) => m.id === state.user.id)) {
      items.unshift({ id: state.user.id, name: state.user.name || '本人' });
    }
    if (editItem?.assignedToId && !items.some((m) => m.id === editItem.assignedToId)) {
      items.unshift({ id: editItem.assignedToId, name: editItem.assignedToName || editItem.assignedToId });
    }
    assigneeSelect.innerHTML =
      items.length > 0
        ? items
            .map(
              (m) =>
                `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}${state.user?.id === m.id ? '（本人）' : ''}</option>`
            )
            .join('')
        : '<option value="">暂无成员</option>';
    const defaultAssignee = editItem?.assignedToId || prefill.assignedTo || state.user?.id || items[0]?.id || '';
    if (defaultAssignee) assigneeSelect.value = defaultAssignee;
    refreshPtSelect(assigneeSelect);
  });

  const metaPromise = populateTaskCreateMeta(chosenSpaceId, editItem?.workitemTypeId || '', {
    category: editItem?.category || 'Task',
    editItem,
  });

  const tasks = [membersPromise, metaPromise];
  if (!editItem) {
    tasks.push(populateTaskParentReqs(chosenSpaceId, prefill.parentWorkitem || null));
  }
  await Promise.all(tasks);
}

export function getEditWorkitemOnSaved() {
  return editWorkitemOnSaved;
}
