#!/usr/bin/env node
/**
 * Builds the self-contained MCP App HTML (ui/dist/workbench.html) and bundled
 * zero-runtime-dependency MCP App server (sidecars/workbench/dist/server.mjs)
 * so teammates can install and run the plugin with Node.js >= 20 and no npm install.
 */

import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

async function buildUi() {
  const uiSrcDir = path.join(root, 'ui', 'src');
  const uiDistDir = path.join(root, 'ui', 'dist');
  fs.mkdirSync(uiDistDir, { recursive: true });

  const bundled = await esbuild.build({
    entryPoints: [path.join(uiSrcDir, 'app.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2022'],
    write: false,
    platform: 'browser',
  });

  const jsCode = bundled.outputFiles[0].text;
  const cssCode = fs.readFileSync(path.join(uiSrcDir, 'styles.css'), 'utf8');
  const templateHtml = fs.readFileSync(path.join(uiSrcDir, 'workbench.html'), 'utf8');

  // Escape closing script tags safely if present in bundled JS.
  const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');
  const finalHtml = templateHtml
    .replace('/*__INLINE_CSS__*/', () => cssCode)
    .replace('/*__INLINE_JS__*/', () => safeJs);

  const outHtmlPath = path.join(uiDistDir, 'workbench.html');
  fs.writeFileSync(outHtmlPath, finalHtml, 'utf8');
  const kb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
  console.log(`[build] MCP App UI bundled -> ui/dist/workbench.html (${kb} KiB)`);

  // Also emit sidecar.html with <script src="/preload.js"></script> for native Antigravity Sidecar UI
  const sidecarHtml = finalHtml.replace(
    '</head>',
    '  <script src="/preload.js"></script>\n</head>'
  );
  const outSidecarPath = path.join(uiDistDir, 'sidecar.html');
  fs.writeFileSync(outSidecarPath, sidecarHtml, 'utf8');
  const skb = (Buffer.byteLength(sidecarHtml, 'utf8') / 1024).toFixed(1);
  console.log(`[build] Sidecar UI bundled -> ui/dist/sidecar.html (${skb} KiB)`);
}

async function buildServer() {
  const outDir = path.join(root, 'sidecars', 'workbench', 'dist');
  fs.mkdirSync(outDir, { recursive: true });

  const outServerPath = path.join(outDir, 'server.mjs');
  await esbuild.build({
    entryPoints: [path.join(root, 'sidecars', 'workbench', 'server.mjs')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: ['node20'],
    outfile: outServerPath,
    banner: {
      js: `import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);`,
    },
  });

  const kb = (fs.statSync(outServerPath).size / 1024).toFixed(1);
  console.log(`[build] Server bundled -> sidecars/workbench/dist/server.mjs (${kb} KiB)`);
}

async function main() {
  await buildUi();
  await buildServer();
}

main().catch((err) => {
  console.error('[build] Failed:', err);
  process.exit(1);
});
