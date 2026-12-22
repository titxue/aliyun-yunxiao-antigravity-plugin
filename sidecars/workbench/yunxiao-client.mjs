/**
 * Alibaba Cloud Yunxiao OpenAPI v1 client & local env credential manager.
 * Uses Node.js >= 20 built-in fetch (zero external HTTP dependencies).
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  detectCodeupRepo,
  loadPluginConfig,
  parseCodeupRemoteUrl,
  parseEnvFile,
} from '../../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';

const execFileAsync = promisify(execFile);

export const DEFAULT_API_BASE = 'https://openapi-rdc.aliyuncs.com';
export const DEFAULT_TOOLSETS = 'code-management,organization-management,project-management';
export const PAT_CONSOLE_URL = 'https://account-devops.aliyun.com/settings/personalAccessToken';

export function getDefaultCloneDir() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'scratch');
}

export function expandHomePath(rawPath) {
  const p = String(rawPath || '').trim();
  if (!p) return getDefaultCloneDir();
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(os.homedir(), p.slice(2));
  }
  return p;
}

export function getEnvFilePath() {
  return path.join(os.homedir(), '.yunxiao-plugin.env');
}

export function maskToken(token) {
  if (!token || typeof token !== 'string') return '';
  const trimmed = token.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 6)}****${trimmed.slice(-4)}`;
}

export function isPlaceholderToken(token) {
  if (!token || typeof token !== 'string') return true;
  const t = token.trim();
  return !t || t === 'your_yunxiao_personal_access_token_here' || t.startsWith('<');
}

/**
 * Load effective plugin config and sanitize token before exposing to UI.
 */
export function getSafeConfigStatus(pluginRoot = '') {
  const cfg = loadPluginConfig(pluginRoot);
  const rawToken = (cfg.YUNXIAO_ACCESS_TOKEN || '').trim();
  const configured = !isPlaceholderToken(rawToken);
  return {
    configured,
    tokenMasked: configured ? maskToken(rawToken) : '',
    apiBase: (cfg.YUNXIAO_API_BASE || DEFAULT_API_BASE).replace(/\/+$/, ''),
    defaultOrgId: (cfg.YUNXIAO_ORG_ID || '').trim(),
    toolsets: (cfg.DEVOPS_TOOLSETS || DEFAULT_TOOLSETS).trim(),
    codeupHosts: (cfg.CODEUP_HOSTS || '').trim(),
    enableDailyReport: /^(1|true|yes|on)$/i.test(String(cfg.YUNXIAO_ENABLE_DAILY_REPORT || '').trim()),
    cloneDir: (cfg.YUNXIAO_CLONE_DIR || '').trim() || getDefaultCloneDir(),
    defaultCloneDir: getDefaultCloneDir(),
    cloneProtocol: String(cfg.YUNXIAO_CLONE_PROTOCOL || 'ssh').trim().toLowerCase() === 'https' ? 'https' : 'ssh',
    envFilePath: getEnvFilePath(),
    patConsoleUrl: PAT_CONSOLE_URL,
  };
}

/**
 * Save plugin configuration into ~/.yunxiao-plugin.env atomically with restricted permissions.
 * Preserves existing token if `token` is omitted/empty and `clearToken` is false.
 */
export function saveEnvConfig(patch = {}) {
  const envFile = getEnvFilePath();
  const existing = parseEnvFile(envFile);
  const next = { ...existing };

  if (patch.clearToken) {
    delete next.YUNXIAO_ACCESS_TOKEN;
  } else if (typeof patch.token === 'string' && patch.token.trim() !== '') {
    next.YUNXIAO_ACCESS_TOKEN = patch.token.trim();
  }

  if (typeof patch.apiBase === 'string') {
    const cleaned = patch.apiBase.trim().replace(/\/+$/, '');
    if (cleaned && cleaned !== DEFAULT_API_BASE) {
      next.YUNXIAO_API_BASE = cleaned;
    } else {
      delete next.YUNXIAO_API_BASE;
    }
  }

  if (typeof patch.defaultOrgId === 'string') {
    const cleaned = patch.defaultOrgId.trim();
    if (cleaned) next.YUNXIAO_ORG_ID = cleaned;
    else delete next.YUNXIAO_ORG_ID;
  }

  if (typeof patch.toolsets === 'string') {
    const cleaned = patch.toolsets.trim();
    if (cleaned) next.DEVOPS_TOOLSETS = cleaned;
    else delete next.DEVOPS_TOOLSETS;
  }

  if (typeof patch.codeupHosts === 'string') {
    const cleaned = patch.codeupHosts.trim();
    if (cleaned) next.CODEUP_HOSTS = cleaned;
    else delete next.CODEUP_HOSTS;
  }

  if (typeof patch.enableDailyReport === 'boolean') {
    if (patch.enableDailyReport) next.YUNXIAO_ENABLE_DAILY_REPORT = 'true';
    else delete next.YUNXIAO_ENABLE_DAILY_REPORT;
  }

  if (typeof patch.cloneDir === 'string') {
    const cleaned = patch.cloneDir.trim();
    if (cleaned && path.resolve(expandHomePath(cleaned)) !== path.resolve(getDefaultCloneDir())) {
      next.YUNXIAO_CLONE_DIR = cleaned;
    } else {
      delete next.YUNXIAO_CLONE_DIR;
    }
  }

  if (typeof patch.cloneProtocol === 'string') {
    const cleaned = patch.cloneProtocol.trim().toLowerCase();
    if (cleaned === 'https') next.YUNXIAO_CLONE_PROTOCOL = 'https';
    else delete next.YUNXIAO_CLONE_PROTOCOL;
  }

  const lines = [
    '# Alibaba Cloud Yunxiao Antigravity Plugin Configuration',
    '# Managed by aliyun-yunxiao Workbench (do NOT commit this file to Git)',
  ];
  const orderedKeys = [
    'YUNXIAO_ACCESS_TOKEN',
    'YUNXIAO_API_BASE',
    'YUNXIAO_ORG_ID',
    'DEVOPS_TOOLSETS',
    'CODEUP_HOSTS',
    'YUNXIAO_ENABLE_DAILY_REPORT',
    'YUNXIAO_CLONE_DIR',
    'YUNXIAO_CLONE_PROTOCOL',
  ];
  const seen = new Set();
  for (const key of orderedKeys) {
    if (next[key]) {
      lines.push(`${key}=${next[key]}`);
      seen.add(key);
    }
  }
  for (const [key, val] of Object.entries(next)) {
    if (!seen.has(key) && val !== undefined && val !== '') {
      lines.push(`${key}=${val}`);
    }
  }

  const tmpPath = `${envFile}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, `${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, envFile);
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(envFile, 0o600);
    } catch {
      // Ignore chmod errors on restricted filesystems.
    }
  }

  return envFile;
}

function sanitizeRepoFolderName(rawName, fallbackUrl = '') {
  let base = String(rawName || '').trim();
  if (!base && fallbackUrl) {
    base = String(fallbackUrl).split('/').pop() || '';
  }
  base = base.replace(/\.git$/i, '').split('/').pop().split('\\').pop().trim();
  base = base.replace(/[<>:"|?*\x00-\x1f]/g, '_');
  if (!base || base === '.' || base === '..') {
    throw new Error('无效的仓库目录名。');
  }
  return base;
}

/**
 * Safely clone a Codeup repository into `targetDir/<repoName>`, or fast-forward pull if already cloned.
 */
export async function cloneOrPullRepository({
  pluginRoot = '',
  repoName = '',
  sshUrl = '',
  httpUrl = '',
  webUrl = '',
  targetDir = '',
  existingRepoDir = '',
  protocol = '',
} = {}) {
  const cfg = getSafeConfigStatus(pluginRoot);
  const chosenProtocol = (protocol || cfg.cloneProtocol || 'ssh').toLowerCase() === 'https' ? 'https' : 'ssh';
  const fallbackHttp = webUrl ? `${webUrl.replace(/\/+$/, '').replace(/\.git$/i, '')}.git` : '';
  const cloneUrl =
    chosenProtocol === 'https'
      ? (httpUrl || fallbackHttp || sshUrl).trim()
      : (sshUrl || httpUrl || fallbackHttp).trim();

  if (!cloneUrl || cloneUrl.startsWith('-') || !/^(git@|ssh:\/\/|https?:\/\/)/i.test(cloneUrl)) {
    throw new Error('未能获取到有效的仓库克隆地址（SSH/HTTPS）。');
  }

  let baseDir = path.resolve(expandHomePath(targetDir || cfg.cloneDir || getDefaultCloneDir()));
  let repoDir = '';
  const resolvedExisting = existingRepoDir ? path.resolve(expandHomePath(existingRepoDir)) : '';
  if (resolvedExisting && fs.existsSync(path.join(resolvedExisting, '.git'))) {
    repoDir = resolvedExisting;
    baseDir = path.dirname(resolvedExisting);
  } else {
    const folderName = sanitizeRepoFolderName(repoName, cloneUrl);
    repoDir = path.resolve(baseDir, folderName);
    if (!repoDir.startsWith(`${baseDir}${path.sep}`)) {
      throw new Error('目标目录路径越界，已拒绝操作。');
    }
    fs.mkdirSync(baseDir, { recursive: true });
  }
  const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const runGit = async (args, cwd = baseDir) => {
    try {
      return await execFileAsync('git', args, {
        cwd,
        env: gitEnv,
        windowsHide: true,
        timeout: 120000,
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch (err) {
      const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
      const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || 'Git 命令执行失败';
      throw new Error(firstLine.slice(0, 260));
    }
  };

  if (fs.existsSync(repoDir)) {
    const gitMeta = path.join(repoDir, '.git');
    if (!fs.existsSync(gitMeta)) {
      const entries = fs.readdirSync(repoDir);
      if (entries.length > 0) {
        throw new Error(`目标路径已存在同名非 Git 文件夹：${repoDir}`);
      }
      await runGit(['clone', '--', cloneUrl, repoDir], baseDir);
      const { stdout: brOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoDir).catch(() => ({ stdout: '' }));
      return {
        action: 'cloned',
        repoDir,
        branch: brOut.trim(),
        cloneUrl,
        message: `已克隆到 ${repoDir}`,
      };
    }

    await runGit(['fetch', '--all', '--prune'], repoDir);
    const { stdout: brOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoDir).catch(() => ({ stdout: '' }));
    const { stdout: statusOut } = await runGit(['status', '--porcelain'], repoDir).catch(() => ({ stdout: '' }));
    const branch = brOut.trim();
    if (statusOut.trim()) {
      return {
        action: 'fetched_dirty',
        repoDir,
        branch,
        cloneUrl,
        message: `仓库已存在且有未提交改动，已执行 git fetch（跳过 pull 以保护本地修改）`,
      };
    }
    try {
      await runGit(['pull', '--ff-only'], repoDir);
      return {
        action: 'pulled',
        repoDir,
        branch,
        cloneUrl,
        message: `仓库已存在，已拉取最新代码（${branch || '当前分支'}）`,
      };
    } catch {
      return {
        action: 'fetched_diverged',
        repoDir,
        branch,
        cloneUrl,
        message: `仓库已存在且当前分支无法快进合并，已执行 git fetch（请手动处理分支合并）`,
      };
    }
  }

  await runGit(['clone', '--', cloneUrl, repoDir], baseDir);
  localCodeupScanCache.clear();
  const { stdout: brOut } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], repoDir).catch(() => ({ stdout: '' }));
  return {
    action: 'cloned',
    repoDir,
    branch: brOut.trim(),
    cloneUrl,
    message: `已克隆到 ${repoDir}`,
  };
}

const localCodeupScanCache = new Map();
const LOCAL_SCAN_TTL_MS = 120_000;
const LOCAL_SCAN_DISK_TTL_MS = 10 * 60_000;
const LOCAL_SCAN_CACHE_FILE = path.join(os.homedir(), '.yunxiao-local-repos-cache.json');

const apiResponseCache = new Map();
const apiInflight = new Map();
const mrListSwrCache = new Map();
const MR_LIST_FRESH_MS = 10_000;
const MR_LIST_SWR_MS = 30_000;

export function clearApiCaches() {
  apiResponseCache.clear();
  mrSnapshotCache.clear();
  mrListSwrCache.clear();
}

async function cachedApiCall(cacheKey, ttlMs, loader, { forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const hit = apiResponseCache.get(cacheKey);
    if (hit && Date.now() - hit.fetchedAt < ttlMs) {
      return hit.value;
    }
    const inflight = apiInflight.get(cacheKey);
    if (inflight) return inflight;
  }
  const promise = Promise.resolve()
    .then(loader)
    .then((value) => {
      apiResponseCache.set(cacheKey, { fetchedAt: Date.now(), value });
      return value;
    })
    .finally(() => {
      if (apiInflight.get(cacheKey) === promise) {
        apiInflight.delete(cacheKey);
      }
    });
  apiInflight.set(cacheKey, promise);
  return promise;
}

function readLocalScanDiskCache(cacheKey) {
  try {
    if (!fs.existsSync(LOCAL_SCAN_CACHE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(LOCAL_SCAN_CACHE_FILE, 'utf8'));
    const entry = raw?.entries?.[cacheKey];
    if (!entry || !Array.isArray(entry.data?.repos)) return null;
    if (Date.now() - Number(entry.fetchedAt || 0) > LOCAL_SCAN_DISK_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

function writeLocalScanDiskCache(cacheKey, data) {
  try {
    let raw = { version: 1, entries: {} };
    if (fs.existsSync(LOCAL_SCAN_CACHE_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(LOCAL_SCAN_CACHE_FILE, 'utf8'));
        if (parsed && typeof parsed.entries === 'object') raw = parsed;
      } catch {
        // Reset corrupt cache file
      }
    }
    raw.entries[cacheKey] = { fetchedAt: Date.now(), data };
    // Keep at most 6 recent cache keys
    const keys = Object.keys(raw.entries);
    if (keys.length > 6) {
      keys
        .sort((a, b) => (raw.entries[b]?.fetchedAt || 0) - (raw.entries[a]?.fetchedAt || 0))
        .slice(6)
        .forEach((k) => delete raw.entries[k]);
    }
    fs.writeFileSync(LOCAL_SCAN_CACHE_FILE, JSON.stringify(raw), 'utf8');
  } catch {
    // Non-fatal disk cache write failure
  }
}

const SCAN_SKIP_DIRS = new Set([
  'node_modules',
  'vendor',
  'dist',
  'build',
  'target',
  'out',
  'bin',
  'obj',
  'venv',
  '.venv',
  '__pycache__',
  'bower_components',
  'pods',
  'deriveddata',
  'carthage',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  '$recycle.bin',
  'system volume information',
  'appdata',
  'application data',
  'perflogs',
  'recovery',
  'msocache',
  'intel',
  'amd',
  'nvidia',
  'onedrivetemp',
  'steamlibrary',
  'games',
  'library',
  'movies',
  'music',
  'pictures',
  'videos',
  'public',
  'saved games',
  'contacts',
  'favorites',
  'links',
  'searches',
  '3d objects',
  'scoop',
  'chocolatey',
]);

function readGitConfigCodeupInfo(repoDir) {
  try {
    const dotGitPath = path.join(repoDir, '.git');
    const stat = fs.statSync(dotGitPath);
    let gitDir = dotGitPath;
    if (stat.isFile()) {
      const ptr = fs.readFileSync(dotGitPath, 'utf8').trim();
      const m = ptr.match(/^gitdir:\s*(.+)$/i);
      if (!m) return null;
      gitDir = path.resolve(repoDir, m[1].trim());
    } else if (!stat.isDirectory()) {
      return null;
    }

    let configPath = path.join(gitDir, 'config');
    if (!fs.existsSync(configPath)) {
      const commonDirFile = path.join(gitDir, 'commondir');
      if (fs.existsSync(commonDirFile)) {
        const rel = fs.readFileSync(commonDirFile, 'utf8').trim();
        configPath = path.join(path.resolve(gitDir, rel), 'config');
      }
    }
    if (!fs.existsSync(configPath)) return null;

    const content = fs.readFileSync(configPath, 'utf8');
    let currentRemote = '';
    const originUrls = [];
    const otherUrls = [];
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#') || line.startsWith(';')) continue;
      const secMatch = line.match(/^\[remote\s+"([^"]+)"\]$/i);
      if (secMatch) {
        currentRemote = secMatch[1];
        continue;
      }
      if (line.startsWith('[')) {
        currentRemote = '';
        continue;
      }
      if (currentRemote) {
        const urlMatch = line.match(/^url\s*=\s*(.+)$/i);
        if (urlMatch) {
          const u = urlMatch[1].trim();
          if (currentRemote === 'origin') originUrls.push(u);
          else otherUrls.push(u);
        }
      }
    }

    let parsed = null;
    let matchedUrl = '';
    for (const u of [...originUrls, ...otherUrls]) {
      const p = parseCodeupRemoteUrl(u);
      if (p?.isCodeup) {
        parsed = p;
        matchedUrl = u;
        break;
      }
    }
    if (!parsed) return null;

    let branch = '';
    try {
      const headPath = path.join(gitDir, 'HEAD');
      if (fs.existsSync(headPath)) {
        const head = fs.readFileSync(headPath, 'utf8').trim();
        const refMatch = head.match(/^ref:\s*refs\/heads\/(.+)$/);
        branch = refMatch ? refMatch[1].trim() : head.slice(0, 8);
      }
    } catch {
      // Optional branch info
    }

    return {
      path: repoDir,
      orgId: parsed.organizationId || '',
      repoFullPath: parsed.repoFullPath || '',
      repoName: parsed.repoName || path.basename(repoDir),
      branch,
      remoteUrl: matchedUrl,
    };
  } catch {
    return null;
  }
}

/**
 * Fast async non-blocking local filesystem scan across active workspaces,
 * cloneDir, user home, and local drives to detect already-cloned Codeup repos.
 * Uses memory + disk snapshot caching so cold starts return in <2ms without
 * stalling the Sidecar HTTP event loop.
 */
async function performAsyncLocalCodeupScan({ orgId, cloneDir, normWorkspaces }) {
  const startedAt = Date.now();
  const TIME_BUDGET_MS = 3500;
  const MAX_DIRS_VISITED = 10000;
  const isWin = process.platform === 'win32';
  const normKey = (p) => (isWin ? path.resolve(p).toLowerCase() : path.resolve(p));

  const visited = new Set();
  const foundByPath = new Map();
  const queue = [];

  const enqueueRoot = (dirPath, maxDepth) => {
    if (!dirPath) return;
    try {
      const resolved = path.resolve(dirPath);
      const key = normKey(resolved);
      if (visited.has(key)) return;
      if (!fs.existsSync(resolved)) return;
      const st = fs.statSync(resolved);
      if (!st.isDirectory()) return;
      visited.add(key);
      queue.push({ dir: resolved, depth: 0, maxDepth });
    } catch {
      // Ignore unreadable roots
    }
  };

  for (const wp of normWorkspaces) {
    enqueueRoot(wp, 1);
    const parent = path.dirname(wp);
    if (parent && parent !== wp) enqueueRoot(parent, 1);
  }
  enqueueRoot(cloneDir, 3);
  enqueueRoot(os.homedir(), 3);

  if (isWin) {
    for (let code = 67; code <= 90; code += 1) {
      const driveRoot = `${String.fromCharCode(code)}:\\`;
      enqueueRoot(driveRoot, code === 67 ? 3 : 4);
    }
  } else {
    for (const root of ['/Volumes', '/mnt', '/opt', '/srv']) {
      enqueueRoot(root, 2);
    }
  }

  let scannedDirs = 0;
  let truncated = false;
  let headIdx = 0;
  const BATCH_SIZE = 24;

  while (headIdx < queue.length) {
    if (scannedDirs >= MAX_DIRS_VISITED || Date.now() - startedAt > TIME_BUDGET_MS) {
      truncated = true;
      break;
    }

    const batch = [];
    while (headIdx < queue.length && batch.length < BATCH_SIZE && scannedDirs + batch.length < MAX_DIRS_VISITED) {
      batch.push(queue[headIdx++]);
    }
    scannedDirs += batch.length;

    await Promise.all(
      batch.map(async ({ dir, depth, maxDepth }) => {
        let entries;
        try {
          entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }

        const hasDotGit = entries.some((ent) => ent.name === '.git');
        if (hasDotGit) {
          const info = readGitConfigCodeupInfo(dir);
          if (info && (!orgId || !info.orgId || info.orgId === orgId)) {
            const key = normKey(info.path);
            if (!foundByPath.has(key)) {
              foundByPath.set(key, info);
            }
          }
          return;
        }

        if (depth >= maxDepth) return;

        const isCDriveRoot = isWin && /^[cC]:\\?$/.test(dir);
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          const name = ent.name;
          if (!name || name.startsWith('.')) continue;
          const low = name.toLowerCase();
          if (SCAN_SKIP_DIRS.has(low)) continue;
          if (isCDriveRoot && low === 'users') continue;

          const childPath = path.join(dir, name);
          const childKey = normKey(childPath);
          if (visited.has(childKey)) continue;
          visited.add(childKey);
          queue.push({ dir: childPath, depth: depth + 1, maxDepth });
        }
      })
    );
  }

  return {
    repos: [...foundByPath.values()],
    scannedDirs,
    elapsedMs: Date.now() - startedAt,
    truncated,
  };
}

export async function scanLocalCodeupRepos({
  orgId = '',
  pluginRoot = '',
  workspacePaths = [],
  forceRefresh = false,
} = {}) {
  const cfg = getSafeConfigStatus(pluginRoot);
  const cloneDir = path.resolve(expandHomePath(cfg.cloneDir || getDefaultCloneDir()));
  const normWorkspaces = (Array.isArray(workspacePaths) ? workspacePaths : [])
    .map((p) => {
      try {
        return path.resolve(expandHomePath(p));
      } catch {
        return '';
      }
    })
    .filter(Boolean);

  const cacheKey = `${orgId || '*'}::${cloneDir}::${normWorkspaces.join('|')}`;
  if (!forceRefresh) {
    const cached = localCodeupScanCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < LOCAL_SCAN_TTL_MS) {
      return cached.data;
    }
    const diskEntry = readLocalScanDiskCache(cacheKey);
    if (diskEntry) {
      localCodeupScanCache.set(cacheKey, diskEntry);
      // Stale-while-revalidate in background if older than 2 min
      if (Date.now() - diskEntry.fetchedAt > LOCAL_SCAN_TTL_MS) {
        void performAsyncLocalCodeupScan({ orgId, cloneDir, normWorkspaces })
          .then((fresh) => {
            localCodeupScanCache.set(cacheKey, { fetchedAt: Date.now(), data: fresh });
            writeLocalScanDiskCache(cacheKey, fresh);
          })
          .catch(() => {});
      }
      return { ...diskEntry.data, fromCache: true };
    }
  }

  const inflightKey = `local-scan::${cacheKey}`;
  const existingInflight = apiInflight.get(inflightKey);
  if (!forceRefresh && existingInflight) {
    return existingInflight;
  }

  const runPromise = performAsyncLocalCodeupScan({ orgId, cloneDir, normWorkspaces })
    .then((data) => {
      localCodeupScanCache.set(cacheKey, { fetchedAt: Date.now(), data });
      writeLocalScanDiskCache(cacheKey, data);
      return data;
    })
    .finally(() => {
      if (apiInflight.get(inflightKey) === runPromise) {
        apiInflight.delete(inflightKey);
      }
    });
  apiInflight.set(inflightKey, runPromise);
  return runPromise;
}

export function openLocalDirectory(dirPath) {
  const resolved = path.resolve(expandHomePath(dirPath));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`目录不存在：${resolved}`);
  }
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(cmd, [resolved], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return resolved;
}

const PROTECTED_PUSH_BRANCH_RE = /^(main|master|prod|production|release\/.+)$/i;

/**
 * Safely push a local feature branch to origin (`git push -u origin <branch>`).
 * Strictly refuses protected branches and never uses --force.
 */
export async function pushLocalFeatureBranch({ repoDir = '', branch = '' } = {}) {
  const cleanBranch = String(branch || '').trim();
  if (!cleanBranch || cleanBranch.startsWith('-') || /\s/.test(cleanBranch)) {
    throw new Error('分支名称无效。');
  }
  if (PROTECTED_PUSH_BRANCH_RE.test(cleanBranch)) {
    throw new Error(`安全保护：禁止通过快捷按钮直接推送保护分支 ${cleanBranch}。`);
  }
  const resolved = path.resolve(expandHomePath(repoDir));
  if (!resolved || !fs.existsSync(path.join(resolved, '.git'))) {
    throw new Error(`未找到有效的本地 Git 仓库目录：${resolved || '(空)'}`);
  }
  try {
    await execFileAsync('git', ['push', '-u', 'origin', cleanBranch], {
      cwd: resolved,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return {
      branch: cleanBranch,
      repoDir: resolved,
      message: `已推送分支 ${cleanBranch} 到 origin`,
    };
  } catch (err) {
    const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
    const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || 'git push 执行失败';
    throw new Error(firstLine.slice(0, 260));
  }
}

/**
 * Safely checkout a local or remote branch in an existing local Git repository.
 * Refuses to overwrite uncommitted tracked changes; fetches remote branch if not present locally.
 */
export async function checkoutLocalBranch({ repoDir = '', branch = '' } = {}) {
  const cleanBranch = String(branch || '').trim();
  if (!cleanBranch || cleanBranch.startsWith('-') || /\s/.test(cleanBranch)) {
    throw new Error('分支名称无效。');
  }
  const resolved = path.resolve(expandHomePath(repoDir));
  if (!resolved || !fs.existsSync(path.join(resolved, '.git'))) {
    throw new Error(`未找到有效的本地 Git 仓库目录：${resolved || '(空)'}`);
  }
  const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const runGit = async (args, timeout = 45000) => {
    try {
      return await execFileAsync('git', args, {
        cwd: resolved,
        env: gitEnv,
        windowsHide: true,
        timeout,
        maxBuffer: 2 * 1024 * 1024,
      });
    } catch (err) {
      const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
      const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || 'git 命令执行失败';
      throw new Error(firstLine.slice(0, 260));
    }
  };

  // Protect uncommitted tracked changes before switching branches
  const { stdout: dirtyOut } = await runGit(['status', '--porcelain', '--untracked-files=no'], 10000);
  if (dirtyOut.trim()) {
    throw new Error('当前本地仓库存在未提交的修改，请先 commit 或 stash 后再切换分支。');
  }

  let hasLocalRef = false;
  try {
    await execFileAsync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${cleanBranch}`], {
      cwd: resolved,
      env: gitEnv,
      windowsHide: true,
      timeout: 10000,
    });
    hasLocalRef = true;
  } catch {
    hasLocalRef = false;
  }

  if (hasLocalRef) {
    try {
      await runGit(['checkout', cleanBranch], 20000);
    } catch (err) {
      const wtMatch = String(err?.message || '').match(/already used by worktree at ['"]([^'"]+)['"]/i);
      if (wtMatch) {
        throw new Error(
          `分支 ${cleanBranch} 已被其他 worktree（${wtMatch[1]}）占用，可在上方「Git Worktree」或该分支行点击「删占用」清理后再切换。`
        );
      }
      throw err;
    }
  } else {
    // Ensure remote tracking ref exists locally before creating tracking branch
    await runGit(['fetch', 'origin', cleanBranch], 60000);
    await runGit(['checkout', '-b', cleanBranch, '--track', `origin/${cleanBranch}`], 20000);
  }

  localCodeupScanCache.clear();
  return {
    branch: cleanBranch,
    repoDir: resolved,
    message: `已切换到分支 ${cleanBranch}`,
  };
}

function normFsPathKey(p) {
  const resolved = path.resolve(String(p || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * List all Git worktrees associated with `repoDir` via `git worktree list --porcelain`.
 */
export async function listLocalWorktrees({ repoDir = '' } = {}) {
  const resolved = path.resolve(expandHomePath(repoDir));
  if (!resolved || !fs.existsSync(path.join(resolved, '.git'))) {
    return { repoDir: resolved, worktrees: [] };
  }
  try {
    const { stdout } = await execFileAsync('git', ['worktree', 'list', '--porcelain'], {
      cwd: resolved,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
    });

    const curKey = normFsPathKey(resolved);
    const blocks = stdout.trim().split(/\r?\n\r?\n+/);
    const worktrees = [];

    for (let i = 0; i < blocks.length; i += 1) {
      const lines = blocks[i].split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const entry = {
        path: '',
        head: '',
        branch: '',
        detached: false,
        bare: false,
        locked: false,
        prunable: false,
        isMain: i === 0,
        isCurrentRepoDir: false,
      };
      for (const line of lines) {
        if (line.startsWith('worktree ')) {
          entry.path = path.resolve(line.slice('worktree '.length).trim());
        } else if (line.startsWith('HEAD ')) {
          entry.head = line.slice('HEAD '.length).trim().slice(0, 8);
        } else if (line.startsWith('branch ')) {
          const ref = line.slice('branch '.length).trim();
          entry.branch = ref.replace(/^refs\/heads\//, '');
        } else if (line === 'detached') {
          entry.detached = true;
        } else if (line === 'bare') {
          entry.bare = true;
        } else if (line === 'locked' || line.startsWith('locked ')) {
          entry.locked = true;
        } else if (line === 'prunable' || line.startsWith('prunable ')) {
          entry.prunable = true;
        }
      }
      if (!entry.path) continue;
      entry.isCurrentRepoDir = normFsPathKey(entry.path) === curKey;
      worktrees.push(entry);
    }

    return { repoDir: resolved, worktrees };
  } catch (err) {
    const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
    const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || '查询 Git worktree 失败';
    throw new Error(firstLine.slice(0, 260));
  }
}

/**
 * Safely remove a linked Git worktree belonging to `repoDir`.
 * Refuses to remove the main worktree or the currently active `repoDir`.
 */
export async function removeLocalWorktree({ repoDir = '', worktreePath = '', force = false } = {}) {
  const resolvedRepo = path.resolve(expandHomePath(repoDir));
  const resolvedTarget = path.resolve(expandHomePath(worktreePath));
  if (!resolvedRepo || !fs.existsSync(path.join(resolvedRepo, '.git'))) {
    throw new Error(`未找到有效的本地 Git 仓库目录：${resolvedRepo || '(空)'}`);
  }
  if (!resolvedTarget) {
    throw new Error('缺少需要删除的 worktree 路径。');
  }

  const { worktrees } = await listLocalWorktrees({ repoDir: resolvedRepo });
  const targetKey = normFsPathKey(resolvedTarget);
  const matched = worktrees.find((wt) => normFsPathKey(wt.path) === targetKey);
  if (!matched) {
    throw new Error(`目标目录不属于当前仓库的 Git worktree：${resolvedTarget}`);
  }
  if (matched.isMain) {
    throw new Error('安全保护：不能删除主仓库目录，仅支持清理附加的 worktree 目录。');
  }
  if (matched.isCurrentRepoDir) {
    throw new Error('安全保护：不能删除当前正在打开的工作区目录，请先切换到其他目录。');
  }

  const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  try {
    if (matched.prunable || !fs.existsSync(matched.path)) {
      await execFileAsync('git', ['worktree', 'prune'], {
        cwd: resolvedRepo,
        env: gitEnv,
        windowsHide: true,
        timeout: 20000,
      });
    } else {
      const args = ['worktree', 'remove'];
      if (force) args.push('--force');
      args.push('--', matched.path);
      await execFileAsync('git', args, {
        cwd: resolvedRepo,
        env: gitEnv,
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
      });
    }
  } catch (err) {
    const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
    const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || '删除 worktree 失败';
    if (!force && /modified or untracked files/i.test(detail)) {
      const dirtyErr = new Error(
        `该 worktree 存在未提交或未跟踪的文件（${path.basename(matched.path)}），如需强制删除请再次确认。`
      );
      dirtyErr.code = 'WORKTREE_DIRTY';
      throw dirtyErr;
    }
    throw new Error(firstLine.slice(0, 260));
  }

  localCodeupScanCache.clear();
  try {
    if (fs.existsSync(LOCAL_SCAN_CACHE_FILE)) fs.unlinkSync(LOCAL_SCAN_CACHE_FILE);
  } catch {
    // Non-fatal
  }

  const after = await listLocalWorktrees({ repoDir: resolvedRepo }).catch(() => ({ worktrees: [] }));
  return {
    removedPath: matched.path,
    branch: matched.branch || '',
    worktrees: after.worktrees || [],
    message: `已删除 worktree：${matched.path}${matched.branch ? `（释放分支 ${matched.branch}）` : ''}`,
  };
}

/**
 * Batch cleanup / prune linked Git worktrees belonging to `repoDir`.
 * Modes:
 * - 'prunable': run `git worktree prune` to clean stale/missing worktree entries
 * - 'clean': remove all removable linked worktrees that have no modified/untracked files
 * - 'selected': remove the specified `paths` (always refusing main & current worktree)
 */
export async function batchCleanupWorktrees({
  repoDir = '',
  mode = 'prunable',
  paths = [],
  force = false,
} = {}) {
  const resolvedRepo = path.resolve(expandHomePath(repoDir));
  if (!resolvedRepo || !fs.existsSync(path.join(resolvedRepo, '.git'))) {
    throw new Error(`未找到有效的本地 Git 仓库目录：${resolvedRepo || '(空)'}`);
  }

  const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const before = await listLocalWorktrees({ repoDir: resolvedRepo });
  const removable = (before.worktrees || []).filter((w) => !w.isMain && !w.isCurrentRepoDir);

  const removed = [];
  const skippedDirty = [];
  const failed = [];

  if (mode === 'prunable') {
    const staleList = removable.filter((w) => w.prunable || !fs.existsSync(w.path));
    await execFileAsync('git', ['worktree', 'prune'], {
      cwd: resolvedRepo,
      env: gitEnv,
      windowsHide: true,
      timeout: 20000,
    });
    for (const w of staleList) {
      removed.push({ path: w.path, branch: w.branch || '' });
    }
  } else {
    let targets = removable;
    if (mode === 'selected') {
      const wantedKeys = new Set(
        (Array.isArray(paths) ? paths : []).map((p) => normFsPathKey(expandHomePath(p)))
      );
      targets = removable.filter((w) => wantedKeys.has(normFsPathKey(w.path)));
    }

    let needPrune = false;
    for (const wt of targets) {
      if (wt.prunable || !fs.existsSync(wt.path)) {
        needPrune = true;
        removed.push({ path: wt.path, branch: wt.branch || '' });
        continue;
      }
      try {
        const args = ['worktree', 'remove'];
        if (force && mode === 'selected') args.push('--force');
        args.push('--', wt.path);
        await execFileAsync('git', args, {
          cwd: resolvedRepo,
          env: gitEnv,
          windowsHide: true,
          timeout: 30000,
          maxBuffer: 2 * 1024 * 1024,
        });
        removed.push({ path: wt.path, branch: wt.branch || '' });
      } catch (err) {
        const detail = String(err?.stderr || err?.stdout || err?.message || '').trim();
        if (/modified or untracked files/i.test(detail)) {
          skippedDirty.push({ path: wt.path, branch: wt.branch || '' });
        } else {
          const firstLine = detail.split(/\r?\n/).find((l) => l.trim()) || '删除失败';
          failed.push({ path: wt.path, branch: wt.branch || '', error: firstLine.slice(0, 160) });
        }
      }
    }

    if (needPrune || removed.length > 0) {
      await execFileAsync('git', ['worktree', 'prune'], {
        cwd: resolvedRepo,
        env: gitEnv,
        windowsHide: true,
        timeout: 20000,
      }).catch(() => {});
    }
  }

  localCodeupScanCache.clear();
  try {
    if (fs.existsSync(LOCAL_SCAN_CACHE_FILE)) fs.unlinkSync(LOCAL_SCAN_CACHE_FILE);
  } catch {
    // Non-fatal
  }

  const after = await listLocalWorktrees({ repoDir: resolvedRepo }).catch(() => ({ worktrees: [] }));
  const parts = [];
  if (removed.length > 0) parts.push(`已清理 ${removed.length} 个 worktree`);
  else if (mode === 'prunable') parts.push('已执行 prune，无失效 worktree');
  if (skippedDirty.length > 0) parts.push(`跳过 ${skippedDirty.length} 个有未提交改动`);
  if (failed.length > 0) parts.push(`${failed.length} 个失败`);

  return {
    removed,
    skippedDirty,
    failed,
    worktrees: after.worktrees || [],
    message: parts.join('，') || '未清理任何 worktree',
  };
}

function unwrapArray(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.result)) return data.result;
  if (data && Array.isArray(data.items)) return data.items;
  if (data && Array.isArray(data.data)) return data.data;
  return [];
}

function normalizeUser(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const u = raw.result || raw.data || raw;
  return {
    id: String(u.id || u.userId || u.uid || ''),
    name: String(u.name || u.nickName || u.displayName || u.username || ''),
    username: String(u.username || u.account || u.email || ''),
    email: String(u.email || ''),
    avatarUrl: String(u.avatarUrl || u.avatar || ''),
  };
}

function normalizeOrganization(raw) {
  return {
    id: String(raw.id || raw.organizationId || ''),
    name: String(raw.name || raw.organizationName || raw.id || ''),
    description: String(raw.description || ''),
  };
}

function normalizeRepository(raw) {
  const pathWithNs = String(raw.pathWithNamespace || raw.path_with_namespace || raw.fullPath || raw.name || '');
  return {
    id: String(raw.id || raw.repositoryId || ''),
    name: String(raw.name || ''),
    pathWithNamespace: pathWithNs,
    description: String(raw.description || ''),
    defaultBranch: String(raw.defaultBranch || raw.default_branch || 'master'),
    visibility: String(raw.visibility || raw.visibilityLevel || 'private'),
    webUrl: String(raw.webUrl || raw.web_url || ''),
    sshUrl: String(raw.sshUrlToRepo || raw.ssh_url_to_repo || ''),
    httpUrl: String(raw.httpUrlToRepo || raw.http_url_to_repo || ''),
    updatedAt: String(raw.updatedAt || raw.lastActivityAt || raw.updated_at || ''),
    archived: Boolean(raw.archived),
    creatorId: String(raw.creatorUid || raw.creatorId || raw.creator_id || raw.creator?.userId || raw.creator?.id || ''),
    starred: Boolean(raw.starred ?? raw.star),
  };
}

function normalizeChangeRequest(raw, orgId = '') {
  const authorObj = raw.author && typeof raw.author === 'object' ? raw.author : {};
  const projectId = String(raw.projectId || raw.targetProjectId || raw.repositoryId || '');
  const localId = String(raw.localId || raw.local_id || raw.iid || '');
  const rawState = String(raw.status || raw.state || 'OPENED').toUpperCase();
  let state = 'opened';
  if (rawState === 'MERGED') state = 'merged';
  else if (rawState.includes('CLOSE')) state = 'closed';

  const reviewers = Array.isArray(raw.reviewers)
    ? raw.reviewers.map((r) => ({
        userId: String(r.userId || ''),
        avatarUrl: String(r.avatarUrl || r.avatar || ''),
        name: String(r.name || r.username || ''),
        hasReviewed: Boolean(r.hasReviewed || r.reviewOpinionStatus === 'PASS'),
        status: String(r.reviewOpinionStatus || r.status || ''),
      }))
    : [];

  const relatedWorkItems = Array.isArray(raw.relatedWorkItems)
    ? raw.relatedWorkItems
        .map((w) => ({
          id: String(w?.identifier || w?.id || ''),
          subject: String(w?.subject || w?.title || ''),
          projectId: String(w?.projectId || ''),
          category: String(w?.category || ''),
        }))
        .filter((w) => w.id)
    : [];

  const rawDesc = raw.description ?? '';
  const description =
    typeof rawDesc === 'object' ||
    (typeof rawDesc === 'string' && rawDesc.trim().startsWith('{'))
      ? stripRichTextToPlain(rawDesc)
      : String(rawDesc);

  return {
    id: String(raw.id || localId),
    localId,
    projectId,
    sourceProjectId: String(raw.sourceProjectId || ''),
    organizationId: String(raw.organizationId || orgId),
    repoName: String(
      raw.targetProjectPathWithNamespace ||
        raw.projectName ||
        raw.repositoryName ||
        raw.targetProjectName ||
        raw.pathWithNamespace ||
        (projectId ? `Repo #${projectId}` : '')
    ),
    title: String(raw.title || '(无标题)'),
    description,
    state,
    rawState,
    sourceBranch: String(raw.sourceBranch || raw.source_branch || ''),
    targetBranch: String(raw.targetBranch || raw.target_branch || ''),
    authorId: String(authorObj.userId || authorObj.id || raw.authorId || ''),
    authorName: String(authorObj.name || authorObj.username || raw.authorName || ''),
    createdAt: String(raw.createdAt || raw.createTime || raw.created_at || ''),
    updatedAt: String(raw.updatedAt || raw.updateTime || raw.updated_at || ''),
    webUrl: String(raw.detailUrl || raw.webUrl || raw.web_url || ''),
    commentCount: Number(raw.commentCount ?? raw.totalCommentCount ?? 0),
    hasConflict: Boolean(raw.hasConflict || raw.conflictCheckStatus === 'HAS_CONFLICT'),
    conflictCheckStatus: raw.conflictCheckStatus || '',
    requirementsPassed: raw.allRequirementsPass === true,
    canMerge: rawState === 'TO_BE_MERGED' && raw.allRequirementsPass === true &&
      raw.conflictCheckStatus === 'NO_CONFLICT' && !raw.hasConflict && raw.mergeStatus !== 'CANNOT_BE_MERGED',
    sourceCommitId: String(raw.sourceCommitId || raw.headCommitId || ''),
    targetCommitId: String(raw.targetCommitId || raw.baseCommitId || ''),
    reviewers,
    relatedWorkItems,
  };
}

function countDiffStats(diffText) {
  let additions = 0;
  let deletions = 0;
  if (!diffText || typeof diffText !== 'string') return { additions, deletions };
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue;
    if (line.startsWith('+')) additions += 1;
    else if (line.startsWith('-')) deletions += 1;
  }
  return { additions, deletions };
}

function normalizeDiffFile(raw) {
  const diffText = String(raw.diff || raw.content || '');
  const computed = countDiffStats(diffText);
  const newPath = String(raw.newPath || raw.new_path || raw.path || raw.oldPath || raw.old_path || '');
  const oldPath = String(raw.oldPath || raw.old_path || newPath);
  const newFile = Boolean(raw.newFile ?? raw.new_file ?? raw.changeType === 'ADD');
  const deletedFile = Boolean(raw.deletedFile ?? raw.deleted_file ?? raw.changeType === 'DELETE');
  const renamedFile = Boolean(raw.renamedFile ?? raw.renamed_file ?? (oldPath && newPath && oldPath !== newPath));
  const isBinary = Boolean(raw.isBinary ?? raw.binary ?? /^Binary files /m.test(diffText));

  return {
    oldPath,
    newPath,
    newFile,
    deletedFile,
    renamedFile,
    isBinary,
    additions: Number(raw.addLines ?? raw.additions ?? computed.additions),
    deletions: Number(raw.delLines ?? raw.deletions ?? computed.deletions),
    diff: diffText,
  };
}

function normalizeCommit(raw) {
  return {
    id: String(raw.id || raw.commitId || ''),
    shortId: String(raw.shortId || raw.id || raw.commitId || '').slice(0, 8),
    title: String(raw.title || raw.message || '').split(/\r?\n/)[0],
    authorName: String(raw.authorName || raw.committerName || raw.author?.name || ''),
    committedDate: String(raw.committedDate || raw.authoredDate || raw.createdAt || ''),
  };
}

function toIsoTimestamp(val) {
  if (!val) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return String(val);
}

function classifyWorkitemStatusTone(name = '', nameEn = '') {
  const combined = `${name} ${nameEn}`.toLowerCase();
  if (/完成|已关闭|已发布|已上线|已解决|done|closed|resolved|released/.test(combined)) return 'done';
  if (/暂停|阻塞|挂起|拒绝|取消|pause|block|hold|reject|cancel/.test(combined)) return 'paused';
  if (/待处理|待确认|未开始|待开发|to do|todo|pending|open/.test(combined)) return 'open';
  if (/开发|测试|进行|评审|处理|验证|progress|develop|testing|review|doing/.test(combined)) return 'progress';
  return 'open';
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;/gi, '’')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/gi, '&');
}

function extractTextFromJsonML(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (!Array.isArray(node)) return '';
  const tag = typeof node[0] === 'string' ? node[0].toLowerCase() : '';
  const startIdx = node.length > 1 && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1]) ? 2 : 1;
  const attrs = startIdx === 2 ? node[1] : {};
  const inner = node
    .slice(startIdx)
    .map((child) => extractTextFromJsonML(child))
    .join('');

  if (tag === 'br') return '\n';
  if (tag === 'a' && attrs.href) {
    const label = inner.trim();
    return label && label !== attrs.href ? `[${label}](${attrs.href})` : attrs.href;
  }
  if (tag === 'img' && attrs.src) {
    return attrs.alt ? `[图片: ${attrs.alt}](${attrs.src})` : `[图片](${attrs.src})`;
  }
  if (tag === 'p' || tag === 'div' || tag === 'tr') {
    const prefix = attrs.list ? '- ' : '';
    return inner.trim() ? `${prefix}${inner.trim()}\n` : '\n';
  }
  if (tag === 'li') {
    return inner.trim() ? `- ${inner.trim()}\n` : '';
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Math.min(4, Number(tag[1]) || 2);
    return inner.trim() ? `${'#'.repeat(level)} ${inner.trim()}\n` : '';
  }
  return inner;
}

export function stripRichTextToPlain(rawInput) {
  if (rawInput === null || rawInput === undefined) return '';

  // Step 1: Unwrap Yunxiao Projex JSON rich-text envelopes:
  // e.g. {"htmlValue": "<article>...</article>", "jsonMLValue": ["root", {}, ...]}
  let payload = rawInput;
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (typeof parsed.markdownValue === 'string' && parsed.markdownValue.trim()) {
            return parsed.markdownValue.trim();
          }
          if (typeof parsed.mdValue === 'string' && parsed.mdValue.trim()) {
            return parsed.mdValue.trim();
          }
          if (typeof parsed.htmlValue === 'string') {
            payload = parsed.htmlValue;
          } else if (typeof parsed.html === 'string') {
            payload = parsed.html;
          } else if (typeof parsed.value === 'string') {
            payload = parsed.value;
          } else if (typeof parsed.text === 'string') {
            payload = parsed.text;
          } else if (Array.isArray(parsed.jsonMLValue)) {
            return extractTextFromJsonML(parsed.jsonMLValue).replace(/\n{3,}/g, '\n\n').trim();
          }
        }
      } catch {
        // Not valid JSON; treat as regular HTML/text
      }
    }
  } else if (typeof payload === 'object') {
    if (typeof payload.htmlValue === 'string') payload = payload.htmlValue;
    else if (typeof payload.markdownValue === 'string') return payload.markdownValue.trim();
    else if (Array.isArray(payload.jsonMLValue)) {
      return extractTextFromJsonML(payload.jsonMLValue).replace(/\n{3,}/g, '\n\n').trim();
    } else {
      payload = String(payload);
    }
  }

  if (typeof payload !== 'string' || !payload.trim()) return '';
  // Remove HTML comments first (e.g. PR template <!-- ... --> hints)
  payload = payload.replace(/<!--[\s\S]*?-->/g, '');
  // If no actual HTML markup tags remain, return clean Markdown/plain text without stripping <T> generics
  const hasRealHtmlTags =
    /<\/?(?:article|section|div|p|span|br|ul|ol|li|a|img|h[1-6]|strong|b|em|i|u|s|del|code|pre|table|thead|tbody|tr|td|th|blockquote|hr|style|script|font)\b/i.test(
      payload
    );
  if (!hasRealHtmlTags) {
    return payload
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  let text = payload
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    // Preserve code blocks
    .replace(/<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_, code) => `\n\`\`\`\n${decodeHtmlEntities(code).trim()}\n\`\`\`\n`)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, code) => {
      const inner = decodeHtmlEntities(code.replace(/<[^>]+>/g, '')).trim();
      return inner ? `\`${inner}\`` : '';
    })
    // Preserve clickable links as Markdown
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, labelHtml) => {
      const url = decodeHtmlEntities(href).trim();
      const label = decodeHtmlEntities(labelHtml.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!url || !/^https?:\/\//i.test(url)) return label;
      return label && label !== url ? `[${label}](${url})` : url;
    })
    // Preserve image references
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const srcMatch = tag.match(/\bsrc=["']([^"']+)["']/i);
      const altMatch = tag.match(/\balt=["']([^"']+)["']/i);
      const src = srcMatch ? decodeHtmlEntities(srcMatch[1]).trim() : '';
      const alt = altMatch ? decodeHtmlEntities(altMatch[1]).trim() : '';
      if (!src || !/^https?:\/\//i.test(src)) return alt ? `[图片: ${alt}]` : '';
      return alt ? `[图片: ${alt}](${src})` : `[图片](${src})`;
    })
    // Headings
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const heading = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!heading) return '';
      return `\n${'#'.repeat(Math.min(4, Number(lvl) || 2))} ${heading}\n`;
    })
    // Strong / bold
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _tag, inner) => {
      const clean = inner.replace(/<[^>]+>/g, '').trim();
      return clean ? `**${clean}**` : '';
    })
    // Table cells & rows
    .replace(/<\/\s*(td|th)\s*>\s*<\s*(td|th)[^>]*>/gi, ' | ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n- ')
    .replace(/<\/\s*(p|div|li|tr|ul|ol|blockquote|section|article|table)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  text = decodeHtmlEntities(text)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

function escapeHtmlAttrAndText(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInlineMarkdownToHtml(text) {
  let out = escapeHtmlAttrAndText(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
  return out;
}

/**
 * Convert structured Markdown into clean semantic HTML for Yunxiao Projex
 * `formatType: 'RICHTEXT'` so the web UI renders crisp native typography
 * instead of the legacy monospace Markdown previewer.
 */
export function markdownToYunxiaoRichHtml(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return '';
  if (/^<(?:article|div|p|h[1-6]|ul|ol)\b/i.test(input)) {
    return input;
  }

  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let listType = ''; // 'ul' | 'ol'
  let listItems = [];

  const flushList = () => {
    if (!listType || listItems.length === 0) {
      listType = '';
      listItems = [];
      return;
    }
    const tag = listType;
    blocks.push(`<${tag}>${listItems.map((item) => `<li>${item}</li>`).join('')}</${tag}>`);
    listType = '';
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      blocks.push(`<h3>${renderInlineMarkdownToHtml(headingMatch[1].trim())}</h3>`);
      continue;
    }

    const ulMatch = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(renderInlineMarkdownToHtml(ulMatch[2].trim()));
      continue;
    }

    const olMatch = rawLine.match(/^(\s*)\d+[.)、]\s+(.+)$/);
    if (olMatch) {
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(renderInlineMarkdownToHtml(olMatch[2].trim()));
      continue;
    }

    flushList();
    blocks.push(`<p>${renderInlineMarkdownToHtml(trimmed)}</p>`);
  }
  flushList();

  return blocks.join('');
}

function normalizeProject(raw) {
  const statusObj = raw.status && typeof raw.status === 'object' ? raw.status : null;
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    customCode: String(raw.customCode || ''),
    description: String(raw.description || ''),
    status: String(statusObj?.displayName || statusObj?.name || raw.status || ''),
    updatedAt: toIsoTimestamp(raw.gmtModified || raw.updatedAt),
  };
}

function normalizeWorkitem(raw, fallbackCategory = 'Req') {
  const statusObj = raw.status && typeof raw.status === 'object' ? raw.status : {};
  const assignedObj = raw.assignedTo && typeof raw.assignedTo === 'object' ? raw.assignedTo : {};
  const creatorObj = raw.creator && typeof raw.creator === 'object' ? raw.creator : {};
  const typeObj = raw.workitemType && typeof raw.workitemType === 'object' ? raw.workitemType : {};
  const spaceObj = raw.space && typeof raw.space === 'object' ? raw.space : {};
  const sprintObj = raw.sprint && typeof raw.sprint === 'object' ? raw.sprint : {};

  const statusName = String(statusObj.displayName || statusObj.name || raw.statusName || '未知');
  const statusNameEn = String(statusObj.nameEn || '');
  const category = String(raw.categoryId || fallbackCategory || 'Req');
  const spaceId = String(spaceObj.id || raw.spaceId || '');
  const id = String(raw.id || '');
  const formatType = String(raw.formatType || '');
  const rawDesc = raw.description ?? '';
  const shouldParseRichText =
    formatType.toUpperCase() === 'RICHTEXT' ||
    typeof rawDesc === 'object' ||
    (typeof rawDesc === 'string' &&
      (rawDesc.trim().startsWith('{') || /<[a-z][\s\S]*>/i.test(rawDesc)));
  const description = shouldParseRichText ? stripRichTextToPlain(rawDesc) : String(rawDesc);

  const labels = Array.isArray(raw.labels)
    ? raw.labels.map((l) => String(l?.name || l || '')).filter(Boolean)
    : [];

  const routeCat = category.toLowerCase() === 'task' ? 'task' : 'req';
  const webUrl = spaceId && id ? `https://devops.aliyun.com/projex/project/${spaceId}/${routeCat}#${id}` : '';

  const customFields = {};
  let priorityId = '';
  let priorityName = '';
  let planStartDate = '';
  let planEndDate = '';
  let estimatedHours = '';
  if (Array.isArray(raw.customFieldValues)) {
    for (const cf of raw.customFieldValues) {
      const fid = String(cf?.fieldId || '');
      const fname = String(cf?.fieldName || '');
      const firstVal = Array.isArray(cf?.values) && cf.values[0] ? cf.values[0] : null;
      const ident = firstVal ? String(firstVal.identifier ?? firstVal.displayValue ?? '') : '';
      const disp = firstVal ? String(firstVal.displayValue ?? firstVal.identifier ?? '') : '';
      if (fid && ident) customFields[fid] = ident;
      if (fid === 'priority' || fname === '优先级') {
        priorityId = ident;
        priorityName = disp;
      } else if (fid === '79' || fname === '计划开始时间') {
        planStartDate = ident ? ident.slice(0, 10) : '';
      } else if (fid === '80' || fname === '计划完成时间') {
        planEndDate = ident ? ident.slice(0, 10) : '';
      } else if (fid === '101586' || fname === '预计工时') {
        estimatedHours = ident;
      }
    }
  }

  return {
    id,
    serialNumber: String(raw.serialNumber || ''),
    subject: String(raw.subject || '(无标题)'),
    description,
    formatType,
    category,
    workitemTypeId: String(typeObj.id || ''),
    workitemTypeName: String(typeObj.name || (category === 'Task' ? '任务' : '需求')),
    statusId: String(statusObj.id || ''),
    statusName,
    statusTone: classifyWorkitemStatusTone(statusName, statusNameEn),
    assignedToId: String(assignedObj.id || assignedObj.userId || ''),
    assignedToName: String(assignedObj.name || ''),
    creatorId: String(creatorObj.id || creatorObj.userId || ''),
    creatorName: String(creatorObj.name || ''),
    sprintId: String(sprintObj.id || ''),
    sprintName: String(sprintObj.name || ''),
    priorityId,
    priorityName,
    planStartDate,
    planEndDate,
    estimatedHours,
    customFields,
    labels,
    spaceId,
    spaceName: String(spaceObj.name || ''),
    parentId: String(raw.parentId || ''),
    createdAt: toIsoTimestamp(raw.gmtCreate || raw.createdAt),
    updatedAt: toIsoTimestamp(raw.gmtModified || raw.updatedAt),
    webUrl,
  };
}

function normalizeWorkitemComment(raw) {
  const userObj = raw.user && typeof raw.user === 'object' ? raw.user : raw.creator || {};
  const rawContent = raw.content ?? '';
  const shouldParseRichText =
    String(raw.formatType || '').toUpperCase() === 'RICHTEXT' ||
    typeof rawContent === 'object' ||
    (typeof rawContent === 'string' &&
      (rawContent.trim().startsWith('{') || /<[a-z][\s\S]*>/i.test(rawContent)));
  const content = shouldParseRichText ? stripRichTextToPlain(rawContent) : String(rawContent);
  return {
    id: String(raw.id || ''),
    authorName: String(userObj.name || userObj.username || '成员'),
    content,
    createdAt: toIsoTimestamp(raw.createTime || raw.gmtCreate || raw.createdAt),
  };
}

function normalizeBranch(raw) {
  const commit = raw.commit && typeof raw.commit === 'object' ? raw.commit : {};
  return {
    name: String(raw.name || ''),
    protected: Boolean(raw.protected),
    defaultBranch: Boolean(raw.defaultBranch || raw.default),
    commitId: String(commit.shortId || commit.id || '').slice(0, 8),
    commitTitle: String(commit.title || commit.message || '').split(/\r?\n/)[0],
    committedDate: String(commit.committedDate || commit.authoredDate || ''),
    authorName: String(commit.authorName || ''),
  };
}

function normalizeComment(raw) {
  const author = raw.author && typeof raw.author === 'object' ? raw.author : {};
  const rawContent = raw.content ?? raw.note ?? '';
  const content =
    typeof rawContent === 'object' ||
    (typeof rawContent === 'string' && rawContent.trim().startsWith('{'))
      ? stripRichTextToPlain(rawContent)
      : String(rawContent);
  return {
    id: String(raw.commentBizId || raw.id || ''),
    authorName: String(author.name || author.username || raw.authorName || '成员'),
    content,
    filePath: String(raw.filePath || raw.path || ''),
    lineNumber: raw.lineNumber ? Number(raw.lineNumber) : null,
    createdAt: String(raw.createdAt || raw.createTime || ''),
    resolved: Boolean(raw.resolved),
    commentType: String(raw.commentType || 'GLOBAL_COMMENT'),
  };
}

function parsePaginationHeaders(headers, fallbackPage = 1, fallbackPerPage = 20, itemCount = 0) {
  const num = (k) => {
    const v = headers?.get?.(k);
    const n = v !== null && v !== undefined && v !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const page = num('x-page') || Number(fallbackPage) || 1;
  const perPage = num('x-per-page') || Number(fallbackPerPage) || 20;
  const total = num('x-total');
  const totalPages = num('x-total-pages') ?? (total !== null ? Math.max(1, Math.ceil(total / perPage)) : null);
  const nextPage = num('x-next-page');
  const hasPrev = page > 1;
  const hasNext =
    totalPages !== null
      ? page < totalPages
      : nextPage !== null
        ? nextPage > page
        : itemCount >= perPage;
  return { page, perPage, total, totalPages, hasPrev, hasNext };
}

export function isGroupableBranchName(branch) {
  const name = String(branch || '').trim().toLowerCase();
  if (!name) return false;
  const generic = new Set([
    'main',
    'master',
    'prod',
    'production',
    'test',
    'testing',
    'stage',
    'staging',
    'pre',
    'preprod',
    'dev',
    'develop',
    'development',
    'release',
    'uat',
    'beta',
    'alpha',
    'hotfix',
    'trunk',
  ]);
  return !generic.has(name);
}

export function summarizeBranchGroup(items = []) {
  const list = Array.isArray(items) ? items : [];
  const opened = list.filter((m) => m.state === 'opened').length;
  const merged = list.filter((m) => m.state === 'merged').length;
  const closed = list.filter((m) => m.state === 'closed').length;
  const conflicts = list.filter((m) => m.state === 'opened' && m.hasConflict).length;
  const repoCount = new Set(list.map((m) => String(m.projectId || m.repoName || m.id))).size;
  let status = 'closed';
  if (opened > 0 && merged > 0) status = 'partial_merged';
  else if (conflicts > 0) status = 'has_conflict';
  else if (opened === 0 && merged > 0) status = 'all_merged';
  else if (opened > 0) status = 'all_opened';
  return {
    total: list.length,
    repoCount,
    opened,
    merged,
    closed,
    conflicts,
    status,
  };
}

const mrSnapshotCache = new Map();
const MR_SNAPSHOT_TTL_MS = 30 * 1000;

export function invalidateMrSnapshotCache(orgId = '') {
  if (orgId) {
    for (const k of mrSnapshotCache.keys()) {
      if (k.startsWith(`${orgId}:`)) mrSnapshotCache.delete(k);
    }
  } else {
    mrSnapshotCache.clear();
  }
}

export class YunxiaoApiClient {
  constructor({ token, apiBase = DEFAULT_API_BASE } = {}) {
    this.token = (token || '').trim();
    this.apiBase = (apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
  }

  async requestWithMeta(apiPath, { method = 'GET', query = null, body = null } = {}) {
    if (isPlaceholderToken(this.token)) {
      throw new Error('尚未配置有效的阿里云效个人访问令牌（YUNXIAO_ACCESS_TOKEN）。');
    }

    const url = new URL(`${this.apiBase}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      'Content-Type': 'application/json',
      'x-yunxiao-token': this.token,
    };

    const isRetryableMethod = method === 'GET' || /:search$/i.test(apiPath);
    const retryDelays = isRetryableMethod ? [450, 1100] : [];
    const retryStatuses = new Set([429, 500, 502, 503, 504]);

    let res;
    let text = '';
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        res = await fetch(url, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(15000),
        });
      } catch (err) {
        if (attempt < retryDelays.length) {
          await new Promise((r) => setTimeout(r, retryDelays[attempt]));
          continue;
        }
        throw new Error(`无法连接到云效 OpenAPI（${this.apiBase}）：${err.message}`);
      }

      if (retryStatuses.has(res.status) && attempt < retryDelays.length) {
        await res.text().catch(() => '');
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        continue;
      }

      text = await res.text();
      break;
    }
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!res.ok) {
      const apiMsg =
        json?.errorMessage || json?.message || json?.errorCode || text.slice(0, 200) || res.statusText;
      if (res.status === 401) {
        throw new Error(`令牌认证失败（HTTP 401）：令牌无效或已过期。详情：${apiMsg}`);
      }
      if (res.status === 403) {
        throw new Error(
          `权限不足（HTTP 403）：请检查令牌是否已勾选「组织管理（只读）」和「代码管理（读写）」权限。详情：${apiMsg}`
        );
      }
      throw new Error(`云效接口返回错误（HTTP ${res.status}）：${apiMsg}`);
    }

    return { data: json, headers: res.headers };
  }

  async request(apiPath, opts = {}) {
    const { data } = await this.requestWithMeta(apiPath, opts);
    return data;
  }

  async getCurrentUser() {
    const raw = await this.request('/oapi/v1/platform/user');
    return normalizeUser(raw);
  }

  async listOrganizations() {
    const raw = await this.request('/oapi/v1/platform/organizations');
    return unwrapArray(raw).map(normalizeOrganization).filter((o) => o.id);
  }

  async verifyConnection({ forceRefresh = false } = {}) {
    const tokenKey = String(this.token || '').slice(-6);
    const cacheKey = `verify::${this.apiBase}::${tokenKey}`;
    return cachedApiCall(
      cacheKey,
      5 * 60_000,
      async () => {
        const [user, organizations] = await Promise.all([
          this.getCurrentUser(),
          this.listOrganizations(),
        ]);
        return { user, organizations };
      },
      { forceRefresh }
    );
  }

  async listRepositoriesPaged({ orgId, search = '', page = 1, perPage = 20, forceRefresh = false }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const loader = async () => {
      const { data, headers } = await this.requestWithMeta(
        `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories`,
        {
          query: {
            page,
            perPage,
            search,
            orderBy: 'last_activity_at',
            sort: 'desc',
          },
        }
      );
      const items = unwrapArray(data).map(normalizeRepository);
      return {
        items,
        pagination: parsePaginationHeaders(headers, page, perPage, items.length),
      };
    };
    if (search) return loader();
    const tokenKey = String(this.token || '').slice(-6);
    const cacheKey = `repos::${tokenKey}::${orgId}::${page}::${perPage}`;
    return cachedApiCall(cacheKey, 60_000, loader, { forceRefresh });
  }

  async listRepositories(args) {
    const { items } = await this.listRepositoriesPaged(args);
    return items;
  }

  async listChangeRequestsPaged({
    orgId,
    projectIds = '',
    authorIds = '',
    reviewerIds = '',
    state = 'opened',
    search = '',
    createdAfter = '',
    createdBefore = '',
    page = 1,
    perPage = 20,
    forceRefresh = false,
  }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const fetchLive = async () => {
      const { data, headers } = await this.requestWithMeta(
        `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/changeRequests`,
        {
          query: {
            projectIds,
            authorIds,
            reviewerIds,
            state,
            search,
            createdAfter,
            createdBefore,
            page,
            perPage,
            orderBy: 'updated_at',
            sort: 'desc',
          },
        }
      );
      const items = unwrapArray(data).map((item) => normalizeChangeRequest(item, orgId));
      return {
        items,
        pagination: parsePaginationHeaders(headers, page, perPage, items.length),
      };
    };

    const cacheable = !search && !createdAfter && !createdBefore;
    if (!cacheable) {
      return fetchLive();
    }

    const tokenKey = String(this.token || '').slice(-6);
    const cacheKey = `mr-list::${tokenKey}::${orgId}::${projectIds}::${authorIds}::${reviewerIds}::${state}::${page}::${perPage}`;

    const runAndStore = () => {
      const existing = apiInflight.get(cacheKey);
      if (existing) return existing;
      const p = fetchLive()
        .then((value) => {
          mrListSwrCache.set(cacheKey, { fetchedAt: Date.now(), value });
          if (mrListSwrCache.size > 40) {
            const oldestKey = mrListSwrCache.keys().next().value;
            if (oldestKey) mrListSwrCache.delete(oldestKey);
          }
          return value;
        })
        .finally(() => {
          if (apiInflight.get(cacheKey) === p) apiInflight.delete(cacheKey);
        });
      apiInflight.set(cacheKey, p);
      return p;
    };

    if (!forceRefresh) {
      const hit = mrListSwrCache.get(cacheKey);
      if (hit) {
        const age = Date.now() - hit.fetchedAt;
        if (age < MR_LIST_FRESH_MS) {
          return hit.value;
        }
        if (age < MR_LIST_SWR_MS) {
          // Stale-while-revalidate: return snapshot in 0ms and refresh silently in background
          void runAndStore().catch(() => {});
          return hit.value;
        }
      }
    }

    return runAndStore();
  }

  async listChangeRequests(args) {
    const { items } = await this.listChangeRequestsPaged(args);
    return items;
  }

  async getCrossRepoMrSnapshot({ orgId, includeClosed = false, forceRefresh = false }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const cacheKey = `${orgId}:${includeClosed ? 'withClosed' : 'std'}`;
    const cached = mrSnapshotCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MR_SNAPSHOT_TTL_MS) {
      return cached;
    }

    const PER_PAGE = 100;
    const baseReqs = [
      this.listChangeRequestsPaged({ orgId, state: 'opened', page: 1, perPage: PER_PAGE }),
      this.listChangeRequestsPaged({ orgId, state: 'merged', page: 1, perPage: PER_PAGE }),
    ];
    if (includeClosed) {
      baseReqs.push(this.listChangeRequestsPaged({ orgId, state: 'closed', page: 1, perPage: PER_PAGE }));
    }
    const [op1, mg1, cl1] = await Promise.all(baseReqs);

    const extraReqs = [];
    const opPages = Math.min(Number(op1.pagination?.totalPages) || 1, 5);
    for (let p = 2; p <= opPages; p += 1) {
      extraReqs.push(this.listChangeRequestsPaged({ orgId, state: 'opened', page: p, perPage: PER_PAGE }));
    }
    const mgPages = Math.min(Number(mg1.pagination?.totalPages) || 1, 2);
    for (let p = 2; p <= mgPages; p += 1) {
      extraReqs.push(this.listChangeRequestsPaged({ orgId, state: 'merged', page: p, perPage: PER_PAGE }));
    }
    const extraRes = extraReqs.length > 0 ? await Promise.all(extraReqs) : [];

    const byKey = new Map();
    const collect = (arr) => {
      for (const mr of arr || []) {
        const k = `${mr.projectId || ''}:${mr.localId || mr.id}`;
        if (!byKey.has(k)) byKey.set(k, mr);
      }
    };
    collect(op1.items);
    collect(mg1.items);
    if (cl1) collect(cl1.items);
    for (const r of extraRes) collect(r.items);

    const snapshot = {
      items: [...byKey.values()],
      openedTotal: op1.pagination?.total ?? op1.items.length,
      fetchedAt: Date.now(),
    };
    mrSnapshotCache.set(cacheKey, snapshot);
    return snapshot;
  }

  async findBranchRelatedChangeRequests({ orgId, sourceBranch, targetBranch = '', forceRefresh = false }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const src = String(sourceBranch || '').trim();
    const tgt = String(targetBranch || '').trim();
    if (!src || !isGroupableBranchName(src)) {
      return {
        groupable: false,
        sourceBranch: src,
        targetBranch: tgt,
        items: [],
        summary: summarizeBranchGroup([]),
      };
    }

    const snapshot = await this.getCrossRepoMrSnapshot({ orgId, forceRefresh });
    const stateRank = { opened: 0, merged: 1, closed: 2 };
    const matched = snapshot.items
      .filter((m) => m.sourceBranch === src && (!tgt || m.targetBranch === tgt))
      .sort((a, b) => {
        const sr = (stateRank[a.state] ?? 9) - (stateRank[b.state] ?? 9);
        if (sr !== 0) return sr;
        if (a.state === 'opened' && Boolean(a.hasConflict) !== Boolean(b.hasConflict)) {
          return a.hasConflict ? -1 : 1;
        }
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });

    return {
      groupable: true,
      sourceBranch: src,
      targetBranch: tgt,
      items: matched,
      summary: summarizeBranchGroup(matched),
    };
  }

  async listCrossRepoChangeRequestGroups({
    orgId,
    state = 'opened',
    projectIds = '',
    authorIds = '',
    reviewerIds = '',
    search = '',
    forceRefresh = false,
  }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const snapshot = await this.getCrossRepoMrSnapshot({
      orgId,
      includeClosed: state === 'closed',
      forceRefresh,
    });

    const buckets = new Map();
    for (const mr of snapshot.items) {
      if (!isGroupableBranchName(mr.sourceBranch)) continue;
      const key = `${mr.sourceBranch}::${mr.targetBranch}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(mr);
    }

    const stateRank = { opened: 0, merged: 1, closed: 2 };
    const q = String(search || '').trim().toLowerCase();
    const projFilter = String(projectIds || '').trim();
    const authorFilter = String(authorIds || '').trim();
    const reviewerFilter = String(reviewerIds || '').trim();

    const groups = [];
    for (const [key, list] of buckets.entries()) {
      const repoSet = new Set(list.map((m) => String(m.projectId || m.repoName || m.id)));
      if (repoSet.size < 2) continue;

      if (state && !list.some((m) => m.state === state)) continue;
      if (projFilter && !list.some((m) => String(m.projectId) === projFilter)) continue;
      if (authorFilter && !list.some((m) => String(m.authorId) === authorFilter)) continue;
      if (
        reviewerFilter &&
        !list.some(
          (m) =>
            Array.isArray(m.reviewers) &&
            m.reviewers.some((r) => String(r.id) === reviewerFilter || r.name === reviewerFilter)
        )
      ) {
        continue;
      }
      if (q) {
        const hit = list.some(
          (m) =>
            m.sourceBranch.toLowerCase().includes(q) ||
            m.targetBranch.toLowerCase().includes(q) ||
            m.title.toLowerCase().includes(q) ||
            m.repoName.toLowerCase().includes(q) ||
            m.authorName.toLowerCase().includes(q) ||
            String(m.localId).toLowerCase().includes(q)
        );
        if (!hit) continue;
      }

      list.sort((a, b) => {
        const sr = (stateRank[a.state] ?? 9) - (stateRank[b.state] ?? 9);
        if (sr !== 0) return sr;
        if (a.state === 'opened' && Boolean(a.hasConflict) !== Boolean(b.hasConflict)) {
          return a.hasConflict ? -1 : 1;
        }
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });

      const summary = summarizeBranchGroup(list);
      const latestUpdatedAt = list.reduce(
        (max, m) => (String(m.updatedAt || '') > max ? String(m.updatedAt || '') : max),
        ''
      );
      const authors = [...new Set(list.map((m) => m.authorName).filter(Boolean))];

      groups.push({
        key,
        sourceBranch: list[0].sourceBranch,
        targetBranch: list[0].targetBranch,
        authors,
        latestUpdatedAt,
        summary,
        items: list,
      });
    }

    groups.sort((a, b) => String(b.latestUpdatedAt || '').localeCompare(String(a.latestUpdatedAt || '')));

    const partialMergedGroups = groups.filter((g) => g.summary.status === 'partial_merged').length;
    const conflictGroups = groups.filter((g) => g.summary.conflicts > 0).length;
    const totalMrsInGroups = groups.reduce((acc, g) => acc + g.items.length, 0);

    return {
      groups,
      summary: {
        totalGroups: groups.length,
        partialMergedGroups,
        conflictGroups,
        totalMrsInGroups,
        scannedOpened: snapshot.openedTotal,
      },
    };
  }

  async getChangeRequest({ orgId, repositoryId, localId }) {
    if (!orgId || !repositoryId || !localId) {
      throw new Error('查询 MR 详情需要 orgId、repositoryId 和 localId。');
    }
    const raw = await this.request(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/changeRequests/${encodeURIComponent(localId)}`
    );
    return normalizeChangeRequest(raw?.result || raw, orgId);
  }

  // Inline Codeup thumbnails for local canvas rendering. Do not forward the API token.
  async getChangeRequestForDisplay(args) {
    const detail = await this.getChangeRequest(args);
    await Promise.all(detail.reviewers.map(async reviewer => {
      if (!/^https:\/\/tcs-devops\.aliyuncs\.com\/thumbnail\/[\w-]+\/w\/200\/h\/200$/.test(reviewer.avatarUrl)) return;
      try {
        const response = await fetch(reviewer.avatarUrl, {
          redirect: 'error', signal: AbortSignal.timeout(1500),
        });
        if (response.ok && response.headers.get('content-type') === 'image/jpeg') {
          const bytes = Buffer.from(await response.arrayBuffer());
          reviewer.avatarUrl = 'data:image/jpeg;base64,' + bytes.toString('base64');
        }
      } catch {
        // Keep the original URL if the thumbnail service is slow or unavailable.
      }
    }));
    return detail;
  }

  async performMrAction(args) {
    const { orgId, repositoryId, localId, action, expectedUpdate, targetBranch } = args;
    const mr = await this.getChangeRequest(args);
    if (mr.state !== 'opened' || mr.targetBranch !== targetBranch ||
        !expectedUpdate || mr.updatedAt !== expectedUpdate) {
      throw new Error('MR 已更新，请刷新详情后重新确认。');
    }
    const base = `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/changeRequests/${encodeURIComponent(localId)}`;
    let endpoint;
    let body;
    if (action === 'addReviewers') {
      const existing = mr.reviewers.map(r => r.userId);
      if (existing.includes('') || !Array.isArray(args.userIds) || !args.userIds.length ||
          args.userIds.some(id => typeof id !== 'string' || !id.trim())) {
        throw new Error('请检查评审人信息。');
      }
      endpoint = '/person/REVIEWER';
      body = { userIds: [...new Set([...existing, ...args.userIds])] };
    } else if (action === 'approve' || action === 'reject') {
      endpoint = '/review';
      body = { reviewOpinion: action === 'approve' ? 'PASS' : 'NOT_PASS' };
      if (args.comment?.trim()) body.reviewComment = args.comment.trim();
    } else if (action === 'merge') {
      if (!mr.canMerge) throw new Error('云效合并检查尚未通过，请刷新详情。');
      if (!args.mergeMessage?.trim()) throw new Error('请填写合并提交标题。');
      endpoint = '/merge';
      body = {
        mergeType: 'no-fast-forward', mergeMessage: args.mergeMessage.trim(),
        removeSourceBranch: args.removeSourceBranch === true,
      };
    } else {
      throw new Error('未知的 MR 操作。');
    }
    const result = await this.request(base + endpoint, { method: 'POST', body });
    if (!result || result.result === false || result.success === false || result.errorCode) {
      throw new Error(result?.errorMessage || '云效未确认操作结果，请刷新详情核对。');
    }
    return { ok: true };
  }

  async listChangeRequestComments({ orgId, repositoryId, localId }) {
    if (!orgId || !repositoryId || !localId) return [];
    const raw = await this.request(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/changeRequests/${encodeURIComponent(localId)}/comments`
    );
    return unwrapArray(raw).map(normalizeComment);
  }

  async listChangeRequestPatches({ orgId, repositoryId, localId }) {
    if (!orgId || !repositoryId || !localId) return [];
    const raw = await this.request(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/changeRequests/${encodeURIComponent(localId)}/diffs/patches`
    );
    return unwrapArray(raw);
  }

  async getCompare({ orgId, repositoryId, from, to, sourceType = '', targetType = '', straight = 'false' }) {
    if (!orgId || !repositoryId || !from || !to) {
      throw new Error('对比代码差异需要 orgId、repositoryId、from 和 to。');
    }
    const raw = await this.request(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/compares`,
      {
        query: {
          from,
          to,
          sourceType,
          targetType,
          straight,
        },
      }
    );
    const data = raw?.result || raw || {};
    const diffs = unwrapArray(data.diffs || data.files || []).map(normalizeDiffFile);
    const commits = unwrapArray(data.commits || []).map(normalizeCommit);
    const totalAdditions = diffs.reduce((acc, f) => acc + f.additions, 0);
    const totalDeletions = diffs.reduce((acc, f) => acc + f.deletions, 0);
    return {
      diffs,
      commits,
      stats: {
        fileCount: diffs.length,
        additions: totalAdditions,
        deletions: totalDeletions,
      },
    };
  }

  async getChangeRequestDiffs({
    orgId,
    repositoryId,
    localId,
    sourceBranch = '',
    targetBranch = '',
    sourceCommitId = '',
    targetCommitId = '',
  }) {
    // 1. Try branch compare first for open MRs
    if (targetBranch && sourceBranch) {
      try {
        return await this.getCompare({
          orgId,
          repositoryId,
          from: targetBranch,
          to: sourceBranch,
          sourceType: 'branch',
          targetType: 'branch',
          straight: 'false',
        });
      } catch {
        // Fall through to commit SHA / patch-set compare (e.g. deleted branch after merge)
      }
    }

    // 2. Fallback to explicit commit SHAs if provided
    if (targetCommitId && sourceCommitId) {
      try {
        return await this.getCompare({
          orgId,
          repositoryId,
          from: targetCommitId,
          to: sourceCommitId,
          straight: 'false',
        });
      } catch {
        // Fall through to patch sets
      }
    }

    // 3. Fallback to latest patch set commit SHAs from Codeup
    const patches = await this.listChangeRequestPatches({ orgId, repositoryId, localId });
    const sourcePatch = patches.find((p) => String(p.relatedMergeItemType || '').toUpperCase().includes('SOURCE')) || patches[0];
    const targetPatch = patches.find((p) => String(p.relatedMergeItemType || '').toUpperCase().includes('TARGET'));
    const fromSha = targetPatch?.commitId || targetCommitId || targetBranch;
    const toSha = sourcePatch?.commitId || sourceCommitId || sourceBranch;
    if (!fromSha || !toSha) {
      throw new Error('无法解析该 MR 的基准与变更提交（可能源分支已删除且无可用补丁集）。');
    }
    return await this.getCompare({
      orgId,
      repositoryId,
      from: fromSha,
      to: toSha,
      straight: 'false',
    });
  }

  async listBranchesPaged({ orgId, repositoryId, search = '', page = 1, perPage = 30 }) {
    if (!orgId || !repositoryId) {
      throw new Error('查询分支列表需要 orgId 和 repositoryId。');
    }
    const { data, headers } = await this.requestWithMeta(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/branches`,
      {
        query: {
          search,
          page,
          perPage,
          sort: 'updated_desc',
        },
      }
    );
    const items = unwrapArray(data).map(normalizeBranch);
    return {
      items,
      pagination: parsePaginationHeaders(headers, page, perPage, items.length),
    };
  }

  async listBranches(args) {
    const { items } = await this.listBranchesPaged(args);
    return items;
  }

  async createChangeRequest({
    orgId,
    repositoryId,
    title,
    description = '',
    sourceBranch,
    targetBranch,
    sourceProjectId,
    targetProjectId,
    workItemIds = '',
  }) {
    if (!orgId || !repositoryId || !title || !sourceBranch || !targetBranch) {
      throw new Error('创建 MR 需要 orgId、repositoryId、title、sourceBranch 和 targetBranch。');
    }
    const numericId = /^\d+$/.test(String(repositoryId)) ? Number(repositoryId) : repositoryId;
    const body = {
      title: title.trim(),
      description,
      sourceBranch,
      targetBranch,
      sourceProjectId: sourceProjectId ? Number(sourceProjectId) : numericId,
      targetProjectId: targetProjectId ? Number(targetProjectId) : numericId,
    };
    if (workItemIds && String(workItemIds).trim()) {
      body.workItemIds = String(workItemIds).trim();
    }
    const raw = await this.request(
      `/oapi/v1/codeup/organizations/${encodeURIComponent(orgId)}/repositories/${encodeURIComponent(repositoryId)}/changeRequests`,
      {
        method: 'POST',
        body,
      }
    );
    invalidateMrSnapshotCache(orgId);
    return normalizeChangeRequest(raw?.result || raw, orgId);
  }

  // ==================== Projex (Requirements & Tasks) ====================

  async listProjects({ orgId, search = '', page = 1, perPage = 30, forceRefresh = false }) {
    if (!orgId) throw new Error('缺少组织 ID（organizationId）。');
    const loader = async () => {
      const body = { page, perPage };
      if (search) {
        body.conditions = JSON.stringify({
          conditionGroups: [[{ fieldIdentifier: 'name', operator: 'CONTAINS', value: [search], className: 'string', format: 'input' }]],
        });
      }
      const raw = await this.request(
        `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects:search`,
        { method: 'POST', body }
      );
      return unwrapArray(raw).map(normalizeProject).filter((p) => p.id);
    };
    if (search) return loader();
    const tokenKey = String(this.token || '').slice(-6);
    const cacheKey = `projects::${tokenKey}::${orgId}::${page}::${perPage}`;
    return cachedApiCall(cacheKey, 3 * 60_000, loader, { forceRefresh });
  }

  async listWorkitemsPaged({
    orgId,
    spaceId,
    category = 'Req',
    scope = 'all',
    userId = '',
    search = '',
    page = 1,
    perPage = 20,
  }) {
    if (!orgId || !spaceId) {
      throw new Error('查询需求/任务需要 orgId 和 spaceId（项目 ID）。');
    }
    const conds = [];
    if (scope === 'assigned' && userId) {
      conds.push({
        fieldIdentifier: 'assignedTo',
        operator: 'CONTAINS',
        value: [userId],
        className: 'user',
        format: 'list',
      });
    } else if (scope === 'created' && userId) {
      conds.push({
        fieldIdentifier: 'creator',
        operator: 'CONTAINS',
        value: [userId],
        className: 'user',
        format: 'list',
      });
    }
    if (search && search.trim()) {
      conds.push({
        fieldIdentifier: 'subject',
        operator: 'CONTAINS',
        value: [search.trim()],
        className: 'string',
        format: 'input',
      });
    }

    const body = {
      spaceId,
      category,
      page,
      perPage,
      orderBy: 'gmtModified',
      sort: 'desc',
    };
    if (conds.length > 0) {
      body.conditions = JSON.stringify({ conditionGroups: [conds] });
    }

    const { data, headers } = await this.requestWithMeta(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems:search`,
      { method: 'POST', body }
    );
    const items = unwrapArray(data).map((item) => normalizeWorkitem(item, category));
    return {
      items,
      pagination: parsePaginationHeaders(headers, page, perPage, items.length),
    };
  }

  async listWorkitems(args) {
    const { items } = await this.listWorkitemsPaged(args);
    return items;
  }

  async getWorkitem({ orgId, workitemId, category = 'Req' }) {
    if (!orgId || !workitemId) {
      throw new Error('查询工作项详情需要 orgId 和 workitemId。');
    }
    const raw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems/${encodeURIComponent(workitemId)}`
    );
    return normalizeWorkitem(raw?.result || raw, category);
  }

  async listOrgMembers({ orgId, perPage = 100 }) {
    if (!orgId) return [];
    const raw = await this.request(
      `/oapi/v1/platform/organizations/${encodeURIComponent(orgId)}/members`,
      { query: { page: 1, perPage } }
    );
    const seen = new Set();
    const list = [];
    for (const m of unwrapArray(raw)) {
      const uid = String(m?.userId || m?.id || '').trim();
      const name = String(m?.name || m?.nickName || m?.username || '').trim();
      if (!uid || !name || seen.has(uid)) continue;
      seen.add(uid);
      list.push({
        id: uid,
        name,
        email: String(m?.email || ''),
        status: String(m?.status || ''),
      });
    }
    return list;
  }

  async getWorkitemCreateMeta({ orgId, spaceId, category = 'Task', workitemTypeId = '' }) {
    if (!orgId || !spaceId) {
      throw new Error('获取创建工作项配置需要 orgId 和 spaceId。');
    }
    const typesRaw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(spaceId)}/workitemTypes`,
      { query: { category } }
    );
    const workitemTypes = unwrapArray(typesRaw)
      .map((t) => ({
        id: String(t?.id || ''),
        name: String(t?.name || ''),
        defaultType: Boolean(t?.defaultType),
      }))
      .filter((t) => t.id);

    const selectedType =
      workitemTypes.find((t) => t.id === workitemTypeId) ||
      workitemTypes.find((t) => t.defaultType) ||
      workitemTypes[0] ||
      null;

    if (!selectedType) {
      return {
        workitemTypes: [],
        selectedTypeId: '',
        fields: {},
        sprints: [],
      };
    }

    const [fieldsRaw, sprintsRaw, workflowRaw] = await Promise.all([
      this.request(
        `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(spaceId)}/workitemTypes/${encodeURIComponent(selectedType.id)}/fields`
      ).catch(() => []),
      this.request(
        `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(spaceId)}/sprints`,
        { query: { page: 1, perPage: 30 } }
      ).catch(() => []),
      this.request(
        `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(spaceId)}/workitemTypes/${encodeURIComponent(selectedType.id)}/workflows`
      ).catch(() => null),
    ]);

    const fieldList = unwrapArray(fieldsRaw);
    const findField = (pred) => fieldList.find(pred) || null;
    const priorityField = findField((f) => String(f?.id) === 'priority' || f?.name === '优先级');
    const startDateField = findField((f) => String(f?.id) === '79' || f?.name === '计划开始时间');
    const endDateField = findField((f) => String(f?.id) === '80' || f?.name === '计划完成时间');
    const hoursField = findField((f) => String(f?.id) === '101586' || f?.name === '预计工时');

    const normalizeField = (f) =>
      f
        ? {
            id: String(f.id),
            name: String(f.name || ''),
            format: String(f.format || ''),
            required: Boolean(f.required || f.isRequired),
            defaultValue: f.defaultValue ? String(f.defaultValue) : '',
            options: Array.isArray(f.options)
              ? f.options.map((o) => ({
                  id: String(o?.id || o?.value || ''),
                  label: String(o?.displayValue || o?.value || ''),
                }))
              : [],
          }
        : null;

    const sprints = unwrapArray(sprintsRaw)
      .map((s) => ({
        id: String(s?.id || ''),
        name: String(s?.name || ''),
        status: String(s?.status || ''),
      }))
      .filter((s) => s.id && s.status !== 'ARCHIVED');

    const wfObj = workflowRaw?.result || workflowRaw || {};
    const statuses = unwrapArray(wfObj.statuses || wfObj.workflowStatuses || [])
      .map((st) => {
        const name = String(st?.displayName || st?.name || '');
        const nameEn = String(st?.nameEn || '');
        return {
          id: String(st?.id || ''),
          name,
          tone: classifyWorkitemStatusTone(name, nameEn),
        };
      })
      .filter((st) => st.id && st.name);

    return {
      workitemTypes,
      selectedTypeId: selectedType.id,
      fields: {
        priority: normalizeField(priorityField),
        startDate: normalizeField(startDateField),
        endDate: normalizeField(endDateField),
        estimatedHours: normalizeField(hoursField),
      },
      sprints,
      statuses,
    };
  }

  async getWorkitemWorkflow({ orgId, spaceId, workitemTypeId }) {
    if (!orgId || !spaceId || !workitemTypeId) return [];
    const raw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/projects/${encodeURIComponent(spaceId)}/workitemTypes/${encodeURIComponent(workitemTypeId)}/workflows`
    );
    const wfObj = raw?.result || raw || {};
    return unwrapArray(wfObj.statuses || wfObj.workflowStatuses || [])
      .map((st) => {
        const name = String(st?.displayName || st?.name || '');
        const nameEn = String(st?.nameEn || '');
        return {
          id: String(st?.id || ''),
          name,
          tone: classifyWorkitemStatusTone(name, nameEn),
        };
      })
      .filter((st) => st.id && st.name);
  }

  async updateWorkitem({
    orgId,
    workitemId,
    subject,
    description,
    formatType = 'MARKDOWN',
    status,
    assignedTo,
    priority,
    sprint,
    customFieldValues,
    category = 'Task',
  }) {
    if (!orgId || !workitemId) {
      throw new Error('更新工作项需要 orgId 和 workitemId。');
    }
    const body = {};
    if (subject !== undefined) body.subject = String(subject).trim();
    if (description !== undefined) {
      body.description = String(description);
      body.formatType = formatType === 'RICHTEXT' ? 'RICHTEXT' : 'MARKDOWN';
    }
    if (status !== undefined && String(status).trim()) body.status = String(status).trim();
    if (assignedTo !== undefined && String(assignedTo).trim()) body.assignedTo = String(assignedTo).trim();
    if (priority !== undefined && String(priority).trim()) body.priority = String(priority).trim();
    if (sprint !== undefined) body.sprint = String(sprint).trim();
    if (customFieldValues && typeof customFieldValues === 'object') {
      for (const [k, v] of Object.entries(customFieldValues)) {
        if (k && v !== undefined && v !== null && String(v) !== '') {
          body[k] = String(v);
        }
      }
    }
    if (Object.keys(body).length === 0) {
      throw new Error('没有需要更新的字段。');
    }

    await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems/${encodeURIComponent(workitemId)}`,
      { method: 'PUT', body }
    );
    return this.getWorkitem({ orgId, workitemId, category });
  }

  async createDailyReport({
    orgId,
    spaceId,
    date,
    assignedTo,
    description = '',
    hours = '8',
    markDone = true,
  }) {
    if (!orgId || !spaceId || !date || !assignedTo) {
      throw new Error('创建日报需要 orgId、spaceId、date（YYYY-MM-DD）和 assignedTo。');
    }
    const cleanDate = String(date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error(`日报日期格式不正确：${cleanDate}（应为 YYYY-MM-DD）`);
    }
    const cleanDesc = String(description || '').trim();
    const richDesc = cleanDesc ? markdownToYunxiaoRichHtml(cleanDesc) : '';

    // Duplicate guard: check if this user already has a Task titled with this date
    try {
      const existing = await this.listWorkitems({
        orgId,
        spaceId,
        category: 'Task',
        scope: 'assigned',
        userId: assignedTo,
        search: cleanDate,
        perPage: 10,
      });
      const dup = existing.find(
        (t) => String(t.subject || '').trim() === cleanDate || String(t.planStartDate || '') === cleanDate
      );
      if (dup) {
        if (cleanDesc) {
          let doneStatusId = '';
          if (markDone && dup.statusTone !== 'done') {
            try {
              const meta = await this.getWorkitemCreateMeta({ orgId, spaceId, category: 'Task' });
              const doneStatus =
                (meta.statuses || []).find((s) => s.name === '已完成') ||
                (meta.statuses || []).find((s) => s.tone === 'done');
              doneStatusId = doneStatus?.id || '';
            } catch {
              // Ignore status lookup failure
            }
          }
          const updated = await this.updateWorkitem({
            orgId,
            workitemId: dup.id,
            description: richDesc,
            formatType: 'RICHTEXT',
            status: doneStatusId || undefined,
            category: 'Task',
          });
          return { workitem: updated, alreadyExisted: true, updated: true };
        }
        return { workitem: dup, alreadyExisted: true, updated: false };
      }
    } catch {
      // Non-fatal; proceed to create
    }

    const meta = await this.getWorkitemCreateMeta({ orgId, spaceId, category: 'Task' });
    if (!meta.selectedTypeId) {
      throw new Error('当前项目未配置「任务」工作项类型，请切换到支持任务的项目（如技术部项目大盘）。');
    }

    const fields = meta.fields || {};
    const customFieldValues = {};
    if (fields.priority) {
      const defaultPriority =
        fields.priority.defaultValue ||
        fields.priority.options?.find((o) => o.label === '中')?.id ||
        fields.priority.options?.[0]?.id ||
        '';
      if (defaultPriority) customFieldValues[fields.priority.id] = defaultPriority;
    }
    if (fields.startDate) customFieldValues[fields.startDate.id] = cleanDate;
    if (fields.endDate) customFieldValues[fields.endDate.id] = cleanDate;
    if (fields.estimatedHours && hours) customFieldValues[fields.estimatedHours.id] = String(hours);

    let created = await this.createWorkitem({
      orgId,
      spaceId,
      workitemTypeId: meta.selectedTypeId,
      subject: cleanDate,
      assignedTo,
      description: richDesc || undefined,
      formatType: richDesc ? 'RICHTEXT' : 'MARKDOWN',
      customFieldValues,
      category: 'Task',
    });

    if (markDone && created?.id) {
      const doneStatus =
        (meta.statuses || []).find((s) => s.name === '已完成') ||
        (meta.statuses || []).find((s) => s.tone === 'done');
      if (doneStatus?.id && String(created.statusId) !== String(doneStatus.id)) {
        try {
          created = await this.updateWorkitem({
            orgId,
            workitemId: created.id,
            status: doneStatus.id,
            category: 'Task',
          });
        } catch {
          // Keep created task even if status transition fails
        }
      }
    }

    return { workitem: created, alreadyExisted: false, updated: false };
  }

  /**
   * Collect real work evidence for a given YYYY-MM-DD date from Codeup MRs,
   * Projex requirements/tasks, and local Git repositories for AI daily report generation.
   */
  async collectDailyEvidence({
    orgId,
    spaceId = '',
    date,
    userId = '',
    userName = '',
    userEmail = '',
    workspacePaths = [],
    allowedRepoNames = [],
    allowedRepoPaths = [],
    pluginRoot = '',
  }) {
    if (!orgId || !date) {
      throw new Error('采集日报素材需要 orgId 和 date（YYYY-MM-DD）。');
    }
    const cleanDate = String(date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new Error(`日期格式不正确：${cleanDate}（应为 YYYY-MM-DD）`);
    }

    const toLocalDateStr = (val) => {
      if (!val) return '';
      const str = String(val).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
      const ms = Date.parse(str);
      if (Number.isNaN(ms)) return '';
      const d = new Date(ms);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const isDailyTitle = (subj) => {
      const s = String(subj || '').trim();
      return /^\d{4}[-./]\d{1,2}[-./]\d{1,2}$/.test(s) || /日报/.test(s);
    };

    let resolvedUserId = userId;
    let resolvedUserName = userName;
    let resolvedUserEmail = userEmail;
    if (!resolvedUserId) {
      try {
        const u = await this.getCurrentUser();
        resolvedUserId = u?.id || '';
        resolvedUserName = resolvedUserName || u?.name || u?.username || '';
        resolvedUserEmail = resolvedUserEmail || u?.email || '';
      } catch {
        // Continue with available info
      }
    }

    // 1. Codeup MRs authored by this user on cleanDate
    const mrPromise = resolvedUserId
      ? this.listChangeRequests({
          orgId,
          authorIds: resolvedUserId,
          state: '',
          perPage: 50,
        })
          .then((list) =>
            (list || [])
              .filter(
                (mr) =>
                  toLocalDateStr(mr.createdAt) === cleanDate || toLocalDateStr(mr.updatedAt) === cleanDate
              )
              .map((mr) => ({
                localId: mr.localId,
                repoName: mr.repoName,
                title: mr.title,
                state: mr.state,
                sourceBranch: mr.sourceBranch,
                targetBranch: mr.targetBranch,
                updatedAt: mr.updatedAt,
                webUrl: mr.webUrl,
              }))
          )
          .catch(() => [])
      : Promise.resolve([]);

    // 2. Projex Reqs & Tasks assigned to this user touched on cleanDate (excluding daily reports)
    const wiPromise =
      spaceId && resolvedUserId
        ? Promise.all([
            this.listWorkitems({
              orgId,
              spaceId,
              category: 'Req',
              scope: 'assigned',
              userId: resolvedUserId,
              perPage: 40,
            }).catch(() => []),
            this.listWorkitems({
              orgId,
              spaceId,
              category: 'Task',
              scope: 'assigned',
              userId: resolvedUserId,
              perPage: 40,
            }).catch(() => []),
          ]).then(([reqs, tasks]) =>
            [...(reqs || []), ...(tasks || [])]
              .filter((w) => {
                if (isDailyTitle(w.subject)) return false;
                return (
                  toLocalDateStr(w.updatedAt) === cleanDate ||
                  toLocalDateStr(w.createdAt) === cleanDate ||
                  w.planStartDate === cleanDate ||
                  w.planEndDate === cleanDate
                );
              })
              .map((w) => ({
                id: w.id,
                serialNumber: w.serialNumber,
                category: w.category,
                subject: w.subject,
                statusName: w.statusName,
                statusTone: w.statusTone,
                updatedAt: w.updatedAt,
                webUrl: w.webUrl,
              }))
          )
        : Promise.resolve([]);

    // 3. Local Git commits on cleanDate across active workspace folders + cloneDir
    //    Strictly filtered to repositories present in the current Yunxiao org's Codeup repo list.
    const gitPromise = (async () => {
      const cfg = getSafeConfigStatus(pluginRoot);
      const stripOrg = (p) => {
        const s = String(p || '').trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
        if (!s) return '';
        if (orgId && s.startsWith(`${orgId}/`)) return s.slice(orgId.length + 1).toLowerCase();
        return s.replace(/^[0-9a-f]{20,32}\//i, '').toLowerCase();
      };

      const orgRepoNames = new Set(
        (allowedRepoNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
      );
      const orgRepoPaths = new Set(
        (allowedRepoPaths || []).map(stripOrg).filter(Boolean)
      );

      if (orgRepoNames.size === 0 && orgRepoPaths.size === 0) {
        try {
          const repos = await this.listRepositories({ orgId, page: 1, perPage: 100 });
          for (const r of repos || []) {
            if (r.name) orgRepoNames.add(String(r.name).trim().toLowerCase());
            const cp = stripOrg(r.pathWithNamespace || r.name);
            if (cp) {
              orgRepoPaths.add(cp);
              const tail = cp.split('/').pop();
              if (tail) orgRepoNames.add(tail);
            }
          }
        } catch {
          // If repo listing fails, fall back to Codeup orgId check below
        }
      }

      const candidates = new Set();
      const addIfOrgCodeupRepo = (dirPath) => {
        if (!dirPath) return;
        try {
          const resolved = path.resolve(expandHomePath(dirPath));
          if (!fs.existsSync(path.join(resolved, '.git'))) return;
          const detected = detectCodeupRepo(resolved, { pluginRoot });
          if (!detected?.isCodeup) return;
          if (detected.organizationId && orgId && detected.organizationId !== orgId) return;

          if (orgRepoNames.size > 0 || orgRepoPaths.size > 0) {
            const detFull = stripOrg(detected.repoFullPath || '');
            const detName = String(detected.repoName || path.basename(resolved)).trim().toLowerCase();
            const matched =
              (detFull && orgRepoPaths.has(detFull)) ||
              (detName && orgRepoNames.has(detName));
            if (!matched) return;
          }
          candidates.add(resolved);
        } catch {
          // Ignore invalid paths
        }
      };

      for (const wp of workspacePaths || []) addIfOrgCodeupRepo(wp);
      const cloneRoot = path.resolve(expandHomePath(cfg.cloneDir || getDefaultCloneDir()));
      if (fs.existsSync(cloneRoot)) {
        try {
          for (const ent of fs.readdirSync(cloneRoot, { withFileTypes: true })) {
            if (ent.isDirectory() && !ent.name.startsWith('.')) {
              addIfOrgCodeupRepo(path.join(cloneRoot, ent.name));
            }
          }
        } catch {
          // Ignore unreadable cloneDir
        }
      }

      const repoDirs = [...candidates].slice(0, 25);
      if (repoDirs.length === 0) return { commits: [], scannedRepos: 0 };

      let gitGlobalName = '';
      let gitGlobalEmail = '';
      try {
        const [nRes, eRes] = await Promise.all([
          execFileAsync('git', ['config', '--get', 'user.name'], { windowsHide: true, timeout: 3000 }).catch(() => ({ stdout: '' })),
          execFileAsync('git', ['config', '--get', 'user.email'], { windowsHide: true, timeout: 3000 }).catch(() => ({ stdout: '' })),
        ]);
        gitGlobalName = String(nRes.stdout || '').trim().toLowerCase();
        gitGlobalEmail = String(eRes.stdout || '').trim().toLowerCase();
      } catch {
        // Ignore
      }

      const authorMatchers = new Set(
        [gitGlobalName, gitGlobalEmail, resolvedUserName, resolvedUserEmail]
          .map((s) => String(s || '').trim().toLowerCase())
          .filter(Boolean)
      );

      const sinceArg = `${cleanDate} 00:00:00`;
      const untilArg = `${cleanDate} 23:59:59`;
      const perRepoResults = await Promise.all(
        repoDirs.map(async (repoDir) => {
          try {
            const { stdout } = await execFileAsync(
              'git',
              [
                'log',
                '--all',
                '--no-merges',
                `--since=${sinceArg}`,
                `--until=${untilArg}`,
                '--format=%h%x1f%an%x1f%ae%x1f%s',
              ],
              { cwd: repoDir, windowsHide: true, timeout: 6000, maxBuffer: 2 * 1024 * 1024 }
            );
            const repoName = path.basename(repoDir);
            const seenHash = new Set();
            const out = [];
            for (const line of String(stdout || '').split(/\r?\n/)) {
              if (!line.trim()) continue;
              const [hash, an, ae, subject] = line.split('\x1f');
              if (!hash || !subject || seenHash.has(hash)) continue;
              seenHash.add(hash);
              if (authorMatchers.size > 0) {
                const anLow = String(an || '').trim().toLowerCase();
                const aeLow = String(ae || '').trim().toLowerCase();
                if (!authorMatchers.has(anLow) && !authorMatchers.has(aeLow)) continue;
              }
              out.push({ repo: repoName, hash, subject: subject.trim() });
            }
            return out;
          } catch {
            return [];
          }
        })
      );

      return {
        commits: perRepoResults.flat().slice(0, 60),
        scannedRepos: repoDirs.length,
      };
    })();

    const [mrs, workitems, gitData] = await Promise.all([mrPromise, wiPromise, gitPromise]);

    return {
      date: cleanDate,
      mrs,
      workitems,
      gitCommits: gitData.commits,
      stats: {
        mrCount: mrs.length,
        workitemCount: workitems.length,
        commitCount: gitData.commits.length,
        scannedRepos: gitData.scannedRepos,
      },
    };
  }

  async createWorkitem({
    orgId,
    spaceId,
    workitemTypeId,
    subject,
    assignedTo,
    description = '',
    formatType = 'MARKDOWN',
    parentId = '',
    sprint = '',
    customFieldValues = null,
    category = 'Task',
  }) {
    if (!orgId || !spaceId || !workitemTypeId || !subject || !assignedTo) {
      throw new Error('创建任务需要项目、类型、标题和负责人。');
    }
    const body = {
      spaceId,
      workitemTypeId,
      subject: subject.trim(),
      assignedTo,
    };
    if (description && description.trim()) {
      body.description = description.trim();
      body.formatType = formatType === 'RICHTEXT' ? 'RICHTEXT' : 'MARKDOWN';
    }
    if (parentId && parentId.trim()) {
      body.parentId = parentId.trim();
    }
    if (sprint && sprint.trim()) {
      body.sprint = sprint.trim();
    }
    if (customFieldValues && typeof customFieldValues === 'object' && Object.keys(customFieldValues).length > 0) {
      body.customFieldValues = customFieldValues;
    }

    const raw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems`,
      { method: 'POST', body }
    );
    const createdObj = raw?.result || raw || {};
    const createdId = String(createdObj?.id || '');
    if (createdId && !createdObj.serialNumber) {
      try {
        return await this.getWorkitem({ orgId, workitemId: createdId, category });
      } catch {
        // Fall back to normalized raw creation response
      }
    }
    return normalizeWorkitem(createdObj, category);
  }

  async listWorkitemComments({ orgId, workitemId }) {
    if (!orgId || !workitemId) return [];
    const raw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems/${encodeURIComponent(workitemId)}/comments`
    );
    return unwrapArray(raw).map(normalizeWorkitemComment);
  }

  async listWorkitemActivities({ orgId, workitemId }) {
    if (!orgId || !workitemId) return [];
    const raw = await this.request(
      `/oapi/v1/projex/organizations/${encodeURIComponent(orgId)}/workitems/${encodeURIComponent(workitemId)}/activities`
    );
    return unwrapArray(raw);
  }

  async listWorkitemRelatedCode({ orgId, workitemId }) {
    if (!orgId || !workitemId) return [];
    const activities = await this.listWorkitemActivities({ orgId, workitemId });
    // Replay association events in chronological order so disassociated items are removed
    const chronological = [...activities].sort(
      (a, b) => Number(a?.eventTime || 0) - Number(b?.eventTime || 0)
    );
    const activeMap = new Map();
    for (const act of chronological) {
      if (act?.eventType !== 'workitem.association.changed') continue;
      const resType = String(act?.relatedResource?.resourceType || '');
      const resId = String(act?.relatedResource?.resourceId || '').trim();
      if (!resType || !resId) continue;
      if (!/codeup|branch|commit|merge|change/i.test(resType)) continue;
      const key = `${resType}:${resId}`;
      const action = String(act?.actionType || '').toLowerCase();
      if (action === 'associate' || action === 'add' || action === 'create') {
        activeMap.set(key, {
          resourceType: resType,
          resourceId: resId,
          operatorId: String(act?.operator?.id || ''),
          operatorName: String(act?.operator?.name || ''),
          eventTime: Number(act?.eventTime || 0),
          associatedAt: toIsoTimestamp(act?.eventTime),
        });
      } else if (/disassociate|unassociate|remove|delete|cancel/.test(action)) {
        activeMap.delete(key);
      }
    }

    const activeEvents = [...activeMap.values()].sort((a, b) => b.eventTime - a.eventTime);
    if (activeEvents.length === 0) return [];

    const mrEvents = activeEvents.filter((e) => e.resourceType.toLowerCase() === 'codeupchange');
    const otherEvents = activeEvents.filter((e) => e.resourceType.toLowerCase() !== 'codeupchange');

    const results = [];
    if (mrEvents.length > 0) {
      const targetLocalIds = new Set(mrEvents.map((e) => e.resourceId));
      const operatorIds = [...new Set(mrEvents.map((e) => e.operatorId).filter(Boolean))];
      const candidateMap = new Map();

      const addCandidates = (list) => {
        for (const mr of list) {
          if (targetLocalIds.has(String(mr.localId))) {
            candidateMap.set(`${mr.projectId}:${mr.localId}`, mr);
          }
        }
      };

      // Pass 1: fast lookup scoped to the operators who linked the MRs (all states)
      if (operatorIds.length > 0) {
        try {
          const byOps = await this.listChangeRequests({
            orgId,
            authorIds: operatorIds.join(','),
            state: '',
            perPage: 100,
          });
          addCandidates(byOps);
        } catch {
          // Fallback below
        }
      }

      // Pass 2: if any localId wasn't found under operatorIds, query org-wide around event time window
      const matchedLocalIds = new Set([...candidateMap.values()].map((m) => String(m.localId)));
      const missingEvents = mrEvents.filter((e) => !matchedLocalIds.has(e.resourceId));
      if (missingEvents.length > 0) {
        try {
          const times = missingEvents.map((e) => e.eventTime).filter((t) => t > 0);
          const queryOpts = { orgId, state: '', perPage: 100 };
          if (times.length > 0) {
            const minT = Math.min(...times);
            const maxT = Math.max(...times);
            queryOpts.createdAfter = new Date(minT - 30 * 86400 * 1000).toISOString();
            queryOpts.createdBefore = new Date(maxT + 2 * 86400 * 1000).toISOString();
          }
          const wide = await this.listChangeRequests(queryOpts);
          addCandidates(wide);
        } catch {
          // Ignore fallback errors
        }
      }

      // Verify matched candidates in parallel via getChangeRequest -> relatedWorkItems
      const allCandidates = [...candidateMap.values()];
      const verifiedDetails = await Promise.all(
        allCandidates.map(async (cand) => {
          try {
            const detail = await this.getChangeRequest({
              orgId,
              repositoryId: cand.projectId,
              localId: cand.localId,
            });
            const exactLinked =
              Array.isArray(detail.relatedWorkItems) &&
              detail.relatedWorkItems.some((w) => String(w.id) === String(workitemId));
            return { cand, detail, exactLinked };
          } catch {
            return { cand, detail: null, exactLinked: false };
          }
        })
      );

      const resolvedByLocalId = new Map();
      for (const entry of verifiedDetails) {
        if (entry.exactLinked && entry.detail) {
          const mergedMr = {
            ...entry.cand,
            ...entry.detail,
            organizationId: orgId,
            projectId: entry.detail.projectId || entry.cand.projectId,
            repoName: entry.detail.repoName || entry.cand.repoName,
            webUrl: entry.detail.webUrl || entry.cand.webUrl,
          };
          const list = resolvedByLocalId.get(String(mergedMr.localId)) || [];
          list.push(mergedMr);
          resolvedByLocalId.set(String(mergedMr.localId), list);
        }
      }

      const seenMrKeys = new Set();
      for (const ev of mrEvents) {
        const matchedList = resolvedByLocalId.get(ev.resourceId) || [];
        if (matchedList.length > 0) {
          for (const mr of matchedList) {
            const mrKey = `${mr.projectId}:${mr.localId}`;
            if (seenMrKeys.has(mrKey)) continue;
            seenMrKeys.add(mrKey);
            results.push({
              kind: 'mr',
              localId: mr.localId,
              projectId: mr.projectId,
              repoName: mr.repoName,
              title: mr.title,
              state: mr.state,
              sourceBranch: mr.sourceBranch,
              targetBranch: mr.targetBranch,
              authorName: mr.authorName || ev.operatorName,
              updatedAt: mr.updatedAt,
              associatedAt: ev.associatedAt,
              webUrl: mr.webUrl,
              mr,
            });
          }
        } else {
          results.push({
            kind: 'mr',
            localId: ev.resourceId,
            projectId: '',
            repoName: '',
            title: `合并请求 !${ev.resourceId}`,
            state: 'unknown',
            sourceBranch: '',
            targetBranch: '',
            authorName: ev.operatorName,
            updatedAt: ev.associatedAt,
            associatedAt: ev.associatedAt,
            webUrl: '',
            unresolved: true,
          });
        }
      }
    }

    for (const ev of otherEvents) {
      const lower = ev.resourceType.toLowerCase();
      results.push({
        kind: lower.includes('commit') ? 'commit' : 'branch',
        localId: ev.resourceId,
        projectId: '',
        repoName: '',
        title: ev.resourceId,
        state: 'opened',
        sourceBranch: lower.includes('branch') ? ev.resourceId : '',
        targetBranch: '',
        authorName: ev.operatorName,
        updatedAt: ev.associatedAt,
        associatedAt: ev.associatedAt,
        webUrl: '',
        unresolved: true,
      });
    }

    return results;
  }
}

export function createClientFromConfig(pluginRoot = '', overrides = {}) {
  const cfg = loadPluginConfig(pluginRoot);
  return new YunxiaoApiClient({
    token: overrides.token !== undefined ? overrides.token : cfg.YUNXIAO_ACCESS_TOKEN,
    apiBase: overrides.apiBase !== undefined ? overrides.apiBase : cfg.YUNXIAO_API_BASE || DEFAULT_API_BASE,
  });
}
