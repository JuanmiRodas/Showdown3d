/**
 * Explicit mapping between Showdown battle-protocol messages and the visual
 * actions of the 3D scene.
 *
 * Interpretation is done by the official engine (battle.ts). This table
 * documents — and the protocol tests enforce — which SceneCommands each
 * message is expected to produce, so regressions are caught when either the
 * upstream engine or our adapter changes.
 *
 *   expect: the step that processes this line must emit at least one of these
 *           command types (unless the line carries [still]/[silent] or the
 *           engine is seeking). Empty = not visual / handled by the UI layer.
 *   visual: what the renderer does with it.
 */
import type { SceneCommandType } from './scene-commands';

export interface ProtocolVisual {
	expect: SceneCommandType[];
	visual: string;
}

export const PROTOCOL_VISUAL_MAP: Record<string, ProtocolVisual> = {
	// ---- major actions
	'switch': { expect: ['summon'], visual: 'Recall previous model (if any), throw-in entry animation, show statbar' },
	'drag': { expect: ['summon'], visual: 'Forced switch-in (Roar/Whirlwind/Dragon Tail): slide-in entry' },
	'replace': { expect: ['transform', 'summon', 'statbar'], visual: 'Illusion broken: swap model in place' },
	'detailschange': { expect: ['transform', 'statbar'], visual: 'Permanent forme change (Mega, Primal, …): morph + swap model' },
	'move': { expect: ['move', 'prepare'], visual: 'Attacker plays attack clip; move-effect library renders the move' },
	'faint': { expect: ['faint'], visual: 'Faint clip (or sink + fade) and remove model' },
	'cant': { expect: [], visual: 'Status/flinch/recharge text; status animation where applicable' },
	'swap': { expect: ['summon', 'statbar'], visual: 'Doubles position swap (Ally Switch)' },
	'turn': { expect: ['turn'], visual: 'Turn banner; return camera to neutral' },
	'win': { expect: [], visual: 'Victory camera on winner side (UI layer)' },
	'tie': { expect: [], visual: 'Tie banner (UI layer)' },
	'teampreview': { expect: ['teamPreview'], visual: 'Team preview lineup' },

	// ---- minor actions
	'-damage': { expect: ['statbar', 'damage', 'residual'], visual: 'Hit flinch clip, HP bar drains' },
	'-heal': { expect: ['statbar', 'heal'], visual: 'Green sparkle, HP bar fills' },
	'-sethp': { expect: ['statbar', 'damage', 'heal'], visual: 'HP bar set (Pain Split etc.)' },
	'-status': { expect: ['statbar', 'result'], visual: 'Status badge + status particle (burn flame, paralysis sparks…)' },
	'-curestatus': { expect: ['statbar', 'result'], visual: 'Status badge removed' },
	'-cureteam': { expect: [], visual: 'Team cure (Aromatherapy) — sidebar only' },
	'-boost': { expect: ['result', 'statbar'], visual: 'Rising stat arrows (blue)' },
	'-unboost': { expect: ['result', 'statbar'], visual: 'Falling stat arrows (red)' },
	'-setboost': { expect: ['result', 'statbar'], visual: 'Stat arrows' },
	'-swapboost': { expect: ['result', 'statbar'], visual: 'Stat arrows on both' },
	'-invertboost': { expect: ['result', 'statbar'], visual: 'Stat arrows' },
	'-clearboost': { expect: ['result', 'statbar'], visual: 'Stat reset shimmer' },
	'-clearallboost': { expect: [], visual: 'Haze mist across field' },
	'-clearpositiveboost': { expect: ['result', 'statbar'], visual: 'Stat reset shimmer' },
	'-clearnegativeboost': { expect: ['result', 'statbar'], visual: 'Stat reset shimmer' },
	'-copyboost': { expect: ['result', 'statbar'], visual: 'Stat arrows' },
	'-weather': { expect: ['weather'], visual: 'Weather particle system + lighting change' },
	'-fieldstart': { expect: ['weather'], visual: 'Terrain / Trick Room / Gravity field effect' },
	'-fieldend': { expect: ['weather'], visual: 'Field effect fades' },
	'-fieldactivate': { expect: [], visual: 'Field-wide one-off (Perish Song, Court Change…) — ring pulse via move anim' },
	'-sidestart': { expect: ['sideCondition'], visual: 'Hazards (Stealth Rock props, Spikes, Toxic Spikes, Web) / screens' },
	'-sideend': { expect: ['sideCondition'], visual: 'Hazard/screen removed' },
	'-swapsideconditions': { expect: [], visual: 'Court Change — re-place side props' },
	'-start': { expect: [], visual: 'Volatile start (Substitute doll, confusion, Dynamax scale-up…) via effect/other' },
	'-end': { expect: [], visual: 'Volatile end via effect/other' },
	'-crit': { expect: ['result'], visual: 'Critical-hit flash + camera punch' },
	'-supereffective': { expect: ['result'], visual: 'Super-effective burst' },
	'-resisted': { expect: ['result'], visual: 'Dull hit spark' },
	'-immune': { expect: ['result'], visual: '"Immune" label' },
	'-miss': { expect: [], visual: 'Dodge sidestep on target' },
	'-fail': { expect: [], visual: '"Failed" label' },
	'-block': { expect: [], visual: 'Shield shimmer' },
	'-notarget': { expect: [], visual: 'None' },
	'-item': { expect: [], visual: 'Item reveal pop' },
	'-enditem': { expect: [], visual: 'Item consumed (berry bite) pop' },
	'-ability': { expect: [], visual: 'Ability banner' },
	'-endability': { expect: [], visual: 'Ability suppressed' },
	'-transform': { expect: ['transform'], visual: 'Transform morph to target model' },
	'-mega': { expect: [], visual: 'Mega Evolution (forme change follows via detailschange)' },
	'-primal': { expect: [], visual: 'Primal Reversion aura' },
	'-burst': { expect: [], visual: 'Ultra Burst light' },
	'-zpower': { expect: ['other'], visual: 'Z-Power aura' },
	'-zbroken': { expect: [], visual: 'Z-move broke through Protect' },
	'-terastallize': { expect: ['transform', 'statbar'], visual: 'Tera crystal shell + tera-type jewel' },
	'-activate': { expect: [], visual: 'Item/ability/move activation (Protect shield etc.)' },
	'-hint': { expect: [], visual: 'None (log)' },
	'-center': { expect: [], visual: 'Triples centering' },
	'-message': { expect: [], visual: 'None (log)' },
	'-combine': { expect: [], visual: 'Pledge combination' },
	'-waiting': { expect: [], visual: 'None' },
	'-prepare': { expect: ['prepare'], visual: 'Charge-up (Solar Beam glow, Fly ascend…)' },
	'-mustrecharge': { expect: [], visual: 'Recharge pant' },
	'-nothing': { expect: [], visual: 'None' },
	'-hitcount': { expect: [], visual: 'Hit counter label' },
	'-singlemove': { expect: [], visual: 'Single-move volatile (Destiny Bond aura…)' },
	'-singleturn': { expect: [], visual: 'Single-turn volatile (Protect bubble, Focus Punch tighten…)' },
	'-anim': { expect: ['move'], visual: 'Cosmetic re-play of a move animation' },
	'-formechange': { expect: ['transform', 'statbar'], visual: 'Temporary forme change (Aegislash, Mimikyu…) model swap' },
};
