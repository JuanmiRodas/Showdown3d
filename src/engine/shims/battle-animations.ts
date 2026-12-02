/**
 * Replaces the official 2D `battle-animations.ts` (jQuery/DOM sprite scene).
 *
 * battle.ts only needs three things from that module:
 *  - `BattleScene` (constructed only when a jQuery $frame is passed — we never pass one),
 *  - `BattleStatusAnims` (used as a key-set: "does this status have an animation?"),
 *  - the `PokemonSprite` / `ScenePos` types.
 *
 * The key list below mirrors the upstream table at the pinned commit so the
 * engine calls `runStatusAnim` for exactly the same statuses as the 2D client.
 */
import { BattleSceneStub } from '../../../vendor/showdown-client/battle-scene-stub';

export class BattleScene extends BattleSceneStub {
	constructor(..._args: any[]) {
		super();
		throw new Error('The 2D BattleScene is not available; use Scene3DAdapter instead.');
	}
}

const STATUS_ANIM_IDS = [
	'brn', 'psn', 'slp', 'par', 'frz', 'flinch', 'attracted', 'cursed', 'confused', 'confusedselfhit',
] as const;

export const BattleStatusAnims: Record<string, { anim: () => void }> = Object.fromEntries(
	STATUS_ANIM_IDS.map(id => [id, { anim: () => {} }])
);

export interface ScenePos { x?: number; y?: number; z?: number; scale?: number; xscale?: number; yscale?: number; opacity?: number; time?: number; display?: string }
export type PokemonSprite = any;
