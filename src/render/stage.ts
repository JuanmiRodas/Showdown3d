/**
 * Procedural battlefields: sky, lighting, textured ground, platforms and
 * scenery for each environment. No external assets.
 */
import * as THREE from 'three';

export type EnvironmentName = 'meadow' | 'beach' | 'cave' | 'night' | 'stadium' | 'snow' | 'desert';
export const ENVIRONMENT_NAMES: EnvironmentName[] = ['meadow', 'beach', 'cave', 'night', 'stadium', 'snow', 'desert'];

interface EnvDef {
	sky: [number, number];
	fog: number;
	fogNear: number;
	ground: number;
	groundVariance: number;
	pad: number;
	padRing: number;
	hemi: [number, number, number]; // sky colour, ground colour, intensity
	sun: [number, number];          // colour, intensity
}

const ENV: Record<EnvironmentName, EnvDef> = {
	meadow: { sky: [0x6fb4ff, 0xe6f4ff], fog: 0xcfe6ff, fogNear: 28, ground: 0x6aa84f, groundVariance: 0.12, pad: 0xd8e8b0, padRing: 0xa8c070, hemi: [0xffffff, 0x445533, 1.3], sun: [0xfff4e0, 2.4] },
	beach: { sky: [0x4fc3ff, 0xfff3d6], fog: 0xe0f2ff, fogNear: 30, ground: 0xe8d39a, groundVariance: 0.08, pad: 0xf7ebc4, padRing: 0xd8c08a, hemi: [0xffffff, 0x887755, 1.4], sun: [0xfff0d0, 2.6] },
	cave: { sky: [0x1a1720, 0x302a38], fog: 0x221e28, fogNear: 10, ground: 0x5a4c40, groundVariance: 0.18, pad: 0x8a7a66, padRing: 0x6a5c4c, hemi: [0x9a90b0, 0x2a2018, 0.8], sun: [0xffd8a8, 1.4] },
	night: { sky: [0x081430, 0x23365e], fog: 0x15213e, fogNear: 18, ground: 0x2e4a3a, groundVariance: 0.12, pad: 0x6a8a76, padRing: 0x4a6a56, hemi: [0x8aa0ff, 0x202a30, 0.9], sun: [0xb0c4ff, 1.2] },
	stadium: { sky: [0x7f93b8, 0xe0e6f0], fog: 0xd8dee8, fogNear: 30, ground: 0x5c9a4a, groundVariance: 0.05, pad: 0xe8ecf2, padRing: 0xc03a3a, hemi: [0xffffff, 0x556655, 1.4], sun: [0xffffff, 2.6] },
	snow: { sky: [0x9fb8d8, 0xf2f6fa], fog: 0xe8eef5, fogNear: 22, ground: 0xeef3f8, groundVariance: 0.05, pad: 0xd8e4f0, padRing: 0x9fb8d0, hemi: [0xffffff, 0x8899aa, 1.3], sun: [0xf0f4ff, 2.2] },
	desert: { sky: [0x6fb0e8, 0xffe8c0], fog: 0xf5e2c0, fogNear: 26, ground: 0xd9b26f, groundVariance: 0.1, pad: 0xecd29a, padRing: 0xb88a4a, hemi: [0xffffff, 0x886644, 1.4], sun: [0xffe2b0, 2.8] },
};

/** Seeded RNG so a battle always gets the same scenery. */
function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

export function pickEnvironment(key: string): EnvironmentName {
	let h = 0;
	for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
	return ENVIRONMENT_NAMES[Math.abs(h) % ENVIRONMENT_NAMES.length];
}

export class Stage {
	readonly group = new THREE.Group();
	ground!: THREE.Mesh;
	sun!: THREE.DirectionalLight;
	sunBase = 2.4;
	env: EnvironmentName = 'meadow';

	constructor(private scene: THREE.Scene, private shadows: boolean, private shadowMapSize: number,
		private sideCenter: (s: 0 | 1) => THREE.Vector3) {
		scene.add(this.group);
	}

	build(env: EnvironmentName, detail = 1) {
		this.clear();
		this.env = env;
		const e = ENV[env];
		const r = rng(env.length * 7919 + 17);
		const add = (o: THREE.Object3D) => { this.group.add(o); return o; };

		// sky + fog
		add(new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), new THREE.ShaderMaterial({
			side: THREE.BackSide, depthWrite: false, fog: false,
			uniforms: { a: { value: new THREE.Color(e.sky[0]) }, b: { value: new THREE.Color(e.sky[1]) } },
			vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
			fragmentShader: 'uniform vec3 a; uniform vec3 b; varying vec3 p; void main(){ gl_FragColor = vec4(mix(b,a,clamp(p.y*1.6,0.,1.)),1.); }',
		})));
		this.scene.fog = new THREE.Fog(e.fog, e.fogNear, 85);

		// lights
		add(new THREE.HemisphereLight(e.hemi[0], e.hemi[1], e.hemi[2]));
		this.sun = add(new THREE.DirectionalLight(e.sun[0], e.sun[1])) as THREE.DirectionalLight;
		this.sunBase = e.sun[1];
		this.sun.position.set(6, 12, 6);
		this.sun.castShadow = this.shadows;
		this.sun.shadow.mapSize.setScalar(this.shadowMapSize);
		Object.assign(this.sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
		this.sun.shadow.bias = -0.0005;

		// textured ground
		const tex = noiseTexture(e.ground, e.groundVariance, env === 'stadium');
		tex.repeat.set(env === 'stadium' ? 1 : 10, env === 'stadium' ? 1 : 10);
		this.ground = add(new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 1 }))) as THREE.Mesh;
		this.ground.rotation.x = -Math.PI / 2;
		this.ground.receiveShadow = true;

		// platforms
		for (const side of [0, 1] as const) {
			const c = this.sideCenter(side);
			const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.12, 48), new THREE.MeshStandardMaterial({ color: e.pad, roughness: 0.9 }));
			pad.position.set(c.x, 0.06, c.z); pad.receiveShadow = true;
			const ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.05, 8, 64), new THREE.MeshStandardMaterial({ color: e.padRing, roughness: 0.7 }));
			ring.rotation.x = Math.PI / 2; ring.position.set(c.x, 0.125, c.z);
			add(pad); add(ring);
		}

		// scenery (count scales with quality)
		const n = Math.round(detail * 1);
		// Keep scenery out of the camera's line of sight: the camera sits around
		// (1, 4, 13) looking at the field centre, and portrait/doubles pull it further back.
		const cam = new THREE.Vector2(1.5, 17), centre = new THREE.Vector2(0, -1);
		const blocksView = (x: number, z: number) => {
			const p = new THREE.Vector2(x, z), d = cam.clone().sub(centre);
			const k = THREE.MathUtils.clamp(p.clone().sub(centre).dot(d) / d.lengthSq(), 0, 1.4);
			return p.distanceTo(centre.clone().add(d.multiplyScalar(k))) < 8.5;
		};
		const ringPos = (minR: number, maxR: number) => {
			for (let tries = 0; ; tries++) {
				const th = r() * Math.PI * 2, rad = minR + r() * (maxR - minR);
				const x = Math.cos(th) * rad, z = Math.sin(th) * rad - 1;
				if (!blocksView(x, z) || tries > 20) return new THREE.Vector3(x, blocksView(x, z) ? -50 : 0, z);
			}
		};
		const std = (color: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
		switch (env) {
		case 'meadow': case 'night': {
			const leaf = std(env === 'night' ? 0x1e3a2a : 0x3f8a3a), trunk = std(0x6a4a2a);
			for (let i = 0; i < 40 * n; i++) {
				const p = ringPos(13, 40), s = 0.8 + r() * 1.6;
				const t = new THREE.Group();
				const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.18 * s, 1.2 * s, 6), trunk); tr.position.y = 0.6 * s;
				const cr = new THREE.Mesh(new THREE.ConeGeometry(0.9 * s, 2.4 * s, 7), leaf); cr.position.y = 2.2 * s;
				t.add(tr, cr); t.position.copy(p); add(t);
			}
			for (let i = 0; i < 30 * n; i++) {
				const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4 + r() * 0.5, 0), std(env === 'night' ? 0x24402e : 0x4e9a3e));
				b.position.copy(ringPos(8, 30)); b.position.y = 0.2; add(b);
			}
			if (env === 'night') {
				const moon = new THREE.Mesh(new THREE.SphereGeometry(3, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf4f0d8, fog: false }));
				moon.position.set(-30, 38, -60); add(moon);
				const stars = new Float32Array(600 * 3);
				for (let i = 0; i < 600; i++) {
					const th = r() * Math.PI * 2, ph = r() * 1.2;
					stars.set([Math.cos(th) * Math.cos(ph) * 85, Math.sin(ph) * 85 + 5, Math.sin(th) * Math.cos(ph) * 85], i * 3);
				}
				const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(stars, 3));
				add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, fog: false })));
			}
			break;
		}
		case 'beach': {
			const water = new THREE.Mesh(new THREE.PlaneGeometry(200, 80), new THREE.MeshStandardMaterial({ color: 0x2a8fd8, roughness: 0.25, metalness: 0.1 }));
			water.rotation.x = -Math.PI / 2; water.position.set(0, 0.03, -52); add(water);
			const trunk = std(0x9a7a4a), leaf = std(0x3c9a4a);
			for (let i = 0; i < 16 * n; i++) {
				const p = ringPos(12, 28); if (p.z < -10) continue;
				const t = new THREE.Group(); const h = 3 + r() * 2;
				const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, h, 6), trunk); tr.position.y = h / 2; tr.rotation.z = (r() - 0.5) * 0.3;
				t.add(tr);
				for (let k = 0; k < 5; k++) {
					const l = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.2, 4), leaf);
					l.position.y = h; l.rotation.set(Math.PI / 2.4, (k / 5) * Math.PI * 2, 0); l.translateY(1); t.add(l);
				}
				t.position.copy(p); add(t);
			}
			break;
		}
		case 'cave': {
			const rock = std(0x4a3e36);
			for (let i = 0; i < 50 * n; i++) {
				const m = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5 + r() * 3.5, 0), rock);
				m.position.copy(ringPos(12, 26)); m.position.y = r() * 2; m.rotation.set(r() * 3, r() * 3, r() * 3); add(m);
			}
			for (let i = 0; i < 30 * n; i++) {
				const s = new THREE.Mesh(new THREE.ConeGeometry(0.3 + r() * 0.4, 1 + r() * 2.5, 6), rock);
				s.position.copy(ringPos(7, 14)); s.position.y = 0.5; add(s);
			}
			const glow = new THREE.PointLight(0x9ad0ff, 8, 18); glow.position.set(-6, 3, -8); add(glow);
			break;
		}
		case 'stadium': {
			const seat = std(0x3a4a6a), seat2 = std(0x8a2a2a);
			for (let k = 0; k < 4; k++) {
				const tier = new THREE.Mesh(new THREE.CylinderGeometry(22 + k * 2.2, 22 + k * 2.2, 1.4, 64, 1, true, 0, Math.PI * 2), k % 2 ? seat : seat2);
				(tier.material as THREE.Material).side = THREE.DoubleSide;
				tier.position.set(0, 0.7 + k * 1.4, -1); add(tier);
			}
			const line = new THREE.Mesh(new THREE.RingGeometry(5.6, 5.75, 64), new THREE.MeshBasicMaterial({ color: 0xffffff }));
			line.rotation.x = -Math.PI / 2; line.position.set(0, 0.02, -0.9); add(line);
			for (const [x, z] of [[-18, -16], [18, -16], [-18, 14], [18, 14]]) {
				const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 16, 6), std(0x888888)); pole.position.set(x, 8, z); add(pole);
				const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 0.4), new THREE.MeshBasicMaterial({ color: 0xffffee })); lamp.position.set(x, 16, z); lamp.lookAt(0, 0, 0); add(lamp);
			}
			break;
		}
		case 'snow': {
			const leaf = std(0x2a5a46), snowcap = std(0xffffff), trunk = std(0x5a4030);
			for (let i = 0; i < 36 * n; i++) {
				const p = ringPos(12, 38), s = 0.9 + r() * 1.4;
				const t = new THREE.Group();
				const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.9 * s, 6), trunk); tr.position.y = 0.45 * s;
				const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.9 * s, 2.2 * s, 7), leaf); c1.position.y = 1.8 * s;
				const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45 * s, 0.8 * s, 7), snowcap); cap.position.y = 2.7 * s;
				t.add(tr, c1, cap); t.position.copy(p); add(t);
			}
			for (let i = 0; i < 20 * n; i++) {
				const m = new THREE.Mesh(new THREE.SphereGeometry(0.6 + r() * 1.2, 10, 8), std(0xf4f8fc));
				m.scale.y = 0.4; m.position.copy(ringPos(8, 30)); add(m);
			}
			break;
		}
		case 'desert': {
			const sand = std(0xd2a560), cactus = std(0x4f8a4a);
			for (let i = 0; i < 14 * n; i++) {
				const d = new THREE.Mesh(new THREE.SphereGeometry(4 + r() * 6, 16, 8), sand);
				d.scale.y = 0.25; d.position.copy(ringPos(18, 42)); add(d);
			}
			for (let i = 0; i < 18 * n; i++) {
				const c = new THREE.Group(); const h = 1.4 + r() * 1.6;
				const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, h, 4, 8), cactus); body.position.y = h / 2 + 0.25;
				const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.6, 4, 8), cactus); arm.position.set(0.4, h * 0.6, 0);
				c.add(body, arm); c.position.copy(ringPos(9, 30)); add(c);
			}
			break;
		}
		}
		this.group.traverse(o => { if ((o as THREE.Mesh).isMesh && o !== this.ground) { o.castShadow = false; o.receiveShadow = false; } });
	}

	setShadows(on: boolean) { this.shadows = on; if (this.sun) this.sun.castShadow = on; }

	clear() {
		this.group.traverse(o => {
			const m = o as THREE.Mesh;
			m.geometry?.dispose();
			const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
			for (const mat of mats) { (mat as THREE.MeshStandardMaterial).map?.dispose(); mat.dispose(); }
		});
		this.group.clear();
	}
}

/** Tileable noise texture (or a mown-stripe pitch for the stadium). */
function noiseTexture(base: number, variance: number, stripes: boolean): THREE.CanvasTexture {
	const size = stripes ? 512 : 128;
	const c = document.createElement('canvas');
	c.width = c.height = size;
	const g = c.getContext('2d')!;
	const cr = (base >> 16) & 255, cg = (base >> 8) & 255, cb = base & 255; // sRGB bytes
	const img = g.createImageData(size, size);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			let v = 1 + (Math.random() - 0.5) * variance * 2;
			if (stripes) v *= Math.floor(x / 32) % 2 ? 1.06 : 0.94;
			const i = (y * size + x) * 4;
			img.data[i] = Math.min(255, cr * v);
			img.data[i + 1] = Math.min(255, cg * v);
			img.data[i + 2] = Math.min(255, cb * v);
			img.data[i + 3] = 255;
		}
	}
	g.putImageData(img, 0, 0);
	const tex = new THREE.CanvasTexture(c);
	tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = 4;
	return tex;
}
