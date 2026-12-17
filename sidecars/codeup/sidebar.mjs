import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

function portFile() {
  const { APPDATA, XDG_CONFIG_HOME, ANTIGRAVITY_USER_DATA_DIR, ANTIGRAVITY_CDP_PORT_FILE } = process.env;
  if (ANTIGRAVITY_CDP_PORT_FILE) return ANTIGRAVITY_CDP_PORT_FILE;
  let base = XDG_CONFIG_HOME || join(homedir(), '.config');
  if (process.platform === 'win32') base = APPDATA || join(homedir(), 'AppData', 'Roaming');
  if (process.platform === 'darwin') base = join(homedir(), 'Library', 'Application Support');
  return join(ANTIGRAVITY_USER_DATA_DIR || join(base, 'Antigravity'), 'DevToolsActivePort');
}

// Serialized into the Electron renderer. Only the public logo crosses the boundary.
function mountSidebar(logo) {
  if (!window.electronNative || window !== window.top) return false;
  const nav = document.querySelector('[data-testid="sidebar-navigation-items"]');
  if (!nav) return false;
  const route = '/view/' + encodeURIComponent('sidecar/aliyun-yunxiao/codeup:/');
  const apps = nav.querySelector(':scope > [data-testid="plugin-nav-items"]');
  let link = nav.querySelector('[data-testid="yunxiao-sidebar"]');
  if (!link) {
    link = document.createElement('a');
    link.dataset.testid = 'yunxiao-sidebar';
    link.href = route;
    link.title = '云效 Codeup';
    const icon = document.createElement('img');
    icon.src = logo;
    icon.alt = '';
    icon.width = icon.height = 16;
    const label = document.createElement('span');
    label.className = 'truncate';
    label.textContent = link.title;
    link.append(icon, label);
    link.style.cssText = 'height:32px;padding:0 10px;gap:8px;font-size:14px;';
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.pathname === route) return;
      // Antigravity's TanStack router observes pushState and handles Back.
      const key = crypto.randomUUID();
      history.pushState({ key, __TSR_key: key, __TSR_index: (history.state?.__TSR_index ?? 0) + 1 }, '', route);
      highlight();
    });
    window.navigation?.addEventListener('currententrychange', highlight);
    link.dispose = () => {
      window.navigation?.removeEventListener('currententrychange', highlight);
      link.remove();
    };
  }
  function highlight() {
    const active = location.pathname === route;
    if (link.className && active === link.hasAttribute('aria-current')) return;
    link.className = 'flex w-full items-center min-w-0 rounded-lg transition-colors ' +
      (active ? 'agy-sidebar-raised bg-background text-foreground shadow-sm ring-1 ring-inset ring-border'
              : 'text-secondary-foreground hover:bg-sidebar-muted');
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!link.isConnected || link.nextElementSibling !== apps) nav.insertBefore(link, apps);
  highlight();
  // Expire the entry if the sidecar is disabled or uninstalled.
  clearTimeout(link.expiry);
  link.expiry = setTimeout(link.dispose, 30000);
  return true;
}

function evaluate(endpoint, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(endpoint);
    const timer = setTimeout(() => finish(new Error('CDP timeout')), 3000);
    function finish(error) {
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve();
    }
    socket.onopen = () => socket.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true },
    }));
    socket.onerror = () => finish(new Error('CDP unavailable'));
    socket.onmessage = event => {
      try {
        const reply = JSON.parse(event.data);
        if (reply.id === 1) finish(reply.error || reply.result?.exceptionDetails);
      } catch (error) {
        finish(error);
      }
    };
  });
}

export async function refreshSidebar() {
  const port = Number((await readFile(portFile(), 'utf8')).split('\n')[0]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return;
  const host = '127.0.0.1:' + port;
  const response = await fetch('http://' + host + '/json/list', {
    redirect: 'error', signal: AbortSignal.timeout(2000),
  });
  const targets = (await response.json()).filter(target =>
    target.type === 'page' && /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(target.url) &&
    /Antigravity/.test(target.title) && /^[a-f0-9]+$/i.test(target.id));
  if (!targets.length) return;
  const svg = await readFile(new URL('../../assets/logo.svg', import.meta.url), 'base64');
  const expression = '(' + mountSidebar + ')("data:image/svg+xml;base64,' + svg + '")';
  await Promise.all(targets.map(target => evaluate('ws://' + host + '/devtools/page/' + target.id, expression)));
}

export function startSidebar() {
  if (process.env.YUNXIAO_SIDEBAR === '0' || typeof WebSocket === 'undefined') return;
  async function tick() {
    try {
      await refreshSidebar();
    } catch (error) {
      if (process.env.YUNXIAO_SIDEBAR_DEBUG) console.error('[yunxiao-sidebar]', error.message);
    }
    setTimeout(tick, 4000).unref();
  }
  void tick();
}
