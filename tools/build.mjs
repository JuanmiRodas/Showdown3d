#!/usr/bin/env node
/**
 * Builds the JS bundles:
 *   dist/engine.cjs        official battle engine + Scene3DAdapter (Node, for tests)
 *   dist/web/engine.js     same, IIFE for the WebView
 *   dist/web/app.js        PoC app (connection + Three.js renderer + UI)
 *
 * The vendored client imports './client-main', './client-connection' and
 * './battle-animations'; these are redirected to small shims so that the
 * unmodified engine runs without the 2D web client.
 */
import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shim = name => path.join(root, 'src/engine/shims', name + '.ts');
const SHIMS = { './client-main': shim('client-main'), './client-connection': shim('client-connection'), './battle-animations': shim('battle-animations') };

const shimPlugin = {
	name: 'showdown-shims',
	setup(build) {
		build.onResolve({ filter: /^\.\/(client-main|client-connection|battle-animations)$/ }, args => {
			if (!args.importer.includes(path.join('vendor', 'showdown-client'))) return undefined;
			return { path: SHIMS[args.path] };
		});
	},
};

const common = { bundle: true, plugins: [shimPlugin], logLevel: 'warning', sourcemap: true, target: 'es2020' };

await Promise.all([
	esbuild.build({ ...common, entryPoints: [path.join(root, 'src/engine/index.ts')], platform: 'node', format: 'cjs', outfile: path.join(root, 'dist/engine.cjs') }),
	esbuild.build({ ...common, entryPoints: [path.join(root, 'src/engine/index.ts')], platform: 'browser', format: 'iife', define: { global: 'globalThis' }, outfile: path.join(root, 'dist/web/engine.js') }),
	esbuild.build({ ...common, entryPoints: [path.join(root, 'src/assets/asset-manager.ts')], platform: 'node', format: 'cjs', outfile: path.join(root, 'dist/asset-manager.cjs') }),
	esbuild.build({ ...common, entryPoints: [path.join(root, 'src/render/effects/move-effects.ts')], platform: 'node', format: 'cjs', outfile: path.join(root, 'dist/move-effects.cjs') }),
	esbuild.build({ ...common, entryPoints: [path.join(root, 'src/app/main.ts')], platform: 'browser', format: 'iife', define: { global: 'globalThis', 'import.meta.url': 'document.baseURI' }, outfile: path.join(root, 'dist/web/app.js') }),
]);
// static web files + local Draco decoder (no CDN at runtime)
import fs from 'node:fs';
fs.cpSync(path.join(root, 'web'), path.join(root, 'dist/web'), { recursive: true });
fs.cpSync(path.join(root, 'node_modules/three/examples/jsm/libs/draco/gltf'), path.join(root, 'dist/web/draco'), { recursive: true });
console.log('build ok');
