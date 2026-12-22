/**
 * Dual-runtime host bridge (Antigravity Sidecar UI + MCP App ext-apps) & theme sync.
 */

import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { state } from './state.js';

export const isSidecarRuntime = typeof window !== 'undefined' && Boolean(window.sidecar);

export const app = isSidecarRuntime ? null : new App({ name: 'aliyun-yunxiao-workbench', version: '1.0.0' }, {});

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

export function syncHostThemePolarity(explicitTheme = '') {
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

export function applyTheme(ctx) {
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

const TRANSIENT_HTTP_STATUS = new Set([502, 503, 504]);
const READ_TOOL_RE = /^yunxiao_app_(?:get|list|scan|find|collect|ui_version)/;
const RETRY_DELAYS_MS = [400, 1000, 2000];

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callTool(name, args = {}) {
  if (isSidecarRuntime) {
    const isReadTool = READ_TOOL_RE.test(String(name || ''));
    const maxAttempts = isReadTool ? RETRY_DELAYS_MS.length + 1 : 2;
    let lastError = null;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let res;
      try {
        res = await window.sidecar.fetch(`/api/${name}`, {
          method: 'POST',
          body: JSON.stringify(args || {}),
        });
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts - 1 && isReadTool) {
          await sleepMs(RETRY_DELAYS_MS[attempt] || 1000);
          continue;
        }
        throw err;
      }

      if (TRANSIENT_HTTP_STATUS.has(res.status) && attempt < maxAttempts - 1) {
        await sleepMs(RETRY_DELAYS_MS[attempt] || 1000);
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.ok === false || data?.error) {
        lastError = new Error(data?.error || `请求失败（HTTP ${res.status}）`);
        if (data?.code) lastError.code = data.code;
        if (TRANSIENT_HTTP_STATUS.has(res.status) && attempt < maxAttempts - 1) {
          await sleepMs(RETRY_DELAYS_MS[attempt] || 1000);
          continue;
        }
        throw lastError;
      }
      return data;
    }
    throw lastError || new Error(`请求失败：${name}`);
  }

  const res = await app.callServerTool({ name, arguments: args });
  const data = res?.structuredContent;
  if (res?.isError || data?.ok === false) {
    const errMsg =
      data?.error ||
      res?.content?.find((c) => c.type === 'text')?.text ||
      `工具调用失败：${name}`;
    const err = new Error(errMsg);
    if (data?.code) err.code = data.code;
    throw err;
  }
  return data || {};
}

export async function openExternal(url) {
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

export async function startReviewConversation(message, title) {
  if (typeof window.sidecar?.agent?.startConversation !== 'function') {
    throw new Error('当前视图不支持新建会话，请在右侧云效面板中打开。');
  }
  await window.sidecar.agent.startConversation(message, title);
}

function extractConversationId(res) {
  if (!res) return '';
  if (typeof res === 'string') return res.trim();
  return String(
    res.conversationId ||
      res.cascadeId ||
      res.id ||
      res._meta?.['com.google.antigravity/message']?.conversationId ||
      ''
  ).trim();
}

export async function startNewAgentConversation(text, title = '') {
  if (isSidecarRuntime) {
    if (typeof window.sidecar?.agent?.startConversation === 'function') {
      const res = await window.sidecar.agent.startConversation(text, title || undefined);
      return { mode: 'new', conversationId: extractConversationId(res) };
    }
    if (typeof window.sidecar?.agent?.sendMessage === 'function') {
      const res = await window.sidecar.agent.sendMessage(text);
      return { mode: 'current', conversationId: extractConversationId(res) };
    }
    throw new Error('当前视图不支持向对话发送消息');
  }
  const res = await app.sendMessage({
    role: 'user',
    content: [{ type: 'text', text }],
    _meta: { 'com.google.antigravity/message': { target: 'new' } },
  });
  return { mode: 'new', conversationId: extractConversationId(res) };
}

export async function openAgentConversation(conversationId) {
  const id = String(conversationId || '').trim();
  if (!id) return false;
  try {
    if (isSidecarRuntime && typeof window.sidecar?.ui?.toggleConversation === 'function') {
      await window.sidecar.ui.toggleConversation(id);
      return true;
    }
    if (isSidecarRuntime && typeof window.sidecar?.agent?.openConversation === 'function') {
      await window.sidecar.agent.openConversation(id);
      return true;
    }
    if (isSidecarRuntime && typeof window.sidecar?.ui?.openConversation === 'function') {
      await window.sidecar.ui.openConversation(id);
      return true;
    }
  } catch {
    // Fallback to conversation:// URI below
  }
  await openExternal(`conversation://${id}`);
  return true;
}

export async function sendAgentMessage(text) {
  if (isSidecarRuntime) {
    if (!window.sidecar?.agent?.sendMessage) {
      throw new Error('当前视图不支持向对话发送消息');
    }
    await window.sidecar.agent.sendMessage(text);
    return;
  }
  await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
}

export async function attachAgentContext({ id, label, text, uri }) {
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
