import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const MR_TEMPLATE = `## 变更背景与目标
- 简要说明本次改动解决的问题或实现的需求。
- 关联工作项：

## 核心改动
- 

## 验证方式
- [ ] 本地自测 / 单元测试

## 风险与回滚说明
- 无破坏性变更，可直接回滚。`;

const state = {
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
  repoScopeFilter: 'all', // 'all' | 'mine'
  repoSearch: '',
  repoPage: 1,
  repoPerPage: 20,
  repoPagination: null,
  allRepositories: [],
  allRepoTotal: 0,
  myRelatedRepoIds: new Set(),
  myRelatedLoadedOrgId: '',
  branchRepoId: '',
  branchSearch: '',
  branchPage: 1,
  branchPerPage: 30,
  branchPagination: null,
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
  dailyServerTotal: 0,
  dailyMissingPage: 1,
  dailyWrittenPage: 1,
  dailyPerPage: 20,
  dailyFillAllArmed: false,
  dailyIgnoredDates: new Set(),
  dailyBusy: false,
  bootUiVersion: '',
  capabilities: {},
  loading: { mrs: false, mrGroups: false, repos: false, branches: false, diffs: false, projects: false, workitems: false, daily: false },
};

const isSidecarRuntime = typeof window !== 'undefined' && Boolean(window.sidecar);
const app = isSidecarRuntime ? null : new App({ name: 'aliyun-yunxiao-workbench', version: '1.0.0' }, {});

const $ = (id) => document.getElementById(id);

/* ==================== Powertools Custom Pill Select Popover ==================== */
const ptSelectControllers = new Map();
let activePtMenu = null;

function closeActivePtMenu(restoreFocus = false) {
  if (!activePtMenu) return;
  const { menu, trigger, cleanup } = activePtMenu;
  activePtMenu = null;
  trigger.setAttribute('aria-expanded', 'false');
  menu.remove();
  cleanup();
  if (restoreFocus) trigger.focus();
}

function enhancePtSelect(selectEl, options = {}) {
  if (!selectEl || ptSelectControllers.has(selectEl)) return;
  const {
    variant = 'pill', // 'pill' | 'field'
    wrapClass = '',
    placeholder = '请选择...',
    searchThreshold = 8,
  } = options;

  const wrap = document.createElement('div');
  wrap.className = `pt-dd-wrap ${wrapClass}`.trim();

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `pt-dd-trigger ${variant === 'field' ? 'is-field' : ''}`.trim();
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (selectEl.getAttribute('aria-label')) {
    trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label'));
  }

  const labelSpan = document.createElement('span');
  labelSpan.className = 'pt-dd-label';
  const chevSvg = document.createElement('span');
  chevSvg.className = 'pt-dd-chev';
  chevSvg.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.2 6.2 3.8 3.8 3.8-3.8"/></svg>`;
  trigger.append(labelSpan, chevSvg);

  selectEl.parentNode.insertBefore(wrap, selectEl);
  selectEl.classList.add('pt-native-select-sr');
  selectEl.tabIndex = -1;
  wrap.append(selectEl, trigger);

  const syncLabel = () => {
    const selectedOpt = selectEl.options[selectEl.selectedIndex];
    const text = selectedOpt?.textContent?.trim() || placeholder;
    labelSpan.textContent = text;
    labelSpan.title = text;
    labelSpan.classList.toggle('is-placeholder', !selectedOpt || selectedOpt.value === '');
    trigger.disabled = selectEl.disabled;
  };

  const openMenu = () => {
    if (activePtMenu?.selectEl === selectEl) {
      closeActivePtMenu(false);
      return;
    }
    closeActivePtMenu(false);

    const allOpts = Array.from(selectEl.options).map((opt) => ({
      value: opt.value,
      label: opt.textContent || '',
      disabled: opt.disabled,
    }));

    const menu = document.createElement('div');
    menu.className = 'pt-dd-menu';
    menu.setAttribute('role', 'listbox');

    let query = '';
    let activeIdx = Math.max(0, allOpts.findIndex((o) => o.value === selectEl.value));
    let filtered = allOpts;

    let searchInput = null;
    if (allOpts.length > searchThreshold) {
      const searchWrap = document.createElement('div');
      searchWrap.className = 'pt-dd-search-wrap';
      searchWrap.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.8"/><path d="m10.8 10.8 2.8 2.8"/></svg>`;
      searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'pt-dd-search-input';
      searchInput.placeholder = '过滤选项...';
      searchWrap.appendChild(searchInput);
      menu.appendChild(searchWrap);
    }

    const listEl = document.createElement('div');
    listEl.className = 'pt-dd-list';
    menu.appendChild(listEl);

    const selectOption = (opt) => {
      if (!opt || opt.disabled) return;
      const changed = selectEl.value !== opt.value;
      selectEl.value = opt.value;
      syncLabel();
      closeActivePtMenu(true);
      if (changed) {
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };

    const renderList = () => {
      const q = query.trim().toLowerCase();
      filtered = q ? allOpts.filter((o) => o.label.toLowerCase().includes(q)) : allOpts;
      if (activeIdx >= filtered.length) activeIdx = Math.max(0, filtered.length - 1);

      if (filtered.length === 0) {
        listEl.innerHTML = '<div class="pt-dd-empty">无匹配选项</div>';
        return;
      }

      listEl.innerHTML = filtered
        .map((o, idx) => {
          const isSelected = o.value === selectEl.value;
          const isActive = idx === activeIdx;
          return `
            <button type="button" role="option" class="pt-dd-item ${isActive ? 'is-active' : ''}" data-dd-idx="${idx}" aria-selected="${isSelected}" ${o.disabled ? 'disabled' : ''}>
              <span class="pt-dd-item-text" title="${escapeHtml(o.label)}">${escapeHtml(o.label)}</span>
              <svg class="pt-dd-check" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3.5 8.5 6.6 11.6 12.8 4.8"/>
              </svg>
            </button>
          `;
        })
        .join('');

      listEl.querySelectorAll('.pt-dd-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectOption(filtered[Number(btn.dataset.ddIdx)]);
        });
        btn.addEventListener('mouseenter', () => {
          activeIdx = Number(btn.dataset.ddIdx);
          listEl.querySelectorAll('.pt-dd-item').forEach((el, i) => el.classList.toggle('is-active', i === activeIdx));
        });
      });
    };

    const hostContainer = selectEl.closest('dialog') || document.body;
    hostContainer.appendChild(menu);
    renderList();

    const positionMenu = () => {
      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minW = Math.max(rect.width, 190);
      menu.style.minWidth = `${Math.min(minW, vw - 20)}px`;

      const menuRect = menu.getBoundingClientRect();
      const spaceBelow = vh - rect.bottom - 10;
      const spaceAbove = rect.top - 10;
      const openUp = spaceBelow < Math.min(menuRect.height, 240) && spaceAbove > spaceBelow;

      let left = rect.left;
      if (left + menuRect.width > vw - 10) {
        left = Math.max(10, rect.right - menuRect.width);
      }
      if (left < 10) left = 10;

      menu.style.left = `${Math.round(left)}px`;
      if (openUp) {
        menu.setAttribute('data-side', 'top');
        menu.style.top = `${Math.max(10, Math.round(rect.top - menuRect.height - 6))}px`;
      } else {
        menu.setAttribute('data-side', 'bottom');
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
      }
    };

    positionMenu();
    trigger.setAttribute('aria-expanded', 'true');

    // Scroll selected item into view
    const selBtn = listEl.querySelector('[aria-selected="true"]');
    selBtn?.scrollIntoView({ block: 'nearest' });

    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        query = e.target.value;
        activeIdx = 0;
        renderList();
      });
      requestAnimationFrame(() => searchInput.focus());
    }

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeActivePtMenu(true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (filtered.length > 0) {
          activeIdx = (activeIdx + 1) % filtered.length;
          renderList();
          listEl.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (filtered.length > 0) {
          activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
          renderList();
          listEl.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
        }
      } else if (e.key === 'Enter') {
        if (filtered[activeIdx]) {
          e.preventDefault();
          selectOption(filtered[activeIdx]);
        }
      }
    };

    const onPointerDown = (e) => {
      if (!menu.contains(e.target) && !trigger.contains(e.target)) {
        closeActivePtMenu(false);
      }
    };

    const onViewportChange = () => closeActivePtMenu(false);

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onViewportChange);

    activePtMenu = {
      selectEl,
      menu,
      trigger,
      cleanup: () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('resize', onViewportChange);
      },
    };
  };

  trigger.addEventListener('click', openMenu);
  selectEl.addEventListener('change', syncLabel);
  syncLabel();

  ptSelectControllers.set(selectEl, { syncLabel, wrap, trigger });
}

function refreshPtSelect(selectEl) {
  ptSelectControllers.get(selectEl)?.syncLabel();
}

function stripOrgPrefix(rawPath, orgId = '') {
  const str = String(rawPath || '').trim();
  if (!str) return '';
  if (orgId && str.startsWith(`${orgId}/`)) {
    return str.slice(orgId.length + 1);
  }
  return str.replace(/^[0-9a-f]{20,32}\//i, '');
}

function getRepoCatalog() {
  return state.allRepositories.length > 0 ? state.allRepositories : state.repositories;
}

function resolveMrRepoDisplay(mr) {
  const matched = getRepoCatalog().find((r) => String(r.id) === String(mr.projectId));
  if (matched) {
    const cleanPath = stripOrgPrefix(matched.pathWithNamespace || matched.name, state.selectedOrgId);
    const shortName = matched.name || cleanPath.split('/').pop() || cleanPath;
    return { shortName, fullPath: cleanPath };
  }
  const fallback = stripOrgPrefix(mr.repoName, state.selectedOrgId);
  return { shortName: fallback, fullPath: fallback };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatRelativeTime(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  return new Date(ts).toISOString().slice(0, 10);
}

let toastTimer = null;
function showErrorNotice(message) {
  const el = $('global-toast');
  el.className = 'pt-alert is-error';
  el.innerHTML = `<div class="pt-alert-row"><span>${escapeHtml(message)}</span><button class="pt-alert-close" type="button" aria-label="关闭提示">✕</button></div>`;
  el.querySelector('.pt-alert-close')?.addEventListener('click', () => {
    el.hidden = true;
  });
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 6000);
}

function flashButtonLabel(btn, tempText, durationMs = 1600) {
  if (!btn) return;
  const orig = btn.dataset.origLabel || btn.textContent;
  btn.dataset.origLabel = orig;
  btn.textContent = tempText;
  btn.disabled = true;
  setTimeout(() => {
    btn.textContent = orig;
    btn.disabled = false;
  }, durationMs);
}

/**
 * Lightweight, XSS-safe Markdown renderer for MR descriptions (headings, lists, checkboxes, code blocks, inline code).
 */
function renderSimpleMarkdown(md) {
  let raw = String(md ?? '');
  const trimmedRaw = raw.trim();
  if (trimmedRaw.startsWith('{') && trimmedRaw.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmedRaw);
      if (parsed && typeof parsed === 'object' && typeof parsed.htmlValue === 'string') {
        raw = parsed.htmlValue.replace(/<!--[\s\S]*?-->/g, '');
      }
    } catch {
      // keep raw
    }
  }
  if (!raw || !raw.trim()) {
    return '<span class="pt-muted">（作者未填写描述）</span>';
  }
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inCode = false;
  let codeLines = [];
  let inList = false;

  const formatInline = (text) => {
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000TOK${idx}\u0000`;
    };
    let s = escapeHtml(text);
    // Inline code first so URLs/asterisks inside backticks stay literal
    s = s.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));
    // Markdown links [label](https://...)
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
      stash(`<a href="${url}" class="pt-md-link" data-ext-link="${url}" title="${url}">${label}</a>`)
    );
    // Bare http(s) URLs
    s = s.replace(/(https?:\/\/[^\s<>"')\]，。；！？、]+)/g, (url) =>
      stash(`<a href="${url}" class="pt-md-link" data-ext-link="${url}" title="${url}">${url}</a>`)
    );
    // Bold
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return s.replace(/\u0000TOK(\d+)\u0000/g, (_, i) => tokens[Number(i)]);
  };

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      closeList();
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const tag = hMatch[1].length <= 2 ? 'h3' : 'h4';
      out.push(`<${tag}>${formatInline(hMatch[2])}</${tag}>`);
      continue;
    }
    const taskMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      const checked = taskMatch[1].toLowerCase() === 'x';
      out.push(
        `<li class="pt-task-li"><span style="color:${checked ? 'var(--pt-green)' : 'var(--pt-muted)'};">${checked ? '☑' : '☐'}</span><span>${formatInline(taskMatch[2])}</span></li>`
      );
      continue;
    }
    const liMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${formatInline(liMatch[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${formatInline(trimmed)}</p>`);
  }
  closeList();
  if (inCode && codeLines.length > 0) {
    out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  return out.join('');
}

function buildDiffMeterHtml(additions, deletions) {
  const total = additions + deletions;
  if (total === 0) return '';
  const pips = 5;
  const addPips = Math.round((additions / total) * pips);
  const delPips = Math.min(pips - addPips, deletions > 0 ? Math.max(1, Math.round((deletions / total) * pips)) : 0);
  const adjAdd = addPips + delPips > pips ? pips - delPips : addPips;
  const neutral = Math.max(0, pips - adjAdd - delPips);
  return `<span class="pt-diff-meter" aria-hidden="true">${'<span class="pt-diff-pip add"></span>'.repeat(adjAdd)}${'<span class="pt-diff-pip del"></span>'.repeat(delPips)}${'<span class="pt-diff-pip"></span>'.repeat(neutral)}</span>`;
}

function renderUnifiedDiffTable(diffText) {
  if (!diffText || !diffText.trim()) {
    return '<div class="pt-prose-box pt-muted">无文本差异内容。</div>';
  }
  const rawLines = diffText.replace(/\r\n/g, '\n').split('\n');
  const MAX_LINES = 600;
  const truncated = rawLines.length > MAX_LINES;
  const lines = truncated ? rawLines.slice(0, MAX_LINES) : rawLines;

  let oldLn = 0;
  let newLn = 0;
  const rows = [];

  for (const line of lines) {
    if (line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      continue;
    }
    const hunkMatch = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
    if (hunkMatch) {
      oldLn = Number(hunkMatch[1]);
      newLn = Number(hunkMatch[2]);
      rows.push(
        `<tr class="pt-diff-tr-hunk"><td class="pt-diff-ln">···</td><td class="pt-diff-ln">···</td><td class="pt-diff-sign"></td><td class="pt-diff-code">${escapeHtml(line)}</td></tr>`
      );
      continue;
    }
    if (line.startsWith('+')) {
      rows.push(
        `<tr class="pt-diff-tr-add"><td class="pt-diff-ln"></td><td class="pt-diff-ln">${newLn || ''}</td><td class="pt-diff-sign">+</td><td class="pt-diff-code">${escapeHtml(line.slice(1))}</td></tr>`
      );
      if (newLn > 0) newLn += 1;
      continue;
    }
    if (line.startsWith('-')) {
      rows.push(
        `<tr class="pt-diff-tr-del"><td class="pt-diff-ln">${oldLn || ''}</td><td class="pt-diff-ln"></td><td class="pt-diff-sign">-</td><td class="pt-diff-code">${escapeHtml(line.slice(1))}</td></tr>`
      );
      if (oldLn > 0) oldLn += 1;
      continue;
    }
    if (line.startsWith('\\')) {
      rows.push(
        `<tr class="pt-diff-tr-hunk"><td class="pt-diff-ln"></td><td class="pt-diff-ln"></td><td class="pt-diff-sign"></td><td class="pt-diff-code">${escapeHtml(line)}</td></tr>`
      );
      continue;
    }
    const content = line.startsWith(' ') ? line.slice(1) : line;
    rows.push(
      `<tr><td class="pt-diff-ln">${oldLn || ''}</td><td class="pt-diff-ln">${newLn || ''}</td><td class="pt-diff-sign"> </td><td class="pt-diff-code">${escapeHtml(content)}</td></tr>`
    );
    if (oldLn > 0) oldLn += 1;
    if (newLn > 0) newLn += 1;
  }

  return `
    <div class="pt-diff-scroll">
      <table class="pt-diff-table"><tbody>${rows.join('')}</tbody></table>
    </div>
    ${truncated ? `<div class="pt-prose-box pt-muted">已省略剩余 ${rawLines.length - MAX_LINES} 行差异，完整内容可在 Codeup 中查看。</div>` : ''}
  `;
}

function parseRgbFromCssColor(colorStr) {
  if (!colorStr || typeof colorStr !== 'string') return null;
  const rgbMatch = colorStr.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
  }
  const hexMatch = colorStr.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const h = hexMatch[1];
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return null;
}

function relativeLuminance([r, g, b]) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function syncHostThemePolarity(explicitTheme = '') {
  if (explicitTheme === 'dark' || explicitTheme === 'light') {
    document.documentElement.setAttribute('data-theme', explicitTheme);
    document.documentElement.style.colorScheme = explicitTheme;
    return;
  }
  const probe = document.createElement('div');
  probe.style.display = 'none';
  probe.style.backgroundColor = 'var(--background, var(--color-background-primary, #141416))';
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).backgroundColor;
  probe.remove();

  const rgb = parseRgbFromCssColor(computed);
  const mode = rgb ? (relativeLuminance(rgb) < 0.35 ? 'dark' : 'light') : 'dark';
  document.documentElement.setAttribute('data-theme', mode);
  document.documentElement.style.colorScheme = mode;
}

function applyTheme(ctx) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
    syncHostThemePolarity(ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
    if (!ctx.theme) syncHostThemePolarity();
  }
}

async function callTool(name, args = {}) {
  if (isSidecarRuntime) {
    const res = await window.sidecar.fetch(`/api/${name}`, {
      method: 'POST',
      body: JSON.stringify(args || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false || data?.error) {
      throw new Error(data?.error || `请求失败（HTTP ${res.status}）`);
    }
    return data;
  }

  const res = await app.callServerTool({ name, arguments: args });
  const data = res?.structuredContent;
  if (res?.isError || data?.ok === false) {
    const errMsg =
      data?.error ||
      res?.content?.find((c) => c.type === 'text')?.text ||
      `工具调用失败：${name}`;
    throw new Error(errMsg);
  }
  return data || {};
}

async function openExternal(url) {
  if (!url) return;
  try {
    if (isSidecarRuntime && window.sidecar?.ui?.openExternal) {
      window.sidecar.ui.openExternal(url);
      return;
    }
    if (state.capabilities?.openLinks && app) {
      await app.openLink({ url });
      return;
    }
  } catch {
    // Fallback below
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

async function sendAgentMessage(text) {
  if (isSidecarRuntime) {
    if (!window.sidecar?.agent?.sendMessage) {
      throw new Error('当前视图不支持向对话发送消息');
    }
    await window.sidecar.agent.sendMessage(text);
    return;
  }
  await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
}

async function attachAgentContext({ id, label, text, uri }) {
  if (isSidecarRuntime) {
    if (!window.sidecar?.ui?.addArtifactComment) {
      throw new Error('当前视图不支持附加上下文');
    }
    window.sidecar.ui.addArtifactComment({
      id,
      uri: uri || `codeup://${id}`,
      comment: text,
      selection: label,
      pageTitle: '云效 Codeup',
      sidecarViewLink: 'sidecar://aliyun-yunxiao/codeup/',
    });
    return;
  }
  await app.updateModelContext({
    content: [
      {
        type: 'text',
        text,
        _meta: { 'com.google.antigravity/ui': { label } },
      },
    ],
  });
}

function skeletonHtml(rows = 3) {
  return `<div class="pt-skel-wrap">${Array.from({ length: rows })
    .map(
      () => `
      <div class="pt-skel-row">
        <span class="pt-skel" style="width:68%;height:13px;"></span>
        <span class="pt-skel" style="width:42%;height:10px;"></span>
      </div>`
    )
    .join('')}</div>`;
}

function renderHeader() {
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
    banner.innerHTML = `
      <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        <span>当前工作区：</span>
        <strong>${escapeHtml(r.repoName || r.repoFullPath)}</strong>
        <span> · </span>
        <code>${escapeHtml(r.currentBranch)}</code>
      </div>
      ${r.webUrl ? `<button class="pt-link-btn" type="button" id="btn-open-local-repo">打开 ↗</button>` : ''}
    `;
    banner.hidden = false;
    $('btn-open-local-repo')?.addEventListener('click', () => openExternal(r.webUrl));
  } else {
    banner.hidden = true;
  }
}

function closeMrDetail() {
  $('mr-drawer').hidden = true;
  $('mr-list-pane').hidden = false;
  state.activeMr = null;
  state.activeMrDiffs = null;
  state.activeMrDiffFilter = '';
}

function setActiveDetailTab(tabName) {
  state.activeDetailTab = tabName;
  document.querySelectorAll('.pt-detail-tab').forEach((btn) => {
    btn.setAttribute('aria-current', btn.dataset.detailTab === tabName ? 'page' : 'false');
  });
  for (const id of ['overview', 'diffs', 'commits']) {
    $(`drawer-tab-${id}`).hidden = id !== tabName;
  }
}

function closeWiDetail() {
  $('wi-drawer').hidden = true;
  $('wi-list-pane').hidden = false;
  state.activeWorkitem = null;
}

function isDailyEnabled() {
  return Boolean(state.config?.enableDailyReport);
}

function syncDailyFeatureVisibility() {
  const enabled = isDailyEnabled();
  const tabBtn = $('tab-btn-daily');
  if (tabBtn) tabBtn.hidden = !enabled;
  if (!enabled && state.activeTab === 'daily') {
    setActiveTab('pull-requests');
  }
}

function setActiveTab(tabName) {
  if (tabName === 'daily' && !isDailyEnabled()) {
    tabName = 'pull-requests';
  }
  state.activeTab = tabName;
  if (tabName !== 'pull-requests') {
    closeMrDetail();
  }
  if (tabName !== 'workitems') {
    closeWiDetail();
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
  } else if (tabName === 'pull-requests' && state.selectedOrgId && state.changeRequests.length === 0) {
    loadChangeRequests();
  } else if (tabName === 'workitems' && state.selectedOrgId) {
    if (state.projects.length === 0) {
      loadProjects().then(() => {
        if (state.wiProjectId) loadWorkitems();
      });
    } else if (state.workitems.length === 0 && state.wiProjectId) {
      loadWorkitems();
    }
  } else if (tabName === 'daily' && state.selectedOrgId) {
    if (state.projects.length === 0) {
      loadProjects().then(() => {
        if (state.dailyProjectId) loadDailyTasks();
      });
    } else if (state.dailyTasks.length === 0 && state.dailyProjectId) {
      loadDailyTasks();
    } else {
      renderDailyView();
    }
  } else if (tabName === 'repositories' && state.selectedOrgId && state.repositories.length === 0) {
    loadRepositories(1);
  } else if (tabName === 'branches' && state.selectedOrgId) {
    if (getRepoCatalog().length === 0) {
      loadAllRepositoriesForDropdowns().then(() => {
        const catalog = getRepoCatalog();
        if (!state.branchRepoId && catalog[0]) {
          state.branchRepoId = catalog[0].id;
          $('branch-repo-select').value = state.branchRepoId;
          refreshPtSelect($('branch-repo-select'));
        }
        if (state.branchRepoId) loadBranches(1);
      });
    } else if (state.branchRepoId) {
      loadBranches(1);
    }
  }
}

function populateSettingsForm() {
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
}

function showSettingsFeedback(message, isError = false) {
  const box = $('settings-feedback');
  box.textContent = message;
  box.className = `pt-inline-status ${isError ? 'is-error' : 'is-success'}`;
  box.hidden = false;
}

function mrIconSvg(mrState) {
  if (mrState === 'merged') {
    return `<svg class="pt-state-icon merged" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z"/></svg>`;
  }
  if (mrState === 'closed') {
    return `<svg class="pt-state-icon closed" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 14a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM12 12.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM10.72 2.22a.75.75 0 0 1 1.06 0l1 1 1-1a.75.75 0 1 1 1.06 1.06l-1 1 1 1a.75.75 0 0 1-1.06 1.06l-1-1-1 1a.75.75 0 1 1-1.06-1.06l1-1-1-1a.75.75 0 0 1 0-1.06Z"/></svg>`;
  }
  return `<svg class="pt-state-icon opened" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z"/></svg>`;
}

function renderNotConfiguredEmpty(container) {
  container.innerHTML = `
    <div class="pt-empty-state">
      <div class="pt-empty-icon">
        <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2.5" y="7" width="11" height="7" rx="2"/>
          <path d="M5 7V5a3 3 0 1 1 6 0v2"/>
        </svg>
      </div>
      <strong>尚未连接阿里云效</strong>
      <div class="pt-muted">配置个人访问令牌后，即可浏览合并请求、代码仓库并一键发起 AI 智能 Review。</div>
      <button class="pt-btn pt-btn-primary pt-btn-sm" type="button" data-go-settings>前往配置令牌</button>
    </div>
  `;
  container.querySelector('[data-go-settings]')?.addEventListener('click', () => setActiveTab('settings'));
}

function buildCompactPageNumbers(currentPage, totalPages) {
  if (!totalPages || totalPages <= 1) return [];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  if (currentPage <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  } else if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 3);
    pages.add(totalPages - 2);
    pages.add(totalPages - 1);
  }
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const tokens = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      tokens.push('...');
    }
    tokens.push(sorted[i]);
  }
  return tokens;
}

function renderPaginationBar(containerId, pagination, onPageChange, disabled = false, scrollToCard = false) {
  const el = $(containerId);
  if (!el) return;
  const page = Number(pagination?.page) || 1;
  const totalPages = Number(pagination?.totalPages) || 0;
  const total = typeof pagination?.total === 'number' ? pagination.total : null;
  const hasPrev = Boolean(pagination?.hasPrev || page > 1);
  const hasNext = Boolean(pagination?.hasNext || (totalPages > 0 && page < totalPages));

  if (!pagination || (totalPages <= 1 && !hasNext && page <= 1)) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }

  const infoText =
    total != null && totalPages > 0
      ? `共 ${total} 条 · 第 ${page} / ${totalPages} 页`
      : totalPages > 0
        ? `第 ${page} / ${totalPages} 页`
        : `第 ${page} 页`;

  const pageTokens = buildCompactPageNumbers(page, totalPages);
  const pageButtonsHtml = pageTokens
    .map((tok) => {
      if (tok === '...') {
        return '<span class="pt-page-ellipsis" aria-hidden="true">…</span>';
      }
      const isCurrent = tok === page;
      return `<button class="pt-page-btn${isCurrent ? ' is-current' : ''}" type="button" data-page-target="${tok}" ${isCurrent || disabled ? 'disabled' : ''} aria-label="第 ${tok} 页" ${isCurrent ? 'aria-current="page"' : ''}>${tok}</button>`;
    })
    .join('');

  el.hidden = false;
  el.innerHTML = `
    <span class="pt-page-info">${escapeHtml(infoText)}</span>
    <div class="pt-page-controls">
      <button class="pt-page-btn" type="button" data-page-target="${page - 1}" ${!hasPrev || disabled ? 'disabled' : ''} aria-label="上一页">‹ 上一页</button>
      ${pageButtonsHtml}
      <button class="pt-page-btn" type="button" data-page-target="${page + 1}" ${!hasNext || disabled ? 'disabled' : ''} aria-label="下一页">下一页 ›</button>
    </div>
  `;

  el.querySelectorAll('[data-page-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const target = Number(btn.dataset.pageTarget);
      if (!Number.isFinite(target) || target < 1 || target === page) return;
      if (scrollToCard) {
        el.closest('.pt-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      } else {
        const scroller = $('pt-content');
        if (scroller) scroller.scrollTop = 0;
      }
      onPageChange(target);
    });
  });
}

function updateMetrics() {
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

function isGroupableBranch(branch) {
  const b = String(branch || '').trim().toLowerCase();
  return Boolean(b && !GENERIC_BRANCH_NAMES.has(b));
}

function renderReleaseStatusPill(summary) {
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

function renderReleaseBarHtml(summary) {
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

function buildJointGroupLines(items) {
  return (items || []).map((mr, i) => {
    const repoDisp = resolveMrRepoDisplay(mr);
    const st = mr.state === 'merged' ? '已合并' : mr.state === 'closed' ? '已关闭' : mr.hasConflict ? '开启中(有冲突)' : '开启中';
    return `${i + 1}. [${st}] ${repoDisp.fullPath}（projectId: ${mr.projectId}）!${mr.localId}「${mr.title}」(${mr.sourceBranch} -> ${mr.targetBranch}${mr.authorName ? `, 作者: ${mr.authorName}` : ''})${mr.webUrl ? `\n   链接: ${mr.webUrl}` : ''}`;
  });
}

async function triggerJointAiReview(group, btn = null) {
  if (!group?.items?.length) return;
  const orgId = group.items[0]?.organizationId || state.selectedOrgId;
  const summary = group.summary || {};
  const statusNote =
    summary.status === 'partial_merged'
      ? `注意防漏合：该分支已有 ${summary.merged} 个仓库合并，仍有 ${summary.opened} 个仓库开启中`
      : `共 ${group.items.length} 个仓库联动（开启中 ${summary.opened || 0} / 已合并 ${summary.merged || 0} / 冲突 ${summary.conflicts || 0}）`;
  const lines = buildJointGroupLines(group.items);
  try {
    await sendAgentMessage(
      `请使用 yunxiao-codeup-review 技能的「跨仓库联合 Review（Step 4）」流程，对以下共享同一分支（${group.sourceBranch} -> ${group.targetBranch}）的跨仓库联动 MR 进行联合代码审查：\n- 组织 ID：${orgId}\n- 联动状态：${statusNote}\n\n涉及的合并请求：\n${lines.join('\n')}\n\n请拉取上述所有仓库 MR 的完整 Diff，先输出「跨仓联动总览表」并重点交叉核对：1) 上下游接口路径/入参/出参/字段枚举是否两边对齐；2) 是否有发版先后顺序或灰度兼容隐患；3) 防漏合与单仓回滚风险；4) 各仓库自身 Bug/边界问题。确认后再决定是否发布评论到 Codeup。`
    );
    if (btn) flashButtonLabel(btn, '已发送 ✓');
  } catch (err) {
    showErrorNotice(`发送联合 Review 失败：${err.message}`);
  }
}

async function attachJointGroupContext(group, btn = null) {
  if (!group?.items?.length) return;
  const orgId = group.items[0]?.organizationId || state.selectedOrgId;
  const lines = buildJointGroupLines(group.items);
  try {
    await attachAgentContext({
      id: `codeup-group-${group.sourceBranch}-${group.targetBranch}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      uri: `codeup://group/${encodeURIComponent(group.sourceBranch)}`,
      label: `跨仓联动 (${group.items.length} 仓): ${group.sourceBranch.slice(0, 24)}`,
      text: `阿里云效 Codeup 跨仓联动 MR 组：\norganizationId=${orgId}\nsourceBranch=${group.sourceBranch}\ntargetBranch=${group.targetBranch}\nstatus=${group.summary?.status || ''}\n\nMR 清单：\n${lines.join('\n')}`,
    });
    if (btn) flashButtonLabel(btn, '已附加 ✓');
  } catch (err) {
    showErrorNotice(`附加失败：${err.message}`);
  }
}

let pendingScrollGroupKey = '';

function setMrViewMode(mode, { forceRefresh = false, focusGroupKey = '' } = {}) {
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

async function loadMrGroups(forceRefresh = false) {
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

function renderMrGroups() {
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
  const canMessage = Boolean(state.capabilities?.message);
  const canUpdateCtx = Boolean(state.capabilities?.updateModelContext);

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
                <span class="pt-muted">→</span>
                <span class="pt-branch-tag" title="${escapeHtml(group.targetBranch)}">${escapeHtml(group.targetBranch)}</span>
              </div>
              <div class="pt-row-sub" style="margin-top:0;">
                ${renderReleaseStatusPill(group.summary)}
                ${authorsText ? `<span>· ${escapeHtml(authorsText)}</span>` : ''}
                ${group.latestUpdatedAt ? `<span>· ${escapeHtml(formatRelativeTime(group.latestUpdatedAt))}</span>` : ''}
              </div>
            </div>
            <div class="pt-group-actions">
              ${canMessage ? `<button class="pt-btn pt-btn-sm pt-btn-subtle" type="button" data-group-review="${gIdx}">联合 AI Review</button>` : ''}
              ${canUpdateCtx ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-group-attach="${gIdx}">全部附加</button>` : ''}
            </div>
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
      if (mr) openMrDrawer(mr);
    });
  });
  listEl.querySelectorAll('[data-group-review]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const group = slice[Number(btn.dataset.groupReview)];
      if (group) void triggerJointAiReview(group, btn);
    });
  });
  listEl.querySelectorAll('[data-group-attach]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const group = slice[Number(btn.dataset.groupAttach)];
      if (group) void attachJointGroupContext(group, btn);
    });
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

function renderMrList() {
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
              <span class="pt-branch-tag" title="${escapeHtml(mr.sourceBranch)}">${escapeHtml(mr.sourceBranch)}</span>
              <span>→</span>
              <span class="pt-branch-tag" title="${escapeHtml(mr.targetBranch)}">${escapeHtml(mr.targetBranch)}</span>
              ${mr.authorName ? `<span>· ${escapeHtml(mr.authorName)}</span>` : ''}
              ${mr.updatedAt ? `<span>· ${escapeHtml(formatRelativeTime(mr.updatedAt))}</span>` : ''}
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
      if (mr) openMrDrawer(mr);
    });
  });

  renderPaginationBar('mr-pagination', state.mrPagination, (p) => loadChangeRequests(p), false);
}

function wiCategoryIconSvg(category, tone) {
  const cls =
    tone === 'done'
      ? 'opened'
      : tone === 'paused'
        ? 'closed'
        : tone === 'progress'
          ? 'merged'
          : '';
  if (category === 'Task') {
    return `<svg class="pt-state-icon ${cls}" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6"/><path d="m5.3 8.2 1.8 1.8 3.6-3.8"/></svg>`;
  }
  return `<svg class="pt-state-icon ${cls}" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5L8 1.8Z"/><path d="M8 8.2V14M8 8.2 13.3 5.1M8 8.2 2.7 5.1"/></svg>`;
}

function wiStatusPillClass(tone) {
  if (tone === 'done') return 'pt-pill-open';
  if (tone === 'progress') return 'pt-pill-merged';
  if (tone === 'paused') return 'pt-pill-warn';
  return 'pt-chip-tag';
}

function getVisibleWorkitems() {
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

function syncWorkitemStatusOptions() {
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

function renderWorkitemList() {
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

async function loadProjects() {
  if (!state.selectedOrgId) return;
  state.loading.projects = true;
  renderWorkitemList();
  try {
    const res = await callTool('yunxiao_app_list_projects', {
      orgId: state.selectedOrgId,
      perPage: 50,
    });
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
    showErrorNotice(err.message);
  } finally {
    state.loading.projects = false;
    renderWorkitemList();
  }
}

/* ==================== Daily Reports (本人日报看板 & 节假日引擎) ==================== */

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

function loadDailyIgnoredDates() {
  try {
    const raw = localStorage.getItem(DAILY_IGNORED_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    state.dailyIgnoredDates = new Set(Array.isArray(arr) ? arr.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : []);
  } catch {
    state.dailyIgnoredDates = new Set();
  }
}

function saveDailyIgnoredDates() {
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

function computeDailyStats(rangeMode) {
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

function updateDailyTabBadge() {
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

function renderDailyView() {
  updateDailyTabBadge();
  const missingEl = $('daily-missing-list');
  const writtenEl = $('daily-written-list');
  const ignoredBar = $('daily-ignored-bar');
  const todayBtn = $('btn-daily-write-today');
  const fillAllBtn = $('btn-daily-fill-all');
  if (!missingEl || !writtenEl) return;

  if (!state.config?.configured || !state.selectedOrgId || !state.user?.id) {
    renderNotConfiguredEmpty(missingEl);
    writtenEl.innerHTML = '';
    ignoredBar.hidden = true;
    fillAllBtn.hidden = true;
    todayBtn.disabled = true;
    renderPaginationBar('daily-missing-pagination', null, () => {});
    renderPaginationBar('daily-written-pagination', null, () => {});
    return;
  }

  if (state.loading.daily) {
    missingEl.innerHTML = skeletonHtml(3);
    writtenEl.innerHTML = skeletonHtml(3);
    fillAllBtn.hidden = true;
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

  // Update primary Today button
  if (stats.todayTask) {
    todayBtn.textContent = '今日已写 ✓';
    todayBtn.disabled = true;
    todayBtn.classList.remove('pt-btn-primary');
  } else {
    todayBtn.textContent = '一键写今日日报';
    todayBtn.disabled = state.dailyBusy || !state.dailyProjectId;
    todayBtn.classList.add('pt-btn-primary');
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
              <button class="pt-btn pt-btn-sm ${isToday ? 'pt-btn-primary' : ''}" type="button" data-daily-write="${escapeHtml(iso)}" ${state.dailyBusy ? 'disabled' : ''}>${isToday ? '写今日' : '一键补写'}</button>
            </div>
          </div>
        `;
      })
      .join('');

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
            <svg class="pt-row-chevron" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 3.5 10.5 8 6 12.5"/>
            </svg>
          </div>
        `;
      })
      .join('');

    writtenEl.querySelectorAll('[data-daily-open]').forEach((row) => {
      row.addEventListener('click', () => {
        const entry = writtenSlice[Number(row.dataset.dailyOpen)];
        if (entry?.task) {
          setActiveTab('workitems');
          openWorkitemDrawer(entry.task);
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

async function loadDailyTasks() {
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

async function submitSingleDailyReport(isoDate, triggerBtn = null) {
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
        renderWorkitemList();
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

async function submitBatchMissingDailyReports() {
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
      void loadWorkitems();
    }
  } catch (err) {
    showErrorNotice(`批量补写中断：${err.message}`);
  } finally {
    state.dailyBusy = false;
    renderDailyView();
  }
}

async function loadWorkitems(page = 1) {
  if (!state.selectedOrgId || !state.wiProjectId) return;
  const targetPage = Math.max(1, Number(page) || 1);
  state.wiPage = targetPage;
  state.loading.workitems = true;
  renderWorkitemList();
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
    state.workitems = res.workitems || [];
    state.wiPagination = res.pagination || null;
    syncWorkitemStatusOptions();
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.workitems = false;
    renderWorkitemList();
  }
}

function syncUpdatedWorkitemInList(updated) {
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
    renderDailyView();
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

function openWorkitemStatusMenu(triggerBtn, detail, onUpdated) {
  if (!detail?.id || !detail.spaceId || !detail.workitemTypeId) return;
  if (activePtMenu?.trigger === triggerBtn) {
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

    activePtMenu = {
      selectEl: null,
      menu,
      trigger: triggerBtn,
      cleanup: () => {
        document.removeEventListener('keydown', onKeyDown, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
        window.removeEventListener('resize', onViewportChange);
      },
    };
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

function renderWorkitemHeader(detail, onUpdated) {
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

async function openWorkitemDrawer(wi) {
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
    ${wi.webUrl ? `<button id="btn-wi-open-web" class="pt-btn pt-btn-sm" type="button">云效 ↗</button>` : ''}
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
    openCreateTaskModal({
      editWorkitem: fullDetail,
      onSaved: (updated) => applyUpdatedDetail(updated),
    });
  });
  $('btn-wi-create-subtask')?.addEventListener('click', () => {
    openCreateTaskModal({
      spaceId: fullDetail.spaceId || state.wiProjectId,
      parentWorkitem: {
        id: fullDetail.id,
        serialNumber: fullDetail.serialNumber || '',
        subject: fullDetail.subject || fullDetail.id,
      },
    });
  });
  $('btn-wi-create-mr')?.addEventListener('click', () => {
    openCreateMrModal({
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
                  ${item.sourceBranch && item.targetBranch ? `<span>→</span><span class="pt-branch-tag">${escapeHtml(item.targetBranch)}</span>` : ''}
                  ${item.authorName ? `<span>· ${escapeHtml(item.authorName)}</span>` : ''}
                  ${item.updatedAt || item.associatedAt ? `<span>· ${escapeHtml(formatRelativeTime(item.updatedAt || item.associatedAt))}</span>` : ''}
                </div>
              </div>
            </div>
            <div class="pt-row-actions">
              ${item.webUrl ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-wi-code-open="${idx}" title="在 Codeup 打开">↗</button>` : ''}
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
          setActiveTab('pull-requests');
          openMrDrawer(item.mr);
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

function renderRepoList() {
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
  updateMetrics();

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
          <button class="pt-btn pt-btn-sm" type="button" data-repo-mrs="${idx}">MR</button>
          <button class="pt-btn pt-btn-sm" type="button" data-repo-branches="${idx}">分支</button>
          ${repo.webUrl ? `<button class="pt-btn pt-btn-sm pt-btn-ghost" type="button" data-repo-open="${idx}" title="在 Codeup 打开">↗</button>` : ''}
        </div>
      </div>
    `;
    })
    .join('');

  container.querySelectorAll('[data-repo-mrs]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoMrs)];
      state.mrRepoFilter = repo.id;
      $('mr-repo-filter').value = repo.id;
      refreshPtSelect($('mr-repo-filter'));
      setActiveTab('pull-requests');
      loadChangeRequests(1);
    });
  });
  container.querySelectorAll('[data-repo-branches]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repo = visibleRepos[Number(btn.dataset.repoBranches)];
      state.branchRepoId = repo.id;
      $('branch-repo-select').value = repo.id;
      refreshPtSelect($('branch-repo-select'));
      setActiveTab('branches');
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

function renderBranchList() {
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
      openCreateMrModal({
        repoId: state.branchRepoId,
        sourceBranch: branch.name,
        targetBranch: repo?.defaultBranch || 'master',
      });
    });
  });

  renderPaginationBar('branch-pagination', state.branchPagination, (p) => loadBranches(p), false);
}

function syncRepoDropdowns() {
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

async function loadAllRepositoriesForDropdowns() {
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
      renderMrList();
    }
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.repos = false;
    renderRepoList();
  }
}

async function loadRepositories(page = 1) {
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
      renderMrList();
    }
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.repos = false;
    renderRepoList();
  }
}

async function ensureMyRelatedReposLoaded() {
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

async function loadChangeRequests(page = 1) {
  if (!state.selectedOrgId) return;
  const targetPage = Math.max(1, Number(page) || 1);
  state.mrPage = targetPage;
  state.loading.mrs = true;
  renderMrList();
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
    });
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
    // Record user's own MR repos opportunistically
    if (uid) {
      for (const mr of state.changeRequests) {
        if (mr.projectId && (String(mr.authorId) === String(uid) || mr.authorName === state.user?.name)) {
          state.myRelatedRepoIds.add(String(mr.projectId));
        }
      }
    }
  } catch (err) {
    showErrorNotice(err.message);
  } finally {
    state.loading.mrs = false;
    renderMrList();
  }
}

async function loadBranches(page = 1) {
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

function renderDiffTab() {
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

function renderCommitsTab() {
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

async function openMrDrawer(mr) {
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
          setActiveTab('workitems');
          openWorkitemDrawer({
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

function renderNewMrLinkedChips() {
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
        <button class="pt-linked-chip-rm" type="button" data-rm-new-mr-wi="${idx}" aria-label="移除关联">×</button>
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

async function populateModalWorkitems(category = state.newMrWiCategory) {
  const picker = $('new-mr-workitem-picker');
  if (!picker || !state.selectedOrgId) return;
  state.newMrWiCategory = category;
  document.querySelectorAll('[data-new-mr-wi-cat]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.newMrWiCat === category));
  });

  if (!state.wiProjectId && state.projects.length === 0) {
    await loadProjects().catch(() => {});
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

async function openCreateMrModal(prefill = {}) {
  if (!state.selectedOrgId) {
    setActiveTab('settings');
    return;
  }
  if (getRepoCatalog().length === 0) {
    await loadAllRepositoriesForDropdowns();
  }
  syncRepoDropdowns();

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

function setNewMrDescMode(mode) {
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

function formatLocalDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function setNewTaskDescMode(mode) {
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

function closeCreateTaskModal() {
  closeActivePtMenu(false);
  const dialog = $('create-task-modal');
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

async function ensureOrgMembersLoaded() {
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

function renderTaskPriorityOptions(priorityField, preselectId = '') {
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

async function populateTaskCreateMeta(spaceId, requestedTypeId = '', options = {}) {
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

async function populateTaskParentReqs(spaceId, prefillParent = null) {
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

async function openCreateTaskModal(prefill = {}) {
  if (!state.selectedOrgId) {
    setActiveTab('settings');
    return;
  }
  if (state.projects.length === 0) {
    await loadProjects();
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

function closeCreateMrModal() {
  closeActivePtMenu(false);
  const dialog = $('create-mr-modal');
  if (typeof dialog.close === 'function' && dialog.open) {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

async function populateModalBranches(repoId, prefillSource = '', prefillTarget = '') {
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

async function hydrateFromBootstrap(data) {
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
  setActiveTab(targetTab);

  if (state.user && state.selectedOrgId) {
    state.mrPage = 1;
    state.mrGroupsPage = 1;
    state.wiPage = 1;
    state.repoPage = 1;
    state.branchPage = 1;
    const initLoads = [loadAllRepositoriesForDropdowns(), loadChangeRequests(1), loadProjects()];
    if (state.mrViewMode === 'grouped') initLoads.push(loadMrGroups(true));
    await Promise.all(initLoads);
    const postProjectLoads = [];
    if (state.wiProjectId) postProjectLoads.push(loadWorkitems(1));
    if (isDailyEnabled() && state.dailyProjectId) postProjectLoads.push(loadDailyTasks());
    if (state.activeTab === 'branches' && state.branchRepoId) postProjectLoads.push(loadBranches(1));
    if (postProjectLoads.length > 0) await Promise.all(postProjectLoads);
  } else {
    renderMrList();
    renderWorkitemList();
    renderDailyView();
    renderRepoList();
    renderBranchList();
  }
}

function collectSelectedToolsets() {
  const checked = Array.from(document.querySelectorAll('input[name="toolset"]:checked')).map((el) => el.value);
  return checked.length > 0 ? checked.join(',') : 'code-management,organization-management';
}

async function handleSaveOrTestConfig(testOnly = false) {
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
      const orgLoads = [loadAllRepositoriesForDropdowns(), loadChangeRequests(1), loadProjects()];
    if (state.mrViewMode === 'grouped') orgLoads.push(loadMrGroups(true));
    await Promise.all(orgLoads);
      const postSaves = [];
      if (state.wiProjectId) postSaves.push(loadWorkitems(1));
      if (isDailyEnabled() && state.dailyProjectId) postSaves.push(loadDailyTasks());
      if (postSaves.length > 0) await Promise.all(postSaves);
    }
  } catch (err) {
    showSettingsFeedback(err.message, true);
  } finally {
    if (!saveBtn.textContent.includes('✓')) saveBtn.disabled = false;
    if (!testBtn.textContent.includes('✓')) testBtn.disabled = false;
  }
}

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
      const uris = isSidecarRuntime ? await window.sidecar.getWorkspaceUris().catch(() => []) : [];
      const res = await callTool('yunxiao_app_get_state', { workspaceUris: uris });
      if (res?.uiVersion && state.bootUiVersion && res.uiVersion !== state.bootUiVersion) {
        window.location.reload();
        return;
      }
      await hydrateFromBootstrap(res);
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
      if (state.repoScopeFilter === 'mine') {
        state.loading.repos = true;
        renderRepoList();
        await Promise.all([
          ensureMyRelatedReposLoaded(),
          state.allRepositories.length === 0 ? loadAllRepositoriesForDropdowns() : Promise.resolve(),
        ]);
        state.loading.repos = false;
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
    repoSearchTimer = setTimeout(() => {
      if (state.repoScopeFilter === 'mine') {
        state.repoPage = 1;
        renderRepoList();
      } else {
        loadRepositories(1);
      }
    }, 300);
  });

  $('branch-repo-select').addEventListener('change', (e) => {
    state.branchRepoId = e.target.value;
    loadBranches();
  });

  let branchSearchTimer = null;
  $('branch-search').addEventListener('input', (e) => {
    state.branchSearch = e.target.value.trim();
    clearTimeout(branchSearchTimer);
    branchSearchTimer = setTimeout(() => loadBranches(), 300);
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
        if (editWorkitemOnSaved) {
          editWorkitemOnSaved(updated);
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
      setActiveTab('pull-requests');
      await loadChangeRequests(1);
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
      message: Boolean(window.sidecar?.conversationId),
      updateModelContext: Boolean(window.sidecar?.ui?.addArtifactComment),
    };

    const loadWithWorkspaces = async (workspaceUris = []) => {
      try {
        const bootstrap = await callTool('yunxiao_app_get_state', { workspaceUris });
        if (bootstrap?.uiVersion) {
          if (state.bootUiVersion && bootstrap.uiVersion !== state.bootUiVersion) {
            window.location.reload();
            return;
          }
          state.bootUiVersion = bootstrap.uiVersion;
        }
        await hydrateFromBootstrap(bootstrap);
      } catch (err) {
        showErrorNotice(`初始化失败：${err.message}`);
        setActiveTab('settings');
      }
    };

    const initialUris = await Promise.race([
      window.sidecar.getWorkspaceUris().catch(() => []),
      new Promise((resolve) => setTimeout(() => resolve([]), 1200)),
    ]);
    await loadWithWorkspaces(initialUris);

    window.sidecar.onWorkspaceChange?.((nextUris) => {
      void loadWithWorkspaces(nextUris);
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
