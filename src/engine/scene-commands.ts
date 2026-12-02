/**
 * Renderer-agnostic scene command protocol.
 *
 * The official Showdown `Battle` class interprets the server protocol and calls
 * a BattleSceneStub. Our Scene3DAdapter turns each of those calls into one of
 * the plain-JSON commands below. Any renderer (Three.js in a WebView today, a
 * native Filament renderer later) only has to consume this stream.
 *
 * Commands are purely cosmetic: they carry state that the official engine has
 * ALREADY computed (HP, status, species…). A renderer must never derive battle
 * outcomes from them.
 */

/** e.g. "p1a", "p2b" — side id + active slot letter, same as Showdown idents. */
export type SlotKey = string;

export interface MonView {
	slot: SlotKey;
	side: 0 | 1;
	/** Drawn on the far (opponent's) side from the viewer's perspective. */
	far: boolean;
	/** Showdown species id of the *displayed* forme, e.g. "charizardmegax", "ninetalesalola". */
	speciesId: string;
	/** Display forme, e.g. "Charizard-Mega-X". */
	speciesForme: string;
	/** Base species id, e.g. "charizard" (used for model fallback). */
	baseSpeciesId: string;
	/** National dex number (0 if unknown). */
	num: number;
	name: string;
	level: number;
	gender: '' | 'M' | 'F' | 'N';
	shiny: boolean;
	hp: number;
	maxhp: number;
	/** true when HP is reported as a percentage (opponent's Pokémon). */
	hpIsPercent: boolean;
	status: string;
	fainted: boolean;
	teraType: string;
	terastallized: string;
	/** Dynamaxed (scale model up) and whether it is the Gigantamax variant. */
	dynamaxed: boolean;
	gigantamax: boolean;
	/** Volatile ids currently shown (substitute, dynamax, …). */
	volatiles: string[];
	boosts: Record<string, number>;
}

export interface MoveMeta {
	id: string;
	name: string;
	type: string;
	category: 'Physical' | 'Special' | 'Status' | string;
	target: string;
	flags: string[];
	/** Z-move / Max move / G-Max marker, when the engine says so. */
	isZOrMax: boolean;
}

export type SceneCommand =
	| { t: 'reset' }
	| { t: 'field'; gen: number; gameType: string; activeCount: number }
	| { t: 'teamPreview'; sides: { side: 0 | 1; speciesIds: string[] }[] }
	| { t: 'summon'; mon: MonView; how: 'switch' | 'drag' | 'instant' }
	| { t: 'unsummon'; slot: SlotKey; how: 'switch' | 'drag' | 'instant' }
	| { t: 'faint'; slot: SlotKey }
	| { t: 'statbar'; mon: MonView }
	| { t: 'move'; move: MoveMeta; attacker: SlotKey; targets: SlotKey[] }
	| { t: 'prepare'; move: MoveMeta; attacker: SlotKey; target: SlotKey | null }
	| { t: 'other'; id: string; participants: SlotKey[] }
	| { t: 'statusAnim'; id: string; participants: SlotKey[] }
	| { t: 'residual'; id: string; slot: SlotKey }
	| { t: 'damage'; slot: SlotKey; amount: string; mon: MonView }
	| { t: 'heal'; slot: SlotKey; amount: string; mon: MonView }
	| { t: 'result'; slot: SlotKey; text: string; kind: string }
	| { t: 'typeChange'; slot: SlotKey; types: string }
	| { t: 'ability'; slot: SlotKey; text: string }
	| { t: 'transform'; mon: MonView; permanent: boolean }
	| { t: 'effect'; slot: SlotKey; id: string; on: boolean }
	| { t: 'clearEffects'; slot: SlotKey }
	| { t: 'sideCondition'; side: 0 | 1; far: boolean; id: string; on: boolean }
	| { t: 'weather'; weather: string; pseudoWeather: string[]; terrain: string }
	| { t: 'turn'; turn: number }
	| { t: 'message'; text: string }
	/** Raw protocol line forwarded to the battle log (UI formats it with BattleTextParser). */
	| { t: 'log'; args: string[]; kwArgs: Record<string, string> }
	| { t: 'wait'; ms: number };

export type SceneCommandType = SceneCommand['t'];

/** A batch of commands that the engine wants played before it continues. */
export interface SceneBatch {
	seq: number;
	/** true when the engine is fast-forwarding (replay seek) — renderers should skip animation. */
	instant: boolean;
	commands: SceneCommand[];
}

/**
 * Anything that plays batches. `play` resolves once the batch has finished
 * animating; the engine will not advance to the next protocol step before that.
 */
export interface SceneSink {
	play(batch: SceneBatch): Promise<void> | void;
}
