/**
 * Phase-2 proof-of-concept app (runs inside the Android WebView, or any
 * desktop browser for development).
 *
 *  - Online: connect to the official server, log in, search a random battle,
 *    play it with touch controls; the official engine interprets every line.
 *  - Offline: replay a bundled simulator log or a pasted Showdown replay log
 *    (no network needed) — used to test the renderer.
 */
import { BattleRenderer } from '../render/battle-renderer';
import type { QualityName } from '../render/quality';
import { ShowdownClient, type HttpPost } from '../net/showdown-client';
import type { AssetManifest } from '../assets/asset-manager';

declare const PS3DEngine: any;
declare const AndroidBridge: undefined | {
	httpPost(url: string, formJson: string, callbackId: string): void;
	assetPackStatus(): string;
	startAssetDownload(indexUrl: string): void;
	importAssetPackZip(): void;
	verifyAssetPack(): void;
};

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const PACK_ROOT = (window as any).PS3D_PACK_ROOT || './pack/';

// ------------------------------------------------------------------ settings
const settings = loadSettings();
function loadSettings() {
	const d = { quality: 'medium' as QualityName, speed: 1, cinematic: false, name: '', format: 'gen9randombattle' };
	try { return { ...d, ...JSON.parse(localStorage.getItem('ps3d-settings-v2') || '{}') }; } catch { return d; }
}
function saveSettings() { try { localStorage.setItem('ps3d-settings-v2', JSON.stringify(settings)); } catch {} }

// ---------------------------------------------------------------------- HTTP
const pending = new Map<string, (r: string) => void>();
(window as any).__ps3dHttpCallback = (id: string, body: string) => { pending.get(id)?.(body); pending.delete(id); };
const http: HttpPost = (url, form) => {
	if (typeof AndroidBridge !== 'undefined') {
		const id = Math.random().toString(36).slice(2);
		return new Promise(res => { pending.set(id, res); AndroidBridge.httpPost(url, JSON.stringify(form), id); });
	}
	return fetch(url, { method: 'POST', body: new URLSearchParams(form), credentials: 'omit' }).then(r => r.text());
};

// -------------------------------------------------------------- asset pack
async function loadManifest(): Promise<AssetManifest | null> {
	try {
		const r = await fetch(PACK_ROOT + 'asset-manifest.json');
		if (!r.ok) return null;
		return await r.json();
	} catch { return null; }
}

// ---------------------------------------------------------------- battle UI
let renderer: BattleRenderer | null = null;
let battle: any = null;
let roomid = '';
let lastRequest: any = null;

function log(html: string, cls = '') {
	const el = $('#log');
	const div = document.createElement('div');
	if (cls) div.className = cls;
	div.textContent = html;
	el.appendChild(div);
	el.scrollTop = el.scrollHeight;
}

/** Small English formatter for the PoC log (full localized text: Phase 5, official BattleTextParser). */
function formatLine(args: string[], kw: Record<string, string>): string | null {
	const name = (s: string) => (s || '').replace(/^p\d[a-z]?: /, '');
	const from = kw.from ? ` (${kw.from.replace(/^(item|ability|move): /, '')})` : '';
	switch (args[0]) {
	case 'move': return `${name(args[1])} used ${args[2]}!`;
	case 'switch': case 'drag': return `${name(args[1])} was sent out (${args[2].split(',')[0]}).`;
	case '-damage': return `${name(args[1])} → ${args[2]}${from}`;
	case '-heal': return `${name(args[1])} healed → ${args[2]}${from}`;
	case 'faint': return `${name(args[1])} fainted!`;
	case '-supereffective': return `It's super effective!`;
	case '-resisted': return `It's not very effective…`;
	case '-crit': return 'A critical hit!';
	case '-miss': return `${name(args[1])}'s attack missed!`;
	case '-immune': return `It doesn't affect ${name(args[1])}…`;
	case '-status': return `${name(args[1])} is now ${args[2]}.`;
	case '-boost': return `${name(args[1])}'s ${args[2]} rose ${args[3]}.`;
	case '-unboost': return `${name(args[1])}'s ${args[2]} fell ${args[3]}.`;
	case '-weather': return args[1] === 'none' ? 'The weather cleared.' : kw.upkeep ? null : `Weather: ${args[1]}${from}`;
	case '-terastallize': return `${name(args[1])} terastallized into the ${args[2]} type!`;
	case '-mega': return `${name(args[1])} Mega Evolved!`;
	case '-sidestart': return `${args[2].replace('move: ', '')} on ${args[1].replace(/^p\d: /, '')}'s side.`;
	case 'turn': return `— Turn ${args[1]} —`;
	case 'win': return `${args[1]} won the battle!`;
	case 'tie': return 'The battle ended in a tie.';
	case '-ability': return `[${name(args[1])}'s ${args[2]}]`;
	case '-item': return `${name(args[1])}'s ${args[2]} was revealed.`;
	case '-enditem': return `${name(args[1])}'s ${args[2]} was used up.`;
	case 'cant': return `${name(args[1])} can't move (${args[2]}).`;
	case '-fail': return 'But it failed!';
	default: return null;
	}
}

function newBattle(isReplay: boolean) {
	battle?.destroy?.();
	battle = new PS3DEngine.Battle({ debug: false, isReplay });
	PS3DEngine.Scene3DAdapter.attach(battle, renderer!);
	$('#log').innerHTML = '';
	setBattleUi(true);
	return battle;
}

let forfeitArmed = 0;
/** Leave the current battle (online: forfeit first if it is still running) or stop a demo/replay. */
function leaveBattle() {
	const btn = $('#leave');
	if (roomid && battle && !battle.ended) {
		// Two taps, because forfeiting cannot be undone (no browser confirm() in the WebView).
		if (Date.now() - forfeitArmed > 3000) {
			forfeitArmed = Date.now();
			btn.textContent = 'Tap again to forfeit';
			setTimeout(() => { btn.textContent = 'Leave battle'; }, 3000);
			return;
		}
		client.forfeit(roomid);
	}
	if (roomid) client.leave(roomid);
	roomid = '';
	forfeitArmed = 0;
	btn.textContent = 'Leave battle';
	battle?.pause?.();
	battle = null;
	renderer?.clear();
	$('#log').innerHTML = '';
	renderControls(null);
	setBattleUi(false);
}

function setBattleUi(inBattle: boolean) {
	$('#leave').hidden = !inBattle;
	($('#panel') as HTMLDetailsElement).open = !inBattle;
}

/** Android back button: leave the battle, else open the menu; false = let Android close the app. */
(window as any).ps3dBack = () => {
	if (battle) { leaveBattle(); return true; }
	const panel = $('#panel') as HTMLDetailsElement;
	if (!panel.open) { panel.open = true; return true; }
	return false;
};

function feed(lines: string[]) {
	for (const l of lines) battle.add(l);
}

// ------------------------------------------------------------- controls
function renderControls(req: any) {
	lastRequest = req;
	const box = $('#controls');
	box.innerHTML = '';
	if (!req) {
		box.innerHTML = battle ? '<div class="hint">Watching. Tap Leave battle below to stop.</div>' : '<div class="hint">Tap Menu below to connect and find a battle, or play an offline demo.</div>';
		return;
	}
	if (req.wait) { box.innerHTML = '<div class="hint">Waiting for opponent…</div>'; return; }
	const btn = (label: string, cls: string, onClick: () => void, disabled = false) => {
		const b = document.createElement('button');
		b.textContent = label; b.className = cls; b.disabled = disabled;
		b.onclick = onClick; box.appendChild(b); return b;
	};
	const send = (choice: string) => { client.choose(roomid, choice, req.rqid); box.innerHTML = '<div class="hint">Choice sent…</div>'; };
	if (req.teamPreview) {
		const order = req.side.pokemon.map((_: any, i: number) => i + 1).join('');
		btn('Start with lead #1', 'wide', () => send(`team ${order}`));
		return;
	}
	if (req.forceSwitch) {
		const label = document.createElement('div'); label.className = 'hint'; label.textContent = 'Choose a Pokémon to switch in'; box.appendChild(label);
		addSwitches(req, box, send, btn);
		return;
	}
	if (!req.active) return;
	const gimmick = document.createElement('div'); gimmick.className = 'gimmicks';
	const a0 = req.active[0];
	const opts: [string, string, boolean][] = [['terastallize', 'Tera', !!a0.canTerastallize], ['mega', 'Mega', !!a0.canMegaEvo], ['dynamax', 'Dynamax', !!a0.canDynamax], ['zmove', 'Z', !!a0.canZMove]];
	for (const [id, label, ok] of opts) if (ok) gimmick.innerHTML += `<label><input type="checkbox" id="g-${id}"> ${label}</label>`;
	box.appendChild(gimmick);
	// PoC: in doubles every active Pokémon gets its own row; targets default to the first foe.
	const choices: string[] = [];
	const rows = req.active.map((act: any, slot: number) => {
		const row = document.createElement('div'); row.className = 'moverow';
		act.moves.forEach((m: any, i: number) => {
			const mv = PS3DEngine.Dex.moves.get(m.id);
			const b = document.createElement('button');
			b.className = `move t-${mv.type}`;
			b.innerHTML = `<b>${m.move}</b><small>${mv.type} · ${m.pp ?? '–'}/${m.maxpp ?? '–'}</small>`;
			b.disabled = !!m.disabled || req.side.pokemon[slot]?.condition?.endsWith(' fnt');
			b.onclick = () => {
				const tgt = req.active.length > 1 && ['normal', 'any', 'adjacentFoe'].includes(m.target || mv.target) ? ' 1'
					: req.active.length > 1 && mv.target === 'adjacentAlly' ? ` -${slot === 0 ? 2 : 1}` : '';
				let g = '';
				for (const [id] of opts) if (($(`#g-${id}`) as HTMLInputElement | null)?.checked) g = id === 'zmove' ? ' zmove' : ` ${id}`;
				choices[slot] = `move ${i + 1}${tgt}${g}`;
				row.querySelectorAll('button').forEach(x => x.classList.remove('sel')); b.classList.add('sel');
				if (choices.filter(Boolean).length === req.active.length) send(choices.join(', '));
			};
			row.appendChild(b);
		});
		box.appendChild(row);
		return row;
	});
	void rows;
	if (req.active.length === 1 && !a0.trapped) addSwitches(req, box, send, btn);
}

function addSwitches(req: any, box: HTMLElement, send: (c: string) => void, btn: any) {
	const row = document.createElement('div'); row.className = 'switchrow';
	box.appendChild(row);
	req.side.pokemon.forEach((p: any, i: number) => {
		const fainted = p.condition.endsWith(' fnt');
		const b = document.createElement('button');
		b.className = 'switch';
		b.textContent = `${p.ident.replace(/^p\d: /, '')} ${p.condition.split(' ')[0]}`;
		b.disabled = p.active || fainted;
		b.onclick = () => send(`switch ${i + 1}`);
		row.appendChild(b);
	});
	void btn;
}

// ------------------------------------------------------------------- client
const client = new ShowdownClient({
	status: s => { $('#status').textContent = s; if (s === 'connected') log('Connected to the official server.', 'sys'); },
	challstr: () => { $('#login').removeAttribute('disabled'); },
	user: (n, named) => { $('#user').textContent = named ? n : `${n} (guest)`; $('#search').toggleAttribute('disabled', !named); },
	popup: m => log(m, 'sys'),
	search: s => { $('#searching').textContent = s?.searching?.length ? `Searching ${s.searching.join(', ')}…` : ''; },
	battleStart: id => { roomid = id; newBattle(false); log(`Joined ${id}`, 'sys'); $('#forfeit').removeAttribute('disabled'); },
	battleLines: (id, lines) => { if (id !== roomid) return; feed(lines); },
	request: (id, req) => {
		if (id !== roomid) return;
		// Same as the official client: the player's own side is drawn near the camera.
		if (req.side?.id && battle) battle.setViewpoint(req.side.id);
		renderControls(req);
	},
}, http);

// --------------------------------------------------------------------- boot
async function boot() {
	const manifest = await loadManifest();
	const packInfo = $('#pack');
	if (manifest) packInfo.textContent = `3D pack: ${manifest.packId} (${Object.keys(manifest.models).length} models)`;
	else packInfo.textContent = 'No 3D asset pack installed — using built-in placeholder models.';
	if (typeof AndroidBridge !== 'undefined') {
		const mk = (label: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; packInfo.appendChild(b); };
		mk('Import pack (.zip)…', () => AndroidBridge.importAssetPackZip());
		mk('Download pack…', () => {
			const url = prompt('URL of your asset pack manifest (asset-manifest.json):');
			if (url) AndroidBridge.startAssetDownload(url);
		});
		if (manifest) mk('Verify files', () => AndroidBridge.verifyAssetPack());
		const prog = document.createElement('span'); packInfo.appendChild(prog);
		(window as any).__ps3dPackProgress = async (p: any) => {
			prog.textContent = p.error ? ` ⚠ ${p.error}` : p.total ? ` ${p.phase} ${Math.round((p.done / p.total) * 100)}%` : ` ${p.phase} ${p.file || ''}`;
			if (p.phase === 'done') renderer?.setManifest(await loadManifest());
		};
	}

	renderer = new BattleRenderer({
		canvas: $('#scene') as HTMLCanvasElement, hudRoot: $('#hud'), dex: PS3DEngine.Dex,
		packRoot: PACK_ROOT, manifest, dracoPath: './draco/',
		quality: settings.quality, animationSpeed: settings.speed, cinematic: settings.cinematic,
		onLog: (args, kw) => {
			const t = formatLine(args, kw);
			if (t) log(t, args[0] === 'turn' ? 'turn' : '');
			if (args[0] === 'win' || args[0] === 'tie') {
				const box = $('#controls');
				box.innerHTML = `<div class="hint">${t}</div>`;
				const b = document.createElement('button'); b.className = 'wide'; b.textContent = 'Back to menu';
				b.onclick = () => leaveBattle(); box.appendChild(b);
			}
		},
		onModelResolved: (slot, r) => { if (r.reason !== 'exact') console.info(`[ps3d] ${slot}: ${r.reason} (tried ${r.tried.join(', ')})`); },
	});

	($('#quality') as HTMLSelectElement).value = settings.quality;
	$('#quality').onchange = e => { settings.quality = (e.target as HTMLSelectElement).value as QualityName; renderer!.setQuality(settings.quality); saveSettings(); };
	($('#speed') as HTMLInputElement).value = String(settings.speed);
	$('#speed').oninput = e => { settings.speed = +(e.target as HTMLInputElement).value; renderer!.setSpeed(settings.speed); saveSettings(); };
	($('#cine') as HTMLInputElement).checked = settings.cinematic;
	$('#cine').onchange = e => { settings.cinematic = (e.target as HTMLInputElement).checked; renderer!.cinematic = settings.cinematic; saveSettings(); };
	($('#name') as HTMLInputElement).value = settings.name;
	($('#format') as HTMLSelectElement).value = settings.format;

	$('#connect').onclick = () => client.connect();
	$('#login').onclick = async () => {
		const name = ($('#name') as HTMLInputElement).value.trim();
		const pass = ($('#pass') as HTMLInputElement).value;
		if (!name) return;
		settings.name = name; saveSettings();
		try { await client.login(name, pass || undefined); } catch (e: any) { log(String(e.message || e), 'sys'); }
		($('#pass') as HTMLInputElement).value = '';
	};
	$('#search').onclick = () => { settings.format = ($('#format') as HTMLSelectElement).value; saveSettings(); client.searchBattle(settings.format); };
	$('#cancel').onclick = () => client.cancelSearch();
	$('#forfeit').onclick = () => { if (roomid) client.forfeit(roomid); };
	$('#leave').onclick = () => leaveBattle();
	$('#menu').onclick = () => { const p = $('#panel') as HTMLDetailsElement; p.open = !p.open; };
	setBattleUi(false);

	const demos: Record<string, string[]> = (window as any).PS3D_DEMOS || {};
	const demoSel = $('#demo') as HTMLSelectElement;
	for (const k of Object.keys(demos)) demoSel.add(new Option(k, k));
	$('#playdemo').onclick = () => { if (battle) leaveBattle(); newBattle(true); renderControls(null); feed(demos[demoSel.value]); };
	$('#playlog').onclick = () => {
		const text = ($('#replaylog') as HTMLTextAreaElement).value.trim();
		if (!text) return;
		if (battle) leaveBattle(); newBattle(true); renderControls(null); feed(text.split('\n').filter(l => l.startsWith('|')));
	};
	(window as any).ps3d = { renderer, client, get battle() { return battle; } };
	if (new URLSearchParams(location.search).has('autodemo') && demoSel.value) $('#playdemo').click();
}

void boot();
