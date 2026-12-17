#!/usr/bin/env node
/**
 * Antigravity PreToolUse Hook (matcher: run_command):
 * Prompts for explicit user confirmation before force-pushing or directly pushing
 * to protected branches in a detected Alibaba Cloud Codeup repository.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectCodeupRepo } from '../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = process.env.PLUGIN_ROOT || path.resolve(__dirname, '..');

const PROTECTED_BRANCH_PATTERNS = [
  /^(?:main|master|prod|production)$/i,
  /^release(?:\/.+)?$/i,
];

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function isProtectedBranch(branch) {
  if (!branch) return false;
  return PROTECTED_BRANCH_PATTERNS.some((re) => re.test(branch.trim()));
}

/**
 * Inspect a shell command string for high-risk git push operations.
 * Exported for unit testing.
 */
export function evaluateGitPushSafety(commandLine, currentBranch = '') {
  if (!commandLine || typeof commandLine !== 'string') {
    return { decision: 'allow' };
  }

  // Match git push invocations (including chained commands separated by ; && ||)
  const segments = commandLine.split(/(?:&&|\|\||;|\r?\n)/);
  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!/\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+push\b/i.test(trimmed)) {
      continue;
    }

    const isForce =
      /(?:^|\s)(?:-f|--force|--force-with-lease|--force-if-includes)(?:\s|=|$)/i.test(trimmed) ||
      /\bpush\b[^\n]*\s\+\S+/i.test(trimmed);

    if (isForce) {
      return {
        decision: 'force_ask',
        reason:
          '检测到针对云效 Codeup 仓库的强制推送（git push --force / -f），可能覆盖远端提交历史。请确认是否继续执行。',
      };
    }

    // Check if explicitly pushing to a protected branch refspec
    const tokens = trimmed.split(/\s+/);
    const pushIdx = tokens.findIndex((t) => t.toLowerCase() === 'push');
    const afterPush = tokens.slice(pushIdx + 1).filter((t) => !t.startsWith('-'));

    // afterPush[0] is typically remote (e.g. origin), afterPush[1..] are refspecs
    const refspecs = afterPush.slice(1);
    if (refspecs.length > 0) {
      for (const spec of refspecs) {
        const target = spec.includes(':') ? spec.split(':').pop() : spec;
        const cleanTarget = target.replace(/^\+/, '').replace(/^refs\/heads\//, '');
        if (isProtectedBranch(cleanTarget)) {
          return {
            decision: 'force_ask',
            reason: `检测到直接向云效 Codeup 保护分支（${cleanTarget}）执行 git push，建议通过特性分支提交 Codeup MR 合入。请确认是否继续执行。`,
          };
        }
      }
    } else if (isProtectedBranch(currentBranch)) {
      return {
        decision: 'force_ask',
        reason: `当前位于受保护分支（${currentBranch}），直接 git push 将绕过 Codeup MR 评审流程。请确认是否继续执行。`,
      };
    }
  }

  return { decision: 'allow' };
}

async function main() {
  const raw = await readStdin();
  if (!raw) {
    process.stdout.write('{"decision":"allow"}\n');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stdout.write('{"decision":"allow"}\n');
    return;
  }

  const args = payload?.toolCall?.args || {};
  const commandLine = args.CommandLine || args.command || '';
  if (!commandLine || !/\bgit\b[\s\S]*\bpush\b/i.test(commandLine)) {
    process.stdout.write('{"decision":"allow"}\n');
    return;
  }

  const cwd = payload.cwd || (Array.isArray(payload.workspacePaths) ? payload.workspacePaths[0] : '');
  const repoInfo = cwd ? detectCodeupRepo(cwd, { pluginRoot }) : { isCodeup: false };

  if (!repoInfo.isGitRepo || !repoInfo.isCodeup) {
    process.stdout.write('{"decision":"allow"}\n');
    return;
  }

  const result = evaluateGitPushSafety(commandLine, repoInfo.currentBranch);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  main().catch(() => {
    process.stdout.write('{"decision":"allow"}\n');
  });
}
