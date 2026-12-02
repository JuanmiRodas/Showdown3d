/**
 * Minimal Pokémon Showdown server connection (same websocket + login flow as
 * the official client: PROTOCOL.md "Global messages" and client-main.ts).
 *
 *  wss://sim3.psim.us/showdown/websocket
 *  ← |challstr|<challstr>
 *  → POST https://play.pokemonshowdown.com/action.php  act=getassertion|login
 *  → |/trn NAME,0,ASSERTION
 *  ← |updateuser|…
 *  → |/utm <team>  then |/search <format>
 *  ← >battle-<format>-<id>\n|init|battle …
 *  ← |request|{json}      (choices)
 *  → battle-…|/choose move 1|<rqid>
 *
 * HTTP goes through `http` (Android bridge in the app — avoids CORS and keeps
 * passwords out of the page — or fetch in a desktop browser).
 */

export type HttpPost = (url: string, form: Record<string, string>) => Promise<string>;

export interface ClientEvents {
	status(s: string): void;
	challstr(c: string): void;
	user(name: string, named: boolean): void;
	battleStart(roomid: string): void;
	battleLines(roomid: string, lines: string[]): void;
	request(roomid: string, req: any): void;
	popup(msg: string): void;
	search(state: any): void;
}

export const DEFAULT_SERVER = 'wss://sim3.psim.us/showdown/websocket';
export const ACTION_URL = 'https://play.pokemonshowdown.com/action.php';

export class ShowdownClient {
	private ws: WebSocket | null = null;
	challstr = '';
	userName = '';
	private queue: string[] = [];

	constructor(private on: Partial<ClientEvents>, private http: HttpPost, private url = DEFAULT_SERVER) {}

	connect() {
		this.on.status?.('connecting');
		const ws = new WebSocket(this.url);
		this.ws = ws;
		ws.onopen = () => { this.on.status?.('connected'); for (const m of this.queue) ws.send(m); this.queue = []; };
		ws.onclose = () => this.on.status?.('disconnected');
		ws.onerror = () => this.on.status?.('error');
		ws.onmessage = ev => this.receive(String(ev.data));
	}

	send(msg: string) {
		if (this.ws?.readyState === 1) this.ws.send(msg); else this.queue.push(msg);
	}

	/** Parse one server frame. Exposed for tests. */
	receive(data: string) {
		let roomid = '';
		if (data.startsWith('>')) {
			const nl = data.indexOf('\n');
			roomid = data.slice(1, nl < 0 ? undefined : nl);
			data = nl < 0 ? '' : data.slice(nl + 1);
		}
		const lines = data.split('\n');
		if (roomid.startsWith('battle-')) return this.receiveBattle(roomid, lines);
		for (const line of lines) {
			const parts = line.slice(1).split('|');
			switch (parts[0]) {
			case 'challstr': this.challstr = parts.slice(1).join('|'); this.on.challstr?.(this.challstr); break;
			case 'updateuser': {
				this.userName = parts[1].trim().replace(/^[ +%@#&~*]/, '');
				this.on.user?.(this.userName, parts[2] === '1');
				break;
			}
			case 'popup': this.on.popup?.(parts.slice(1).join('|').replace(/\|\|/g, '\n')); break;
			case 'nametaken': this.on.popup?.(`Name taken: ${parts.slice(2).join('|')}`); break;
			case 'updatesearch': try { this.on.search?.(JSON.parse(parts.slice(1).join('|'))); } catch {} break;
			}
		}
	}

	private receiveBattle(roomid: string, lines: string[]) {
		const out: string[] = [];
		for (const line of lines) {
			if (line.startsWith('|init|battle')) { this.on.battleStart?.(roomid); continue; }
			if (line.startsWith('|request|')) {
				const json = line.slice(9);
				if (json) { try { this.on.request?.(roomid, JSON.parse(json)); } catch {} }
				continue;
			}
			if (line.startsWith('|noinit|') || line.startsWith('|deinit')) continue;
			out.push(line);
		}
		if (out.length) this.on.battleLines?.(roomid, out);
	}

	/**
	 * Log in. Unregistered names get an assertion directly; registered names
	 * need the password (sent only to play.pokemonshowdown.com, as the official
	 * client does). For production, prefer the PS OAuth flow (api/OAUTH.md)
	 * once a client_id has been issued, so the app never sees passwords.
	 */
	async login(name: string, password?: string) {
		if (!this.challstr) throw new Error('No challstr yet');
		const userid = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
		let assertion: string;
		if (password) {
			const res = await this.http(ACTION_URL, { act: 'login', name, pass: password, challstr: this.challstr });
			const data = JSON.parse(res.replace(/^\]/, ''));
			if (!data.actionsuccess || !data.assertion) throw new Error('Login failed');
			assertion = data.assertion;
		} else {
			assertion = (await this.http(ACTION_URL, { act: 'getassertion', userid, challstr: this.challstr })).trim();
			if (assertion === ';') throw new Error('This name is registered — a password is required');
			if (assertion.startsWith(';;')) throw new Error(assertion.slice(2));
		}
		this.send(`|/trn ${name},0,${assertion}`);
	}

	searchBattle(format: string, packedTeam = 'null') {
		this.send(`|/utm ${packedTeam}`);
		this.send(`|/search ${format}`);
	}
	cancelSearch() { this.send('|/cancelsearch'); }
	choose(roomid: string, choice: string, rqid?: number) { this.send(`${roomid}|/choose ${choice}${rqid ? '|' + rqid : ''}`); }
	forfeit(roomid: string) { this.send(`${roomid}|/forfeit`); }
	leave(roomid: string) { this.send(`|/leave ${roomid}`); }
	timer(roomid: string, on: boolean) { this.send(`${roomid}|/timer ${on ? 'on' : 'off'}`); }
}
