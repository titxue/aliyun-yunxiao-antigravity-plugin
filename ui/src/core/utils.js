/**
 * Pure formatting, Markdown/Diff rendering, SVG icon helpers, and toast feedback.
 */

import { $ } from './state.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRelativeTime(iso) {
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

export function formatLocalDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

let toastTimer = null;

export function iconExternalLink(size = 12) {
  return `<svg class="pt-inline-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5 7 9"/><path d="M12.5 9.2v3.3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3.3"/></svg>`;
}

export function iconClose(size = 11) {
  return `<svg class="pt-inline-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
}

export function iconChevronLeft(size = 12) {
  return `<svg class="pt-inline-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>`;
}

export function iconChevronRight(size = 12) {
  return `<svg class="pt-inline-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>`;
}

export function iconArrowRight(size = 11) {
  return `<svg class="pt-inline-icon pt-arrow-icon" viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5"/></svg>`;
}

export function showErrorNotice(message) {
  const el = $('global-toast');
  el.className = 'pt-alert is-error';
  el.innerHTML = `<div class="pt-alert-row"><span>${escapeHtml(message)}</span><button class="pt-alert-close" type="button" aria-label="关闭提示">${iconClose(12)}</button></div>`;
  el.querySelector('.pt-alert-close')?.addEventListener('click', () => {
    el.hidden = true;
  });
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 6000);
}

export function flashButtonLabel(btn, tempText, durationMs = 1600) {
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

export function renderSimpleMarkdown(md) {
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

export function buildDiffMeterHtml(additions, deletions) {
  const total = additions + deletions;
  if (total === 0) return '';
  const pips = 5;
  const addPips = Math.round((additions / total) * pips);
  const delPips = Math.min(pips - addPips, deletions > 0 ? Math.max(1, Math.round((deletions / total) * pips)) : 0);
  const adjAdd = addPips + delPips > pips ? pips - delPips : addPips;
  const neutral = Math.max(0, pips - adjAdd - delPips);
  return `<span class="pt-diff-meter" aria-hidden="true">${'<span class="pt-diff-pip add"></span>'.repeat(adjAdd)}${'<span class="pt-diff-pip del"></span>'.repeat(delPips)}${'<span class="pt-diff-pip"></span>'.repeat(neutral)}</span>`;
}

export function renderUnifiedDiffTable(diffText) {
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

export function skeletonHtml(rows = 3) {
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

export function mrIconSvg(mrState) {
  if (mrState === 'merged') {
    return `<svg class="pt-state-icon merged" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z"/></svg>`;
  }
  if (mrState === 'closed') {
    return `<svg class="pt-state-icon closed" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 14a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM12 12.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM10.72 2.22a.75.75 0 0 1 1.06 0l1 1 1-1a.75.75 0 1 1 1.06 1.06l-1 1 1 1a.75.75 0 0 1-1.06 1.06l-1-1-1 1a.75.75 0 1 1-1.06-1.06l1-1-1-1a.75.75 0 0 1 0-1.06Z"/></svg>`;
  }
  return `<svg class="pt-state-icon opened" viewBox="0 0 16 16" width="15" height="15" fill="currentColor"><path d="M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z"/></svg>`;
}

export function wiCategoryIconSvg(category, tone) {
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

export function wiStatusPillClass(tone) {
  if (tone === 'done') return 'pt-pill-open';
  if (tone === 'progress') return 'pt-pill-merged';
  if (tone === 'paused') return 'pt-pill-warn';
  return 'pt-chip-tag';
}
