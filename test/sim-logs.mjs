/**
 * Generates real battle protocol logs with the official Showdown simulator
 * (npm `pokemon-showdown`), two random-move AIs, spectator view — i.e. exactly
 * the lines a client receives from the server's battle room.
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { BattleStream, getPlayerStreams, Teams } = require('pokemon-showdown');
const { RandomPlayerAI } = require('pokemon-showdown/dist/sim/tools/random-player-ai');

export async function simulate(formatid, seed) {
	const streams = getPlayerStreams(new BattleStream());
	const spec = { formatid, seed };
	const p1 = new RandomPlayerAI(streams.p1, { seed: seed.map(x => x + 1) });
	const p2 = new RandomPlayerAI(streams.p2, { seed: seed.map(x => x + 2) });
	void p1.start(); void p2.start();
	const lines = [];
	const reading = (async () => {
		for await (const chunk of streams.spectator) {
			for (const l of chunk.split('\n')) if (l.startsWith('|')) lines.push(l);
		}
	})();
	void streams.omniscient.write(`>start ${JSON.stringify(spec)}
>player p1 ${JSON.stringify({ name: 'Alice' })}
>player p2 ${JSON.stringify({ name: 'Bob' })}`);
	await reading;
	return lines;
}
