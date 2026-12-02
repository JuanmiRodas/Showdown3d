/**
 * Minimal stand-in for the official client's `client-main.ts` so the vendored
 * battle engine (battle.ts, battle-dex.ts, battle-log.ts …) can run without the
 * full 2D web client. Only the fields read by those files are provided.
 */
export const Config: any = {
	server: { id: 'showdown', host: 'sim3.psim.us', port: 443, httpport: 8000, altport: 80, registered: true },
	routes: {
		root: 'pokemonshowdown.com',
		client: 'play.pokemonshowdown.com',
		dex: 'dex.pokemonshowdown.com',
		replays: 'replay.pokemonshowdown.com',
		users: 'pokemonshowdown.com/users',
		teams: 'teams.pokemonshowdown.com',
	},
	customcolors: {},
	whitelist: [],
	testclient: false,
	translationCachebuster: '',
};

export const PS: any = {
	prefs: { get: (_k: string) => undefined, nogif: true, noanim: false },
	server: Config.server,
};
