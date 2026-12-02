# Vendored: Pokémon Showdown client battle engine

Unmodified copies of files from https://github.com/smogon/pokemon-showdown-client
at the commit in `UPSTREAM_COMMIT`, licensed AGPL-3.0 (see `LICENSE-AGPL-3.0`).

Used at runtime (bundled):
`battle.ts`, `battle-scene-stub.ts`, `battle-dex.ts`, `battle-dex-data.ts`,
`battle-text-parser.ts`, `battle-log.ts`, `battle-log-misc.js`, `battle-teams.ts`, `globals.d.ts`.

`./client-main`, `./client-connection` and `./battle-animations` imports are
redirected at build time to `src/engine/shims/` (see `tools/build.mjs`), so the
2D jQuery scene is never loaded.

`reference/` holds the official 2D scene (`battle-animations*.ts`: 600+
move-specific 2D animations) — not bundled; it is the reference used when
porting per-move choreography to the 3D move-effects library.

To update: copy the same files from a newer upstream commit, update
`UPSTREAM_COMMIT`, run `npm test` (the protocol suite will flag behaviour changes).
