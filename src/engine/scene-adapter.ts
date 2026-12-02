/**
 * Scene3DAdapter — drop-in replacement for the official 2D BattleScene.
 *
 * It implements every method of the official BattleSceneStub interface and
 * translates each call into a renderer-agnostic SceneCommand (see
 * scene-commands.ts). The vendored, unmodified `Battle` class keeps doing all
 * protocol interpretation and state tracking; this adapter only observes.
 *
 * The explicit mapping "stub method → command" lives in this one file, which
 * is what the protocol tests exercise.
 */
import { BattleSceneStub } from '../../vendor/showdown-client/battle-scene-stub';
import { Dex, toID } from '../../vendor/showdown-client/battle-dex';
import type { Battle, Pokemon, Side } from '../../vendor/showdown-client/battle';
import type {
	MonView, MoveMeta, SceneBatch, SceneCommand, SceneSink, SlotKey,
} from './scene-commands';

/** Minimal jQuery-promise lookalike: Battle.nextStep() only calls `.done(cb)`. */
interface DoneThenable { done(cb: () => void): void }

export class Scene3DAdapter extends BattleSceneStub {
	private queue: SceneCommand[] = [];
	private seq = 0;
	private readonly battle: Battle;
	private readonly sink: SceneSink;
	/** Methods called that we deliberately map to nothing (for coverage reporting). */
	readonly ignoredCalls = new Map<string, number>();

	constructor(battle: Battle, sink: SceneSink) {
		super();
		// The stub initialises these to NaN; Battle.nextStep() compares
		// interruptionCount with === to decide whether to continue, so they must be real numbers.
		this.interruptionCount = 0;
		this.timeOffset = 0;
		this.acceleration = 1;
		this.battle = battle;
		this.sink = sink;
		const adapter = this;
		// The engine writes every protocol line it has interpreted to scene.log.add().
		this.log = {
			add(args: string[], kwArgs?: Record<string, string>) {
				adapter.push({ t: 'log', args: [...args], kwArgs: { ...(kwArgs || {}) } });
			},
		} as any;
	}

	/** Install on an existing Battle without touching battle.ts. */
	static attach(battle: Battle, sink: SceneSink): Scene3DAdapter {
		const adapter = new Scene3DAdapter(battle, sink);
		(battle as any).scene = adapter;
		return adapter;
	}

	// ---------------------------------------------------------------- helpers

	private push(cmd: SceneCommand) {
		this.queue.push(cmd);
	}

	private ignore(method: string) {
		this.ignoredCalls.set(method, (this.ignoredCalls.get(method) || 0) + 1);
	}

	private get seeking() {
		return (this.battle as any).seeking !== null;
	}

	static slotKey(pokemon: Pokemon): SlotKey {
		const side: Side = (pokemon as any).side;
		const slot: number = (pokemon as any).slot ?? 0;
		return `${side.sideid}${'abcdef'.charAt(slot)}`;
	}

	static monView(pokemon: Pokemon): MonView {
		const p: any = pokemon;
		const species: any = Dex.species.get(p.speciesForme || p.name);
		const volatiles = Object.keys(p.volatiles || {});
		return {
			slot: Scene3DAdapter.slotKey(pokemon),
			side: p.side.n as 0 | 1,
			far: !!p.side.isFar,
			speciesId: species.exists ? species.id : toID(p.speciesForme),
			speciesForme: p.speciesForme,
			baseSpeciesId: toID(species.baseSpecies || p.speciesForme),
			num: species.num || 0,
			name: p.name,
			level: p.level || 100,
			gender: p.gender || '',
			shiny: !!p.shiny,
			hp: p.hp,
			maxhp: p.maxhp,
			// Showdown reports foe HP out of 100 (or 48 in some gens); own HP is exact.
			hpIsPercent: p.maxhp === 100 || p.maxhp === 48,
			status: p.status || '',
			fainted: !!p.fainted,
			teraType: p.teraType || '',
			terastallized: p.terastallized || '',
			dynamaxed: !!p.volatiles?.dynamax,
			gigantamax: !!(p.volatiles?.dynamax && p.volatiles.dynamax[1]),
			volatiles,
			boosts: { ...(p.boosts || {}) },
		};
	}

	static moveMeta(moveid: string): MoveMeta {
		const m: any = Dex.moves.get(moveid);
		return {
			id: m.id || toID(moveid),
			name: m.name || moveid,
			type: m.type || '???',
			category: m.category || 'Status',
			target: m.target || 'normal',
			flags: Object.keys(m.flags || {}),
			isZOrMax: !!(m.isZ || m.isMax || m.id?.startsWith('max') || m.id?.startsWith('gmax')),
		};
	}

	// ------------------------------------------------- batch / pacing control

	startAnimations(): void {
		// A new engine step begins; commands queued since the last flush belong to it.
	}

	finishAnimations(): any {
		if (!this.queue.length) return undefined;
		const batch: SceneBatch = { seq: ++this.seq, instant: this.seeking, commands: this.queue };
		this.queue = [];
		const result = this.sink.play(batch);
		const thenable: DoneThenable = {
			done(cb: () => void) {
				if (result && typeof (result as Promise<void>).then === 'function') {
					(result as Promise<void>).then(cb, cb);
				} else {
					cb();
				}
			},
		};
		return thenable;
	}

	/** Flush anything left (end of log, tests). */
	flush() {
		const t = this.finishAnimations();
		if (t) t.done(() => {});
	}

	// --------------------------------------------------- BattleSceneStub API

	reset(): void { this.queue = []; this.push({ t: 'reset' }); }
	destroy(): void { this.queue = []; }
	resetSides(): void { this.push({ t: 'reset' }); }
	updateGen(): void {
		const b: any = this.battle;
		this.gen = b.gen;
		this.activeCount = b.pokemonControlled || b.p1?.active?.length || 1;
		this.push({ t: 'field', gen: b.gen, gameType: b.gameType || 'singles', activeCount: b.p1?.active?.length || 1 });
	}
	teamPreview(): void {
		const b: any = this.battle;
		this.push({
			t: 'teamPreview',
			sides: b.sides.map((s: any) => ({
				side: s.n, speciesIds: s.pokemon.map((p: any) => toID(p.speciesForme)),
			})),
		});
	}

	addPokemonSprite(_pokemon: Pokemon): any {
		// The engine stores this on pokemon.sprite and calls methods on it in a few
		// places (e.g. sprite.sp for tooltips). A tolerant proxy keeps it happy.
		return new Proxy({}, { get: (_t, prop) => (prop === 'isFrontSprite' ? false : () => undefined) });
	}

	animSummon(pokemon: Pokemon, _slot: number, instant?: boolean) {
		this.push({ t: 'summon', mon: Scene3DAdapter.monView(pokemon), how: instant ? 'instant' : 'switch' });
	}
	animDragIn(pokemon: Pokemon, _slot: number) {
		this.push({ t: 'summon', mon: Scene3DAdapter.monView(pokemon), how: 'drag' });
	}
	animUnsummon(pokemon: Pokemon, instant?: boolean) {
		this.push({ t: 'unsummon', slot: Scene3DAdapter.slotKey(pokemon), how: instant ? 'instant' : 'switch' });
	}
	animDragOut(pokemon: Pokemon) {
		this.push({ t: 'unsummon', slot: Scene3DAdapter.slotKey(pokemon), how: 'drag' });
	}
	animFaint(pokemon: Pokemon) {
		this.push({ t: 'faint', slot: Scene3DAdapter.slotKey(pokemon) });
	}
	animReset(pokemon: Pokemon) {
		this.push({ t: 'statbar', mon: Scene3DAdapter.monView(pokemon) });
	}
	animTransform(pokemon: Pokemon, _useSpeciesAnim?: boolean, isPermanent?: boolean) {
		this.push({ t: 'transform', mon: Scene3DAdapter.monView(pokemon), permanent: !!isPermanent });
	}
	removeTransform(pokemon: Pokemon) {
		this.push({ t: 'transform', mon: Scene3DAdapter.monView(pokemon), permanent: false });
	}

	resetStatbar(pokemon: Pokemon, _startHidden?: boolean) {
		this.push({ t: 'statbar', mon: Scene3DAdapter.monView(pokemon) });
	}
	updateStatbar(pokemon: Pokemon, _updatePrevhp?: boolean, _updateHp?: boolean) {
		this.push({ t: 'statbar', mon: Scene3DAdapter.monView(pokemon) });
	}
	updateStatbarIfExists(pokemon: Pokemon, updatePrevhp?: boolean, updateHp?: boolean) {
		if ((pokemon as any).side?.active?.includes(pokemon)) this.updateStatbar(pokemon, updatePrevhp, updateHp);
	}
	updateStatbars(): void {
		for (const side of (this.battle as any).sides) {
			for (const p of side.active) if (p) this.updateStatbar(p);
		}
	}
	updateSidebar(_side: Side): void { this.ignore('updateSidebar'); }
	updateSidebars(): void { this.ignore('updateSidebars'); }

	damageAnim(pokemon: Pokemon, damage: string | number): void {
		this.push({ t: 'damage', slot: Scene3DAdapter.slotKey(pokemon), amount: String(damage), mon: Scene3DAdapter.monView(pokemon) });
	}
	healAnim(pokemon: Pokemon, damage: string | number): void {
		this.push({ t: 'heal', slot: Scene3DAdapter.slotKey(pokemon), amount: String(damage), mon: Scene3DAdapter.monView(pokemon) });
	}
	resultAnim(pokemon: Pokemon, result: string, type: string): void {
		this.push({ t: 'result', slot: Scene3DAdapter.slotKey(pokemon), text: result, kind: type });
	}
	typeAnim(pokemon: Pokemon, types: string): void {
		this.push({ t: 'typeChange', slot: Scene3DAdapter.slotKey(pokemon), types });
	}
	abilityActivateAnim(pokemon: Pokemon, result: string): void {
		this.push({ t: 'ability', slot: Scene3DAdapter.slotKey(pokemon), text: result });
	}

	runMoveAnim(moveid: any, participants: Pokemon[]): void {
		const [attacker, ...targets] = participants;
		if (!attacker) return;
		this.push({
			t: 'move',
			move: Scene3DAdapter.moveMeta(moveid),
			attacker: Scene3DAdapter.slotKey(attacker),
			targets: targets.filter(Boolean).map(Scene3DAdapter.slotKey),
		});
	}
	runPrepareAnim(moveid: any, attacker: Pokemon, defender: Pokemon): void {
		this.push({
			t: 'prepare',
			move: Scene3DAdapter.moveMeta(moveid),
			attacker: Scene3DAdapter.slotKey(attacker),
			target: defender ? Scene3DAdapter.slotKey(defender) : null,
		});
	}
	runOtherAnim(moveid: any, participants: Pokemon[]): void {
		this.push({ t: 'other', id: String(moveid), participants: participants.filter(Boolean).map(Scene3DAdapter.slotKey) });
	}
	runStatusAnim(moveid: any, participants: Pokemon[]): void {
		this.push({ t: 'statusAnim', id: String(moveid), participants: participants.filter(Boolean).map(Scene3DAdapter.slotKey) });
	}
	runResidualAnim(moveid: any, pokemon: Pokemon): void {
		this.push({ t: 'residual', id: String(moveid), slot: Scene3DAdapter.slotKey(pokemon) });
	}

	addEffect(pokemon: Pokemon, id: any, _instant?: boolean) {
		this.push({ t: 'effect', slot: Scene3DAdapter.slotKey(pokemon), id: String(id), on: true });
	}
	removeEffect(pokemon: Pokemon, id: any, _instant?: boolean) {
		this.push({ t: 'effect', slot: Scene3DAdapter.slotKey(pokemon), id: String(id), on: false });
	}
	clearEffects(pokemon: Pokemon) {
		this.push({ t: 'clearEffects', slot: Scene3DAdapter.slotKey(pokemon) });
	}
	addSideCondition(siden: number, id: any, _instant?: boolean): void {
		this.push({ t: 'sideCondition', side: siden as 0 | 1, far: !!(this.battle as any).sides[siden]?.isFar, id: String(id), on: true });
	}
	removeSideCondition(siden: number, id: any): void {
		this.push({ t: 'sideCondition', side: siden as 0 | 1, far: !!(this.battle as any).sides[siden]?.isFar, id: String(id), on: false });
	}

	updateWeather(_instant?: boolean): void {
		const b: any = this.battle;
		const pw: string[] = (b.pseudoWeather || []).map((w: any) => toID(w[0]));
		const terrain = pw.find(w => w.endsWith('terrain')) || '';
		this.push({ t: 'weather', weather: b.weather || '', pseudoWeather: pw, terrain });
	}
	upkeepWeather(): void { this.updateWeather(); }

	incrementTurn(): void { this.push({ t: 'turn', turn: (this.battle as any).turn }); }
	message(message: string, _hiddenMessage?: string): void { this.push({ t: 'message', text: message }); }
	wait(time: number): void { this.push({ t: 'wait', ms: time }); }

	// Purely 2D/DOM concerns of the official client — intentionally no-ops.
	anim(): void { this.ignore('anim'); }
	beforeMove(): void { this.ignore('beforeMove'); }
	afterMove(): void { this.ignore('afterMove'); }
	animationOff(): void { this.ignore('animationOff'); }
	animationOn(): void { this.ignore('animationOn'); }
	pause(): void { this.ignore('pause'); }
	resume(): void { this.ignore('resume'); }
	setMute(): void { this.ignore('setMute'); }
	preemptCatchup(): void { this.ignore('preemptCatchup'); }
	updateAcceleration(): void { this.ignore('updateAcceleration'); }
	resetBgm(): void { this.ignore('resetBgm'); }
	updateBgm(): void { this.ignore('updateBgm'); }
	hideJoinButtons(): void { this.ignore('hideJoinButtons'); }
	setFrameHTML(): void { this.ignore('setFrameHTML'); }
	setControlsHTML(): void { this.ignore('setControlsHTML'); }
	maybeCloseMessagebar(): boolean { return false; }
	closeMessagebar(): boolean { return false; }
}
