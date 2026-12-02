/**
 * Loads Pokémon models from the local asset pack (never a CDN), caches decoded
 * glTF scenes in a byte-budgeted LRU and hands out skinned clones.
 * Falls back to a procedural placeholder when no model exists.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
	type AssetManifest, type MonKey, LruCache, assertLocalPath, clipsByRole, resolveModel, type ClipRole, type ResolvedModel,
} from '../assets/asset-manager';
import { TYPE_COLORS } from './effects/move-effects';

export interface LoadedModel {
	root: THREE.Object3D;
	clips: THREE.AnimationClip[];
	roles: Partial<Record<ClipRole, string[]>>;
	resolved: ResolvedModel;
	placeholder: boolean;
}

export class ModelLoader {
	private loader: GLTFLoader;
	private cache: LruCache<GLTF>;
	private inflight = new Map<string, Promise<GLTF>>();

	constructor(
		/** URL prefix of the asset pack root served locally (WebViewAssetLoader / file server). */
		private packRoot: string,
		private manifest: AssetManifest | null,
		cacheBytes: number,
		dracoPath: string,
	) {
		const draco = new DRACOLoader();
		draco.setDecoderPath(dracoPath);
		this.loader = new GLTFLoader();
		this.loader.setDRACOLoader(draco);
		this.cache = new LruCache<GLTF>(cacheBytes, (_k, gltf) => disposeTree(gltf.scene));
	}

	setManifest(m: AssetManifest | null) { this.manifest = m; }

	pin(key: string | null) { if (key) this.cache.pin(key); }
	unpin(key: string | null) { if (key) this.cache.unpin(key); }

	async load(mon: MonKey & { types?: string[]; heightm?: number }): Promise<LoadedModel> {
		const resolved = resolveModel(this.manifest, mon);
		if (!resolved.entry || !resolved.key) return { ...placeholder(mon.types || ['???'], mon.heightm || 1), resolved };
		const key = resolved.key;
		let gltf = this.cache.get(key);
		if (!gltf) {
			let p = this.inflight.get(key);
			if (!p) {
				assertLocalPath(resolved.entry.path);
				p = this.loader.loadAsync(this.packRoot + resolved.entry.path);
				this.inflight.set(key, p);
			}
			try {
				gltf = await p;
			} catch (e) {
				console.warn('[ps3d] model failed to load, using placeholder', key, e);
				return { ...placeholder(mon.types || ['???'], mon.heightm || 1), resolved: { ...resolved, reason: 'placeholder' } };
			} finally {
				this.inflight.delete(key);
			}
			this.cache.put(key, gltf, resolved.entry.bytes * 4 /* rough decoded size */);
		}
		const root = skeletonClone(gltf.scene);
		normalise(root, mon.heightm || 1);
		root.traverse(o => { if ((o as THREE.Mesh).isMesh) { const mm = o as THREE.Mesh; mm.material = Array.isArray(mm.material) ? mm.material.map(x => x.clone()) : mm.material.clone(); o.castShadow = true; o.receiveShadow = false; (o as any).frustumCulled = false; } });
		const names = gltf.animations.map(a => a.name);
		return { root, clips: gltf.animations, roles: clipsByRole(names), resolved, placeholder: false };
	}
}

/** Scale to a display height derived from the Dex height (clamped for readability). */
function normalise(root: THREE.Object3D, heightm: number) {
	// precise=true evaluates skinned vertices, so armature-level scales in ripped/converted rigs are honoured.
	root.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(root, true);
	const size = box.getSize(new THREE.Vector3());
	const target = THREE.MathUtils.clamp(0.6 + Math.sqrt(heightm) * 0.9, 0.7, 3.2);
	const s = size.y > 0 ? target / size.y : 1;
	root.scale.multiplyScalar(s);
	root.updateMatrixWorld(true);
	const box2 = new THREE.Box3().setFromObject(root, true);
	root.position.y -= box2.min.y;
	const c = box2.getCenter(new THREE.Vector3());
	root.position.x -= c.x; root.position.z -= c.z;
}

/** Procedural stand-in: body + head + eyes in the species' type colours. */
export function placeholder(types: string[], heightm: number): Omit<LoadedModel, 'resolved'> {
	const [c1] = TYPE_COLORS[types[0]] || TYPE_COLORS['???'];
	const c2 = (TYPE_COLORS[types[1]] || TYPE_COLORS[types[0]] || TYPE_COLORS['???'])[1];
	const g = new THREE.Group();
	const h = THREE.MathUtils.clamp(0.6 + Math.sqrt(heightm) * 0.9, 0.7, 3.2);
	const mat1 = new THREE.MeshStandardMaterial({ color: c1, roughness: 0.6 });
	const mat2 = new THREE.MeshStandardMaterial({ color: c2, roughness: 0.5 });
	const body = new THREE.Mesh(new THREE.CapsuleGeometry(h * 0.28, h * 0.35, 6, 16), mat1);
	body.position.y = h * 0.42; body.castShadow = true; g.add(body);
	const head = new THREE.Mesh(new THREE.SphereGeometry(h * 0.22, 20, 16), mat2);
	head.position.y = h * 0.86; head.castShadow = true; g.add(head);
	const eyeM = new THREE.MeshBasicMaterial({ color: 0x111111 });
	for (const x of [-1, 1]) {
		const eye = new THREE.Mesh(new THREE.SphereGeometry(h * 0.035, 8, 8), eyeM);
		eye.position.set(x * h * 0.08, h * 0.9, h * 0.19); g.add(eye);
	}
	g.name = 'placeholder';
	return { root: g, clips: [], roles: {}, placeholder: true };
}

export function disposeTree(o: THREE.Object3D) {
	o.traverse(n => {
		const m = n as THREE.Mesh;
		if (m.geometry) m.geometry.dispose();
		const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
		for (const mat of mats) {
			for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
			mat.dispose();
		}
	});
}
