#!/usr/bin/env node
/**
 * Automated verification, unit tests, and live MCP App JSON-RPC handshake test
 * for the aliyun-yunxiao Antigravity plugin (Phase 1 + Phase 2).
 * Run via: npm run verify
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractWorkItemIds,
  parseCodeupRemoteUrl,
} from '../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';
import { maskToken, stripRichTextToPlain, YunxiaoApiClient } from '../sidecars/workbench/yunxiao-client.mjs';
import { evaluateGitPushSafety } from './git-safety-hook.mjs';
import { matchRequests } from '../sidecars/codeup/conversation-mrs.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const ALLOWED_PLUGIN_FIELDS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'author',
  'homepage',
  'repository',
  'logo',
  'suggestedPrompts',
  'disabled',
]);

let passed = 0;

async function check(label, fn) {
  await fn();
  passed += 1;
  console.log(`  [PASS] ${label}`);
}

/**
 * Minimal stdio JSON-RPC 2.0 client to test the bundled MCP App server end-to-end.
 */
async function runMcpSession(command, args, stepsFn) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, PLUGIN_ROOT: root },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString('utf8');
  });

  let stdoutBuf = '';
  const pending = new Map();
  let nextId = 1;

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(`RPC error ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    }
  });

  function sendRequest(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timed out waiting for ${method}. stderr=${stderrBuf}`));
      }, 10000);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  function sendNotification(method, params = {}) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  try {
    await stepsFn({ sendRequest, sendNotification });
  } finally {
    child.kill();
  }
}

async function main() {
  console.log('Running aliyun-yunxiao plugin verification (Phase 1 + Phase 2)...\n');

  await check('MR writes preserve reviewers and check status and version before submission', async () => {
    const client = new YunxiaoApiClient();
    const raw = {
      status: 'UNDER_REVIEW', targetBranch: 'main', updateTime: 'v1',
      conflictCheckStatus: 'NO_CONFLICT', allRequirementsPass: false,
      reviewers: [{ userId: 'first', reviewOpinionStatus: 'NOT_PASS', hasReviewed: true }],
    };
    const writes = [];
    client.request = async (path, options) => {
      if (!options) return raw;
      writes.push({ path, ...options });
      return { result: true };
    };
    const args = {
      orgId: 'org', repositoryId: '1', localId: '2', expectedUpdate: 'v1', targetBranch: 'main',
    };
    const run = (action, extra = {}) => client.performMrAction({ ...args, action, ...extra });
    await run('addReviewers', { userIds: ['first', 'second'] });
    assert.deepEqual(writes[0].body.userIds, ['first', 'second']);
    assert.ok(writes[0].path.endsWith('/person/REVIEWER'));
    await run('approve', { comment: 'ok' });
    await run('reject');
    assert.deepEqual(writes[1].body, { reviewOpinion: 'PASS', reviewComment: 'ok' });
    assert.deepEqual(writes[2].body, { reviewOpinion: 'NOT_PASS' });
    await assert.rejects(run('merge', { mergeMessage: 'merge' }));
    raw.status = 'TO_BE_MERGED';
    raw.allRequirementsPass = true;
    assert.equal((await client.getChangeRequest(args)).state, 'opened');
    await run('merge', { mergeMessage: 'merge' });
    assert.deepEqual(writes[3].body, {
      mergeType: 'no-fast-forward', mergeMessage: 'merge', removeSourceBranch: false,
    });
    raw.conflictCheckStatus = 'HAS_CONFLICT';
    await assert.rejects(run('merge', { mergeMessage: 'merge' }));
    await assert.rejects(run('approve', { expectedUpdate: 'v0' }));
    raw.status = 'MERGED';
    await assert.rejects(run('approve'));
    assert.equal(writes.length, 4);
  });

  await check('conversation MRs respect repository, branch, session time and open priority', () => {
    const workspace = { host: 'codeup.aliyun.com', path: 'org/team/app', branch: 'feat/a', created: 10 };
    const bindings = new Map([
      ['first', [workspace]],
      ['worktree', [{ ...workspace, branch: 'feat/b' }]],
      ['unrelated', [{ ...workspace, path: 'org/other/app' }]],
    ]);
    const request = { ...workspace, updated: 20, state: 'merged', url: 'merged' };
    const result = matchRequests(bindings, [
      request,
      { ...request, state: 'closed', updated: 5, url: 'old' },
      { ...request, state: 'closed', branch: 'feat/b', url: 'closed' },
      { ...request, state: 'opened', updated: 5, url: 'open' },
      { ...request, host: 'other.example', url: 'other' },
      request,
    ]);
    assert.deepEqual(result.first.map(mr => mr.url), ['open', 'merged']);
    assert.deepEqual(result.worktree.map(mr => mr.url), ['closed']);
    assert.equal(result.unrelated, undefined);
  });

  await check('plugin.json parses cleanly and uses only supported top-level fields', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json'), 'utf8'));
    assert.equal(manifest.name, 'aliyun-yunxiao');
    assert.ok(manifest.description && manifest.description.length > 10);
    for (const key of Object.keys(manifest)) {
      assert.ok(ALLOWED_PLUGIN_FIELDS.has(key), `Unexpected plugin.json field: ${key}`);
    }
    assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length === 3);
    assert.ok(fs.existsSync(path.join(root, manifest.logo)), `Logo file missing: ${manifest.logo}`);
  });

  await check('mcp_config.json defines both namespaced MCP servers (workbench + devops)', () => {
    const mcp = JSON.parse(fs.readFileSync(path.join(root, 'mcp_config.json'), 'utf8'));
    assert.ok(mcp.mcpServers && mcp.mcpServers['aliyun-yunxiao-workbench']);
    assert.ok(mcp.mcpServers && mcp.mcpServers['aliyun-yunxiao-devops']);
    assert.equal(mcp.mcpServers['aliyun-yunxiao-workbench'].command, 'node');
    assert.equal(mcp.mcpServers['aliyun-yunxiao-devops'].command, 'node');
  });

  await check('hooks.json parses cleanly and follows flat/grouped schema', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks.json'), 'utf8'));
    assert.ok(Array.isArray(hooks['aliyun-yunxiao-session-context'].SessionStart));
    assert.ok(Array.isArray(hooks['aliyun-yunxiao-git-safety'].PreToolUse));
    assert.equal(hooks['aliyun-yunxiao-git-safety'].PreToolUse[0].matcher, 'run_command');
  });

  await check('rules/AGENTS.md exists, has no frontmatter, and is under 24KB', () => {
    const rulesPath = path.join(root, 'rules', 'AGENTS.md');
    const content = fs.readFileSync(rulesPath, 'utf8');
    assert.ok(!content.startsWith('---'), 'Plugin rules/AGENTS.md should not have YAML frontmatter');
    assert.ok(Buffer.byteLength(content, 'utf8') < 24000, 'rules/AGENTS.md exceeds 24KB limit');
  });

  await check('all skills have valid YAML frontmatter (name + description)', () => {
    const skillsRoot = path.join(root, 'skills');
    const dirs = fs.readdirSync(skillsRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
    assert.ok(dirs.length >= 4, 'Expected at least 4 Yunxiao skills (Codeup + Projex)');
    for (const dir of dirs) {
      const skillFile = path.join(skillsRoot, dir.name, 'SKILL.md');
      assert.ok(fs.existsSync(skillFile), `Missing SKILL.md in ${dir.name}`);
      const content = fs.readFileSync(skillFile, 'utf8');
      assert.match(content, /^---\r?\n[\s\S]*?\bname:\s*[a-z0-9-]+[\s\S]*?\bdescription:/);
    }
  });

  await check('parseCodeupRemoteUrl parses SSH, ssh://, HTTPS, custom hosts, and ignores GitHub', () => {
    const ssh = parseCodeupRemoteUrl('git@codeup.aliyun.com:60d54f3daccf2bbd6659f3ad/backend/order-service.git');
    assert.equal(ssh.isCodeup, true);
    assert.equal(ssh.organizationId, '60d54f3daccf2bbd6659f3ad');
    assert.equal(ssh.repoFullPath, 'backend/order-service');
    assert.equal(ssh.repoName, 'order-service');
    assert.equal(ssh.webUrl, 'https://codeup.aliyun.com/60d54f3daccf2bbd6659f3ad/backend/order-service');

    const sshScheme = parseCodeupRemoteUrl('ssh://git@codeup.aliyun.com:22/org123/frontend/web-app.git');
    assert.equal(sshScheme.isCodeup, true);
    assert.equal(sshScheme.organizationId, 'org123');

    const https = parseCodeupRemoteUrl('https://user@codeup.aliyun.com/org123/mono-repo.git');
    assert.equal(https.isCodeup, true);
    assert.equal(https.organizationId, 'org123');
    assert.equal(https.repoFullPath, 'mono-repo');

    const custom = parseCodeupRemoteUrl('git@git.corp.internal:org99/team/api.git', ['git.corp.internal']);
    assert.equal(custom.isCodeup, true);
    assert.equal(custom.organizationId, 'org99');

    const github = parseCodeupRemoteUrl('git@github.com:octocat/hello-world.git');
    assert.equal(github.isCodeup, false);
  });

  await check('extractWorkItemIds, maskToken & stripRichTextToPlain work accurately', () => {
    const ids = extractWorkItemIds([
      'feat/REQ-2048-export-retry',
      'a1b2c3d fix(order): handle timeout #98765 (BUG-102)',
    ]);
    assert.deepEqual(ids.sort(), ['#98765', 'BUG-102', 'REQ-2048'].sort());
    assert.equal(maskToken('pt-0fh3abcdef0484'), 'pt-0fh****0484');
    assert.equal(maskToken('short'), '****');

    const yunxiaoJson = JSON.stringify({
      htmlValue:
        '<article class="4ever-article"><p><span>规则如下：</span></p><ul><li>全部商品</li><li>原型：<a href="https://example.com/prd">查看原型</a></li></ul></article>',
      jsonMLValue: ['root', {}, ['p', {}, '规则如下：']],
    });
    const parsed = stripRichTextToPlain(yunxiaoJson);
    assert.ok(!parsed.includes('htmlValue'), 'Must unwrap JSON envelope without leaking htmlValue');
    assert.ok(!parsed.includes('jsonMLValue'), 'Must unwrap JSON envelope without leaking jsonMLValue');
    assert.ok(parsed.includes('规则如下：'));
    assert.ok(parsed.includes('- 全部商品'));
    assert.ok(parsed.includes('[查看原型](https://example.com/prd)'));

    const jsonMlOnly = JSON.stringify({
      jsonMLValue: ['root', {}, ['p', {}, '纯 JsonML 内容']],
    });
    assert.equal(stripRichTextToPlain(jsonMlOnly), '纯 JsonML 内容');

    const mrMdJson = JSON.stringify({
      htmlValue: '## 📋 Description\n<!-- comment -->\n- [ ] Bug fix for Array<string>',
      jsonMLValue: [],
    });
    const parsedMrMd = stripRichTextToPlain(mrMdJson);
    assert.ok(!parsedMrMd.includes('htmlValue') && !parsedMrMd.includes('<!--'));
    assert.ok(parsedMrMd.includes('## 📋 Description'));
    assert.ok(parsedMrMd.includes('Array<string>'));
  });

  await check('evaluateGitPushSafety flags force-push and protected branch pushes, allows feature push', () => {
    assert.equal(evaluateGitPushSafety('git push -f origin feat/test', 'feat/test').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push --force-with-lease origin feat/test', 'feat/test').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push origin +feat/test', 'feat/test').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push origin main', 'feat/test').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push origin HEAD:release/1.2', 'feat/test').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push', 'master').decision, 'force_ask');
    assert.equal(evaluateGitPushSafety('git push -u origin feat/order-export', 'feat/order-export').decision, 'allow');
    assert.equal(evaluateGitPushSafety('npm test', 'main').decision, 'allow');
  });

  await check('SessionStart and PreToolUse hooks return valid protojson on stdin/stdout', () => {
    const sessionOut = execFileSync(
      process.execPath,
      [path.join(root, 'scripts', 'session-context-hook.mjs')],
      {
        input: JSON.stringify({ cwd: root, workspacePaths: [root] }),
        encoding: 'utf8',
      }
    ).trim();
    assert.doesNotThrow(() => JSON.parse(sessionOut));

    const safetyOut = execFileSync(
      process.execPath,
      [path.join(root, 'scripts', 'git-safety-hook.mjs')],
      {
        input: JSON.stringify({
          cwd: root,
          toolCall: { name: 'run_command', args: { CommandLine: 'git status' } },
        }),
        encoding: 'utf8',
      }
    ).trim();
    assert.equal(JSON.parse(safetyOut).decision, 'allow');
  });

  await check('bundled MCP App UI (ui/dist/workbench.html) is self-contained and CSP-safe', () => {
    const htmlPath = path.join(root, 'ui', 'dist', 'workbench.html');
    assert.ok(fs.existsSync(htmlPath), 'Missing ui/dist/workbench.html; run npm run build first');
    const html = fs.readFileSync(htmlPath, 'utf8');
    const bytes = Buffer.byteLength(html, 'utf8');
    assert.ok(bytes > 5000 && bytes < 10 * 1024 * 1024, `Unexpected HTML size: ${bytes} bytes`);
    assert.ok(!html.includes('/*__INLINE_CSS__*/'), 'CSS placeholder was not replaced');
    assert.ok(!html.includes('/*__INLINE_JS__*/'), 'JS placeholder was not replaced');
    assert.ok(!/<script[^>]+src=/i.test(html), 'External <script src> violates MCP App default CSP');
    assert.ok(!/<link[^>]+rel=["']stylesheet["']/i.test(html), 'External stylesheet violates MCP App default CSP');
  });

  await check('native Sidecar UI (sidecars/codeup/sidecar.json + ui/dist/sidecar.html) is valid', () => {
    const sidecarJsonPath = path.join(root, 'sidecars', 'codeup', 'sidecar.json');
    const sidecarMainPath = path.join(root, 'sidecars', 'codeup', 'main.mjs');
    const sidecarHtmlPath = path.join(root, 'ui', 'dist', 'sidecar.html');
    assert.ok(fs.existsSync(sidecarJsonPath), 'Missing sidecars/codeup/sidecar.json');
    assert.ok(fs.existsSync(sidecarMainPath), 'Missing sidecars/codeup/main.mjs');
    assert.ok(fs.existsSync(sidecarHtmlPath), 'Missing ui/dist/sidecar.html');
    const cfg = JSON.parse(fs.readFileSync(sidecarJsonPath, 'utf8'));
    assert.equal(cfg.has_web_ui, true);
    assert.equal(cfg.ui_config?.views?.[0]?.entrypoint, 'SIDECAR_UI_ENTRYPOINT_AUX_PANE');
    const html = fs.readFileSync(sidecarHtmlPath, 'utf8');
    assert.ok(html.includes('<script src="/preload.js"></script>'), 'sidecar.html must load /preload.js');
  });

  await check('dark & light palette meets WCAG AA (>= 4.5:1) contrast requirements', () => {
    const lum = (hex) => {
      const m = hex.replace('#', '');
      const [r, g, b] = [0, 2, 4].map((i) => {
        const s = parseInt(m.slice(i, i + 2), 16) / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => {
      const l1 = Math.max(lum(a), lum(b));
      const l2 = Math.min(lum(a), lum(b));
      return (l1 + 0.05) / (l2 + 0.05);
    };
    // Dark theme (#141416 canvas)
    const darkBg = '#141416';
    for (const [name, fg] of [
      ['dark primary text', '#f1f1f4'],
      ['dark muted text (70% mix)', '#aeafb3'],
      ['dark placeholder (56% mix)', '#909195'],
      ['dark open green', '#4ade80'],
      ['dark merged purple', '#c4b5fd'],
      ['dark error red', '#fca5a5'],
      ['dark warn amber', '#fcd34d'],
    ]) {
      const r = ratio(fg, darkBg);
      assert.ok(r >= 4.5, `${name} (${fg} on ${darkBg}) failed WCAG AA: ${r.toFixed(2)}:1`);
    }
    // Light theme (#ffffff canvas)
    const lightBg = '#ffffff';
    for (const [name, fg] of [
      ['light primary text', '#18181b'],
      ['light open green', '#15803d'],
      ['light merged purple', '#6d28d9'],
      ['light error red', '#b91c1c'],
      ['light warn amber', '#92400e'],
    ]) {
      const r = ratio(fg, lightBg);
      assert.ok(r >= 4.5, `${name} (${fg} on ${lightBg}) failed WCAG AA: ${r.toFixed(2)}:1`);
    }
  });

  await check('mcp_config.json exact launcher passes live stdio JSON-RPC handshake (tools, resources, entrypoints)', async () => {
    const serverPath = path.join(root, 'sidecars', 'workbench', 'dist', 'server.mjs');
    assert.ok(fs.existsSync(serverPath), 'Missing sidecars/workbench/dist/server.mjs; run npm run build first');
    const mcpCfg = JSON.parse(fs.readFileSync(path.join(root, 'mcp_config.json'), 'utf8'));
    const wbCfg = mcpCfg.mcpServers['aliyun-yunxiao-workbench'];

    await runMcpSession(wbCfg.command, wbCfg.args, async ({ sendRequest, sendNotification }) => {
      const init = await sendRequest('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'verify-test', version: '1.0.0' },
      });
      assert.ok(init.capabilities?.resources, 'Server must declare resources capability');
      assert.ok(init.capabilities?.tools, 'Server must declare tools capability');
      sendNotification('notifications/initialized', {});

      const toolsRes = await sendRequest('tools/list', {});
      const openTool = toolsRes.tools.find((t) => t.name === 'open_yunxiao_workbench');
      assert.ok(openTool, 'open_yunxiao_workbench tool missing');
      assert.equal(openTool._meta?.ui?.resourceUri, 'ui://yunxiao/workbench.html');
      const entrypoints = openTool._meta?.['com.google.antigravity/ui']?.entrypoints || [];
      assert.ok(entrypoints.some((e) => e.type === 'aux_pane'), 'Missing aux_pane entrypoint');
      assert.ok(entrypoints.some((e) => e.type === 'global'), 'Missing global sidebar entrypoint');

      const saveTool = toolsRes.tools.find((t) => t.name === 'yunxiao_app_save_config');
      assert.ok(saveTool, 'yunxiao_app_save_config tool missing');
      assert.deepEqual(saveTool._meta?.ui?.visibility, ['app'], 'Token config tool must be app-only');

      const diffTool = toolsRes.tools.find((t) => t.name === 'yunxiao_app_get_mr_diffs');
      assert.ok(diffTool, 'yunxiao_app_get_mr_diffs tool missing');
      assert.deepEqual(diffTool._meta?.ui?.visibility, ['app'], 'Diff tool must be app-only');

      for (const projexToolName of [
        'yunxiao_app_list_projects',
        'yunxiao_app_list_workitems',
        'yunxiao_app_get_workitem',
        'yunxiao_app_list_workitem_code',
        'yunxiao_app_list_org_members',
        'yunxiao_app_get_workitem_create_meta',
        'yunxiao_app_create_workitem',
        'yunxiao_app_get_workitem_workflow',
        'yunxiao_app_update_workitem',
        'yunxiao_app_create_daily_report',
      ]) {
        const pt = toolsRes.tools.find((t) => t.name === projexToolName);
        assert.ok(pt, `${projexToolName} tool missing`);
        assert.deepEqual(pt._meta?.ui?.visibility, ['app'], `${projexToolName} must be app-only`);
      }

      const resList = await sendRequest('resources/list', {});
      const uiRes = resList.resources.find((r) => r.uri === 'ui://yunxiao/workbench.html');
      assert.ok(uiRes, 'ui://yunxiao/workbench.html resource missing');
      assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

      const readRes = await sendRequest('resources/read', { uri: 'ui://yunxiao/workbench.html' });
      assert.equal(readRes.contents[0].mimeType, 'text/html;profile=mcp-app');
      assert.ok(readRes.contents[0].text.includes('<!DOCTYPE html>'));

      // Entrypoint launch with empty args {} must succeed without error
      const callRes = await sendRequest('tools/call', {
        name: 'open_yunxiao_workbench',
        arguments: {},
      });
      assert.ok(!callRes.isError, 'open_yunxiao_workbench({}) should not error');
      assert.ok(callRes.structuredContent?.config, 'structuredContent.config missing');
      assert.equal(callRes.structuredContent.config.token, undefined, 'Raw token must never be exposed');
    });
  });

  console.log(`\nAll ${passed} checks passed!`);
}

main().catch((err) => {
  console.error('\n[FAIL]', err);
  process.exit(1);
});
