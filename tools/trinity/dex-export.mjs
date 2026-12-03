#!/usr/bin/env node
// Writes the species data build_pack.py needs (num, name, forme, formeOrder) as JSON.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { Pokedex } = require('pokemon-showdown/dist/data/pokedex');
const out = {};
for (const [id, s] of Object.entries(Pokedex)) {
	if (s.num <= 0) continue;
	out[id] = { num: s.num, name: s.name, forme: s.forme || '', baseSpecies: s.baseSpecies || s.name, formeOrder: s.formeOrder || null };
}
fs.writeFileSync(process.argv[2] || 'dex.json', JSON.stringify(out));
console.log(`${Object.keys(out).length} species → ${process.argv[2] || 'dex.json'}`);
