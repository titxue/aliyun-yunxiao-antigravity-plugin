#!/usr/bin/env node
/**
 * Detects Alibaba Cloud Yunxiao Codeup repository metadata from a local Git workspace.
 * Usable both as an ES module and as a standalone CLI:
 *   node detect-codeup-repo.mjs [workspacePath]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_CODEUP_HOST_PATTERNS = [
  /^codeup\.aliyun\.com$/i,
  /^codeup\.[a-z0-9-]+\.aliyuncs\.com$/i,
  /^[a-z0-9-]+\.devops\.aliyuncs\.com$/i,
];

/**
 * Parse simple KEY=VALUE lines from an env file (ignores comments and blank lines).
 */
export function parseEnvFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return {};
  const result = {};
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Load plugin configuration from standard user locations without mutating process.env.
 * Priority (highest first): process.env > pluginRoot/.env.local > PLUGIN_DATA > ~/.yunxiao-plugin.env > ~/.config/aliyun-yunxiao-plugin/config.json
 */
export function loadPluginConfig(pluginRoot = '') {
  const home = os.homedir();
  const merged = {};

  const jsonCandidates = [
    path.join(home, '.config', 'aliyun-yunxiao-plugin', 'config.json'),
    process.env.PLUGIN_DATA && path.join(process.env.PLUGIN_DATA, 'config.json'),
  ].filter(Boolean);

  for (const jsonPath of jsonCandidates) {
    if (fs.existsSync(jsonPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (v !== undefined && v !== null && String(v).trim() !== '') {
              merged[k] = String(v);
            }
          }
        }
      } catch {
        // Ignore malformed local JSON here; launcher handles validation explicitly.
      }
    }
  }

  const envCandidates = [
    path.join(home, '.yunxiao-plugin.env'),
    process.env.PLUGIN_DATA && path.join(process.env.PLUGIN_DATA, '.env'),
    pluginRoot && path.join(pluginRoot, '.env.local'),
  ].filter(Boolean);

  for (const envPath of envCandidates) {
    Object.assign(merged, parseEnvFile(envPath));
  }

  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && v !== '') {
      merged[k] = v;
    }
  }

  return merged;
}

function getExtraCodeupHosts(config = {}) {
  const raw = config.CODEUP_HOSTS || process.env.CODEUP_HOSTS || '';
  return raw
    .split(/[,;\s]+/)
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function isCodeupHost(host, extraHosts = []) {
  if (!host) return false;
  const normalized = host.toLowerCase();
  if (extraHosts.includes(normalized)) return true;
  return DEFAULT_CODEUP_HOST_PATTERNS.some((re) => re.test(normalized));
}

/**
 * Parse a Git remote URL (SSH SCP-style, ssh://, or http(s)://) into Codeup components.
 */
export function parseCodeupRemoteUrl(remoteUrl, extraHosts = []) {
  if (!remoteUrl || typeof remoteUrl !== 'string') {
    return { isCodeup: false, host: '', organizationId: '', repoFullPath: '', repoName: '', webUrl: '' };
  }

  const trimmed = remoteUrl.trim();
  let host = '';
  let rawPath = '';

  // Format 1: SCP-like SSH (git@codeup.aliyun.com:org/group/repo.git)
  const scpMatch = trimmed.match(/^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/);
  if (scpMatch && !trimmed.includes('://')) {
    host = scpMatch[1];
    rawPath = scpMatch[2];
  } else {
    // Format 2: URL with scheme (https://..., ssh://git@codeup.aliyun.com:22/...)
    try {
      const parsed = new URL(trimmed);
      host = parsed.hostname;
      rawPath = parsed.pathname;
    } catch {
      return { isCodeup: false, host: '', organizationId: '', repoFullPath: '', repoName: '', webUrl: '' };
    }
  }

  const matched = isCodeupHost(host, extraHosts);
  const cleanPath = rawPath.replace(/^\/+/, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const segments = cleanPath.split('/').filter(Boolean);

  let organizationId = '';
  let repoFullPath = cleanPath;
  let repoName = segments[segments.length - 1] || '';

  if (matched && segments.length >= 2) {
    organizationId = segments[0];
    repoFullPath = segments.slice(1).join('/');
    repoName = segments[segments.length - 1];
  }

  const webUrl = matched && cleanPath ? `https://${host}/${cleanPath}` : '';

  return {
    isCodeup: matched,
    host,
    organizationId,
    repoFullPath,
    repoName,
    webUrl,
  };
}

function runGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 4000,
      windowsHide: true,
    }).trim();
  } catch {
    return '';
  }
}

export function extractWorkItemIds(texts = []) {
  const found = new Set();
  const combined = texts.filter(Boolean).join('\n');

  // Pattern 1: #12345 (common Yunxiao / GitHub reference)
  for (const m of combined.matchAll(/(?:^|[\s([（/:])#(\d{3,10})\b/g)) {
    found.add(`#${m[1]}`);
  }
  // Pattern 2: PROJ-123 / REQ-456 / BUG-789 / TASK-101
  for (const m of combined.matchAll(/\b([A-Z]{2,10}-\d{1,8})\b/g)) {
    found.add(m[1]);
  }
  return Array.from(found);
}

function parseRemotes(remoteOutput) {
  const map = new Map();
  for (const line of remoteOutput.split(/\r?\n/)) {
    const match = line.trim().match(/^(\S+)\s+(\S+)\s+\((fetch|push)\)$/);
    if (!match) continue;
    const [, name, url, kind] = match;
    if (!map.has(name) || kind === 'fetch') {
      map.set(name, url);
    }
  }
  return Array.from(map.entries()).map(([name, url]) => ({ name, url }));
}

function detectDefaultBranch(cwd, remoteName) {
  if (remoteName) {
    const sym = runGit(['symbolic-ref', `refs/remotes/${remoteName}/HEAD`], cwd);
    const prefix = `refs/remotes/${remoteName}/`;
    if (sym.startsWith(prefix)) {
      return sym.slice(prefix.length);
    }
  }

  const remoteBranches = runGit(['branch', '-r', '--format=%(refname:short)'], cwd)
    .split(/\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const candidate of ['main', 'master', 'develop']) {
    if (remoteBranches.includes(`${remoteName}/${candidate}`)) {
      return candidate;
    }
  }

  const localBranches = runGit(['branch', '--format=%(refname:short)'], cwd)
    .split(/\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const candidate of ['main', 'master', 'develop']) {
    if (localBranches.includes(candidate)) {
      return candidate;
    }
  }

  return 'master';
}

export function detectCodeupRepo(targetDir = process.cwd(), options = {}) {
  const resolvedDir = targetDir ? path.resolve(targetDir) : process.cwd();
  if (!fs.existsSync(resolvedDir)) {
    return { isGitRepo: false, isCodeup: false, error: `Path does not exist: ${resolvedDir}` };
  }

  const repoRoot = runGit(['rev-parse', '--show-toplevel'], resolvedDir);
  if (!repoRoot) {
    return { isGitRepo: false, isCodeup: false, cwd: resolvedDir };
  }

  const config = loadPluginConfig(options.pluginRoot);
  const extraHosts = options.extraHosts || getExtraCodeupHosts(config);
  const remotes = parseRemotes(runGit(['remote', '-v'], repoRoot));

  const parsedRemotes = remotes.map((r) => ({
    ...r,
    parsed: parseCodeupRemoteUrl(r.url, extraHosts),
  }));

  const selected =
    parsedRemotes.find((r) => r.name === 'origin' && r.parsed.isCodeup) ||
    parsedRemotes.find((r) => r.parsed.isCodeup) ||
    parsedRemotes.find((r) => r.name === 'origin') ||
    parsedRemotes[0] ||
    null;

  const remoteName = selected?.name || '';
  const remoteUrl = selected?.url || '';
  const parsed = selected?.parsed || {
    isCodeup: false,
    host: '',
    organizationId: '',
    repoFullPath: '',
    repoName: '',
    webUrl: '',
  };

  const currentBranch =
    runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot) ||
    runGit(['symbolic-ref', '--short', 'HEAD'], repoRoot);
  const defaultBranch = detectDefaultBranch(repoRoot, remoteName);
  const statusOutput = runGit(['status', '--porcelain'], repoRoot);
  const isDirty = statusOutput.length > 0;
  const changedFilesCount = isDirty ? statusOutput.split(/\r?\n/).filter(Boolean).length : 0;

  let ahead = 0;
  let behind = 0;
  if (remoteName && defaultBranch && currentBranch && currentBranch !== 'HEAD') {
    const revList = runGit(
      ['rev-list', '--left-right', '--count', `${remoteName}/${defaultBranch}...HEAD`],
      repoRoot
    );
    const parts = revList.split(/\s+/).map((n) => Number.parseInt(n, 10));
    if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      behind = parts[0];
      ahead = parts[1];
    }
  }

  const recentCommitsRaw = runGit(['log', '-n', '5', '--format=%h %s'], repoRoot);
  const recentCommits = recentCommitsRaw ? recentCommitsRaw.split(/\r?\n/).filter(Boolean) : [];
  const workItemIds = extractWorkItemIds([currentBranch, ...recentCommits]);

  return {
    isGitRepo: true,
    isCodeup: parsed.isCodeup,
    repoRoot,
    remoteName,
    remoteUrl,
    host: parsed.host,
    organizationId: parsed.organizationId || config.YUNXIAO_ORG_ID || '',
    repoFullPath: parsed.repoFullPath,
    repoName: parsed.repoName,
    webUrl: parsed.webUrl,
    currentBranch,
    defaultBranch,
    isDirty,
    changedFilesCount,
    ahead,
    behind,
    recentCommits,
    workItemIds,
  };
}

// CLI entrypoint (guard basename as well so bundling into server.mjs never triggers CLI mode)
const __filename = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  path.basename(process.argv[1]) === 'detect-codeup-repo.mjs' &&
  path.resolve(process.argv[1]) === path.resolve(__filename)
) {
  const targetDir = process.argv[2] || process.cwd();
  const info = detectCodeupRepo(targetDir);
  process.stdout.write(`${JSON.stringify(info, null, 2)}\n`);
}
