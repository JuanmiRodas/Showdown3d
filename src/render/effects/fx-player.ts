/**
 * Three.js implementation of the move-effect archetypes (procedural, no
 * external assets). Each `play*` returns a promise that resolves when the
 * visible part of the effect has finished, so the battle can pace itself.
 */
import * as THREE from 'three';
import type { EffectArchetype, EffectSpec } from './move-effects';

interface Live { obj: THREE.Object3D; t: number; life: number; update: (k: number, dt: number) => void; done?: () => void }

export class FxPlayer {
	private live: Live[] = [];
	private shakeT = 0;
	private shakeAmp = 0;
	speed = 1;
	particleScale = 1;

	constructor(private scene: THREE.Scene) {}

	/** Advance all effects; returns a camera offset for screen shake. */
	update(dt: number): THREE.Vector3 {
		dt *= this.speed;
		for (let i = this.live.length - 1; i >= 0; i--) {
			const l = this.live[i];
			l.t += dt;
			const k = Math.min(1, l.t / l.life);
			l.update(k, dt);
			if (k >= 1) {
				this.scene.remove(l.obj);
				l.obj.traverse(o => { (o as any).geometry?.dispose?.(); (o as any).material?.dispose?.(); });
				this.live.splice(i, 1);
				l.done?.();
			}
		}
		const off = new THREE.Vector3();
		if (this.shakeT > 0) {
			this.shakeT -= dt;
			const a = this.shakeAmp * Math.max(0, this.shakeT);
			off.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, 0);
		}
		return off;
	}

	shake(amp = 0.25, dur = 0.5) { this.shakeT = dur; this.shakeAmp = amp / dur; }

	private add(obj: THREE.Object3D, life: number, update: Live['update']): Promise<void> {
		this.scene.add(obj);
		return new Promise(res => this.live.push({ obj, t: 0, life, update, done: res }));
	}

	private mat(color: number, opacity = 1, additive?: boolean) {
		// Additive blending makes dark colours (Dark/Ghost types) vanish; use normal blending for them.
		if (additive === undefined) additive = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.35;
		const m = new THREE.MeshBasicMaterial({
			color, transparent: true, opacity, depthWrite: false,
			blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
		});
		// Over-bright (HDR) colour on glowing effects: picked up by the bloom pass, clamped otherwise.
		if (additive) m.color.multiplyScalar(2.2);
		return m;
	}

	/** Burst of particles at a point. */
	burst(at: THREE.Vector3, color: number, count = 24, radius = 0.8, life = 0.6, up = 0): Promise<void> {
		const n = Math.max(4, Math.round(count * this.particleScale));
		const geo = new THREE.BufferGeometry();
		const pos = new Float32Array(n * 3);
		const vel: THREE.Vector3[] = [];
		for (let i = 0; i < n; i++) {
			pos.set([at.x, at.y, at.z], i * 3);
			vel.push(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6 - 0.2 + up, Math.random() - 0.5).normalize().multiplyScalar(radius * (0.5 + Math.random())));
		}
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		const m = new THREE.PointsMaterial({ color, size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
		const pts = new THREE.Points(geo, m);
		return this.add(pts, life, (k, dt) => {
			const a = geo.attributes.position as THREE.BufferAttribute;
			for (let i = 0; i < n; i++) {
				a.setXYZ(i, a.getX(i) + vel[i].x * dt / life, a.getY(i) + vel[i].y * dt / life, a.getZ(i) + vel[i].z * dt / life);
			}
			a.needsUpdate = true;
			m.opacity = 1 - k;
		});
	}

	orb(from: THREE.Vector3, to: THREE.Vector3, color: number, size = 0.25, life = 0.5, trail = true): Promise<void> {
		const s = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), this.mat(color));
		const glow = new THREE.Mesh(new THREE.SphereGeometry(size * 1.8, 12, 8), this.mat(color, 0.35));
		s.add(glow);
		let acc = 0;
		return this.add(s, life, (k, dt) => {
			s.position.lerpVectors(from, to, k).add(new THREE.Vector3(0, Math.sin(k * Math.PI) * 0.4, 0));
			acc += dt;
			if (trail && acc > 0.04) { acc = 0; void this.burst(s.position.clone(), color, 3, 0.15, 0.25); }
		});
	}

	beam(from: THREE.Vector3, to: THREE.Vector3, color: number, width = 0.18, life = 0.7): Promise<void> {
		const len = from.distanceTo(to);
		const geo = new THREE.CylinderGeometry(width, width, 1, 12, 1, true);
		geo.translate(0, 0.5, 0); geo.rotateX(Math.PI / 2);
		const m = new THREE.Mesh(geo, this.mat(color, 0.9));
		const core = new THREE.Mesh(geo.clone(), this.mat(0xffffff, 0.8));
		core.scale.set(0.4, 0.4, 1); m.add(core);
		m.position.copy(from); m.lookAt(to);
		return this.add(m, life, k => {
			const grow = Math.min(1, k * 3);
			m.scale.set(1 + Math.sin(k * 40) * 0.1, 1 + Math.sin(k * 40) * 0.1, len * grow);
			(m.material as THREE.MeshBasicMaterial).opacity = k > 0.8 ? (1 - k) * 4.5 : 0.9;
		});
	}

	stream(from: THREE.Vector3, to: THREE.Vector3, color: number, color2: number, life = 0.9): Promise<void> {
		const ps: Promise<void>[] = [];
		const n = Math.round(14 * Math.max(0.5, this.particleScale));
		for (let i = 0; i < n; i++) {
			const delay = (i / n) * life * 0.6;
			ps.push(new Promise(r => setTimeout(r, (delay * 1000) / this.speed)).then(() =>
				this.orb(from, to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, Math.random() * 0.3, 0)), i % 2 ? color : color2, 0.12 + Math.random() * 0.1, life * 0.45, false)));
		}
		return Promise.all(ps).then(() => this.burst(to, color, 30, 1, 0.5));
	}

	bolt(from: THREE.Vector3, to: THREE.Vector3, color: number, life = 0.5): Promise<void> {
		const pts: THREE.Vector3[] = [];
		const top = to.clone().add(new THREE.Vector3(0, 4, 0));
		const start = from.y > 0 ? from.clone() : top;
		for (let i = 0; i <= 10; i++) {
			const p = start.clone().lerp(to, i / 10);
			if (i && i < 10) p.add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5));
			pts.push(p);
		}
		const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending }));
		void this.burst(to, color, 30, 1.2, 0.5);
		return this.add(line, life, k => { (line.material as THREE.LineBasicMaterial).opacity = Math.random() > 0.3 ? 1 - k : 0.1; });
	}

	ring(at: THREE.Vector3, color: number, maxR = 3, life = 0.7, vertical = false): Promise<void> {
		const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 8, 48), this.mat(color, 0.9));
		m.position.copy(at);
		if (!vertical) m.rotation.x = Math.PI / 2;
		return this.add(m, life, k => { m.scale.setScalar(0.1 + k * maxR); (m.material as THREE.MeshBasicMaterial).opacity = 1 - k; });
	}

	sphere(at: THREE.Vector3, color: number, r = 1, life = 0.8, opacity = 0.35): Promise<void> {
		const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), this.mat(color, opacity));
		m.position.copy(at);
		return this.add(m, life, k => { m.scale.setScalar(r * Math.min(1, k * 4)); (m.material as THREE.MeshBasicMaterial).opacity = opacity * (k > 0.7 ? (1 - k) / 0.3 : 1); });
	}

	rain(at: THREE.Vector3, color: number, life = 0.8): Promise<void> {
		const ps: Promise<void>[] = [];
		for (let i = 0; i < 6; i++) {
			const box = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18 + Math.random() * 0.12), new THREE.MeshStandardMaterial({ color }));
			const sx = at.x + (Math.random() - 0.5) * 1.6, sz = at.z + (Math.random() - 0.5) * 1.2;
			const d = Math.random() * 0.3;
			ps.push(this.add(box, life, k => {
				const kk = Math.max(0, (k - d) / (1 - d));
				box.position.set(sx, at.y + 4 * (1 - kk * kk), sz);
				box.rotation.x += 0.2;
			}));
		}
		return Promise.all(ps).then(() => { void this.burst(at, color, 20, 1, 0.4); });
	}

	arrows(at: THREE.Vector3, up: boolean, life = 0.9): Promise<void> {
		const color = up ? 0x3b8bff : 0xff4040;
		const ps: Promise<void>[] = [];
		for (let i = 0; i < 6; i++) {
			const cone = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 8), this.mat(color, 0.9));
			if (!up) cone.rotation.z = Math.PI;
			const x = at.x + (Math.random() - 0.5), z = at.z + (Math.random() - 0.5) * 0.6, d = Math.random() * 0.3;
			ps.push(this.add(cone, life, k => {
				const kk = Math.max(0, k - d);
				cone.position.set(x, at.y + (up ? kk * 1.6 : 1.6 - kk * 1.6), z);
				(cone.material as THREE.MeshBasicMaterial).opacity = 1 - k;
			}));
		}
		return Promise.all(ps).then(() => {});
	}

	slash(at: THREE.Vector3, color: number, life = 0.35): Promise<void> {
		const geo = new THREE.RingGeometry(0.6, 0.72, 32, 1, 0, Math.PI * 0.8);
		const m = new THREE.Mesh(geo, this.mat(color, 1));
		m.position.copy(at); m.rotation.z = -0.6;
		return this.add(m, life, k => { m.rotation.z = -0.6 + k * 2; (m.material as THREE.MeshBasicMaterial).opacity = 1 - k; });
	}

	text(at: THREE.Vector3, msg: string, color = '#fff', life = 1.0): Promise<void> {
		// Engine result strings may contain HTML entities/markup (e.g. "&times;1.5&nbsp;Atk").
		const d = document.createElement('div'); d.innerHTML = msg; msg = d.textContent || '';
		const c = document.createElement('canvas');
		c.width = 512; c.height = 128;
		const ctx = c.getContext('2d')!;
		ctx.font = 'bold 64px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 10;
		ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(msg, 256, 88); ctx.fillStyle = color; ctx.fillText(msg, 256, 88);
		const tex = new THREE.CanvasTexture(c);
		const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
		sp.scale.set(2, 0.5, 1); sp.position.copy(at);
		return this.add(sp, life, k => { sp.position.y = at.y + k * 0.5; sp.material.opacity = k > 0.7 ? (1 - k) / 0.3 : 1; if (k >= 1) tex.dispose(); });
	}

	/**
	 * Plays the projectile/impact part of an archetype. Body motion (lunges,
	 * clips) is the renderer's job; this handles everything that is not the model.
	 */
	async playArchetype(a: EffectArchetype, spec: EffectSpec, from: THREE.Vector3, targets: THREE.Vector3[], user: THREE.Vector3): Promise<void> {
		const [c1, c2] = spec.colors;
		const to = targets[0] || from;
		const all = (fn: (t: THREE.Vector3) => Promise<void>) => Promise.all((targets.length ? targets : [to]).map(fn)).then(() => {});
		switch (a) {
		case 'projectile': return all(t => this.orb(from, t, c1, 0.2 * spec.intensity).then(() => this.burst(t, c2, 30, 1, 0.5)));
		case 'stream': return all(t => this.stream(from, t, c1, c2));
		case 'beam': return all(t => this.beam(from, t, c1, 0.12 * spec.intensity + 0.06).then(() => this.burst(t, c2, 40, 1.4, 0.5)));
		case 'bolt': return all(t => this.bolt(from, t, c1));
		case 'wave': return Promise.all([this.ring(from, c1, 4, 0.8, true), this.ring(from, c2, 6, 1, false)]).then(() => {});
		case 'quake': this.shake(0.35, 0.9); return Promise.all([this.ring(new THREE.Vector3(user.x, 0.05, user.z), c2, 9, 1), this.burst(to, c1, 40, 1.5, 0.8, 0.5)]).then(() => {});
		case 'eruption': this.shake(0.3, 0.6); return this.sphere(user.clone().setY(0.8), c1, 3, 0.8, 0.5).then(() => {});
		case 'rain': return all(t => this.rain(t, c1));
		case 'contact': case 'multiContact': return all(t => this.burst(t, c1, 18, 0.7, 0.35));
		case 'bite': return all(t => this.slash(t, c1).then(() => this.burst(t, c2, 16, 0.6, 0.3)));
		case 'slash': return all(t => this.slash(t, c1));
		case 'heal': return this.burst(user.clone().setY(0.3), 0x7dff7d, 40, 0.9, 1.0, 1.2);
		case 'statUp': return this.arrows(user, true);
		case 'statDown': return all(t => this.arrows(t, false));
		case 'statusInflict': return all(t => this.burst(t, c1, 40, 0.9, 0.9, 0.3));
		case 'protect': return this.sphere(user.clone().setY(0.8), 0x9fe8ff, 1.3, 0.9, 0.3);
		case 'hazard': return all(t => this.rain(t.clone().setY(0.2), c1, 0.6));
		case 'fieldEffect': return this.ring(new THREE.Vector3(0, 0.05, 0), c1, 12, 1.2);
		case 'selfAura': return this.sphere(user.clone().setY(0.8), c1, 1.1, 0.8, 0.4);
		case 'charge': return this.sphere(user.clone().setY(0.8), c1, 0.7, 1.0, 0.6);
		}
	}
}
