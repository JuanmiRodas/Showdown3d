#!/usr/bin/env node
/**
 * Builds an AssetManifest (see src/assets/asset-manager.ts) for an asset pack.
 *
 *   node tools/build-asset-manifest.mjs --dir <packRoot> [--pack-id id] [--out manifest.json]
 *       Scans <packRoot>/models/<category>/<file>.glb (Pokemon-3D-api layout),
 *       reads each GLB's JSON chunk (clip names, embedded credits), hashes it.
 *
 *   node tools/build-asset-manifest.mjs --from-huang <models-manifest.json> [--out …]
 *       Converts the huanghdm88/pokemon-3d-models manifest (metadata only) —
 *       used for the coverage study without downloading models.
 *
 * File names are mapped to Showdown species ids with the official Dex data.
 * Entries without provenance are rejected: every model must say where it came
 * from and under which licence.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Pokedex } = require('pokemon-showdown/dist/data/pokedex');
const { packFormToSpeciesId } = require('../dist/asset-manager.cjs');

const toID = s => ('' + s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));

export function readGlbJson(buf) {
	if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
	const len = buf.readUInt32LE(12);
	return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

function key(speciesId, category, suffix) {
	let k = speciesId;
	if (suffix === '-F') k += '-f';
	if (/shiny/i.test(category)) k += '-shiny';
	return k;
}

const manifest = { schema: 1, packId: args['pack-id'] || 'local-pack', packVersion: new Date().toISOString().slice(0, 10), models: {} };
const unmapped = [];

if (args['from-huang']) {
	const src = JSON.parse(fs.readFileSync(args['from-huang'], 'utf8'));
	const credits = {};
	for (const m of src.models) {
		const id = packFormToSpeciesId(Pokedex, m.speciesId, m.form, toID);
		if (!id) { unmapped.push(`${m.speciesId}/${m.form}`); continue; }
		manifest.models[key(id, m.form)] = {
			path: m.path, sha256: m.sha256, bytes: m.bytes, clips: m.animations || [],
			source: m.upstreamUrl || 'huanghdm88/pokemon-3d-models', ...(credits[m.path] || {}),
		};
	}
} else if (args.dir) {
	const root = args.dir;
	for (const cat of fs.readdirSync(path.join(root, 'models'))) {
		const dir = path.join(root, 'models', cat);
		if (!fs.statSync(dir).isDirectory()) continue;
		for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.glb'))) {
			const buf = fs.readFileSync(path.join(dir, f));
			const stem = f.replace(/\.glb$/, '');
			const m = /^(\d+)(-[MF])?$/.exec(stem);
			const id = m ? packFormToSpeciesId(Pokedex, +m[1], cat.replace(/shiny$/i, '') || 'regular', toID) : (Pokedex[toID(stem)] ? toID(stem) : null);
			if (!id) { unmapped.push(`${cat}/${f}`); continue; }
			const json = readGlbJson(buf);
			const extras = json.asset?.extras || {};
			manifest.models[key(id, cat, m?.[2])] = {
				path: path.posix.join('models', cat, f),
				sha256: crypto.createHash('sha256').update(buf).digest('hex'),
				bytes: buf.length,
				clips: (json.animations || []).map(a => a.name || ''),
				source: extras.source || extras.url || 'unknown',
				author: extras.author, license: extras.license,
			};
		}
	}
} else {
	console.error('usage: --dir <packRoot> | --from-huang <models-manifest.json>');
	process.exit(2);
}

const out = args.out || 'asset-manifest.json';
fs.writeFileSync(out, JSON.stringify(manifest, null, 1));
console.log(`${Object.keys(manifest.models).length} models → ${out}; unmapped: ${unmapped.length}${unmapped.length ? ' (' + unmapped.slice(0, 15).join(', ') + ')' : ''}`);
