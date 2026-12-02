#!/usr/bin/env node
/**
 * Builds the full app: Showdown Arena (arena/, the UI) + the 3D battle engine.
 *   1. dist/web/{engine,dex-data,battle-text}.js + draco/  (npm run build)
 *   2. copied into arena/public/ps3d/
 *   3. Arena built with VITE_PS3D=1 → dist/app/   (what the APK serves)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(root, 'dist/web');
const pub = path.join(root, 'arena/public/ps3d');
fs.rmSync(pub, { recursive: true, force: true });
fs.mkdirSync(pub, { recursive: true });
for (const f of ['engine.js', 'dex-data.js', 'battle-text.js']) fs.copyFileSync(path.join(web, f), path.join(pub, f));
fs.cpSync(path.join(web, 'draco'), path.join(pub, 'draco'), { recursive: true });
const out = path.join(root, 'dist/app');
fs.rmSync(out, { recursive: true, force: true });
execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], {
	cwd: path.join(root, 'arena'), stdio: 'inherit', env: { ...process.env, VITE_PS3D: '1', VITE_SOURCE_URL: process.env.VITE_SOURCE_URL || 'https://github.com/JuanmiRodas/Showdown3d' },
});
console.log('app built →', path.relative(root, out));
