import { fileURLToPath } from 'node:url';
import { parseCodeupRemoteUrl } from '../../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';
import { createClientFromConfig, getSafeConfigStatus } from '../workbench/yunxiao-client.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
let cache;

async function loadRequests(client, orgId, paths, earliest) {
  const ids = [];
  for (let page = 1; ; page++) {
    const result = await client.listRepositoriesPaged({ orgId, page, perPage: 100 });
    for (const repo of result.items) {
      if (paths.has(repo.pathWithNamespace)) ids.push(repo.id);
    }
    if (!result.pagination.hasNext || ids.length === paths.size) break;
  }
  if (!ids.length) return [];

  const requests = [];
  // Older pages only need open requests once we pass the oldest session.
  let state = '';
  for (let page = 1; ; page++) {
    const result = await client.listChangeRequestsPaged({
      orgId, projectIds: ids.join(','), state, page, perPage: 100,
    });
    for (const mr of result.items) {
      if (!mr.sourceBranch || !/^\d+$/.test(mr.localId)) continue;
      if (mr.sourceProjectId && mr.sourceProjectId !== mr.projectId) continue;
      let url;
      try {
        url = new URL(mr.webUrl);
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' || url.username || url.password) continue;
      const suffix = '/change/' + mr.localId;
      if (!url.pathname.endsWith(suffix)) continue;
      const path = url.pathname.slice(1, -suffix.length);
      if (!paths.has(path)) continue;
      requests.push({
        host: url.hostname, path, branch: mr.sourceBranch, state: mr.state,
        orgId, repositoryId: mr.projectId,
        updated: Date.parse(mr.updatedAt),
        id: mr.localId, title: mr.title, target: mr.targetBranch, url: url.href,
      });
    }
    if (!result.pagination.hasNext || !result.items.length) break;
    if (!state && Date.parse(result.items.at(-1).updatedAt) < earliest) {
      state = 'opened';
      page = 0;
    }
  }
  return requests;
}

export function matchRequests(bindings, requests) {
  const matches = {};
  for (const [id, workspaces] of bindings) {
    const rows = requests.filter(mr => workspaces.some(w =>
      w.host === mr.host && w.path === mr.path && w.branch === mr.branch &&
      (mr.state === 'opened' || !w.created || mr.updated >= w.created)));
    if (rows.length) {
      rows.sort((a, b) => Number(b.state === 'opened') - Number(a.state === 'opened'));
      matches[id] = [...new Map(rows.map(mr => [mr.url, mr])).values()];
    }
  }
  return matches;
}

export async function conversationMrs(sessions) {
  const config = getSafeConfigStatus(root);
  if (!config.configured) {
    cache = undefined;
    return {};
  }
  const client = createClientFromConfig(root);
  const bindings = new Map();
  const groups = new Map();
  let earliest = Infinity;
  for (const [id, remote, branch, created] of sessions) {
    const repo = parseCodeupRemoteUrl(remote, config.codeupHosts.split(','));
    if (!repo.isCodeup || !repo.organizationId || !branch || branch === 'HEAD') continue;
    const path = repo.organizationId + '/' + repo.repoFullPath;
    if (!groups.has(repo.organizationId)) groups.set(repo.organizationId, new Set());
    groups.get(repo.organizationId).add(path);
    if (!bindings.has(id)) bindings.set(id, []);
    bindings.get(id).push({ host: repo.host, path, branch, created });
    if (created) earliest = Math.min(earliest, created);
  }
  if (!groups.size) return {};
  const key = JSON.stringify([config.apiBase, [...groups.values()].flatMap(set => [...set]).sort()]);
  if (cache?.key !== key || cache.token !== client.token || earliest < cache.earliest || Date.now() >= cache.expires) {
    const { organizations } = await client.verifyConnection();
    const requests = [];
    for (const [orgId, paths] of groups) {
      if (organizations.some(org => String(org.id) === orgId)) {
        requests.push(...await loadRequests(client, orgId, paths, earliest));
      }
    }
    cache = { key, token: client.token, requests, earliest, expires: Date.now() + 60000 };
  }
  return matchRequests(bindings, cache.requests);
}
