/**
 * Engine bundle entry. Exposes the official Showdown battle engine (vendored,
 * unmodified) together with the 3D scene adapter.
 */
import { Battle } from '../../vendor/showdown-client/battle';
import { Dex, toID } from '../../vendor/showdown-client/battle-dex';
import { BattleTextParser } from '../../vendor/showdown-client/battle-text-parser';
import { Scene3DAdapter } from './scene-adapter';
import { PROTOCOL_VISUAL_MAP } from './protocol-map';

export { Battle, Dex, toID, BattleTextParser, Scene3DAdapter, PROTOCOL_VISUAL_MAP };
export type * from './scene-commands';

const g: any = typeof globalThis !== 'undefined' ? globalThis : window;
g.PS3DEngine = { Battle, Dex, toID, BattleTextParser, Scene3DAdapter, PROTOCOL_VISUAL_MAP };
