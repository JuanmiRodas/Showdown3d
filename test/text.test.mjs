/** The official BattleTextParser + vendored BattleText.en recognise every line of simulated battles. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { simulate } from './sim-logs.mjs';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../dist/web/dex-data.js');
require('../dist/web/battle-text.js');
const { BattleTextParser } = require('../dist/engine.cjs');

test('battle text: no unrecognized or unrendered lines', async () => {
	const bad = [];
	let rendered = 0;
	for (const [format, seed] of [['gen9randombattle', [5, 5, 5, 5]], ['gen9randomdoublesbattle', [6, 6, 6, 6]], ['gen8randombattle', [7, 7, 7, 7]], ['gen7randombattle', [8, 8, 8, 8]]]) {
		const p = new BattleTextParser('p1');
		for (const line of await simulate(format, seed)) {
			const { args, kwArgs } = BattleTextParser.parseBattleLine(line);
			if (['turn', 't:', 'split', ''].includes(args[0])) continue;
			const out = p.parseArgs(args, kwArgs, true);
			if (out === null) bad.push(`unrecognized: ${line}`);
			else if (/\{[A-Z]+[^}]*\}|\?\?\?/.test(out)) bad.push(`unrendered: ${line} → ${out}`);
			else if (out) rendered++;
		}
	}
	if (bad.length) console.log(bad.slice(0, 20).join('\n'));
	assert.ok(rendered > 200);
	assert.deepEqual(bad, []);
});
