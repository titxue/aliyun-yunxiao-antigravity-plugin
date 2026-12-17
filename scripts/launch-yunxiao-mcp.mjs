#!/usr/bin/env node
/**
 * Cross-platform MCP launcher for alibabacloud-devops-mcp-server.
 * IMPORTANT: Never write logs to stdout; stdout is reserved strictly for MCP JSON-RPC frames.
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPluginConfig } from '../skills/yunxiao-codeup-context/scripts/detect-codeup-repo.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pluginRoot = process.env.PLUGIN_ROOT || path.resolve(__dirname, '..');

const config = loadPluginConfig(pluginRoot);
const token = (config.YUNXIAO_ACCESS_TOKEN || '').trim();

if (!token || token === 'your_yunxiao_personal_access_token_here' || token.startsWith('<')) {
  process.stderr.write(
    [
      '[aliyun-yunxiao] Missing YUNXIAO_ACCESS_TOKEN.',
      'Please configure your Alibaba Cloud Yunxiao Personal Access Token in one of:',
      '  1. Environment variable: YUNXIAO_ACCESS_TOKEN',
      '  2. User env file: ~/.yunxiao-plugin.env',
      '     YUNXIAO_ACCESS_TOKEN=pt-xxxxxxxxxxxxxxxx',
      '     DEVOPS_TOOLSETS=code-management,organization-management',
      '  3. Or run scripts/install.ps1 (Windows) / scripts/install.sh (macOS/Linux).',
      '',
    ].join('\n')
  );
  process.exit(1);
}

const childEnv = {
  ...process.env,
  YUNXIAO_ACCESS_TOKEN: token,
};

// Default toolsets keep tool list focused on Codeup + Organization + Projex workitems.
// Users can override with DEVOPS_TOOLSETS=all or a comma-separated list.
const requestedToolsets = (
  config.DEVOPS_TOOLSETS || 'code-management,organization-management,project-management'
).trim();
if (requestedToolsets.toLowerCase() === 'all') {
  delete childEnv.DEVOPS_TOOLSETS;
} else if (requestedToolsets) {
  childEnv.DEVOPS_TOOLSETS = requestedToolsets;
}

if (config.YUNXIAO_ORG_ID) {
  childEnv.YUNXIAO_ORG_ID = config.YUNXIAO_ORG_ID;
}

const packageSpec = (config.YUNXIAO_MCP_PACKAGE || 'alibabacloud-devops-mcp-server').trim();

const isWin = process.platform === 'win32';
const command = isWin ? 'cmd.exe' : 'npx';
const args = isWin
  ? ['/d', '/s', '/c', 'npx', '-y', packageSpec]
  : ['-y', packageSpec];

const child = spawn(command, args, {
  env: childEnv,
  stdio: 'inherit',
  windowsHide: true,
});

child.on('error', (err) => {
  process.stderr.write(`[aliyun-yunxiao] Failed to start ${packageSpec}: ${err.message}\n`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) {
      child.kill(sig);
    }
  });
}
