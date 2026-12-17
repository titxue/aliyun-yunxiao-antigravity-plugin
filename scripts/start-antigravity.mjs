#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function executable() {
  if (process.env.ANTIGRAVITY_EXE) return process.env.ANTIGRAVITY_EXE;
  if (process.platform === 'win32') {
    const roots = [
      join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Programs'),
      process.env.ProgramFiles,
    ];
    return roots.filter(Boolean).map(root => join(root, 'Antigravity', 'Antigravity.exe')).find(existsSync);
  }
  if (process.platform === 'darwin') {
    return ['/Applications', join(homedir(), 'Applications')]
      .map(root => join(root, 'Antigravity.app', 'Contents', 'MacOS', 'Antigravity')).find(existsSync);
  }
  return 'antigravity';
}

const binary = executable();
if (!binary) throw new Error('找不到 Antigravity，请设置 ANTIGRAVITY_EXE 指向应用可执行文件。');
const child = spawn(binary, ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {
  detached: true, stdio: 'ignore',
});
child.on('error', error => {
  console.error('无法启动 Antigravity，请检查 ANTIGRAVITY_EXE。', error.message);
  process.exitCode = 1;
});
child.unref();
