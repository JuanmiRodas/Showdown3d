/**
 * Three.js (WebGL2) battle renderer. Consumes SceneBatches produced by the
 * Scene3DAdapter. Purely cosmetic: every value it displays comes from the
 * official engine; it never computes battle results.
 */
import * as THREE from 'three';
import type { MonView, SceneBatch, SceneCommand, SceneSink, SlotKey } from '../engine/scene-commands';
import { type AssetManifest } from '../assets/asset-manager';
import { ModelLoader, type LoadedModel, disposeTree } from './model-loader';
import { FxPlayer } from './effects/fx-player';
import { effectForMove, OTHER_EFFECTS, type EffectSpec } from './effects/move-effects';
import { QUALITY, type QualityName } from './quality';
import { HudLayer } from './hud';

export interface RendererOptions {
	canvas: HTMLCanvasElement;
	hudRoot: HTMLElement;
	dex: any;
	packRoot: string;
	manifest: AssetManifest | null;
	dracoPath: string;
	quality?: QualityName;
	animationSpeed?: number;
	cinematic?: boolean;
	onLog?: (args: string[], kwArgs: Record<string, string>) => void;
	onModelResolved?: (slot: SlotKey, info: LoadedModel['resolved']) => void;
}

interface Actor {
	view: MonView;
	holder: THREE.Group;       // positioned at slot, faces opponent
	model: LoadedModel;
	mixer: THREE.AnimationMixer | null;
	idle: THREE.AnimationAction | null;
	sub: THREE.Object3D | null;
	baseScale: number;
	bob: number;
}

const ENVIRONMENTS = {
	meadow: { sky: [0x8ec9ff, 0xe6f4ff], ground: 0x6fae5a, pad: 0xcfe6b0 },
	cave: { sky: [0x2a2633, 0x4a4256], ground: 0x5a4c40, pad: 0x8a7a66 },
	beach: { sky: [0x7fd6ff, 0xfff3d6], ground: 0xe8d39a, pad: 0xf7ebc4 },
	night: { sky: [0x0d1b3d, 0x2b3d6b], ground: 0x2e4a3a, pad: 0x5a7a66 },
	stadium: { sky: [0x9aa6c0, 0xe0e6f0], ground: 0x8a8f9a, pad: 0xd9dde6 },
};
export type EnvironmentName = keyof typeof ENVIRONMENTS;

export class BattleRenderer implements SceneSink {
	readonly scene = new THREE.Scene();
	readonly camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 200);
	private renderer: THREE.WebGLRenderer;
	private timer = new THREE.Timer();
	private actors = new Map<SlotKey, Actor>();
	private loader: ModelLoader;
	private fx: FxPlayer;
	private hud: HudLayer;
	private activeCount = 1;
	private camHome = new THREE.Vector3(5.2, 3.6, 9.4);
	private camLook = new THREE.Vector3(0, 0.9, -1.2);
	private camTarget = this.camHome.clone();
	private lookTarget = this.camLook.clone();
	private weatherFx: THREE.Points | null = null;
	private weatherKind = '';
	private sideProps: Record<string, THREE.Object3D> = {};
	private ground!: THREE.Mesh;
	private sun!: THREE.DirectionalLight;
	private lastFrame = 0;
	quality: QualityName;
	speed: number;
	cinematic: boolean;
	/** Bumped on reset/clear: work from an older battle state is dropped. */
	private gen = 0;

	constructor(private o: RendererOptions) {
		this.quality = o.quality || 'medium';
		this.speed = o.animationSpeed || 1;
		this.cinematic = o.cinematic ?? true;
		const q = QUALITY[this.quality];
		this.renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: q.antialias, powerPreference: 'high-performance' });
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatioCap));
		this.renderer.shadowMap.enabled = q.shadows;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.loader = new ModelLoader(o.packRoot, o.manifest, q.modelCacheBytes, o.dracoPath);
		this.fx = new FxPlayer(this.scene);
		this.fx.particleScale = q.particles;
		this.fx.speed = this.speed;
		this.hud = new HudLayer(o.hudRoot);
		this.buildStage('meadow');
		this.camera.position.copy(this.camHome);
		this.camera.lookAt(this.camLook);
		this.resize();
		window.addEventListener('resize', () => this.resize());
		this.renderer.setAnimationLoop(t => this.frame(t));
	}

	setQuality(q: QualityName) {
		this.quality = q;
		const p = QUALITY[q];
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, p.pixelRatioCap));
		this.renderer.shadowMap.enabled = p.shadows;
		this.sun.castShadow = p.shadows;
		this.fx.particleScale = p.particles;
		if (this.weatherKind) this.setWeather(this.weatherKind, true);
	}
	setSpeed(s: number) { this.speed = s; this.fx.speed = s; }
	setManifest(m: AssetManifest | null) { this.loader.setManifest(m); }

	// ------------------------------------------------------------------ stage

	buildStage(env: EnvironmentName) {
		const e = ENVIRONMENTS[env];
		const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), new THREE.ShaderMaterial({
			side: THREE.BackSide, depthWrite: false,
			uniforms: { a: { value: new THREE.Color(e.sky[0]) }, b: { value: new THREE.Color(e.sky[1]) } },
			vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
			fragmentShader: 'uniform vec3 a; uniform vec3 b; varying vec3 p; void main(){ gl_FragColor = vec4(mix(b,a,clamp(p.y*1.6,0.,1.)),1.); }',
		}));
		this.scene.add(sky);
		this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 1.4));
		this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
		this.sun.position.set(6, 12, 6);
		this.sun.castShadow = QUALITY[this.quality].shadows;
		this.sun.shadow.mapSize.setScalar(QUALITY[this.quality].shadowMapSize);
		Object.assign(this.sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
		this.scene.add(this.sun);
		this.ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: e.ground, roughness: 1 }));
		this.ground.rotation.x = -Math.PI / 2; this.ground.receiveShadow = true;
		this.scene.add(this.ground);
		for (const side of [0, 1] as const) {
			const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.12, 48), new THREE.MeshStandardMaterial({ color: e.pad, roughness: 0.9 }));
			const c = this.sideCenter(side);
			pad.position.set(c.x, 0.06, c.z); pad.receiveShadow = true;
			this.scene.add(pad);
		}
	}

	/** Which side ids are drawn far (follows the engine's viewpoint). */
	private farSides = new Set<string>(['p2']);
	private isFar(slot: SlotKey) { return this.farSides.has(slot.slice(0, 2)); }

	/** 0 = near (viewer), 1 = far. */
	private sideCenter(side: 0 | 1) { return side === 0 ? new THREE.Vector3(1.2, 0, 2.4) : new THREE.Vector3(-1.2, 0, -4.2); }

	slotPosition(slot: SlotKey): THREE.Vector3 {
		const side = this.isFar(slot) ? 1 : 0;
		const idx = 'abc'.indexOf(slot.charAt(2));
		const c = this.sideCenter(side);
		if (this.activeCount === 1) return c;
		const spread = this.activeCount === 2 ? 1.1 : 1.4;
		const off = (idx - (this.activeCount - 1) / 2) * spread * 2;
		return c.clone().add(new THREE.Vector3(off, 0, side === 0 ? 0 : 0.2));
	}

	private center(slot: SlotKey) {
		const a = this.actors.get(slot);
		const p = this.slotPosition(slot).clone();
		p.y = a ? this.heightOf(a) * 0.55 : 0.8;
		return p;
	}
	private heightOf(a: Actor) { return (a.model.root.userData.h ??= new THREE.Box3().setFromObject(a.model.root, true).getSize(new THREE.Vector3()).y || 1) * a.holder.scale.y; }

	// ------------------------------------------------------------- SceneSink

	/** Removes every Pokémon, prop and weather; cancels animations still in flight. */
	clear() {
		this.gen++;
		for (const slot of [...this.actors.keys()]) this.removeActor(slot);
		for (const k of Object.keys(this.sideProps)) { this.scene.remove(this.sideProps[k]); delete this.sideProps[k]; }
		this.setWeather('', true);
		this.setTerrain('');
		this.camTarget.copy(this.camHome); this.lookTarget.copy(this.camLook);
	}

	async play(batch: SceneBatch): Promise<void> {
		const g = this.gen;
		for (const cmd of batch.commands) {
			if (this.gen !== g && cmd.t !== 'reset') return; // battle was reset or left meanwhile
			try {
				await this.handle(cmd, batch.instant);
			} catch (e) {
				console.error('[ps3d] command failed', cmd, e);
			}
		}
	}

	private wait(ms: number, instant: boolean) {
		if (instant || ms <= 0) return Promise.resolve();
		return new Promise<void>(r => setTimeout(r, ms / this.speed));
	}

	private async handle(c: SceneCommand, instant: boolean): Promise<void> {
		switch (c.t) {
		case 'reset':
			this.clear();
			return;
		case 'field': this.activeCount = c.activeCount; return;
		case 'teamPreview': return;
		case 'summon': {
			const existing = this.actors.get(c.mon.slot);
			if (existing && existing.view.speciesForme === c.mon.speciesForme && !existing.view.fainted && existing.view.name === c.mon.name) {
				existing.view = c.mon; this.hud.update(c.mon); return;
			}
			if (existing) this.removeActor(c.mon.slot);
			const actor = await this.spawn(c.mon);
			if (!actor || instant || c.how === 'instant') return;
			// throw-in: red flash, grow from a point
			void this.fx.sphere(actor.holder.position.clone().setY(0.6), 0xff6666, 0.9, 0.35, 0.6);
			await this.tween(0.45, k => actor.holder.scale.setScalar(actor.baseScale * easeOutBack(k)));
			this.playRole(actor, 'entry', false);
			return;
		}
		case 'unsummon': {
			const a = this.actors.get(c.slot);
			if (!a) return;
			if (!instant && c.how !== 'instant') {
				void this.fx.sphere(a.holder.position.clone().setY(0.6), 0xff6666, 0.8, 0.3, 0.5);
				await this.tween(0.3, k => a.holder.scale.setScalar(a.baseScale * (1 - k)));
			}
			this.removeActor(c.slot);
			return;
		}
		case 'faint': {
			const a = this.actors.get(c.slot);
			if (!a) return;
			a.view = { ...a.view, fainted: true, hp: 0 };
			this.hud.update(a.view);
			if (!instant) {
				const dur = this.playRole(a, 'faint', true);
				if (dur) await this.wait(Math.min(dur, 1.6) * 1000, false);
				const y0 = a.holder.position.y;
				await this.tween(0.6, k => { a.holder.position.y = y0 - k * 1.2; setOpacity(a.model.root, 1 - k); });
			}
			this.removeActor(c.slot);
			return;
		}
		case 'statbar': case 'damage': case 'heal': {
			const a = this.actors.get(c.t === 'statbar' ? c.mon.slot : c.slot);
			if (!a) return;
			a.view = c.mon;
			this.hud.update(c.mon, !instant);
			if (instant) return;
			if (c.t === 'damage') {
				this.playRole(a, 'damage', false);
				await this.flinch(a);
			} else if (c.t === 'heal') {
				await this.fx.burst(this.center(a.view.slot).setY(0.3), 0x7dff7d, 30, 0.8, 0.8, 1);
			}
			return;
		}
		case 'move': return instant ? undefined : this.playMove(c.move.id, c.attacker, c.targets);
		case 'prepare': {
			if (instant) return;
			const a = this.actors.get(c.attacker);
			if (!a) return;
			const spec = this.spec(c.move.id);
			this.playRole(a, 'charge', false);
			await this.fx.playArchetype('charge', spec, this.center(c.attacker), [], this.slotPosition(c.attacker));
			return;
		}
		case 'other': case 'statusAnim': {
			if (instant) return;
			const slots = c.participants;
			const a = OTHER_EFFECTS[c.id];
			if (!a || !slots.length) return;
			const spec = { ...this.spec('tackle'), colors: c.id === 'terastallize' ? [0x7fd8ff, 0xffffff] as [number, number] : this.statusColors(c.id) };
			await this.fx.playArchetype(a, spec, this.center(slots[0]), slots.slice(1).map(s => this.center(s)), this.slotPosition(slots[0]));
			return;
		}
		case 'residual': {
			if (instant) return;
			await this.fx.burst(this.center(c.slot), this.statusColors(c.id)[0], 20, 0.6, 0.6, 0.4);
			return;
		}
		case 'result': {
			if (instant) return;
			const a = this.actors.get(c.slot);
			const pos = this.center(c.slot).add(new THREE.Vector3(0, a ? this.heightOf(a) * 0.6 : 1, 0));
			const col = c.kind === 'bad' ? '#ff6b6b' : c.kind === 'good' ? '#7dff7d' : '#ffffff';
			if (/critical/i.test(c.text)) { this.fx.shake(0.25, 0.4); this.flash(0xffffff, 0.15); }
			if (/super.effective/i.test(c.text)) void this.fx.burst(this.center(c.slot), 0xffee66, 40, 1.4, 0.5);
			void this.fx.text(pos, c.text, col);
			await this.wait(250, false);
			return;
		}
		case 'typeChange': case 'ability': {
			if (instant) return;
			const pos = this.center(c.slot).add(new THREE.Vector3(0, 1.4, 0));
			void this.fx.text(pos, c.t === 'ability' ? c.text : c.types, '#ffe680', 1.2);
			return;
		}
		case 'transform': {
			const old = this.actors.get(c.mon.slot);
			if (!instant && old) await this.fx.sphere(old.holder.position.clone().setY(0.8), c.mon.terastallized ? 0x7fd8ff : 0xffffff, 1.4, 0.5, 0.3);
			if (old) this.removeActor(c.mon.slot);
			const a = await this.spawn(c.mon);
			if (!a) return;
			if (c.mon.terastallized) tintCrystal(a.model.root, c.mon.terastallized);
			if (!instant) this.playRole(a, c.mon.speciesId.includes('mega') ? 'mega' : 'roar', false);
			return;
		}
		case 'effect': {
			const a = this.actors.get(c.slot);
			if (!a) return;
			if (c.id === 'substitute') this.setSubstitute(a, c.on);
			if (c.id === 'dynamax') this.applyDynamax(a, c.on);
			return;
		}
		case 'clearEffects': {
			const a = this.actors.get(c.slot);
			if (a) { this.setSubstitute(a, false); }
			return;
		}
		case 'sideCondition': this.setSideCondition(c.far ? 1 : 0, c.id, c.on); return;
		case 'weather': this.setWeather(c.weather, instant); this.setTerrain(c.terrain); return;
		case 'turn': this.camTarget.copy(this.camHome); this.lookTarget.copy(this.camLook); this.hud.turn(c.turn); return;
		case 'message': return;
		case 'log': this.o.onLog?.(c.args, c.kwArgs); return;
		case 'wait': return this.wait(c.ms, instant);
		}
	}

	// ----------------------------------------------------------------- moves

	private spec(moveid: string): EffectSpec {
		const m = this.o.dex.moves.get(moveid);
		return effectForMove({ ...m, flags: m.flags || {} });
	}

	private statusColors(id: string): [number, number] {
		const map: Record<string, [number, number]> = {
			brn: [0xff7a1a, 0xffd23f], psn: [0xa040c0, 0xe0a0ff], tox: [0xa040c0, 0xe0a0ff], par: [0xffe23b, 0xffffff],
			slp: [0xa8c8ff, 0xffffff], frz: [0x9fe8ff, 0xffffff], confused: [0xffe680, 0xffffff], attracted: [0xff7ab8, 0xffffff],
			cursed: [0x6a4ea0, 0x2a1840], leech: [0x5fd35f, 0xc8f7a0], megaevo: [0xff9ee0, 0x9fd0ff], dynamax: [0xff3050, 0xff9090],
			zpower: [0xffe680, 0xffffff],
		};
		return map[id] || [0xffffff, 0xcccccc];
	}

	private async playMove(moveid: string, attacker: SlotKey, targets: SlotKey[]) {
		const a = this.actors.get(attacker);
		if (!a) return;
		const spec = this.spec(moveid);
		const tPos = targets.filter(t => this.actors.has(t)).map(t => this.center(t));
		const from = this.center(attacker).add(new THREE.Vector3(0, 0.2, 0));
		const user = this.slotPosition(attacker);
		if (this.cinematic && (spec.intensity >= 1.2 || spec.charges)) {
			// Gentle framing: favour the attacker's side but keep both Pokémon in shot.
			if (this.isFar(attacker)) { this.camTarget.set(3.2, 3.2, 8.4); this.lookTarget.set(-0.6, 1.0, -2.0); }
			else { this.camTarget.set(6.2, 3.2, 8.6); this.lookTarget.set(-0.2, 1.0, -1.4); }
		}
		void this.fx.text(from.clone().add(new THREE.Vector3(0, 1.2, 0)), this.o.dex.moves.get(moveid).name, '#ffffff', 1.1);
		const bodyDur = this.playRole(a, spec.bodyClip === 'status' ? 'roar' : spec.bodyClip, false);
		const isContact = ['contact', 'multiContact', 'bite', 'slash'].includes(spec.archetype);
		if (isContact && tPos[0]) {
			const hits = spec.archetype === 'multiContact' ? 3 : 1;
			const home = a.holder.position.clone();
			const dest = home.clone().lerp(tPos[0].clone().setY(home.y), 0.45);
			await this.tween(0.25, k => a.holder.position.lerpVectors(home, dest, easeInOut(k)));
			for (let i = 0; i < hits; i++) {
				await this.fx.playArchetype(spec.archetype, spec, from, tPos, user);
				if (hits > 1) await this.tween(0.1, k => a.holder.position.lerpVectors(dest, home, 0.2 * Math.sin(k * Math.PI)));
			}
			await this.tween(0.25, k => a.holder.position.lerpVectors(dest, home, easeInOut(k)));
		} else {
			await this.wait(Math.min(bodyDur || 0.25, 0.4) * 1000, false);
			await this.fx.playArchetype(spec.archetype, spec, from, tPos, user);
		}
		if (spec.shake) this.fx.shake(0.15 * spec.intensity, 0.4);
		this.camTarget.copy(this.camHome); this.lookTarget.copy(this.camLook);
	}

	// ---------------------------------------------------------------- actors

	private async spawn(view: MonView): Promise<Actor | null> {
		const g = this.gen;
		const sp = this.o.dex.species.get(view.speciesForme);
		const model = await this.loader.load({ ...view, types: sp.types, heightm: sp.heightm });
		// A reset happened while the model was loading, or another model already took the slot.
		if (g !== this.gen) { if (model.placeholder) disposeTree(model.root); return null; }
		if (this.actors.has(view.slot)) this.removeActor(view.slot);
		this.o.onModelResolved?.(view.slot, model.resolved);
		this.loader.pin(model.resolved.key);
		const holder = new THREE.Group();
		holder.add(model.root);
		if (view.far) this.farSides.add(view.slot.slice(0, 2)); else this.farSides.delete(view.slot.slice(0, 2));
		holder.position.copy(this.slotPosition(view.slot));
		holder.position.y = 0.12; // stand on top of the platform
		model.root.userData.baseY = model.root.position.y;
		if (view.far) this.farSides.add(view.slot.slice(0, 2)); else this.farSides.delete(view.slot.slice(0, 2));
		const opp = this.sideCenter(view.far ? 0 : 1);
		holder.lookAt(opp.x, 0, opp.z);
		const actor: Actor = { view, holder, model, mixer: null, idle: null, sub: null, baseScale: view.dynamaxed ? 2.2 : 1, bob: Math.random() * 10 };
		holder.scale.setScalar(actor.baseScale);
		if (model.clips.length && QUALITY[this.quality].skeletalAnimation) {
			actor.mixer = new THREE.AnimationMixer(model.root);
			// Many packs name their only loop generically ("ArmatureAction", "Take 001"…):
			// fall back to it as the idle when no clip is recognisably an idle.
			const idleName = model.roles.idle?.[0] ?? (model.clips.length === 1 ? model.clips[0].name : model.roles.other?.[0]);
			const clip = idleName ? model.clips.find(c => c.name === idleName) : null;
			if (clip) { actor.idle = actor.mixer.clipAction(clip); actor.idle.play(); }
			else actor.mixer = null; // nothing loopable → procedural idle below
		}
		this.scene.add(holder);
		this.actors.set(view.slot, actor);
		this.hud.add(view);
		return actor;
	}

	private removeActor(slot: SlotKey) {
		const a = this.actors.get(slot);
		if (!a) return;
		this.scene.remove(a.holder);
		a.mixer?.stopAllAction();
		this.loader.unpin(a.model.resolved.key);
		if (a.model.placeholder) disposeTree(a.model.root);
		this.actors.delete(slot);
		this.hud.remove(slot);
	}

	/** Plays a one-shot clip for a role and cross-fades back to idle. Returns clip duration (s) or 0. */
	private playRole(a: Actor, role: string, hold: boolean): number {
		if (!a.mixer) return 0;
		const name = (a.model.roles as any)[role]?.[0];
		const clip = name && a.model.clips.find(c => c.name === name);
		if (!clip) return 0;
		const act = a.mixer.clipAction(clip);
		act.reset(); act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true;
		act.timeScale = this.speed;
		if (a.idle) a.idle.crossFadeTo(act, 0.15, false);
		act.play();
		if (!hold && a.idle) {
			const back = () => { a.idle!.reset().play(); act.crossFadeTo(a.idle!, 0.25, false); a.mixer!.removeEventListener('finished', back as any); };
			a.mixer.addEventListener('finished', back as any);
		}
		return clip.duration / this.speed;
	}

	private async flinch(a: Actor) {
		const base = a.holder.position.clone();
		setEmissive(a.model.root, 0xff3333);
		await this.tween(0.3, k => { a.holder.position.x = base.x + Math.sin(k * Math.PI * 6) * 0.08 * (1 - k); });
		setEmissive(a.model.root, 0x000000);
		a.holder.position.copy(base);
	}

	private setSubstitute(a: Actor, on: boolean) {
		if (on && !a.sub) {
			const doll = new THREE.Group();
			const m = new THREE.MeshStandardMaterial({ color: 0xe6d6a8 });
			const body = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.9, 16), m); body.position.y = 0.45;
			const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), m); head.position.y = 1.0;
			doll.add(body, head);
			doll.position.copy(a.holder.position).add(new THREE.Vector3(0, 0, a.view.far ? 1 : -1));
			this.scene.add(doll); a.sub = doll; setOpacity(a.model.root, 0.35);
		} else if (!on && a.sub) {
			this.scene.remove(a.sub); disposeTree(a.sub); a.sub = null; setOpacity(a.model.root, 1);
		}
	}

	private applyDynamax(a: Actor, on: boolean) {
		const target = on ? 2.2 : 1;
		const from = a.baseScale;
		a.baseScale = target;
		void this.tween(0.6, k => a.holder.scale.setScalar(from + (target - from) * k));
		if (on) setEmissive(a.model.root, 0x550011); else setEmissive(a.model.root, 0);
	}

	// ----------------------------------------------------------- field state

	private setSideCondition(side: 0 | 1, id: string, on: boolean) {
		const key = `${side}:${id}`;
		if (!on) { if (this.sideProps[key]) { this.scene.remove(this.sideProps[key]); disposeTree(this.sideProps[key]); delete this.sideProps[key]; } return; }
		if (this.sideProps[key]) return;
		const c = this.sideCenter(side);
		const g = new THREE.Group();
		const add = (geo: THREE.BufferGeometry, color: number, n: number, y: number, opacity = 1) => {
			for (let i = 0; i < n; i++) {
				const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, transparent: opacity < 1, opacity }));
				const r = 1.2 + Math.random() * 0.7, th = (i / n) * Math.PI * 2;
				m.position.set(c.x + Math.cos(th) * r, y, c.z + Math.sin(th) * r);
				m.rotation.set(Math.random(), Math.random(), Math.random());
				g.add(m);
			}
		};
		if (id === 'stealthrock') add(new THREE.OctahedronGeometry(0.22), 0xb8a038, 6, 0.6);
		else if (id === 'spikes') add(new THREE.ConeGeometry(0.08, 0.3, 6), 0x777777, 10, 0.15);
		else if (id === 'toxicspikes') add(new THREE.ConeGeometry(0.08, 0.3, 6), 0xa040c0, 10, 0.15);
		else if (id === 'stickyweb') add(new THREE.RingGeometry(0.3, 0.33, 12), 0xffffff, 4, 0.14, 0.6);
		else if (['reflect', 'lightscreen', 'auroraveil', 'safeguard', 'mist'].includes(id)) {
			const color = id === 'reflect' ? 0xffb0e0 : id === 'lightscreen' ? 0xffe680 : 0x9fe8ff;
			const wall = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
			wall.position.set(c.x, 1.1, c.z + (side === 0 ? -1.8 : 1.8));
			g.add(wall);
		} else return;
		this.scene.add(g);
		this.sideProps[key] = g;
	}

	private setWeather(w: string, _instant: boolean) {
		if (this.weatherFx) { this.scene.remove(this.weatherFx); this.weatherFx.geometry.dispose(); (this.weatherFx.material as THREE.Material).dispose(); this.weatherFx = null; }
		this.weatherKind = w;
		const id = w.toLowerCase().replace(/[^a-z]/g, '');
		this.sun.intensity = id.includes('sun') ? 3.6 : id ? 1.4 : 2.2;
		const conf: Record<string, [number, number, number]> = { // color, size, fall speed
			raindance: [0x9fc8ff, 0.06, 14], primordialsea: [0x7fa8ff, 0.07, 18], sandstorm: [0xd8b878, 0.07, 3],
			hail: [0xffffff, 0.1, 6], snow: [0xffffff, 0.09, 1.5], snowscape: [0xffffff, 0.09, 1.5],
			sunnyday: [0xffe68a, 0.05, -0.5], desolateland: [0xff8a4a, 0.07, -1], deltastream: [0xc8f0ff, 0.05, 4],
		};
		const cf = conf[id];
		if (!cf) return;
		const n = QUALITY[this.quality].weatherParticles;
		const pos = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 20, Math.random() * 10, (Math.random() - 0.5) * 16 - 1], i * 3);
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		this.weatherFx = new THREE.Points(geo, new THREE.PointsMaterial({ color: cf[0], size: cf[1], transparent: true, opacity: 0.8, depthWrite: false }));
		(this.weatherFx as any).fall = cf[2];
		(this.weatherFx as any).drift = id === 'sandstorm' || id === 'deltastream' ? 5 : 0;
		this.scene.add(this.weatherFx);
	}

	private setTerrain(t: string) {
		const colors: Record<string, number> = { electricterrain: 0xe8e070, grassyterrain: 0x4fbf4f, mistyterrain: 0xf0b8e8, psychicterrain: 0xc070e0 };
		const base = new THREE.Color((this.ground.material as THREE.MeshStandardMaterial).userData.base ?? (this.ground.material as THREE.MeshStandardMaterial).color.getHex());
		(this.ground.material as THREE.MeshStandardMaterial).userData.base = base.getHex();
		(this.ground.material as THREE.MeshStandardMaterial).color.set(colors[t] ? base.clone().lerp(new THREE.Color(colors[t]), 0.55) : base);
	}

	private flash(color: number, dur: number) {
		const el = document.createElement('div');
		el.style.cssText = `position:absolute;inset:0;background:#${color.toString(16).padStart(6, '0')};opacity:.7;pointer-events:none;transition:opacity ${dur}s`;
		this.o.hudRoot.appendChild(el);
		requestAnimationFrame(() => { el.style.opacity = '0'; });
		setTimeout(() => el.remove(), dur * 1000 + 100);
	}

	// ----------------------------------------------------------- frame loop

	private tween(sec: number, fn: (k: number) => void): Promise<void> {
		const dur = sec / this.speed;
		const t0 = performance.now();
		return new Promise(res => {
			const step = () => {
				const k = Math.min(1, (performance.now() - t0) / 1000 / dur);
				fn(k);
				if (k < 1) requestAnimationFrame(step); else res();
			};
			step();
		});
	}

	private frame(t: number) {
		const cap = QUALITY[this.quality].fpsCap;
		if (t - this.lastFrame < 1000 / cap - 1) return;
		this.lastFrame = t;
		this.timer.update(t);
		const dt = Math.min(0.05, this.timer.getDelta());
		for (const a of this.actors.values()) {
			if (a.mixer) a.mixer.update(dt * this.speed);
			else {
				// Procedural idle: gentle breathing bob ON TOP of the model's grounding offset.
				a.bob += dt * 2.2;
				a.model.root.position.y = (a.model.root.userData.baseY ?? 0) + (Math.sin(a.bob) + 1) * 0.03;
				a.model.root.rotation.z = Math.sin(a.bob * 0.5) * 0.02;
			}
		}
		if (this.weatherFx) {
			const p = this.weatherFx.geometry.attributes.position as THREE.BufferAttribute;
			const fall = (this.weatherFx as any).fall, drift = (this.weatherFx as any).drift;
			for (let i = 0; i < p.count; i++) {
				let y = p.getY(i) - fall * dt, x = p.getX(i) + drift * dt;
				if (y < 0) y += 10; if (y > 10) y -= 10; if (x > 10) x -= 20;
				p.setXY(i, x, y);
			}
			p.needsUpdate = true;
		}
		const shake = this.fx.update(dt);
		this.camera.position.lerp(this.camTarget, 1 - Math.pow(0.15, dt)).add(shake);
		const look = new THREE.Vector3().copy(this.lookTarget);
		this.camera.lookAt(look);
		this.renderer.render(this.scene, this.camera);
	}

	resize() {
		const c = this.o.canvas;
		const w = c.clientWidth || c.parentElement?.clientWidth || 800, h = c.clientHeight || c.parentElement?.clientHeight || 450;
		this.renderer.setSize(w, h, false);
		this.camera.aspect = w / h;
		// Portrait: pull camera back so both sides fit.
		const portrait = h > w;
		this.camHome.set(portrait ? 6.5 : 5.2, portrait ? 5 : 3.6, portrait ? 12.5 : 9.4);
		this.camTarget.copy(this.camHome);
		this.camera.fov = portrait ? 55 : 42;
		this.camera.updateProjectionMatrix();
	}

	dispose() {
		this.renderer.setAnimationLoop(null);
		for (const s of [...this.actors.keys()]) this.removeActor(s);
		this.renderer.dispose();
	}
}

function easeOutBack(k: number) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); }
function easeInOut(k: number) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }

function eachMaterial(o: THREE.Object3D, fn: (m: THREE.Material & { emissive?: THREE.Color; opacity: number; transparent: boolean }) => void) {
	o.traverse(n => {
		const m = (n as THREE.Mesh).material as any;
		if (!m) return;
		for (const x of Array.isArray(m) ? m : [m]) fn(x);
	});
}
function setOpacity(o: THREE.Object3D, v: number) { eachMaterial(o, m => { m.transparent = v < 1; m.opacity = v; }); }
function setEmissive(o: THREE.Object3D, hex: number) { eachMaterial(o, m => { if (m.emissive) m.emissive.setHex(hex); }); }
function tintCrystal(o: THREE.Object3D, _type: string) { eachMaterial(o, m => { if (m.emissive) m.emissive.setHex(0x1a3a4a); }); }
