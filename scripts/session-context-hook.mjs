#!/usr/bin/env node
/**
 * Antigravity SessionStart Hook:
 * Detects whether the active workspace is an Alibaba Cloud Codeup repository and
 * injects concise repository context once at session startup.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCodeupRepo } from '../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = process.env.PLUGIN_ROOT || path.resolve(__dirname, '..');

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function normalizePath(p) {
  if (!p || typeof p !== 'string') return '';
  if (p.startsWith('file:///')) {
    let decoded = decodeURIComponent(p.slice('file:///'.length));
    if (/^[A-Za-z]:/.test(decoded)) {
      return decoded.replace(/\//g, '\\');
    }
    return `/${decoded}`;
  }
  return p;
}

async function main() {
  const raw = await readStdin();
  if (!raw) {
    process.stdout.write('{}\n');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stdout.write('{}\n');
    return;
  }

  const candidates = [];
  if (payload.cwd) candidates.push(normalizePath(payload.cwd));
  if (Array.isArray(payload.workspacePaths)) {
    for (const wp of payload.workspacePaths) {
      const normalized = normalizePath(wp);
      if (normalized && !candidates.includes(normalized)) {
        candidates.push(normalized);
      }
    }
  }

  let detected = null;
  for (const dir of candidates) {
    const info = detectCodeupRepo(dir, { pluginRoot });
    if (info.isGitRepo && info.isCodeup) {
      detected = info;
      break;
    }
  }

  if (!detected) {
    process.stdout.write('{}\n');
    return;
  }

  const summaryLines = [
    '[aliyun-yunxiao] 已自动识别当前工作区为阿里云效 Codeup 仓库：',
    `- organizationId: ${detected.organizationId || '(未从 remote 解析，请通过 MCP 查询)'}`,
    `- repoFullPath: ${detected.repoFullPath}`,
    `- webUrl: ${detected.webUrl}`,
    `- remote: ${detected.remoteName} (${detected.remoteUrl})`,
    `- branch: ${detected.currentBranch} -> defaultBranch: ${detected.defaultBranch} (ahead ${detected.ahead}, behind ${detected.behind}, ${detected.isDirty ? `dirty: ${detected.changedFilesCount} files` : 'clean'})`,
  ];

  if (detected.workItemIds.length > 0) {
    summaryLines.push(`- detectedWorkItemIds: ${detected.workItemIds.join(', ')}`);
  }

  const output = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: summaryLines.join('\n'),
        },
      },
    ],
  };

  process.stdout.write(`${JSON.stringify(output)}\n`);
}

main().catch(() => {
  process.stdout.write('{}\n');
});
