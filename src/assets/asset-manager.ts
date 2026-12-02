/**
 * Local asset manager (platform-agnostic logic).
 *
 *  - Maps Showdown species ids (the engine's `speciesForme` → id) to model files.
 *  - Resolves forms, shiny, gender and Gigantamax with an explicit, ordered
 *    fallback chain, and reports *why* a fallback was taken.
 *  - Verifies integrity (SHA-256 from the manifest).
 *  - Never returns a remote URL: a missing asset resolves to the built-in
 *    placeholder, never to a CDN.
 *  - Bounded LRU cache so only the models in use stay in memory.
 */

export interface ModelEntry {
	/** Path relative to the asset-pack root, e.g. "models/regular/6.glb". */
	path: string;
	sha256: string;
	bytes: number;
	/** Animation clip names found in the file. */
	clips: string[];
	/** Provenance — required for every entry. */
	source: string;
	author?: string;
	license?: string;
}

export interface AssetManifest {
	schema: 1;
	packId: string;
	packVersion: string;
	/** Keyed by Showdown species id, optionally suffixed: "-shiny", "-f" (female). */
	models: Record<string, ModelEntry>;
	/** Optional non-model files (sprites, cries, backgrounds) with hashes. */
	files?: Record<string, { sha256: string; bytes: number }>;
}

export interface MonKey {
	speciesId: string;
	baseSpeciesId: string;
	shiny: boolean;
	gender: string;
	gigantamax?: boolean;
}

export type ResolveReason = 'exact' | 'shiny-missing' | 'gender-generic' | 'base-forme' | 'placeholder';

export interface ResolvedModel {
	key: string | null;
	entry: ModelEntry | null;
	reason: ResolveReason;
	/** Candidate keys tried, in order (useful in the missing-asset report). */
	tried: string[];
}

/**
 * Cosmetic formes whose look is meaningfully different but that fall back to the
 * base model rather than to a placeholder. Battle-relevant formes (Megas, regional
 * forms, Rotom appliances…) also fall back to base, but are flagged 'base-forme'
 * so the UI can show a small "model approximated" badge.
 */
export function candidateKeys(mon: MonKey): string[] {
	const keys: string[] = [];
	const add = (k: string) => { if (k && !keys.includes(k)) keys.push(k); };
	const female = mon.gender === 'F';
	// Showdown keeps speciesForme = base while Gigantamaxed (it is a volatile),
	// so the G-Max model id is derived here: charizard → charizardgmax.
	if (mon.gigantamax && !mon.speciesId.endsWith('gmax')) {
		if (mon.shiny) add(`${mon.speciesId}gmax-shiny`);
		add(`${mon.speciesId}gmax`);
	}
	if (mon.shiny) {
		if (female) add(`${mon.speciesId}-f-shiny`);
		add(`${mon.speciesId}-shiny`);
	}
	if (female) add(`${mon.speciesId}-f`);
	add(mon.speciesId);
	if (mon.baseSpeciesId !== mon.speciesId) {
		if (mon.shiny) add(`${mon.baseSpeciesId}-shiny`);
		add(mon.baseSpeciesId);
	}
	return keys;
}

export function resolveModel(manifest: AssetManifest | null, mon: MonKey): ResolvedModel {
	const tried = candidateKeys(mon);
	if (!manifest) return { key: null, entry: null, reason: 'placeholder', tried };
	for (const key of tried) {
		const entry = manifest.models[key];
		if (!entry) continue;
		let reason: ResolveReason = 'exact';
		// Candidates are built only from speciesId/baseSpeciesId, so a key that does
		// not start with speciesId must be a base-forme fallback.
		const isBase = mon.baseSpeciesId !== mon.speciesId && !key.startsWith(mon.speciesId);
		const gmaxMissed = !!mon.gigantamax && !key.includes('gmax');
		if (isBase || gmaxMissed) reason = 'base-forme';
		else if (mon.shiny && !key.endsWith('-shiny')) reason = 'shiny-missing';
		else if (mon.gender === 'F' && !key.includes('-f')) reason = 'gender-generic';
		return { key, entry, reason, tried };
	}
	return { key: null, entry: null, reason: 'placeholder', tried };
}

// --------------------------------------------------------------- coverage

export interface CoverageReport {
	total: number;
	exact: number;
	baseForme: number;
	placeholder: number;
	missing: string[];
}

export function coverage(manifest: AssetManifest | null, species: MonKey[]): CoverageReport {
	const r: CoverageReport = { total: species.length, exact: 0, baseForme: 0, placeholder: 0, missing: [] };
	for (const s of species) {
		const res = resolveModel(manifest, { ...s, shiny: false, gender: '' });
		if (res.reason === 'exact') r.exact++;
		else if (res.reason === 'base-forme') r.baseForme++;
		else { r.placeholder++; r.missing.push(s.speciesId); }
	}
	return r;
}

// -------------------------------------------------------------- integrity

export type Sha256Fn = (data: Uint8Array) => Promise<string>;

export async function verifyEntry(entry: { sha256: string; bytes: number }, data: Uint8Array, sha256: Sha256Fn) {
	if (data.byteLength !== entry.bytes) return { ok: false, why: `size ${data.byteLength} != ${entry.bytes}` };
	const h = await sha256(data);
	return h === entry.sha256.toLowerCase() ? { ok: true, why: '' } : { ok: false, why: 'sha256 mismatch' };
}

/** WebCrypto implementation (WebView / browsers / Node ≥ 19). */
export const webSha256: Sha256Fn = async data => {
	const buf = await (globalThis as any).crypto.subtle.digest('SHA-256', data);
	return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
};

/** Rejects anything that is not a local pack path, so no CDN can sneak in. */
export function assertLocalPath(p: string) {
	if (/^[a-z]+:/i.test(p) || p.startsWith('//') || p.includes('..')) {
		throw new Error(`Asset paths must be local and relative to the pack root: ${p}`);
	}
}

// ------------------------------------------------------------- LRU cache

/**
 * Byte-budgeted LRU. Pinned keys (models currently on the field) are never
 * evicted. `dispose` frees GPU resources when an entry is evicted.
 */
export class LruCache<V> {
	private map = new Map<string, { value: V; cost: number }>();
	private used = 0;
	private pinned = new Set<string>();
	constructor(public budget: number, private dispose: (key: string, v: V) => void = () => {}) {}

	get(key: string): V | undefined {
		const hit = this.map.get(key);
		if (!hit) return undefined;
		this.map.delete(key);
		this.map.set(key, hit);
		return hit.value;
	}
	has(key: string) { return this.map.has(key); }
	put(key: string, value: V, cost: number) {
		const old = this.map.get(key);
		if (old) { this.used -= old.cost; this.map.delete(key); }
		this.map.set(key, { value, cost });
		this.used += cost;
		this.evict();
	}
	pin(key: string) { this.pinned.add(key); }
	unpin(key: string) { this.pinned.delete(key); this.evict(); }
	get bytesUsed() { return this.used; }
	get size() { return this.map.size; }
	private evict() {
		for (const [k, v] of this.map) {
			if (this.used <= this.budget) break;
			if (this.pinned.has(k)) continue;
			this.map.delete(k);
			this.used -= v.cost;
			this.dispose(k, v.value);
		}
	}
}

// ------------------------------------------------------- clip classifier

export type ClipRole =
	| 'idle' | 'physical' | 'special' | 'status' | 'damage' | 'faint'
	| 'entry' | 'charge' | 'roar' | 'mega' | 'locomotion' | 'other';

/**
 * Maps the very different clip naming schemes found in the surveyed packs
 * (e.g. "51_00_20400_attack", "001fight_b", "battlewait01_loop", "ko") onto
 * semantic roles the renderer understands.
 */
export function classifyClip(raw: string): ClipRole {
	const n = raw.toLowerCase().replace(/^.*\|/, '');
	if (/(down|faint|\bko\b|_ko|\dko|dead|dying|death)/.test(n)) return 'faint';
	if (/(damage|hurt|_hit|flinch|stun|dizzy)/.test(n)) return 'damage';
	if (/(rangeattack|special|shoot|beam|cast)/.test(n)) return 'special';
	if (/(megaappeal|mega_|appeal)/.test(n)) return 'mega';
	if (/(attack|fight|bite|tackle|punch|strike)/.test(n)) return 'physical';
	if (/(roar|cry|howl)/.test(n)) return 'roar';
	if (/(charge)/.test(n)) return 'charge';
	if (/(stepin|appear|enter|land|jump)/.test(n)) return 'entry';
	if (/(battlewait|idle|wait|base layer|loop$|stand)/.test(n)) return 'idle';
	if (/(walk|run|turn|fly|swim|step)/.test(n)) return 'locomotion';
	return 'other';
}

export function clipsByRole(clips: string[]): Partial<Record<ClipRole, string[]>> {
	const out: Partial<Record<ClipRole, string[]>> = {};
	for (const c of clips) (out[classifyClip(c)] ||= []).push(c);
	// Prefer battle-specific idles over field idles.
	out.idle?.sort((a, b) => Number(/battle/.test(b)) - Number(/battle/.test(a)));
	return out;
}

// --------------------------------------------- external-pack name mapping

/** Pack naming → Showdown forme suffix (pack categories observed in the survey). */
const FORM_SUFFIX: Record<string, string> = {
	regular: '', shiny: '', mega: '-Mega', megashiny: '-Mega', 'mega-x': '-Mega-X', 'mega-y': '-Mega-Y',
	x: '-Mega-X', y: '-Mega-Y', sx: '-Mega-X', sy: '-Mega-Y',
	alolan: '-Alola', alola: '-Alola', galar: '-Galar', galarian: '-Galar', hisuian: '-Hisui', hisui: '-Hisui',
	paldea: '-Paldea', gmax: '-Gmax', primal: '-Primal', origin: '-Origin',
};

/**
 * Converts (dex number, pack form label) to a Showdown species id using the
 * official Dex data. Returns null if the combination does not exist.
 */
export function packFormToSpeciesId(
	pokedex: Record<string, { num: number; name: string; baseSpecies?: string; forme?: string }>,
	num: number, form: string, toID: (s: string) => string,
): string | null {
	const suffix = FORM_SUFFIX[form.toLowerCase()];
	const base = Object.values(pokedex).find(s => s.num === num && !s.forme);
	if (!base) return null;
	if (suffix === undefined) {
		// custom names like "rotom-wash" → try as a forme name directly
		const guess = toID(form);
		return pokedex[guess] ? guess : null;
	}
	const id = toID(base.name + suffix);
	return pokedex[id] ? id : null;
}
