/**
 * Shared Powertools pagination bar and unauthenticated empty-state component.
 */

import { $, actions } from '../core/state.js';
import { escapeHtml, iconChevronLeft, iconChevronRight } from '../core/utils.js';

export function renderNotConfiguredEmpty(container) {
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
  container.querySelector('[data-go-settings]')?.addEventListener('click', () => actions.setActiveTab('settings'));
}

export function buildCompactPageNumbers(currentPage, totalPages) {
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

export function renderPaginationBar(containerId, pagination, onPageChange, disabled = false, scrollToCard = false) {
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
      <button class="pt-page-btn" type="button" data-page-target="${page - 1}" ${!hasPrev || disabled ? 'disabled' : ''} aria-label="上一页">${iconChevronLeft(12)}<span>上一页</span></button>
      ${pageButtonsHtml}
      <button class="pt-page-btn" type="button" data-page-target="${page + 1}" ${!hasNext || disabled ? 'disabled' : ''} aria-label="下一页"><span>下一页</span>${iconChevronRight(12)}</button>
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
