#!/usr/bin/env node
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Prepares self-contained sidecar resources inside src-tauri/resources/
 * so the packaged KataKlip Studio.app works without Homebrew, Node.js,
 * or the source repository folder.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DIST_SRC = path.join(ROOT_DIR, 'dist');
const SERVER_ENTRY = path.join(ROOT_DIR, 'server.ts');
const SFX_ASSETS_SRC = path.join(ROOT_DIR, 'server', 'clipcut', 'assets');
const APP_ICON_SRC = path.join(ROOT_DIR, 'scripts', 'assets', 'kataklip-app-icon.png');
const FALLBACK_ICON_SRC = path.join(ROOT_DIR, 'public', 'icon-512.png');

const RES_DIR = path.join(ROOT_DIR, 'src-tauri', 'resources');
const RES_BIN_DIR = path.join(RES_DIR, 'bin');
const RES_DIST_DIR = path.join(RES_DIR, 'dist');
const RES_SERVER_DIR = path.join(RES_DIR, 'server');
const TAURI_ICONS_DIR = path.join(ROOT_DIR, 'src-tauri', 'icons');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function resetDir(dirPath) {
  fs.rmSync(dirPath, { recursive: true, force: true });
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyExecutable(src, destName) {
  if (!src || !fs.existsSync(src)) {
    throw new Error(`Binary sidecar tidak ditemukan: ${src}`);
  }
  const dest = path.join(RES_BIN_DIR, destName);
  fs.copyFileSync(src, dest);
  fs.chmodSync(dest, 0o755);
  return dest;
}

async function main() {
  if (!fs.existsSync(path.join(DIST_SRC, 'index.html'))) {
    throw new Error('Folder dist/ belum tersedia. Jalankan "npm run build" terlebih dahulu.');
  }

  console.log('[tauri:prepare] Menyiapkan src-tauri/resources/ ...');
  resetDir(RES_BIN_DIR);
  resetDir(RES_DIST_DIR);
  resetDir(RES_SERVER_DIR);
  ensureDir(TAURI_ICONS_DIR);

  // 1. Copy production web bundle (dist/)
  fs.cpSync(DIST_SRC, RES_DIST_DIR, { recursive: true });
  console.log('[tauri:prepare] dist/ disalin ke resources/dist/.');

  // 2. Bundle server.ts into a single standalone ESM file (with CJS require shim)
  const serverOut = path.join(RES_SERVER_DIR, 'server.mjs');
  await esbuild({
    entryPoints: [SERVER_ENTRY],
    outfile: serverOut,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    sourcemap: false,
    minify: false,
    logLevel: 'warning',
    external: [
      'vite',
      'ffmpeg-static',
      'ffprobe-static',
      'fsevents',
      'lightningcss',
      '@tailwindcss/oxide',
      'esbuild',
    ],
    banner: {
      js: [
        'import { createRequire as __kkCreateRequire } from "node:module";',
        'const require = __kkCreateRequire(import.meta.url);',
      ].join('\n'),
    },
  });
  fs.copyFileSync(
    path.join(ROOT_DIR, 'package.json'),
    path.join(RES_SERVER_DIR, 'package.json')
  );
  console.log('[tauri:prepare] Server dibundle ke resources/server/server.mjs.');

  // 3. Copy ClipCut SFX assets so server finds them inside the .app bundle
  if (fs.existsSync(SFX_ASSETS_SRC)) {
    fs.cpSync(SFX_ASSETS_SRC, path.join(RES_SERVER_DIR, 'assets'), { recursive: true });
    console.log('[tauri:prepare] Aset SFX disalin ke resources/server/assets/.');
  }

  // 4. Copy bundled Node.js runtime, ffmpeg, and ffprobe executables
  const nodeBin = process.execPath;
  copyExecutable(nodeBin, 'node');
  console.log(`[tauri:prepare] Node runtime disalin (${nodeBin}).`);

  const ffmpegStaticPath = require('ffmpeg-static');
  if (typeof ffmpegStaticPath === 'string' && fs.existsSync(ffmpegStaticPath)) {
    copyExecutable(ffmpegStaticPath, 'ffmpeg');
    console.log(`[tauri:prepare] FFmpeg disalin (${ffmpegStaticPath}).`);
  } else {
    console.warn('[tauri:prepare] Peringatan: ffmpeg-static tidak tersedia di platform ini.');
  }

  const ffprobePkg = require('ffprobe-static');
  const ffprobeStaticPath = ffprobePkg?.path;
  if (typeof ffprobeStaticPath === 'string' && fs.existsSync(ffprobeStaticPath)) {
    copyExecutable(ffprobeStaticPath, 'ffprobe');
    console.log(`[tauri:prepare] FFprobe disalin (${ffprobeStaticPath}).`);
  } else {
    console.warn('[tauri:prepare] Peringatan: ffprobe-static tidak tersedia di platform ini.');
  }

  // 5. Ensure base icon exists for Tauri bundling
  const iconSource = fs.existsSync(APP_ICON_SRC) ? APP_ICON_SRC : FALLBACK_ICON_SRC;
  if (fs.existsSync(iconSource)) {
    fs.copyFileSync(iconSource, path.join(TAURI_ICONS_DIR, 'icon.png'));
  }

  console.log('[tauri:prepare] Selesai! Resource sidecar Tauri siap dikemas.');
}

main().catch((err) => {
  console.error('[tauri:prepare] Gagal:', err?.message || err);
  process.exit(1);
});
