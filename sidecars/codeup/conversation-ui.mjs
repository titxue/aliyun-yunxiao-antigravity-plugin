// Runs in the desktop renderer. Read session metadata from the same summary
// stream as the sidebar, without opening conversations or reading their text.
export function mountConversationMrs() {
  if (!window.electronNative || window !== window.top) return [];
  const rowSelector = '[data-testid="conversation-row-sidebar"]';
  const row = document.querySelector(rowSelector);
  const current = window.__yunxiaoMrs;
  if (current) return current.snapshot();
  if (!row) return [];

  const fiberKey = Object.keys(row).find(key => key.startsWith('__reactFiber'));
  let provider;
  for (let fiber = row[fiberKey]; fiber; fiber = fiber.return) {
    const value = fiber.memoizedProps?.value;
    if (typeof value?.subscribeToSummaries === 'function') {
      provider = value;
      break;
    }
  }
  if (!provider) return [];

  // Reserve the same time column for short and long labels (7h, 22m, 29d).
  const alignment = document.createElement('style');
  alignment.textContent = `
    [data-testid="conversation-row-sidebar"] .agy-row-status:has([data-yunxiao-mr-icon], [data-review-state]) > .tabular-nums {
      min-width: 4ch;
      text-align: right;
    }
  `;
  document.head.append(alignment);

  const sessions = new Map();
  const controller = new AbortController();
  const labels = { opened: '开启中', merged: '已合并', closed: '已关闭' };
  const colors = { opened: '#36b86b', merged: '#a665b8', closed: '#e55353' };
  let matches = {};
  let expiry;
  let frame;

  function icon(state) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', colors[state]);
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.style.flexShrink = '0';
    const path = document.createElementNS(svg.namespaceURI, 'path');
    const stem = 'M6 9v12 M6 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6 ';
    const end = 'M18 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6 ';
    const lines = {
      opened: 'M18 15V9a3 3 0 0 0-3-3h-3m3-3-3 3 3 3',
      merged: 'M6 9a9 9 0 0 0 9 9',
      closed: 'M15 3l6 6m0-6-6 6M18 12v3',
    };
    path.setAttribute('d', stem + end + lines[state]);
    svg.append(path);
    return svg;
  }

  function mrLink(mr, compact) {
    const link = document.createElement('a');
    link.href = mr.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = '云效 !' + mr.id + ' · ' + labels[mr.state] + ' · ' + mr.title +
      '\n' + mr.path.split('/').pop() + ' · ' + mr.branch + ' → ' + mr.target;
    link.setAttribute('aria-label', link.title);
    link.className = compact ? 'inline-flex shrink-0 pointer-events-none' :
      'flex w-full min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-secondary-foreground hover:bg-secondary';
    link.append(icon(mr.state));
    if (compact) link.tabIndex = -1;
    link.addEventListener('click', event => event.stopPropagation());
    if (!compact) {
      const number = document.createElement('strong');
      number.textContent = '!' + mr.id;
      const title = document.createElement('span');
      title.className = 'truncate';
      title.textContent = mr.title;
      link.append(number, title);
    }
    return link;
  }

  function render() {
    frame = undefined;
    for (const item of document.querySelectorAll(rowSelector)) {
      const status = item.querySelector('.agy-row-status');
      const old = item.querySelector('[data-yunxiao-mr-icon]');
      const mr = matches[item.dataset.cascadeId]?.[0];
      if (mr && old?.parentElement === status && old.dataset.yunxiaoMrIcon === JSON.stringify(mr)) continue;
      old?.remove();
      if (!mr || !status) continue;
      const link = mrLink(mr, true);
      link.dataset.yunxiaoMrIcon = JSON.stringify(mr);
      status.insertBefore(link, status.querySelector(':scope > .tabular-nums'));
    }

    const panel = document.querySelector('[data-testid="overview-panel"]');
    if (!panel) return;
    const id = panel.closest('[data-testid="overview-panel-host"]')
      ?.querySelector('[data-testid="conversation-view"]')?.dataset.cascadeId;
    const rows = matches[id];
    const old = panel.querySelector('[data-yunxiao-mr-list]');
    if (old && old.dataset.yunxiaoMrList === JSON.stringify(rows)) return;
    old?.remove();
    if (!rows?.length) return;
    const menu = panel.querySelector('[data-testid^="overview-panel-row-"]')?.parentElement;
    if (!menu) return;
    const section = document.createElement('section');
    section.dataset.yunxiaoMrList = JSON.stringify(rows);
    section.className = 'p-1 shrink-0 min-w-0';
    const header = document.createElement('div');
    header.className = 'flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-muted-foreground';
    header.textContent = 'Merge Requests';
    const count = document.createElement('span');
    count.className = 'rounded-full bg-secondary px-1.5';
    count.textContent = String(rows.length);
    header.append(count);
    section.append(header, ...rows.map(mr => mrLink(mr, false)));
    menu.after(section);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  // Streaming chat output also mutates the DOM. Only redraw for sidebar
  // and overview changes, including virtualized rows reused for other IDs.
  const surfaces = '[data-testid="conversation-list-sidebar"],[data-testid="overview-panel"]';
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes' || record.target.closest?.(surfaces)) {
        schedule();
        return;
      }
      for (const node of record.addedNodes) {
        if (node.matches?.(surfaces) || node.querySelector?.(surfaces)) {
          schedule();
          return;
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-cascade-id'] });

  function dispose() {
    alignment.remove();
    clearTimeout(expiry);
    controller.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    document.querySelectorAll('[data-yunxiao-mr-icon],[data-yunxiao-mr-list]').forEach(el => el.remove());
    delete window.__yunxiaoMrs;
  }

  function snapshot() {
    clearTimeout(expiry);
    expiry = setTimeout(dispose, 30000);
    const ids = new Set([...document.querySelectorAll(rowSelector + ',[data-testid="conversation-view"]')]
      .map(el => el.dataset.cascadeId));
    return [...ids].flatMap(id => sessions.get(id) || []);
  }

  window.__yunxiaoMrs = {
    snapshot, dispose,
    update(data) {
      matches = data;
      schedule();
    },
  };
  async function subscribe() {
    for await (const batch of provider.subscribeToSummaries({ signal: controller.signal })) {
      for (const id of batch.deletes || []) sessions.delete(id);
      for (const [id, summary] of Object.entries(batch.updates || {})) {
        const bindings = [];
        for (const workspace of summary.workspaces || []) {
          const remote = workspace.repository?.gitOriginUrl;
          if (!remote || !workspace.branchName) continue;
          const clean = remote.replace(/^(https?:\/\/)[^/]*@/i, '$1').split(/[?#]/)[0];
          bindings.push([id, clean, workspace.branchName, Number(summary.createdTime?.seconds || 0) * 1000]);
        }
        sessions.set(id, bindings);
      }
    }
  }
  subscribe().catch(() => {}).finally(() => {
    if (!controller.signal.aborted) dispose();
  });
  return snapshot();
}
