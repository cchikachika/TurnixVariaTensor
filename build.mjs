#!/usr/bin/env node
// Zero-dependency single-HTML compiler for TurnixVariaTensor.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(__dirname, 'src');
const distFile = path.join(__dirname, 'dist', 'TurnixVariaTensor.html');

const css = fs.readFileSync(path.join(srcDir, 'styles.css'), 'utf8');
const template = fs.readFileSync(path.join(srcDir, 'template.html'), 'utf8');

const moduleOrder = [
  'icons.js',
  'git-fs.js',
  'tensor-engine.js',
  'renderer-webgpu.js',
  'ui.js'
];

const bundledParts = [];
for (const file of moduleOrder) {
  let code = fs.readFileSync(path.join(srcDir, file), 'utf8');
  // Strip local ES imports (multiline & single-line)
  code = code.replace(/^\s*import\s+[\s\S]*?from\s+['"]\.\/[^'"]+['"];?\s*$/gm, '');
  // Strip export keywords while keeping declarations intact
  code = code.replace(/^\s*export\s+(async\s+function|function|class|const|let|var)\b/gm, '$1');
  bundledParts.push(`// === MODULE: ${file} ===\n${code.trim()}`);
}

const fullJs = `(() => {\n"use strict";\n${bundledParts.join('\n\n')}\n})();`;

// Verify JS syntax via Function constructor parse check (without executing)
try {
  new Function(fullJs);
} catch (err) {
  console.error('JS Syntax validation failed:', err);
  process.exit(1);
}

// Verify zero external HTTP/HTTPS asset dependencies
const html = template
  .replace('/*__INLINE_CSS__*/', () => css)
  .replace('<script type="module">/*__INLINE_JS__*/</script>', () => `<script>\n${fullJs}\n</script>`);

const htmlWithoutSvgNs = html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
if (/https?:\/\//i.test(htmlWithoutSvgNs)) {
  console.error('ERROR: External URL detected in compiled HTML! Must be 100% offline/self-contained.');
  process.exit(1);
}

fs.mkdirSync(path.dirname(distFile), { recursive: true });
fs.writeFileSync(distFile, html, 'utf8');

// Live demo for GitHub Pages (served from /docs on main)
const demoFile = path.join(__dirname, 'docs', 'app', 'index.html');
fs.mkdirSync(path.dirname(demoFile), { recursive: true });
fs.writeFileSync(demoFile, html, 'utf8');

const bytes = Buffer.byteLength(html, 'utf8');
console.log(`Compiled single-file app: ${distFile} (${(bytes / 1024).toFixed(1)} KB, 0 external dependencies)`);
console.log(`Live demo copy: ${demoFile}`);
