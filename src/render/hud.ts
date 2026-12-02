/** DOM overlay: name, level, gender, HP bar, status, tera badge — anchored above each model. */
import type { MonView, SlotKey } from '../engine/scene-commands';

const STATUS_COLORS: Record<string, string> = { brn: '#e8702a', par: '#d8b800', psn: '#a040a0', tox: '#7a1fa0', slp: '#8a8a8a', frz: '#5ab8e8' };

export class HudLayer {
	private bars = new Map<SlotKey, HTMLElement>();
	private turnEl: HTMLElement;

	constructor(private root: HTMLElement) {
		this.turnEl = document.createElement('div');
		this.turnEl.className = 'ps3d-turn';
		root.appendChild(this.turnEl);
	}

	add(v: MonView) {
		this.remove(v.slot);
		const el = document.createElement('div');
		el.className = `ps3d-bar ${v.far ? "far" : "near"}`;
		el.innerHTML = `<div class="n"></div><div class="hp"><div class="fill"></div></div><div class="sub"><span class="st"></span><span class="hpt"></span></div>`;
		// Fixed, game-style anchoring: foe bars top-left, own bars bottom-right; doubles stack.
		const idx = 'abc'.indexOf(v.slot.charAt(2));
		if (v.far) { el.style.left = '12px'; el.style.top = `${48 + idx * 58}px`; }
		else { el.style.right = '12px'; el.style.bottom = `${12 + idx * 58}px`; }
		this.root.appendChild(el);
		this.bars.set(v.slot, el);
		this.update(v, false);
	}

	update(v: MonView, animate = true) {
		const el = this.bars.get(v.slot);
		if (!el) return;
		const g = v.gender === 'M' ? ' ♂' : v.gender === 'F' ? ' ♀' : '';
		el.querySelector('.n')!.textContent = `${v.name}${g}  Lv.${v.level}${v.terastallized ? '  ◆' + v.terastallized : ''}${v.dynamaxed ? '  ▲Dmax' : ''}`;
		const pct = v.maxhp ? Math.max(0, Math.min(100, (v.hp / v.maxhp) * 100)) : 0;
		const fill = el.querySelector('.fill') as HTMLElement;
		fill.style.transition = animate ? 'width .6s ease, background-color .6s' : 'none';
		fill.style.width = pct + '%';
		fill.style.backgroundColor = pct > 50 ? '#3ccf5a' : pct > 20 ? '#f2c81b' : '#ea4a3a';
		const st = el.querySelector('.st') as HTMLElement;
		st.textContent = v.fainted ? 'FNT' : v.status ? v.status.toUpperCase() : '';
		st.style.background = v.fainted ? '#555' : STATUS_COLORS[v.status] || 'transparent';
		el.querySelector('.hpt')!.textContent = v.hpIsPercent ? `${Math.round(pct)}%` : `${v.hp}/${v.maxhp}`;
	}

	/** Optional world-anchored mode (not used by default). */
	place(_slot: SlotKey, _x: number, _y: number) {}

	remove(slot: SlotKey) { this.bars.get(slot)?.remove(); this.bars.delete(slot); }

	turn(n: number) {
		this.turnEl.textContent = `Turn ${n}`;
		this.turnEl.classList.remove('show'); void this.turnEl.offsetWidth; this.turnEl.classList.add('show');
	}
}
