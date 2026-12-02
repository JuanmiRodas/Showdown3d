/**
 * Hand-written protocol fixtures for battle gimmicks the random AIs rarely use:
 * Terastallization, Mega Evolution, Dynamax/Gigantamax, Z-Moves, Substitute,
 * hazards, weather/terrain, Illusion, doubles targeting.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../dist/web/dex-data.js');
const { Battle, Scene3DAdapter } = require('../dist/engine.cjs');

async function run(lines) {
	const battle = new Battle({ debug: true });
	const cmds = [];
	Scene3DAdapter.attach(battle, { play(b) { cmds.push(...b.commands); return Promise.resolve(); } });
	for (const l of lines) battle.add(l);
	for (let i = 0; i < 5000 && !battle.atQueueEnd; i++) await new Promise(r => setImmediate(r));
	battle.scene.flush();
	return { battle, cmds: cmds.filter(c => c.t !== 'log') };
}
const START = (gen, a, b, type = 'singles') => [
	`|gametype|${type}`, '|player|p1|Alice|', '|player|p2|Bob|', `|gen|${gen}`, '|start',
	`|switch|p1a: ${a.split(',')[0]}|${a}|100/100`, `|switch|p2a: ${b.split(',')[0]}|${b}|100/100`, '|turn|1',
];

test('Terastallization → transform command carrying tera type', async () => {
	const { cmds } = await run([...START(9, 'Garchomp, L80, M', 'Corviknight, L80, F'), '|-terastallize|p1a: Garchomp|Fire']);
	const t = cmds.find(c => c.t === 'transform');
	assert.equal(t.mon.terastallized, 'Fire');
	assert.equal(t.mon.slot, 'p1a');
});

test('Mega Evolution → transform to the Mega species id', async () => {
	const { cmds } = await run([...START(7, 'Charizard, L80, M', 'Venusaur, L80, F'),
		'|detailschange|p1a: Charizard|Charizard-Mega-X, L80, M', '|-mega|p1a: Charizard|Charizard|Charizardite X']);
	const t = cmds.filter(c => c.t === 'transform').pop();
	assert.equal(t.mon.speciesId, 'charizardmegax');
	assert.equal(t.mon.baseSpeciesId, 'charizard');
});

test('Gigantamax → dynamaxed + gigantamax flags (model key charizardgmax)', async () => {
	const { cmds } = await run([...START(8, 'Charizard, L80, M', 'Venusaur, L80, F'), '|-start|p1a: Charizard|Dynamax|Gmax']);
	const t = cmds.filter(c => c.t === 'transform').pop();
	assert.ok(t.mon.dynamaxed && t.mon.gigantamax);
	const { candidateKeys } = require('../dist/asset-manager.cjs');
	assert.equal(candidateKeys({ ...t.mon })[0], 'charizardgmax');
});

test('Z-Move → zpower other-anim then the move', async () => {
	const { cmds } = await run([...START(7, 'Pikachu, L80, M', 'Gyarados, L80, F'),
		'|-zpower|p1a: Pikachu', '|move|p1a: Pikachu|Gigavolt Havoc|p2a: Gyarados|[zeffect]', '|-damage|p2a: Gyarados|0 fnt', '|faint|p2a: Gyarados']);
	const iz = cmds.findIndex(c => c.t === 'other' && c.id === 'zpower');
	const im = cmds.findIndex(c => c.t === 'move' && c.move.id === 'gigavolthavoc');
	assert.ok(iz >= 0 && im > iz);
	assert.ok(cmds.some(c => c.t === 'faint' && c.slot === 'p2a'));
});

test('Substitute → effect on/off', async () => {
	const { cmds } = await run([...START(9, 'Dragapult, L80, M', 'Toxapex, L80, F'),
		'|move|p1a: Dragapult|Substitute|p1a: Dragapult', '|-start|p1a: Dragapult|Substitute', '|-damage|p1a: Dragapult|75/100',
		'|turn|2', '|-end|p1a: Dragapult|Substitute']);
	assert.ok(cmds.some(c => c.t === 'effect' && c.id === 'substitute' && c.on));
	assert.ok(cmds.some(c => c.t === 'effect' && c.id === 'substitute' && !c.on));
});

test('Hazards, weather and terrain', async () => {
	const { cmds } = await run([...START(9, 'Tyranitar, L80, M', 'Rillaboom, L80, M'),
		'|-weather|Sandstorm|[from] ability: Sand Stream|[of] p1a: Tyranitar', '|-fieldstart|move: Grassy Terrain|[from] ability: Grassy Surge|[of] p2a: Rillaboom',
		'|move|p1a: Tyranitar|Stealth Rock|p2a: Rillaboom', '|-sidestart|p2: Bob|move: Stealth Rock']);
	assert.ok(cmds.some(c => c.t === 'weather' && c.weather === 'sandstorm'));
	assert.ok(cmds.some(c => c.t === 'weather' && c.terrain === 'grassyterrain'));
	assert.ok(cmds.some(c => c.t === 'sideCondition' && c.side === 1 && c.id === 'stealthrock' && c.on));
});

test('Doubles: spread move lists both targets; slots are p2a/p2b', async () => {
	const { cmds } = await run([
		'|gametype|doubles', '|player|p1|Alice|', '|player|p2|Bob|', '|gen|9', '|start',
		'|switch|p1a: Garchomp|Garchomp, L80, M|100/100', '|switch|p1b: Rotom|Rotom-Wash, L80|100/100',
		'|switch|p2a: Amoonguss|Amoonguss, L80, F|100/100', '|switch|p2b: Incineroar|Incineroar, L80, M|100/100', '|turn|1',
		'|move|p1a: Garchomp|Earthquake|p2a: Amoonguss|[spread] p2a,p2b,p1b', '|-immune|p1b: Rotom', '|-damage|p2a: Amoonguss|60/100', '|-damage|p2b: Incineroar|50/100']);
	const m = cmds.find(c => c.t === 'move');
	assert.equal(m.attacker, 'p1a');
	assert.deepEqual([...m.targets].sort(), ['p1b', 'p2a', 'p2b']);
	assert.ok(cmds.some(c => c.t === 'summon' && c.mon.speciesId === 'rotomwash' && c.mon.baseSpeciesId === 'rotom'));
});

test('Illusion broken → model swap to the real species', async () => {
	const { cmds } = await run([...START(9, 'Typhlosion, L80, M', 'Dragonite, L80, M'), '|replace|p1a: Zoroark|Zoroark, L80, M', '|-end|p1a: Zoroark|Illusion']);
	assert.ok(cmds.some(c => (c.t === 'transform' || c.t === 'summon' || c.t === 'statbar') && c.mon.speciesId === 'zoroark'));
});
