/**
 * Procedural skeleton animation for rigged models that ship without clips.
 *
 * Most models in the surveyed packs are skinned with the official games' bone
 * naming (Waist/Hips, Spine, Neck, Head, Jaw, L/R Arm·ForeArm·Hand,
 * L/R Thigh·Leg·Foot, Tail*, Ear, Hair, Feeler* = wings, antennae, fins…) but
 * have no animations. Without motion they sit in their bind pose. This drives
 * those bones directly: idle breathing and looking around, swaying tails,
 * flapping/fluttering appendages, and short attack / hit / faint gestures.
 *
 * Rotations are small and applied on top of each bone's rest pose, so rigs
 * with unusual axes still look plausible rather than broken.
 */
import * as THREE from 'three';

type Kind = 'root' | 'spine' | 'neck' | 'head' | 'jaw' | 'arm' | 'leg' | 'tail' | 'ear' | 'appendage' | 'other';

interface RigBone {
	bone: THREE.Bone;
	rest: THREE.Quaternion;
	kind: Kind;
	side: -1 | 0 | 1;
	/** Position along its chain (tail1 = 0, tail2 = 1…), for travelling waves. */
	depth: number;
	phase: number;
}

const KIND_RULES: [RegExp, Kind][] = [
	[/^(waist|hips?|pelvis|origin|root|_rootjoint)/i, 'root'],
	[/spine|chest|body/i, 'spine'],
	[/neck/i, 'neck'],
	[/jaw|mouth|tongue/i, 'jaw'],
	[/head/i, 'head'],
	[/tail/i, 'tail'],
	[/ear/i, 'ear'],
	[/(arm|shoulder|hand|finger|elbow|clavicle)/i, 'arm'],
	[/(thigh|leg|knee|foot|toe|calf)/i, 'leg'],
	[/(feeler|wing|fin|hair|antenna|horn|cloth|leaf|petal|tentacle|tuft|ribbon|flame)/i, 'appendage'],
];

function classify(name: string): Kind {
	const n = name.replace(/^[^a-z]*_/i, '');
	for (const [re, kind] of KIND_RULES) if (re.test(n)) return kind;
	return 'other';
}

function sideOf(name: string): -1 | 0 | 1 {
	if (/^L(?=[A-Z])|^Left|\.L$|_L$/.test(name)) return -1;
	if (/^R(?=[A-Z])|^Right|\.R$|_R$/.test(name)) return 1;
	return 0;
}

export type RigGesture = 'attack' | 'special' | 'hit' | 'faint' | 'entry';

export class ProceduralRig {
	private bones: RigBone[] = [];
	private gesture: { kind: RigGesture; t: number; dur: number } | null = null;
	private fainted = 0;
	private e = new THREE.Euler();
	private q = new THREE.Quaternion();
	/** Flying/levitating Pokémon flap appendages harder. */
	flier = false;

	static from(root: THREE.Object3D): ProceduralRig | null {
		const seen = new Set<THREE.Bone>();
		root.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) for (const b of (o as THREE.SkinnedMesh).skeleton.bones) seen.add(b); });
		if (seen.size < 3) return null;
		const rig = new ProceduralRig();
		const chainIndex = new Map<string, number>();
		for (const bone of seen) {
			const kind = classify(bone.name);
			if (kind === 'other') continue;
			// depth along a same-kind chain (Tail1 → Tail2 → …)
			let depth = 0;
			for (let p = bone.parent; p && (p as THREE.Bone).isBone && classify(p.name) === kind; p = p.parent) depth++;
			const key = `${kind}:${sideOf(bone.name)}`;
			chainIndex.set(key, (chainIndex.get(key) || 0) + 1);
			rig.bones.push({ bone, rest: bone.quaternion.clone(), kind, side: sideOf(bone.name), depth, phase: (bone.id % 17) * 0.37 });
		}
		if (rig.bones.length < 2) return null;
		// relaxBindPose() bent wings that are rigged as arms (Flamigo, Toucannon…) into crippled
		// shapes; models are left in their authored pose and only animated gently.
		void rig.relaxBindPose;
		return rig;
	}

	/**
	 * Ripped models without clips sit in a T-pose: arms straight out, hair and
	 * cloth splayed. Bend those chains towards the ground, measured in world
	 * space, so it works whatever each rig's local bone axes are.
	 */
	private relaxBindPose(root: THREE.Object3D) {
		root.updateMatrixWorld(true);
		const down = new THREE.Vector3(0, -1, 0);
		const wp = new THREE.Vector3(), cp = new THREE.Vector3(), dir = new THREE.Vector3();
		const qWorld = new THREE.Quaternion(), qParent = new THREE.Quaternion(), qDelta = new THREE.Quaternion();
		for (const b of this.bones) {
			const isChainRoot = !(b.bone.parent && classify(b.bone.parent.name) === b.kind);
			const hair = b.kind === 'appendage' && /hair|cloth|ribbon/i.test(b.bone.name);
			if (!isChainRoot || !(b.kind === 'arm' || hair)) continue;
			const child = b.bone.children.find(c => (c as THREE.Bone).isBone);
			if (!child) continue;
			b.bone.getWorldPosition(wp);
			child.getWorldPosition(cp);
			dir.subVectors(cp, wp);
			if (dir.lengthSq() < 1e-8) continue;
			dir.normalize();
			// Only fix what is clearly splayed: near-horizontal arms, hair pointing up or out.
			if (b.kind === 'arm' && Math.abs(dir.y) > 0.4) continue;
			if (hair && dir.y < -0.3) continue;
			const target = dir.clone().lerp(down, b.kind === 'arm' ? 0.6 : 0.45).normalize();
			qDelta.setFromUnitVectors(dir, target);
			b.bone.getWorldQuaternion(qWorld);
			(b.bone.parent as THREE.Object3D).getWorldQuaternion(qParent);
			// new local = parentWorld⁻¹ · delta · boneWorld
			b.bone.quaternion.copy(qParent.invert().multiply(qDelta).multiply(qWorld));
			b.bone.updateMatrixWorld(true);
			b.rest.copy(b.bone.quaternion);
		}
	}

	play(kind: RigGesture, dur = kind === 'faint' ? 0.7 : kind === 'entry' ? 0.6 : 0.45) {
		if (kind === 'faint') { this.fainted = 0.0001; return; }
		this.gesture = { kind, t: 0, dur };
	}

	update(t: number, dt: number) {
		let g = 0, gk: RigGesture | null = null;
		if (this.gesture) {
			this.gesture.t += dt;
			const k = this.gesture.t / this.gesture.dur;
			if (k >= 1) this.gesture = null;
			else { g = Math.sin(k * Math.PI); gk = this.gesture.kind; }
		}
		if (this.fainted > 0) this.fainted = Math.min(1, this.fainted + dt / 0.7);
		const f = this.fainted;
		const breath = Math.sin(t * 2.1);
		const look = Math.sin(t * 0.55) * 0.6 + Math.sin(t * 1.3) * 0.15;
		const flap = this.flier ? 0.18 : 0.06;

		for (const b of this.bones) {
			let x = 0, y = 0, z = 0;
			const wave = (speed: number, lag: number) => Math.sin(t * speed - b.depth * lag + b.phase);
			switch (b.kind) {
			case 'spine':
				x = breath * 0.025;
				if (gk === 'attack') x += g * 0.22; else if (gk === 'special') x -= g * 0.16; else if (gk === 'hit') x -= g * 0.2;
				x += f * 0.35;
				break;
			case 'neck':
				y = look * 0.08; x = -breath * 0.015;
				if (gk === 'special') x -= g * 0.12; if (gk === 'hit') x -= g * 0.15;
				x += f * 0.3;
				break;
			case 'head':
				y = look * 0.12; z = Math.sin(t * 0.8 + 1) * 0.03;
				if (gk === 'attack' || gk === 'special') x += g * 0.15; if (gk === 'hit') { x -= g * 0.2; z += g * 0.15; }
				if (gk === 'entry') x -= g * 0.2;
				x += f * 0.45;
				break;
			case 'jaw':
				x = (gk === 'attack' || gk === 'special' || gk === 'entry' ? g * 0.35 : 0) + Math.max(0, Math.sin(t * 0.9)) * 0.03;
				break;
			case 'arm':
				z = (Math.sin(t * 1.8 + b.phase) * 0.025 + breath * 0.01) * (b.side || 1);
				if (gk === 'attack') x -= g * 0.25; if (gk === 'special') z += g * 0.2 * (b.side || 1);
				break;
			case 'leg':
				x = breath * 0.01;
				if (gk === 'attack') x += g * 0.1 * (b.side || 1);
				break;
			case 'tail':
				y = wave(2.2, 0.55) * (0.1 + b.depth * 0.025);
				x = wave(1.5, 0.4) * 0.04;
				if (gk === 'hit' || gk === 'attack') y += g * 0.25;
				x -= f * 0.2;
				break;
			case 'ear':
				z = wave(2.6, 0.4) * 0.06 * (b.side || 1);
				if (gk === 'hit') z += g * 0.3 * (b.side || 1);
				break;
			case 'appendage':
				// wings, fins, antennae, hair: flutter, travelling down the chain
				z = wave(this.flier ? 6 : 2.4, 0.6) * flap * (b.side || 1);
				x = wave(1.9, 0.5) * 0.04;
				if (gk === 'special' || gk === 'attack') z += g * 0.12 * (b.side || 1);
				break;
			case 'root':
				if (gk === 'attack') x += g * 0.1;
				if (gk === 'hit') x -= g * 0.12;
				break;
			}
			this.e.set(x, y, z);
			b.bone.quaternion.copy(b.rest).multiply(this.q.setFromEuler(this.e));
		}
	}
}
