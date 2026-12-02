# External dependencies

| Component | Version / pin | Licence | Use | Runtime? |
|---|---|---|---|---|
| smogon/pokemon-showdown-client (battle engine files) | commit in `vendor/showdown-client/UPSTREAM_COMMIT` | AGPL-3.0 | Protocol interpretation, battle state | Yes (bundled) |
| pokemon-showdown (npm, official simulator) | 0.11.11 | MIT | Dex data (bundled as `dex-data.js`); simulator for tests and demo logs | Data only |
| three | 0.187.0 | MIT | WebGL2 renderer, GLTFLoader, DRACOLoader, SkeletonUtils | Yes (bundled) |
| Draco decoder (from three/examples) | with three | Apache-2.0 | Decoding Draco-compressed GLB | Yes (local copy, `draco/`) |
| esbuild | 0.28.x | MIT | Bundling | Build only |
| typescript | 7.0.x | Apache-2.0 | Type checking | Build only |
| androidx.webkit | 1.12.1 | Apache-2.0 | WebViewAssetLoader | Yes |
| androidx.core / activity | 1.15 / 1.9 | Apache-2.0 | Android app | Yes |

Runtime network use: `wss://sim3.psim.us/showdown/websocket` (battles) and
`https://play.pokemonshowdown.com/action.php` (login) only. No third-party APIs
or CDNs are used at runtime.
