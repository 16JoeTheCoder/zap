# ZAP — handoff

ESP32 MicroPython lab in the browser: 3D breadboard (R3F), real MicroPython (WASM worker), live electrical sim, 5 graded missions, Firebase sync.

## Run
- `npm run dev` · `npm run build` · `npm run preview` · `npm run smoke` (Playwright, 12 checks; `-- --url=<host>` for a deployed build)
- `predev`/`prebuild` copy MicroPython runtimes to `public/mpy/{jspi,asyncify}` (gitignored).
- `?asyncify` forces the non-JSPI fallback. Console: `__ZAP_DEBUG__()`, `__ZAP_STORE__`.

## Map
- `src/contracts/*` shared types, pinout/breadboard geometry, bridges, theme tokens
- `src/sim/` worker + shims, `asyncTransform`, `netlistSolver` (union-find + nodal DC solve + faults), `powerEngine`, `missionGrader`, `audioEngine`, `runtimeController` (orchestration)
- `src/scene/` Canvas, breadboard (surface nearest-hole picking), procedural parts, wires, stimuli, FX
- `src/ui/` TopBar, mission rail, Monaco workspace (local bundle, Python only), HUD, overlays, auth
- `src/cloud/firebase.ts` Auth (Google + email) + Firestore `users/{uid}`; localStorage `zap_v1` is source of truth

## Known limits
- Pin IRQs / Timer callbacks are no-ops (warned in serial).
- GLBs in `public/models` are unused; parts are procedural.
- Google sign-in needs the deployed host in Firebase Auth authorized domains.
