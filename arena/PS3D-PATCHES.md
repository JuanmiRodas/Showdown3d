# Showdown 3D changes to Showdown Arena

`arena/` is [Showdown Arena](https://github.com/abhishekpradhan/pokemon-showdown-client)
(AGPL-3.0-or-later) at the commit in `UPSTREAM_COMMIT`, used as the app's interface.
Changes are kept small so upstream updates can be merged. All are active only when
built with `VITE_PS3D=1` (see `../tools/build-app.mjs`), except the 3D layer, which
only appears when the 3D engine globals are present.

| File | Change |
|---|---|
| `src/ps3d/*` | New: Android bridge, 3D battlefield layer (`Battle3D`), 3D settings section |
| `src/components/battle-field.tsx` | Optional `rawLog`/`perspective`/`roomKey` props; renders `Battle3D` behind the HUD and hides 2D sprites (`.is-3d`) |
| `src/screens/battle-screen.tsx` | Passes the room's raw protocol log to `BattleField` |
| `src/screens/replays-screen.tsx` | Passes the replay's protocol up to the current step to `BattleField` |
| `src/screens/settings-screen.tsx` | Adds the "3D battles" section |
| `src/compat/login-server.ts` | Guest/login POSTs go through the native shell (no same-origin proxy in the APK) |
| `src/router.tsx` | Hash routing inside the APK (`/app/index.html#/…`) |
| `src/pwa.ts` | No service worker inside the APK |
| `vite.config.ts` | Relative `base`, `@ps3d` alias to `../src`, injects the engine scripts |
| `src/styles/battle.css`, `src/styles/settings.css` | 3D layer and settings styles |

To update Arena: replace `arena/` with the new upstream tree, re-apply the table above
(`git diff` against the previous `UPSTREAM_COMMIT` helps), run `npm run build:app`.
