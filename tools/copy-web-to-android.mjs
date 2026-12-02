#!/usr/bin/env node
/** Copies the built app (dist/app: Showdown Arena + 3D engine) into the Android app's assets. Excludes any local test pack. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dst = path.join(root, 'android/app/src/main/assets/web');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(path.join(root, 'dist/app'), dst, { recursive: true, filter: src => !src.includes(`${path.sep}pack`) && !src.endsWith('.map') });
console.log('copied dist/app →', path.relative(root, dst));
