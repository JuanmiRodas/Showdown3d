#!/usr/bin/env node
/**
 * Builds an importable asset pack (.zip) from a local checkout of
 * https://github.com/Pokemon-3D-api/assets for PERSONAL use on your own device.
 *
 *   node tools/make-pack.mjs --src <path to Pokemon-3D-api/assets checkout> --out showdown3d-pack.zip
 *        [--only-animated] [--no-shiny] [--sv <folder of GLBs from tools/trinity/convert_trinity.py>]
 *
 * With --sv, game-converted models (pmNNNN_00_00_normal.glb / _shiny.glb, base
 * forms only for now) replace the Pokemon-3D-api model of the same species.
 *
 * The models depict characters owned by Nintendo / Creatures / GAME FREAK.
 * Do not publish the resulting zip (no public repos, releases or file hosts).
 *
 * Output zip layout (what the app's "Import pack (.zip)" expects):
 *   asset-manifest.json
 *   models/<category>/<file>.glb
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { Pokedex } = require('pokemon-showdown/dist/data/pokedex');
const { packFormToSpeciesId } = require(path.join(root, 'dist/asset-manager.cjs'));

const argv = process.argv.slice(2);
const arg = k => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const flag = k => argv.includes(`--${k}`);
const src = arg('src');
const out = path.resolve(arg('out') || 'showdown3d-pack.zip');
if (!src) { console.error('usage: node tools/make-pack.mjs --src <Pokemon-3D-api/assets checkout> [--out pack.zip] [--only-animated] [--no-shiny]'); process.exit(2); }

const toID = s => ('' + s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const modelsDir = ['models/opt', 'models'].map(d => path.join(src, d)).find(d => fs.existsSync(path.join(d, 'regular')));
if (!modelsDir) { console.error(`No models/opt/regular (or models/regular) folder under ${src}`); process.exit(2); }

/** category → [pack form label for packFormToSpeciesId, shiny?] */
const CATEGORIES = {
	regular: ['regular', false], shiny: ['regular', true],
	mega: ['mega', false], megaShiny: ['mega', true],
	x: ['mega-x', false], y: ['mega-y', false], sx: ['mega-x', true], sy: ['mega-y', true],
	alolan: ['alolan', false], galar: ['galar', false], hisuian: ['hisuian', false],
	gmax: ['gmax', false], primal: ['primal', false], origin: ['origin', false],
};
const BY_NAME = {
	Black_Kyurem: 'kyuremblack', White_Kyurem: 'kyuremwhite', Dusk_Mane: 'necrozmaduskmane',
	Dawn_Wings: 'necrozmadawnwings', Ice_Rider: 'calyrexice', Shadow_Rider: 'calyrexshadow',
};
const UNIQUE = { 658: 'greninjaash', 800: 'necrozmaultra', 890: 'eternatuseternamax' };
// Not mapped on purpose: za/sza (ambiguous Legends Z-A variants), shadow, armoured Mewtwo, multiShinyForm.

function baseOf(num) { return Object.entries(Pokedex).find(([, s]) => s.num === num && !s.forme); }

function resolve(cat, file) {
	const stem = file.replace(/\.glb$/, '');
	if (CATEGORIES[cat]) {
		const m = /^(\d+)(?:-([MF]))?$/.exec(stem);
		if (!m) return null;
		const id = packFormToSpeciesId(Pokedex, +m[1], CATEGORIES[cat][0], toID);
		return id && { id, shiny: CATEGORIES[cat][1], female: m[2] === 'F' };
	}
	if (cat === 'fusion' || cat === 'fusionShiny') {
		const id = BY_NAME[stem];
		return id && Pokedex[id] ? { id, shiny: cat === 'fusionShiny', female: false } : null;
	}
	if (cat === 'unique') {
		const id = UNIQUE[+stem];
		return id && Pokedex[id] ? { id, shiny: false, female: false } : null;
	}
	if (cat === 'multiform') {
		// "<num>-<n>" = the n-th entry of the species' otherFormes in Showdown's Dex.
		const m = /^(\d+)-(\d+)$/.exec(stem);
		const b = m && baseOf(+m[1]);
		const forme = b?.[1].otherFormes?.[+m[2] - 1];
		return forme && Pokedex[toID(forme)] ? { id: toID(forme), shiny: false, female: false } : null;
	}
	return null;
}

function glbClips(buf) {
	if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
	const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
	return (json.animations || []).map(a => a.name || '');
}

const stage = fs.mkdtempSync(path.join(path.dirname(out), '.pack-'));
const manifest = { schema: 1, packId: 'pokemon-3d-api-personal', packVersion: new Date().toISOString().slice(0, 10), models: {} };
const skipped = [];
let bytes = 0;
const svDir = arg('sv');
if (svDir) {
	for (const file of fs.readdirSync(svDir).filter(f => f.endsWith('.glb')).sort()) {
		const m = /^pm(\d{4})_00_00_(normal|shiny)\.glb$/.exec(file);
		if (!m) continue; // other forms: not mapped yet (kept from the base pack)
		const base = baseOf(+m[1]);
		if (!base) { skipped.push(`sv/${file}`); continue; }
		const shiny = m[2] === 'shiny';
		if (shiny && flag('no-shiny')) continue;
		const buf = fs.readFileSync(path.join(svDir, file));
		const key = base[0] + (shiny ? '-shiny' : '');
		const rel = `models/sv/${file}`;
		fs.mkdirSync(path.join(stage, 'models', 'sv'), { recursive: true });
		fs.writeFileSync(path.join(stage, rel), buf);
		manifest.models[key] = {
			path: rel, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, clips: glbClips(buf),
			source: 'personal game files (Scarlet/Violet)', license: 'Pokémon IP — personal use only',
		};
		bytes += buf.length;
	}
	console.log(`sv: ${Object.keys(manifest.models).length} models from ${svDir}`);
}
for (const cat of fs.readdirSync(modelsDir).sort()) {
	const dir = path.join(modelsDir, cat);
	if (!fs.statSync(dir).isDirectory()) continue;
	for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.glb')).sort()) {
		const r = resolve(cat, file);
		if (!r) { skipped.push(`${cat}/${file}`); continue; }
		if (r.shiny && flag('no-shiny')) continue;
		const buf = fs.readFileSync(path.join(dir, file));
		let clips;
		try { clips = glbClips(buf); } catch { skipped.push(`${cat}/${file} (not a GLB — run "git lfs pull"?)`); continue; }
		if (flag('only-animated') && !clips.length) continue;
		const key = r.id + (r.female ? '-f' : '') + (r.shiny ? '-shiny' : '');
		if (manifest.models[key]) continue; // first category wins
		const rel = `models/${cat}/${file}`;
		fs.mkdirSync(path.join(stage, 'models', cat), { recursive: true });
		fs.writeFileSync(path.join(stage, rel), buf);
		manifest.models[key] = {
			path: rel, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, clips,
			source: 'https://github.com/Pokemon-3D-api/assets', license: 'Pokémon IP — personal use only',
		};
		bytes += buf.length;
	}
}
fs.writeFileSync(path.join(stage, 'asset-manifest.json'), JSON.stringify(manifest));
fs.rmSync(out, { force: true });
writeStoredZip(out, stage, ['asset-manifest.json', ...Object.values(manifest.models).map(m => m.path)]);
fs.rmSync(stage, { recursive: true, force: true });

const n = Object.keys(manifest.models).length;
const animated = Object.values(manifest.models).filter(m => m.clips.length).length;
console.log(`${n} models (${animated} animated), ${(bytes / 1048576).toFixed(0)} MiB → ${out}`);
console.log(`skipped ${skipped.length}: ${skipped.slice(0, 12).join(', ')}${skipped.length > 12 ? ', …' : ''}`);

/**
 * Minimal store-only (no compression) zip writer, so the tool needs nothing but
 * Node on Windows/macOS/Linux. GLBs are already compressed. Limits: < 4 GiB, < 65,535 files.
 */
function writeStoredZip(file, baseDir, names) {
	const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
	const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
	const fd = fs.openSync(file, 'w');
	const central = [];
	let offset = 0;
	for (const name of [...new Set(names)]) {
		const data = fs.readFileSync(path.join(baseDir, name));
		const nameBuf = Buffer.from(name, 'utf8');
		const crc = crc32(data);
		const h = Buffer.alloc(30);
		h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
		h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22);
		h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
		fs.writeSync(fd, h); fs.writeSync(fd, nameBuf); fs.writeSync(fd, data);
		const c = Buffer.alloc(46);
		c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
		c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24);
		c.writeUInt16LE(nameBuf.length, 28); c.writeUInt32LE(offset, 42);
		central.push(c, nameBuf);
		offset += 30 + nameBuf.length + data.length;
		if (offset > 0xffffffff) throw new Error('pack exceeds 4 GiB; use --only-animated or --no-shiny');
	}
	const cd = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
	end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
	fs.writeSync(fd, cd); fs.writeSync(fd, end); fs.closeSync(fd);
}
