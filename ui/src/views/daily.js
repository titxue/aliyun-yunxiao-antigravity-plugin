/**
 * Personal Daily Report dashboard, Chinese statutory holiday engine, full-sync & 1-click writers.
 */

import { $, actions, resolveMrRepoDisplay, state } from '../core/state.js';
import { callTool, isSidecarRuntime, startNewAgentConversation } from '../core/bridge.js';
import {
  escapeHtml,
  flashButtonLabel,
  formatLocalDate,
  formatRelativeTime,
  showErrorNotice,
  skeletonHtml,
  wiCategoryIconSvg,
  wiStatusPillClass,
} from '../core/utils.js';
import { renderNotConfiguredEmpty, renderPaginationBar } from '../components/pagination.js';

const DAILY_IGNORED_STORAGE_KEY = 'yunxiao_daily_ignored_dates_v1';

function expandDateRange(startIso, endIso) {
  const out = [];
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  const cur = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

// Official State Council statutory holidays (2025 - 2027)

const CN_HOLIDAYS = new Map([
  // 2025
  ['2025-01-01', '元旦'],
  ...expandDateRange('2025-01-28', '2025-02-04').map((d) => [d, '春节']),
  ...expandDateRange('2025-04-04', '2025-04-06').map((d) => [d, '清明节']),
  ...expandDateRange('2025-05-01', '2025-05-05').map((d) => [d, '劳动节']),
  ...expandDateRange('2025-05-31', '2025-06-02').map((d) => [d, '端午节']),
  ...expandDateRange('2025-10-01', '2025-10-08').map((d) => [d, '国庆中秋']),
  // 2026
  ...expandDateRange('2026-01-01', '2026-01-03').map((d) => [d, '元旦']),
  ...expandDateRange('2026-02-15', '2026-02-23').map((d) => [d, '春节']),
  ...expandDateRange('2026-04-04', '2026-04-06').map((d) => [d, '清明节']),
  ...expandDateRange('2026-05-01', '2026-05-05').map((d) => [d, '劳动节']),
  ...expandDateRange('2026-06-19', '2026-06-21').map((d) => [d, '端午节']),
  ...expandDateRange('2026-09-25', '2026-09-27').map((d) => [d, '中秋节']),
  ...expandDateRange('2026-10-01', '2026-10-07').map((d) => [d, '国庆节']),
  // 2027
  ...expandDateRange('2027-01-01', '2027-01-03').map((d) => [d, '元旦']),
  ...expandDateRange('2027-02-05', '2027-02-13').map((d) => [d, '春节']),
  ...expandDateRange('2027-04-03', '2027-04-05').map((d) => [d, '清明节']),
  ...expandDateRange('2027-05-01', '2027-05-05').map((d) => [d, '劳动节']),
  ['2027-06-09', '端午节'],
  ['2027-09-15', '中秋节'],
  ...expandDateRange('2027-10-01', '2027-10-07').map((d) => [d, '国庆节']),
]);

// Official weekend make-up workdays (2025 - 2027)

const CN_MAKEUP_WORKDAYS = new Set([
  '2025-01-26', '2025-02-08', '2025-04-27', '2025-09-28', '2025-10-11',
  '2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10',
  '2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09',
]);

export function loadDailyIgnoredDates() {
  try {
    const raw = localStorage.getItem(DAILY_IGNORED_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    state.dailyIgnoredDates = new Set(Array.isArray(arr) ? arr.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : []);
  } catch {
    state.dailyIgnoredDates = new Set();
  }
}

export function saveDailyIgnoredDates() {
  try {
    localStorage.setItem(DAILY_IGNORED_STORAGE_KEY, JSON.stringify([...state.dailyIgnoredDates]));
  } catch {
    // Ignore storage quota / sandbox restrictions
  }
}

function formatDateObjLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseIsoLocal(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getWeekdayLabel(iso) {
  const d = parseIsoLocal(iso);
  return `周${'日一二三四五六'[d.getDay()]}`;
}

function isRequiredWorkday(iso, includeMakeup = false) {
  if (CN_HOLIDAYS.has(iso)) return false;
  const dow = parseIsoLocal(iso).getDay();
  if (dow === 0 || dow === 6) {
    return Boolean(includeMakeup && CN_MAKEUP_WORKDAYS.has(iso));
  }
  return true;
}

function getDailyRangeBounds(rangeMode, earliestDate = '') {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = formatDateObjLocal(today);
  if (rangeMode === '30d') {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { startIso: formatDateObjLocal(start), endIso: todayIso, label: '近 30 天' };
  }
  if (rangeMode === 'prev-month') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = new Date(today.getFullYear(), today.getMonth(), 0);
    return { startIso: formatDateObjLocal(start), endIso: formatDateObjLocal(end), label: `${start.getMonth() + 1} 月` };
  }
  if (rangeMode === 'year') {
    const start = new Date(today.getFullYear(), 0, 1);
    return { startIso: formatDateObjLocal(start), endIso: todayIso, label: `${today.getFullYear()} 年` };
  }
  if (rangeMode === 'all') {
    const fallbackStart = `${today.getFullYear()}-01-01`;
    const startIso = earliestDate && earliestDate <= todayIso ? earliestDate : fallbackStart;
    return { startIso, endIso: todayIso, label: '全部历史' };
  }
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  return { startIso: formatDateObjLocal(start), endIso: todayIso, label: '本月' };
}

function extractTaskReportInfo(task) {
  const subj = String(task?.subject || '').trim();
  const isoMatch = subj.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (isoMatch) {
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return {
        date: `${isoMatch[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        explicit: true,
      };
    }
  }
  const mdMatch =
    subj.match(/(\d{1,2})[./月](\d{1,2})[日号]?\s*日报/) ||
    subj.match(/^(\d{1,2})[./月](\d{1,2})[日号]?$/);
  if (mdMatch) {
    const m = Number(mdMatch[1]);
    const d = Number(mdMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const refYear =
        (task?.planStartDate && task.planStartDate.slice(0, 4)) ||
        (task?.createdAt && task.createdAt.slice(0, 4)) ||
        String(new Date().getFullYear());
      return {
        date: `${refYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        explicit: true,
      };
    }
  }
  if (task?.planStartDate && (!task.planEndDate || task.planStartDate === task.planEndDate)) {
    return {
      date: task.planStartDate,
      explicit: /日报/.test(subj),
    };
  }
  return { date: '', explicit: false };
}

export function computeDailyStats(rangeMode) {
  const writtenByDate = new Map();
  let earliestRecordedDate = '';
  for (const t of state.dailyTasks) {
    const info = extractTaskReportInfo(t);
    if (!info.date) continue;
    if (!earliestRecordedDate || info.date < earliestRecordedDate) {
      earliestRecordedDate = info.date;
    }
    const prev = writtenByDate.get(info.date);
    // Explicit daily-report titles always take precedence over ordinary single-day tasks
    if (!prev || (info.explicit && !prev.explicit)) {
      writtenByDate.set(info.date, { task: t, explicit: info.explicit });
    }
  }

  const { startIso, endIso, label } = getDailyRangeBounds(rangeMode, earliestRecordedDate);
  const allDates = expandDateRange(startIso, endIso);
  const workdays = [];
  const missing = [];
  const ignoredInRange = [];
  const writtenInRange = [];

  for (const iso of allDates) {
    if (!isRequiredWorkday(iso, state.dailyIncludeMakeup)) continue;
    workdays.push(iso);
    if (writtenByDate.has(iso)) {
      writtenInRange.push({ date: iso, task: writtenByDate.get(iso).task });
    } else if (state.dailyIgnoredDates.has(iso)) {
      ignoredInRange.push(iso);
    } else {
      missing.push(iso);
    }
  }

  // Also include any task written on a non-workday within range so it shows in written list
  const writtenSet = new Set(writtenInRange.map((w) => w.date));
  for (const [dt, entry] of writtenByDate.entries()) {
    if (dt >= startIso && dt <= endIso && !writtenSet.has(dt)) {
      writtenInRange.push({ date: dt, task: entry.task });
    }
  }
  writtenInRange.sort((a, b) => b.date.localeCompare(a.date));
  missing.sort((a, b) => b.localeCompare(a));

  const todayIso = formatLocalDate(0);
  const todayTask = writtenByDate.get(todayIso)?.task || null;
  const todayHoliday = CN_HOLIDAYS.get(todayIso) || '';
  const todayIsWorkday = isRequiredWorkday(todayIso, state.dailyIncludeMakeup);

  return {
    startIso,
    endIso,
    label,
    workdays,
    missing,
    ignoredInRange,
    writtenInRange,
    todayIso,
    todayTask,
    todayHoliday,
    todayIsWorkday,
  };
}

export function updateDailyTabBadge() {
  const badge = $('tab-daily-count');
  if (!badge) return;
  if (!state.config?.configured || !state.user?.id) {
    badge.textContent = '0';
    badge.classList.remove('is-warn');
    return;
  }
  const monthStats = computeDailyStats('month');
  const count = monthStats.missing.length;
  badge.textContent = String(count);
  badge.classList.toggle('is-warn', count > 0);
}

export function renderDailyView() {
  updateDailyTabBadge();
  const missingEl = $('daily-missing-list');
  const writtenEl = $('daily-written-list');
  const ignoredBar = $('daily-ignored-bar');
  const todayBtn = $('btn-daily-write-today');
  const aiTodayBtn = $('btn-daily-ai-today');
  const fillAllBtn = $('btn-daily-fill-all');
  const canMessage = Boolean(
    state.capabilities?.message ||
      (isSidecarRuntime && typeof window.sidecar?.agent?.startConversation === 'function')
  );
  if (!missingEl || !writtenEl) return;

  if (!state.config?.configured || !state.selectedOrgId || !state.user?.id) {
    renderNotConfiguredEmpty(missingEl);
    writtenEl.innerHTML = '';
    ignoredBar.hidden = true;
    fillAllBtn.hidden = true;
    todayBtn.disabled = true;
    if (aiTodayBtn) aiTodayBtn.hidden = true;
    renderPaginationBar('daily-missing-pagination', null, () => {});
    renderPaginationBar('daily-written-pagination', null, () => {});
    return;
  }

  if (state.loading.daily) {
    missingEl.innerHTML = skeletonHtml(3);
    writtenEl.innerHTML = skeletonHtml(3);
    fillAllBtn.hidden = true;
    if (aiTodayBtn) aiTodayBtn.disabled = true;
    renderPaginationBar('daily-missing-pagination', null, () => {});
    renderPaginationBar('daily-written-pagination', null, () => {});
    return;
  }

  const stats = computeDailyStats(state.dailyRange);
  const perPage = state.dailyPerPage;

  // Update 3-card metrics
  const todayDot = $('daily-metric-today-dot');
  const todayVal = $('daily-metric-today');
  $('daily-metric-today-label').textContent = `今日 · ${stats.todayIso.slice(5)} ${getWeekdayLabel(stats.todayIso)}`;
  if (stats.todayTask) {
    todayVal.textContent = '已写';
    todayDot.className = 'pt-metric-dot open';
  } else if (!stats.todayIsWorkday) {
    todayVal.textContent = stats.todayHoliday ? `休 · ${stats.todayHoliday}` : '周末休';
    todayDot.className = 'pt-metric-dot info';
  } else {
    todayVal.textContent = '未写';
    todayDot.className = 'pt-metric-dot warn';
  }

  $('daily-metric-missing').textContent = String(stats.missing.length);
  $('daily-metric-missing-dot').className = stats.missing.length > 0 ? 'pt-metric-dot warn' : 'pt-metric-dot open';

  $('daily-metric-done-label').textContent = `${stats.label}已写（共 ${stats.workdays.length} 工作日）`;
  $('daily-metric-done').textContent = String(stats.writtenInRange.length);

  // Update primary Today buttons
  if (aiTodayBtn) {
    aiTodayBtn.hidden = !canMessage;
    aiTodayBtn.disabled = state.dailyBusy || !state.dailyProjectId;
    aiTodayBtn.textContent = stats.todayTask ? 'AI 补写今日正文' : 'AI 写今日日报';
  }
  if (stats.todayTask) {
    todayBtn.textContent = '今日已写 ✓';
    todayBtn.disabled = true;
    todayBtn.classList.remove('pt-btn-primary');
  } else {
    todayBtn.textContent = canMessage ? '快速写今日' : '一键写今日日报';
    todayBtn.disabled = state.dailyBusy || !state.dailyProjectId;
    todayBtn.classList.toggle('pt-btn-primary', !canMessage);
  }

  // Missing pagination
  const missingTotalPages = Math.max(1, Math.ceil(stats.missing.length / perPage));
  state.dailyMissingPage = Math.min(Math.max(1, state.dailyMissingPage), missingTotalPages);
  const missingPagination = {
    page: state.dailyMissingPage,
    perPage,
    total: stats.missing.length,
    totalPages: missingTotalPages,
    hasPrev: state.dailyMissingPage > 1,
    hasNext: state.dailyMissingPage < missingTotalPages,
  };
  const missingSlice = stats.missing.slice((state.dailyMissingPage - 1) * perPage, state.dailyMissingPage * perPage);

  // Update Missing Card
  $('daily-missing-heading').textContent = `${stats.label}空缺日报`;
  const rangeSpanHint = state.dailyRange === 'all' ? `${stats.startIso} 至今 · ` : '';
  $('daily-missing-sub').textContent =
    stats.missing.length > 0
      ? `${rangeSpanHint}共 ${stats.missing.length} 个工作日未写${missingTotalPages > 1 ? ` · 第 ${state.dailyMissingPage} / ${missingTotalPages} 页` : ' · 排除周六日与法定节假日'}`
      : `${rangeSpanHint}排除周六日与法定节假日`;

  if (stats.missing.length > 1) {
    fillAllBtn.hidden = false;
    fillAllBtn.disabled = state.dailyBusy;
    fillAllBtn.textContent = state.dailyFillAllArmed
      ? `确认补写 ${stats.missing.length} 天？`
      : `一键补齐全部 (${stats.missing.length})`;
  } else {
    fillAllBtn.hidden = true;
    state.dailyFillAllArmed = false;
  }

  if (stats.missing.length === 0) {
    missingEl.innerHTML = `
      <div class="pt-empty-state">
        <strong>${escapeHtml(stats.label)}工作日日报已全部完成</strong>
        <div class="pt-muted">本人规范：标题 YYYY-MM-DD · 预计工时 8h · 自动标记已完成</div>
      </div>
    `;
    renderPaginationBar('daily-missing-pagination', null, () => {});
  } else {
    missingEl.innerHTML = missingSlice
      .map((iso) => {
        const isToday = iso === stats.todayIso;
        const isMakeup = CN_MAKEUP_WORKDAYS.has(iso);
        return `
          <div class="pt-list-row">
            <div class="pt-row-left">
              <div class="pt-row-content">
                <div class="pt-row-title">
                  <span style="font-variant-numeric:tabular-nums;">${escapeHtml(iso)}</span>
                  <span class="pt-chip-tag" style="margin-left:6px;">${escapeHtml(getWeekdayLabel(iso))}</span>
                  ${isToday ? '<span class="pt-pill pt-pill-warn" style="margin-left:4px;">今天</span>' : ''}
                  ${isMakeup ? '<span class="pt-chip-tag" style="margin-left:4px;">调休补班</span>' : ''}
                </div>
                <div class="pt-row-sub">
                  <span>标题 ${escapeHtml(iso)} · 8h · 优先级 中 · 完成后自动标记已完成</span>
                </div>
              </div>
            </div>
            <div class="pt-row-actions">
              <button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-daily-ignore="${escapeHtml(iso)}" title="标记为请假/休假，暂不计入空缺">请假</button>
              ${canMessage ? `<button class="pt-btn pt-btn-sm ${isToday ? 'pt-btn-primary' : 'pt-btn-subtle'}" type="button" data-daily-ai="${escapeHtml(iso)}" ${state.dailyBusy ? 'disabled' : ''} title="自动采集当天 Codeup MR、Git 提交与 Projex 需求任务，由 AI 总结并直接写入云效">AI 写日报</button>` : ''}
              <button class="pt-btn pt-btn-sm ${!canMessage && isToday ? 'pt-btn-primary' : ''}" type="button" data-daily-write="${escapeHtml(iso)}" ${state.dailyBusy ? 'disabled' : ''}>${isToday ? '快速写' : '快速补写'}</button>
            </div>
          </div>
        `;
      })
      .join('');

    missingEl.querySelectorAll('[data-daily-ai]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void triggerAiDailyReport(btn.dataset.dailyAi, btn);
      });
    });
    missingEl.querySelectorAll('[data-daily-write]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void submitSingleDailyReport(btn.dataset.dailyWrite, btn);
      });
    });
    missingEl.querySelectorAll('[data-daily-ignore]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dailyIgnoredDates.add(btn.dataset.dailyIgnore);
        saveDailyIgnoredDates();
        renderDailyView();
      });
    });

    renderPaginationBar(
      'daily-missing-pagination',
      missingPagination,
      (p) => {
        state.dailyMissingPage = p;
        renderDailyView();
      },
      state.dailyBusy
    );
  }

  // Ignored/leave dates footer bar
  if (stats.ignoredInRange.length > 0) {
    ignoredBar.hidden = false;
    ignoredBar.innerHTML = `
      <span>已跳过 ${stats.ignoredInRange.length} 天请假/忽略：${escapeHtml(stats.ignoredInRange.join('、'))}</span>
      <button id="btn-daily-restore-ignored" class="pt-link-btn" type="button">恢复统计</button>
    `;
    $('btn-daily-restore-ignored')?.addEventListener('click', () => {
      for (const iso of stats.ignoredInRange) state.dailyIgnoredDates.delete(iso);
      saveDailyIgnoredDates();
      renderDailyView();
    });
  } else {
    ignoredBar.hidden = true;
  }

  // Written Daily Reports Card (paginated)
  const writtenTotalPages = Math.max(1, Math.ceil(stats.writtenInRange.length / perPage));
  state.dailyWrittenPage = Math.min(Math.max(1, state.dailyWrittenPage), writtenTotalPages);
  const writtenPagination = {
    page: state.dailyWrittenPage,
    perPage,
    total: stats.writtenInRange.length,
    totalPages: writtenTotalPages,
    hasPrev: state.dailyWrittenPage > 1,
    hasNext: state.dailyWrittenPage < writtenTotalPages,
  };
  const writtenSlice = stats.writtenInRange.slice(
    (state.dailyWrittenPage - 1) * perPage,
    state.dailyWrittenPage * perPage
  );

  const fetchedNote =
    state.dailyServerTotal > 0 ? ` · 已同步全量 ${state.dailyTasks.length} 条任务` : '';
  $('daily-written-sub').textContent =
    writtenTotalPages > 1
      ? `共 ${stats.writtenInRange.length} 条 · 第 ${state.dailyWrittenPage} / ${writtenTotalPages} 页${fetchedNote}`
      : `${stats.writtenInRange.length} 条${fetchedNote}`;

  if (stats.writtenInRange.length === 0) {
    writtenEl.innerHTML = `<div class="pt-prose-box pt-muted">${escapeHtml(stats.label)}暂无本人日报记录</div>`;
    renderPaginationBar('daily-written-pagination', null, () => {});
  } else {
    writtenEl.innerHTML = writtenSlice
      .map(({ date, task }, idx) => {
        const pillCls = wiStatusPillClass(task.statusTone).startsWith('pt-pill')
          ? `pt-pill ${wiStatusPillClass(task.statusTone)}`
          : 'pt-chip-tag';
        return `
          <div class="pt-list-row is-clickable" data-daily-open="${idx}">
            <div class="pt-row-left">
              ${wiCategoryIconSvg('Task', task.statusTone)}
              <div class="pt-row-content">
                <div class="pt-row-title">
                  ${task.serialNumber ? `<span class="pt-id-num">${escapeHtml(task.serialNumber)}</span>` : ''}${escapeHtml(task.subject)}
                </div>
                <div class="pt-row-sub">
                  <span class="${pillCls}">${escapeHtml(task.statusName)}</span>
                  <span class="pt-chip-tag">${escapeHtml(date)} ${escapeHtml(getWeekdayLabel(date))}</span>
                  ${task.estimatedHours ? `<span class="pt-chip-tag">${escapeHtml(task.estimatedHours)}h</span>` : ''}
                  ${task.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(task.updatedAt))}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="pt-row-actions">
              ${canMessage ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-daily-ai-written="${idx}" title="采集当天真实工作记录，由 AI 生成/更新这份日报正文">AI 补写</button>` : ''}
              <svg class="pt-row-chevron" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M6 3.5 10.5 8 6 12.5"/>
              </svg>
            </div>
          </div>
        `;
      })
      .join('');

    writtenEl.querySelectorAll('[data-daily-ai-written]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const entry = writtenSlice[Number(btn.dataset.dailyAiWritten)];
        if (entry?.date) {
          void triggerAiDailyReport(entry.date, btn, { existingTask: entry.task });
        }
      });
    });
    writtenEl.querySelectorAll('[data-daily-open]').forEach((row) => {
      row.addEventListener('click', () => {
        const entry = writtenSlice[Number(row.dataset.dailyOpen)];
        if (entry?.task) {
          actions.setActiveTab('workitems');
          actions.openWorkitemDrawer(entry.task);
        }
      });
    });

    renderPaginationBar(
      'daily-written-pagination',
      writtenPagination,
      (p) => {
        state.dailyWrittenPage = p;
        renderDailyView();
      },
      false,
      true
    );
  }
}

export async function loadDailyTasks() {
  if (!state.selectedOrgId || !state.dailyProjectId || !state.user?.id) return;
  const reqOrgId = state.selectedOrgId;
  const reqSpaceId = state.dailyProjectId;
  const reqUserId = state.user.id;
  state.loading.daily = true;
  state.dailyFillAllArmed = false;
  renderDailyView();
  try {
    const PER_PAGE = 100;
    const MAX_PAGES = 20;
    const firstRes = await callTool('yunxiao_app_list_workitems', {
      orgId: reqOrgId,
      spaceId: reqSpaceId,
      category: 'Task',
      scope: 'assigned',
      userId: reqUserId,
      page: 1,
      perPage: PER_PAGE,
    });
    const byId = new Map();
    const collect = (items) => {
      for (const item of items || []) {
        if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
      }
    };
    collect(firstRes.workitems);

    const p1Meta = firstRes.pagination || {};
    const totalPages = Number(p1Meta.totalPages) || 0;
    if (totalPages > 1) {
      const cap = Math.min(totalPages, MAX_PAGES);
      const remainingPages = [];
      for (let p = 2; p <= cap; p += 1) remainingPages.push(p);
      const CONCURRENCY = 4;
      for (let i = 0; i < remainingPages.length; i += CONCURRENCY) {
        const chunk = remainingPages.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
          chunk.map((pageNum) =>
            callTool('yunxiao_app_list_workitems', {
              orgId: reqOrgId,
              spaceId: reqSpaceId,
              category: 'Task',
              scope: 'assigned',
              userId: reqUserId,
              page: pageNum,
              perPage: PER_PAGE,
            })
          )
        );
        for (const r of results) collect(r.workitems);
      }
    } else if (p1Meta.hasNext) {
      let pageNum = 2;
      while (pageNum <= MAX_PAGES) {
        const nextRes = await callTool('yunxiao_app_list_workitems', {
          orgId: reqOrgId,
          spaceId: reqSpaceId,
          category: 'Task',
          scope: 'assigned',
          userId: reqUserId,
          page: pageNum,
          perPage: PER_PAGE,
        });
        collect(nextRes.workitems);
        if (!nextRes.pagination?.hasNext || (nextRes.workitems || []).length === 0) break;
        pageNum += 1;
      }
    }

    if (state.selectedOrgId === reqOrgId && state.dailyProjectId === reqSpaceId) {
      state.dailyTasks = [...byId.values()];
      state.dailyServerTotal = typeof p1Meta.total === 'number' ? p1Meta.total : state.dailyTasks.length;
    }
  } catch (err) {
    showErrorNotice(`加载本人日报失败：${err.message}`);
  } finally {
    state.loading.daily = false;
    renderDailyView();
  }
}

function formatDailyEvidenceForPrompt(evidence) {
  const sections = [];
  const mrs = evidence?.mrs || [];
  if (mrs.length > 0) {
    const lines = mrs.map((m) => {
      const repoDisp = resolveMrRepoDisplay(m);
      const st = m.state === 'merged' ? '已合并' : m.state === 'closed' ? '已关闭' : '开启中';
      return `- [${st}] ${repoDisp.shortName || m.repoName} !${m.localId}「${m.title}」(${m.sourceBranch} -> ${m.targetBranch})`;
    });
    sections.push(`### Codeup 当日 MR（${mrs.length} 条）\n${lines.join('\n')}`);
  }

  const commits = evidence?.gitCommits || [];
  if (commits.length > 0) {
    const lines = commits.slice(0, 35).map((c) => `- [${c.repo}] \`${c.hash}\` ${c.subject}`);
    sections.push(`### 本机 Git 仓库当日提交（${commits.length} 条）\n${lines.join('\n')}`);
  }

  const wis = evidence?.workitems || [];
  if (wis.length > 0) {
    const lines = wis.map(
      (w) =>
        `- [${w.category === 'Task' ? '任务' : '需求'} · ${w.statusName}] ${w.serialNumber ? `${w.serialNumber} ` : ''}${w.subject}`
    );
    sections.push(`### 云效 Projex 当日相关需求/任务（${wis.length} 条）\n${lines.join('\n')}`);
  }

  if (sections.length === 0) {
    return '（未自动检索到该日期的 Codeup MR、本机 Git 提交或 Projex 变更记录，请结合当前对话上下文补充或如实说明。）';
  }
  return sections.join('\n\n');
}

export async function triggerAiDailyReport(isoDate, triggerBtn = null, { existingTask = null } = {}) {
  if (!state.selectedOrgId || !state.dailyProjectId || !state.user?.id || !isoDate) return;
  const canStart = Boolean(
    state.capabilities?.message ||
      (isSidecarRuntime && typeof window.sidecar?.agent?.startConversation === 'function')
  );
  if (!canStart) {
    showErrorNotice('当前视图不支持启动 AI 会话，请在右侧云效面板中打开使用 AI 写日报。');
    return;
  }

  const origText = triggerBtn?.textContent || '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '采集中...';
  }

  try {
    const workspaceUris =
      isSidecarRuntime && typeof window.sidecar?.getWorkspaceUris === 'function'
        ? await Promise.race([
            window.sidecar.getWorkspaceUris().catch(() => []),
            new Promise((resolve) => setTimeout(() => resolve([]), 800)),
          ])
        : [];
    const evidence = await callTool('yunxiao_app_collect_daily_evidence', {
      orgId: state.selectedOrgId,
      spaceId: state.dailyProjectId,
      date: isoDate,
      userId: state.user.id,
      userName: state.user.name || state.user.username || '',
      userEmail: state.user.email || '',
      workspaceUris,
    });

    if (triggerBtn) {
      triggerBtn.textContent = '新建会话...';
    }

    const projectName =
      state.projects.find((p) => p.id === state.dailyProjectId)?.name || state.dailyProjectId;
    const evidenceBlock = formatDailyEvidenceForPrompt(evidence);
    const modeNote = existingTask
      ? `（该日期已有日报任务 ${existingTask.serialNumber || existingTask.id}，直接更新其 Markdown 正文内容即可）`
      : '（新建当日日报任务并自动标记为已完成）';

    const prompt = [
      `请基于以下 ${isoDate}（${getWeekdayLabel(isoDate)}）的真实工作记录，帮我撰写一份简洁、专业、真实的中文工作日报，并直接写入阿里云效 Projex ${modeNote}：`,
      '',
      `- 组织 ID：${state.selectedOrgId}`,
      `- 项目空间：${projectName}（spaceId: ${state.dailyProjectId}）`,
      `- 日报日期：${isoDate}`,
      `- 负责人：${state.user.name || state.user.username}（assignedTo: ${state.user.id}）`,
      '',
      '## 自动采集到的当日真实工作素材',
      evidenceBlock,
      '',
      '## 撰写与写入要求',
      '1. 请对以上素材去重归纳，不要编造未发生的事项，按以下结构化 Markdown 格式输出正文：',
      '   - `## 今日完成`（列出已合并 MR、已提交修复/功能与已完成任务）',
      '   - `## 进行中`（列出仍开启中的 MR 或未完成的需求/任务）',
      '   - `## 明日计划`（结合进行中事项给出 1–3 条简明下一步计划）',
      '2. 撰写完成后，请直接调用 `save_yunxiao_daily_report` MCP 工具（参数：`orgId`、`spaceId`、`date`、`assignedTo`、`description`、`hours: "8"`、`markDone: true`）将正文写入云效日报。',
      '3. 写入成功后，在对话中展示完整的日报正文与云效任务链接供我核对。',
    ].join('\n');

    const mode = await startNewAgentConversation(prompt, `云效日报 ${isoDate}`);
    if (triggerBtn) {
      triggerBtn.textContent = origText;
      triggerBtn.disabled = false;
      flashButtonLabel(triggerBtn, mode === 'new' ? '已开新会话 ✓' : '已交给 AI ✓', 2200);
    }
  } catch (err) {
    if (triggerBtn) {
      triggerBtn.textContent = origText;
      triggerBtn.disabled = false;
    }
    showErrorNotice(`触发 AI 写日报失败：${err.message}`);
  }
}

export async function submitSingleDailyReport(isoDate, triggerBtn = null) {
  if (!state.selectedOrgId || !state.dailyProjectId || !state.user?.id || !isoDate) return;
  if (state.dailyBusy) return;
  state.dailyBusy = true;
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = '创建中...';
  }
  try {
    const res = await callTool('yunxiao_app_create_daily_report', {
      orgId: state.selectedOrgId,
      spaceId: state.dailyProjectId,
      date: isoDate,
      assignedTo: state.user.id,
      hours: '8',
      markDone: true,
    });
    if (res?.workitem) {
      const idx = state.dailyTasks.findIndex((t) => t.id === res.workitem.id);
      if (idx >= 0) state.dailyTasks[idx] = res.workitem;
      else state.dailyTasks.unshift(res.workitem);
      if (state.wiProjectId === state.dailyProjectId && state.wiCategory === 'Task') {
        const wIdx = state.workitems.findIndex((t) => t.id === res.workitem.id);
        if (wIdx >= 0) state.workitems[wIdx] = res.workitem;
        else state.workitems.unshift(res.workitem);
        actions.renderWorkitemList();
      }
    }
  } catch (err) {
    showErrorNotice(`写入 ${isoDate} 日报失败：${err.message}`);
  } finally {
    state.dailyBusy = false;
    renderDailyView();
  }
}

let dailyFillAllArmTimer = null;

export async function submitBatchMissingDailyReports() {
  if (!state.selectedOrgId || !state.dailyProjectId || !state.user?.id) return;
  if (state.dailyBusy) return;
  const stats = computeDailyStats(state.dailyRange);
  const targets = [...stats.missing].reverse();
  if (targets.length === 0) return;

  // 2-click inline safety confirmation when bulk-filling > 10 days (e.g. in 本年 / 全部历史)
  if (targets.length > 10 && !state.dailyFillAllArmed) {
    state.dailyFillAllArmed = true;
    renderDailyView();
    if (dailyFillAllArmTimer) clearTimeout(dailyFillAllArmTimer);
    dailyFillAllArmTimer = setTimeout(() => {
      state.dailyFillAllArmed = false;
      renderDailyView();
    }, 4500);
    return;
  }
  state.dailyFillAllArmed = false;
  if (dailyFillAllArmTimer) {
    clearTimeout(dailyFillAllArmTimer);
    dailyFillAllArmTimer = null;
  }

  state.dailyBusy = true;
  const fillBtn = $('btn-daily-fill-all');
  if (fillBtn) fillBtn.disabled = true;

  try {
    for (let i = 0; i < targets.length; i += 1) {
      const iso = targets[i];
      if (fillBtn) fillBtn.textContent = `补写中 ${i + 1}/${targets.length}...`;
      const res = await callTool('yunxiao_app_create_daily_report', {
        orgId: state.selectedOrgId,
        spaceId: state.dailyProjectId,
        date: iso,
        assignedTo: state.user.id,
        hours: '8',
        markDone: true,
      });
      if (res?.workitem) {
        const idx = state.dailyTasks.findIndex((t) => t.id === res.workitem.id);
        if (idx >= 0) state.dailyTasks[idx] = res.workitem;
        else state.dailyTasks.unshift(res.workitem);
      }
    }
    if (state.wiProjectId === state.dailyProjectId && state.wiCategory === 'Task') {
      void actions.loadWorkitems();
    }
  } catch (err) {
    showErrorNotice(`批量补写中断：${err.message}`);
  } finally {
    state.dailyBusy = false;
    renderDailyView();
  }
}
