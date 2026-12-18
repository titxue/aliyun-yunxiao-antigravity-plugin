/**
 * Powertools-style custom pill & field popover select component.
 */

import { escapeHtml } from '../core/utils.js';

export const ptSelectControllers = new WeakMap();

let activePtMenu = null;

export function closeActivePtMenu(restoreFocus = false) {
  if (!activePtMenu) return;
  const { menu, trigger, cleanup } = activePtMenu;
  activePtMenu = null;
  trigger.setAttribute('aria-expanded', 'false');
  menu.remove();
  cleanup();
  if (restoreFocus) trigger.focus();
}

export function enhancePtSelect(selectEl, options = {}) {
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

export function refreshPtSelect(selectEl) {
  ptSelectControllers.get(selectEl)?.syncLabel();
}

export function getActivePtMenu() {
  return activePtMenu;
}

export function setActivePtMenu(menuState) {
  activePtMenu = menuState;
}
