/**
 * Protocol interpretation tests.
 *
 * Real battles from the official simulator are fed, line by line, through the
 * official client Battle engine with our Scene3DAdapter installed. We check:
 *  - the engine never throws,
 *  - every protocol message listed in PROTOCOL_VISUAL_MAP with a non-empty
 *    `expect` produced at least one of the expected scene commands,
 *  - every switch-in names a species that exists in the Dex,
 *  - HP/faint state carried by scene commands agrees with the engine's state,
 *  - message types never seen in the map are reported (coverage).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { simulate } from './sim-logs.mjs';

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../dist/web/dex-data.js');
const { Battle, Scene3DAdapter, PROTOCOL_VISUAL_MAP, Dex } = require('../dist/engine.cjs');

const FORMATS = [
	['gen9randombattle', 8], ['gen9randomdoublesbattle', 6], ['gen8randombattle', 4],
	['gen7randombattle', 4], ['gen6randombattle', 2], ['gen4randombattle', 2], ['gen1randombattle', 2],
];

async function runThroughEngine(lines) {
	const battle = new Battle({ debug: true });
	const batches = [];
	const adapter = Scene3DAdapter.attach(battle, {
		play(batch) { batches.push(batch); return Promise.resolve(); },
	});
	// Tag each command with the protocol line being interpreted.
	let lineIdx = -1;
	const origRun = battle.run.bind(battle);
	battle.run = (str, ...rest) => { lineIdx = lines.indexOf(str, Math.max(lineIdx, 0)); return origRun(str, ...rest); };
	const perLine = new Map();
	const origPush = adapter.push.bind(adapter);
	adapter.push = cmd => {
		if (!perLine.has(lineIdx)) perLine.set(lineIdx, []);
		perLine.get(lineIdx).push(cmd);
		origPush(cmd);
	};
	const errors = [];
	battle.subscription = (state) => { if (state === 'error') errors.push(state); };
	for (const l of lines) battle.add(l);
	// Let the async step loop drain.
	for (let i = 0; i < 20000 && !battle.atQueueEnd; i++) await new Promise(r => setImmediate(r));
	adapter.flush();
	return { battle, batches, perLine, errors, adapter };
}

const seenTypes = new Map();
const unexpected = [];

for (const [format, n] of FORMATS) {
	test(`${format}: ${n} simulated battles interpret cleanly`, async () => {
		for (let i = 0; i < n; i++) {
			const seed = [i + 1, 7, 11, format.length];
			const lines = await simulate(format, seed);
			assert.ok(lines.some(l => l.startsWith('|win|') || l === '|tie'), 'battle finished');
			const { battle, perLine } = await runThroughEngine(lines);
			assert.ok(battle.atQueueEnd, 'engine consumed whole log');
			assert.ok(battle.ended, 'engine saw the end of battle');

			lines.forEach((line, idx) => {
				const parts = line.slice(1).split('|');
				const type = parts[0];
				seenTypes.set(type, (seenTypes.get(type) || 0) + 1);
				const rule = PROTOCOL_VISUAL_MAP[type];
				if (!rule || !rule.expect.length) return;
				if (/\[(still|silent|notarget)\]/.test(line)) return; // engine deliberately shows nothing
				// Gen 1 has a single Special stat: the engine shows the spa line and skips spd (battle.ts '-boost').
				if (format.startsWith('gen1') && /^\|-(un)?boost\|[^|]*\|spd\|/.test(line)) return;
				const cmds = perLine.get(idx) || [];
				const ok = cmds.some(c => rule.expect.includes(c.t));
				if (!ok) unexpected.push(`${format}#${i}: ${line}  → [${cmds.map(c => c.t).join(',')}]`);
			});

			const all = [...perLine.values()].flat();
			for (const c of all.filter(c => c.t === 'summon')) {
				assert.ok(Dex.species.get(c.mon.speciesForme).exists, `unknown species ${c.mon.speciesForme}`);
				assert.ok(c.mon.maxhp > 0);
			}
			const faintLines = lines.filter(l => l.startsWith('|faint|')).length;
			assert.equal(all.filter(c => c.t === 'faint').length, faintLines, 'one faint command per |faint|');

			// Last statbar per slot must match the engine's final state of the active mon.
			const lastBar = {};
			for (const c of all) if (c.t === 'statbar' || c.t === 'summon' || c.t === 'damage' || c.t === 'heal') lastBar[c.mon.slot] = c.mon;
			for (const side of battle.sides) {
				for (const p of side.active) {
					if (!p) continue;
					const key = Scene3DAdapter.slotKey(p);
					if (!lastBar[key] || lastBar[key].speciesForme !== p.speciesForme) continue;
					assert.equal(lastBar[key].hp, p.hp, `${key} hp in scene == engine`);
				}
			}
		}
	});
}

test('every expected visual mapping was honoured', () => {
	if (unexpected.length) console.log(unexpected.slice(0, 40).join('\n'));
	assert.equal(unexpected.length, 0, `${unexpected.length} protocol lines produced no expected scene command`);
});

test('coverage: protocol message types seen in simulated battles are all mapped', () => {
	const ignoredNonBattle = new Set(['', 't:', 'j', 'player', 'teamsize', 'gametype', 'gen', 'tier', 'rule', 'start', 'upkeep', 'split', 'poke', 'clearpoke', 'rated', 'inactive', 'inactiveoff', 'timestamp', 'debug', 'win', 'tie', 'raw', 'html', 'uhtml', 'request', 'error']);
	const unmapped = [...seenTypes.keys()].filter(t => !PROTOCOL_VISUAL_MAP[t] && !ignoredNonBattle.has(t));
	console.log('message types seen:', [...seenTypes.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}:${n}`).join(' '));
	assert.deepEqual(unmapped, []);
});
