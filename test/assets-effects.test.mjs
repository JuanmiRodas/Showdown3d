import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const A = require('../dist/asset-manager.cjs');
const E = require('../dist/move-effects.cjs');
const { Pokedex } = require('pokemon-showdown/dist/data/pokedex');
const { Moves } = require('pokemon-showdown/dist/data/moves');
const toID = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

const entry = p => ({ path: p, sha256: 'x', bytes: 1, clips: [], source: 'test' });
const manifest = {
	schema: 1, packId: 't', packVersion: '1',
	models: {
		charizard: entry('models/regular/6.glb'), 'charizard-shiny': entry('models/shiny/6.glb'),
		charizardmegax: entry('models/mega/6-x.glb'), charizardgmax: entry('models/gmax/6.glb'),
		pyroar: entry('models/regular/668-M.glb'), 'pyroar-f': entry('models/regular/668-F.glb'),
		rotom: entry('models/regular/479.glb'),
	},
};
const mon = o => ({ shiny: false, gender: '', gigantamax: false, ...o });

test('model resolution: exact, shiny, gender, forme fallback, gmax, placeholder', () => {
	assert.equal(A.resolveModel(manifest, mon({ speciesId: 'charizard', baseSpeciesId: 'charizard' })).reason, 'exact');
	assert.equal(A.resolveModel(manifest, mon({ speciesId: 'charizard', baseSpeciesId: 'charizard', shiny: true })).key, 'charizard-shiny');
	const megaShiny = A.resolveModel(manifest, mon({ speciesId: 'charizardmegax', baseSpeciesId: 'charizard', shiny: true }));
	assert.deepEqual([megaShiny.key, megaShiny.reason], ['charizardmegax', 'shiny-missing']);
	assert.equal(A.resolveModel(manifest, mon({ speciesId: 'pyroar', baseSpeciesId: 'pyroar', gender: 'F' })).key, 'pyroar-f');
	const wash = A.resolveModel(manifest, mon({ speciesId: 'rotomwash', baseSpeciesId: 'rotom' }));
	assert.deepEqual([wash.key, wash.reason], ['rotom', 'base-forme']);
	assert.equal(A.resolveModel(manifest, mon({ speciesId: 'charizard', baseSpeciesId: 'charizard', gigantamax: true })).key, 'charizardgmax');
	const miss = A.resolveModel(manifest, mon({ speciesId: 'pikachu', baseSpeciesId: 'pikachu' }));
	assert.equal(miss.reason, 'placeholder');
	assert.equal(miss.entry, null, 'never a remote URL');
	assert.equal(A.resolveModel(null, mon({ speciesId: 'pikachu', baseSpeciesId: 'pikachu' })).reason, 'placeholder');
});

test('pack names map onto Showdown ids via the official Dex', () => {
	const f = (n, form) => A.packFormToSpeciesId(Pokedex, n, form, toID);
	assert.equal(f(6, 'regular'), 'charizard');
	assert.equal(f(6, 'mega-x'), 'charizardmegax');
	assert.equal(f(37, 'alolan'), 'vulpixalola');
	assert.equal(f(52, 'galar'), 'meowthgalar');
	assert.equal(f(215, 'hisuian'), 'sneaselhisui');
	assert.equal(f(6, 'gmax'), 'charizardgmax');
	assert.equal(f(479, 'rotom-wash'), 'rotomwash');
	assert.equal(f(25, 'mega'), null, 'non-existent combination');
});

test('every Showdown species id resolves to *something* (model or placeholder) without throwing', () => {
	for (const [id, s] of Object.entries(Pokedex)) {
		const r = A.resolveModel(manifest, mon({ speciesId: id, baseSpeciesId: toID(s.baseSpecies || s.name) }));
		assert.ok(['exact', 'base-forme', 'placeholder', 'shiny-missing', 'gender-generic'].includes(r.reason));
	}
});

test('integrity check and local-only paths', async () => {
	const data = new TextEncoder().encode('hello');
	const good = { bytes: 5, sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' };
	assert.equal((await A.verifyEntry(good, data, A.webSha256)).ok, true);
	assert.equal((await A.verifyEntry({ ...good, sha256: '00' }, data, A.webSha256)).ok, false);
	assert.equal((await A.verifyEntry({ ...good, bytes: 6 }, data, A.webSha256)).ok, false);
	assert.throws(() => A.assertLocalPath('https://cdn.example/x.glb'));
	assert.throws(() => A.assertLocalPath('../../etc/passwd'));
	A.assertLocalPath('models/regular/6.glb');
});

test('LRU cache respects budget and never evicts pinned (on-field) models', () => {
	const disposed = [];
	const c = new A.LruCache(100, k => disposed.push(k));
	c.put('a', 1, 40); c.pin('a');
	c.put('b', 2, 40);
	c.put('c', 3, 40); // over budget → evict LRU unpinned = b
	assert.deepEqual(disposed, ['b']);
	assert.ok(c.has('a') && c.has('c'));
	c.unpin('a'); c.put('d', 4, 40);
	assert.ok(!c.has('a'));
	assert.ok(c.bytesUsed <= 100);
});

test('clip classifier understands the naming schemes found in the survey', () => {
	const cases = {
		'model_skeleton|001aidle': 'idle', 'model_skeleton|001fight_b': 'physical', 'model_skeleton|001ko': 'faint',
		'pm0006_51_00_20001_battlewait01_loop': 'idle', 'pm0006_51_00_20400_attack': 'physical',
		'pm0006_51_00_20450_rangeattack': 'special', 'pm0006_51_00_20500_damage': 'damage',
		'pm0006_51_00_20520_down01_start': 'faint', 'pm0006_51_00_20140_stepin01_start': 'entry',
		'pm0006_51_00_20620_megaappeal': 'mega', 'pm0006_51_00_20300_roar': 'roar',
	};
	for (const [n, r] of Object.entries(cases)) assert.equal(A.classifyClip(n), r, n);
});

test('every move in the official Dex gets an effect spec', () => {
	const counts = {};
	for (const [id, m] of Object.entries(Moves)) {
		if (m.isNonstandard === 'CAP') continue;
		const spec = E.effectForMove({ ...m, id });
		assert.ok(spec.archetype, id);
		assert.ok(spec.colors.length === 2, id);
		counts[spec.archetype] = (counts[spec.archetype] || 0) + 1;
	}
	console.log('archetype distribution', JSON.stringify(counts));
});

test('signature examples from the brief map to the intended archetypes', () => {
	const fx = id => E.effectForMove({ ...Moves[id], id });
	assert.equal(fx('flamethrower').archetype, 'stream');
	assert.equal(fx('hydropump').archetype, 'stream');
	assert.equal(fx('thunderbolt').archetype, 'bolt');
	assert.equal(fx('earthquake').archetype, 'quake');
	assert.ok(fx('earthquake').shake);
	assert.equal(fx('solarbeam').archetype, 'beam');
	assert.ok(fx('solarbeam').charges);
	assert.equal(fx('closecombat').archetype, 'multiContact');
	assert.equal(fx('shadowball').archetype, 'projectile');
	// rule-based (no override):
	assert.equal(fx('crunch').archetype, 'bite');
	assert.equal(fx('leafblade').archetype, 'slash');
	assert.equal(fx('swordsdance').archetype, 'statUp');
	assert.equal(fx('recover').archetype, 'heal');
	assert.equal(fx('raindance').archetype, 'fieldEffect');
	assert.equal(fx('reflect').archetype, 'protect');
	assert.equal(fx('bugbuzz').archetype, 'wave');
	assert.equal(fx('flareblitz').bodyClip, 'physical');
});
