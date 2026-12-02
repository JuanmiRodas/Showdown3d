/**
 * Move-effects library: maps a Showdown move to a procedural 3D effect spec.
 *
 * No surveyed asset source ships move-specific animations (only generic
 * attack / range-attack clips), so moves are rendered by combining:
 *   1. the attacker's generic body clip (physical / special / status), and
 *   2. a procedural effect archetype chosen here.
 *
 * Resolution order: explicit per-move override → rule-based classification
 * from the official move data (category, flags, target, type). Every move in
 * the Dex therefore gets a deterministic effect; the overrides table grows
 * over time for signature moves.
 *
 * The spec is cosmetic only: hit/miss/damage come from later protocol events
 * (-damage, -miss, -crit…), never from here.
 */

export type EffectArchetype =
	| 'contact'        // run up, strike, return
	| 'multiContact'   // rapid flurry (Close Combat, Fury Attack)
	| 'bite'
	| 'slash'
	| 'projectile'     // orb travels attacker → target (Shadow Ball, Sludge Bomb)
	| 'stream'         // continuous flow (Flamethrower, Hydro Pump)
	| 'beam'           // straight beam (Solar Beam, Hyper Beam, Ice Beam)
	| 'bolt'           // lightning arc (Thunderbolt, Thunder)
	| 'wave'           // expanding ring / pulse (Dark Pulse, Hyper Voice, Surf)
	| 'quake'          // ground ripple + camera shake (Earthquake, Bulldoze)
	| 'eruption'       // area burst around user/field (Explosion, Lava Plume)
	| 'rain'           // falling objects on target (Rock Slide, Blizzard, Meteor)
	| 'heal'           // sparkles rising on user/ally
	| 'statUp'
	| 'statDown'
	| 'statusInflict'  // powder / toxic cloud / will-o-wisp on target
	| 'protect'        // shield bubble
	| 'hazard'         // objects land on foe side
	| 'fieldEffect'    // weather / terrain / room
	| 'selfAura'       // generic glow on user (Substitute, Transform…)
	| 'charge';        // two-turn charge-up

export interface EffectSpec {
	archetype: EffectArchetype;
	/** Primary/secondary colours (hex) taken from the move's type. */
	colors: [number, number];
	/** 0.5 – 2: visual intensity (from base power). */
	intensity: number;
	/** true → camera shake on impact. */
	shake: boolean;
	/** Attacker body clip role to play. */
	bodyClip: 'physical' | 'special' | 'status';
	/** Hits whole opposing side / field rather than one target. */
	spread: boolean;
	/** Two-turn move: play 'charge' in the prepare step. */
	charges: boolean;
	/** Where the effect came from — 'override' or 'rule:<reason>'. */
	via: string;
}

export const TYPE_COLORS: Record<string, [number, number]> = {
	Normal: [0xe0ddd0, 0xa8a878], Fire: [0xff7a1a, 0xffd23f], Water: [0x3b8bff, 0xb8e1ff],
	Electric: [0xffe23b, 0xfffbd1], Grass: [0x5fd35f, 0xc8f7a0], Ice: [0x9fe8ff, 0xffffff],
	Fighting: [0xd2452b, 0xffb08a], Poison: [0xa040c0, 0xe0a0ff], Ground: [0xc8a050, 0x7a5a2a],
	Flying: [0xa8c8ff, 0xffffff], Psychic: [0xff5fa0, 0xffc0dc], Bug: [0xa8b820, 0xe0f070],
	Rock: [0xb8a038, 0x786828], Ghost: [0x6a4ea0, 0x2a1840], Dragon: [0x6a3cff, 0xc0a8ff],
	Dark: [0x3a2e28, 0x8a6a5a], Steel: [0xb8b8d0, 0xffffff], Fairy: [0xffa0e0, 0xfff0fa],
	Stellar: [0x7fd8ff, 0xffb0ff], '???': [0xffffff, 0x888888],
};

type Override = Partial<EffectSpec> & { archetype: EffectArchetype };

/** Hand-authored overrides for signature / very common moves. */
export const MOVE_OVERRIDES: Record<string, Override> = {
	flamethrower: { archetype: 'stream' },
	fireblast: { archetype: 'projectile', shake: true },
	heatwave: { archetype: 'wave' },
	hydropump: { archetype: 'stream', shake: true },
	surf: { archetype: 'wave' },
	scald: { archetype: 'stream' },
	thunderbolt: { archetype: 'bolt' },
	thunder: { archetype: 'bolt', shake: true },
	voltswitch: { archetype: 'bolt' },
	earthquake: { archetype: 'quake', shake: true },
	bulldoze: { archetype: 'quake', shake: true },
	earthpower: { archetype: 'eruption' },
	solarbeam: { archetype: 'beam', charges: true },
	solarblade: { archetype: 'slash', charges: true },
	hyperbeam: { archetype: 'beam', shake: true },
	gigaimpact: { archetype: 'contact', shake: true },
	icebeam: { archetype: 'beam' },
	blizzard: { archetype: 'rain' },
	rockslide: { archetype: 'rain', shake: true },
	stoneedge: { archetype: 'rain' },
	dracometeor: { archetype: 'rain', shake: true },
	closecombat: { archetype: 'multiContact' },
	shadowball: { archetype: 'projectile' },
	sludgebomb: { archetype: 'projectile' },
	focusblast: { archetype: 'projectile' },
	energyball: { archetype: 'projectile' },
	aurasphere: { archetype: 'projectile' },
	darkpulse: { archetype: 'wave' },
	hypervoice: { archetype: 'wave' },
	boomburst: { archetype: 'wave', shake: true },
	explosion: { archetype: 'eruption', shake: true },
	selfdestruct: { archetype: 'eruption', shake: true },
	stealthrock: { archetype: 'hazard' },
	spikes: { archetype: 'hazard' },
	toxicspikes: { archetype: 'hazard' },
	stickyweb: { archetype: 'hazard' },
	protect: { archetype: 'protect' },
	detect: { archetype: 'protect' },
	kingsshield: { archetype: 'protect' },
	spikyshield: { archetype: 'protect' },
	banefulbunker: { archetype: 'protect' },
	willowisp: { archetype: 'statusInflict' },
	toxic: { archetype: 'statusInflict' },
	thunderwave: { archetype: 'statusInflict' },
	spore: { archetype: 'statusInflict' },
	substitute: { archetype: 'selfAura' },
	uturn: { archetype: 'contact' },
	fly: { archetype: 'contact', charges: true },
	dig: { archetype: 'contact', charges: true },
	skyattack: { archetype: 'contact', charges: true },
	meteorbeam: { archetype: 'beam', charges: true },
};

/** Minimal shape of an official Dex move entry needed for classification. */
export interface MoveData {
	id: string;
	type: string;
	category: string;
	basePower?: number;
	target?: string;
	flags?: Record<string, unknown> | string[];
	boosts?: Record<string, number> | null;
	self?: { boosts?: Record<string, number> } | null;
	status?: string;
	volatileStatus?: string;
	sideCondition?: string;
	weather?: string;
	terrain?: string;
	pseudoWeather?: string;
	heal?: number[] | null;
	drain?: number[] | null;
	multihit?: number | number[];
	stallingMove?: boolean;
	flagsList?: string[];
	isZ?: string | boolean;
	isMax?: string | boolean;
}

function flagSet(m: MoveData): Set<string> {
	if (Array.isArray(m.flags)) return new Set(m.flags);
	return new Set(Object.keys(m.flags || {}));
}

const SPREAD_TARGETS = new Set(['allAdjacentFoes', 'allAdjacent', 'all', 'foeSide', 'allySide', 'allies']);
const SELF_TARGETS = new Set(['self', 'allySide', 'allies', 'adjacentAllyOrSelf', 'adjacentAlly']);

function classify(m: MoveData): { archetype: EffectArchetype; via: string } {
	const f = flagSet(m);
	const cat = m.category;
	const target = m.target || 'normal';

	if (cat === 'Status') {
		if (m.weather || m.terrain || m.pseudoWeather) return { archetype: 'fieldEffect', via: 'rule:field' };
		if (m.sideCondition && target === 'foeSide') return { archetype: 'hazard', via: 'rule:foe-side-condition' };
		if (m.sideCondition) return { archetype: 'protect', via: 'rule:screen' };
		if (m.stallingMove) return { archetype: 'protect', via: 'rule:stalling-move' };
		if (m.heal || f.has('heal')) return { archetype: 'heal', via: 'rule:heal' };
		if (m.status) return { archetype: 'statusInflict', via: 'rule:status' };
		if (m.boosts && SELF_TARGETS.has(target)) return { archetype: 'statUp', via: 'rule:self-boost' };
		if (m.boosts) {
			const vals = Object.values(m.boosts);
			return { archetype: vals.some(v => v > 0) ? 'statUp' : 'statDown', via: 'rule:boosts' };
		}
		if (f.has('powder')) return { archetype: 'statusInflict', via: 'rule:powder' };
		if (SELF_TARGETS.has(target)) return { archetype: 'selfAura', via: 'rule:self-status' };
		return { archetype: 'statusInflict', via: 'rule:status-default' };
	}

	if (m.id.includes('beam')) return { archetype: 'beam', via: 'rule:beam-name' };
	if (m.type === 'Ground' && SPREAD_TARGETS.has(target)) return { archetype: 'quake', via: 'rule:ground-spread' };
	if (f.has('sound') || f.has('pulse')) return { archetype: 'wave', via: 'rule:sound-pulse' };
	if (f.has('bite')) return { archetype: 'bite', via: 'rule:bite' };
	if (f.has('slicing')) return { archetype: 'slash', via: 'rule:slicing' };
	if (f.has('contact')) {
		if (m.multihit) return { archetype: 'multiContact', via: 'rule:multihit-contact' };
		return { archetype: 'contact', via: 'rule:contact' };
	}
	if (f.has('bullet')) return { archetype: 'projectile', via: 'rule:bullet' };
	if (f.has('wind')) return { archetype: 'wave', via: 'rule:wind' };
	if (target === 'all' || target === 'allAdjacent') return { archetype: 'eruption', via: 'rule:all-field' };
	if (SPREAD_TARGETS.has(target)) return { archetype: 'wave', via: 'rule:spread' };
	if (m.type === 'Electric') return { archetype: 'bolt', via: 'rule:electric' };
	if (m.type === 'Rock' && cat === 'Physical') return { archetype: 'rain', via: 'rule:rock-physical' };
	if (cat === 'Physical') return { archetype: 'projectile', via: 'rule:physical-noncontact' };
	if ((m.basePower || 0) >= 110) return { archetype: 'beam', via: 'rule:strong-special' };
	return { archetype: 'projectile', via: 'rule:special-default' };
}

export function effectForMove(m: MoveData): EffectSpec {
	const f = flagSet(m);
	const ov = MOVE_OVERRIDES[m.id];
	const base = ov ? { archetype: ov.archetype, via: 'override' } : classify(m);
	const bp = m.basePower || 0;
	const spread = SPREAD_TARGETS.has(m.target || '') && m.category !== 'Status';
	const spec: EffectSpec = {
		archetype: base.archetype,
		colors: TYPE_COLORS[m.type] || TYPE_COLORS['???'],
		intensity: m.isZ || m.isMax ? 2 : Math.max(0.5, Math.min(2, bp ? bp / 80 : 0.8)),
		shake: bp >= 120 || base.archetype === 'quake' || !!m.isMax || !!m.isZ,
		bodyClip: m.category === 'Physical' ? 'physical' : m.category === 'Special' ? 'special' : 'status',
		spread,
		charges: f.has('charge'),
		via: base.via,
	};
	if (ov) Object.assign(spec, { ...ov, via: 'override' });
	return spec;
}

/** Effects for non-move animations the engine requests via runOtherAnim / runStatusAnim / runResidualAnim. */
export const OTHER_EFFECTS: Record<string, EffectArchetype> = {
	megaevo: 'selfAura', primalalpha: 'selfAura', primalomega: 'selfAura', zpower: 'selfAura',
	dynamax: 'selfAura', terastallize: 'selfAura', ultraburst: 'selfAura', schoolingin: 'selfAura',
	schoolingout: 'selfAura', hitmark: 'contact', attracted: 'statusInflict', leech: 'heal',
	brn: 'statusInflict', psn: 'statusInflict', slp: 'statusInflict', par: 'statusInflict', frz: 'statusInflict',
	flinch: 'statDown', cursed: 'statusInflict', confused: 'statusInflict', confusedselfhit: 'contact',
};
