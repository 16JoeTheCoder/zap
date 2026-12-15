# ZAP — Continuation Notes (handoff for the next Claude Code run)

**Start here:** read this file and the user's original spec (CircuitForge 3D lean-swarm spec, renamed **ZAP**). Then continue from "Remaining work" below. Work solo in main (user cancelled Worker B). Deploy at the end with a **Sonnet 5.5, medium effort** subagent to **Cloudflare**.

## User overrides to the spec
- Name **ZAP** everywhere. localStorage key is `zap_v1` (not `circuitforge_v1`); smoke test must check `zap_v1`.
- **Firebase** account-based learning: Auth (Google + Email/Password) + Firestore `users/{uid}` progress mirror (`ProgressDoc` in `src/contracts/types.ts`). localStorage stays offline source of truth; on sign-in merge best stars (store `mergeProgress`) then write back.
- **Light + dark toggle** (store `theme`, CSS vars on `html[data-theme]`, `SCENE_THEME` in `src/contracts/theme.ts` for 3D). `index.html` already pre-applies theme from `zap_v1` to avoid flash.
- Unique memorable brand + SaaS-grade polish; use design MCPs (A1 gallery, 21st, Stitch) for inspiration. References already reviewed: Oxide (oxide.computer), XBOW, Nominal — dark techy, mono micro-labels, hairline borders, 4–10px radii.
- No Worker B. One agent builds all files.

## Brand (decided)
- Mark: volt tile + "Z" drawn as a PCB trace with two solder pads (`public/zap.svg`). Build `src/ui/BrandMark.tsx` from same geometry + "ZAP" wordmark in Unbounded.
- Colors: Volt `#E4FF3D` (signature; use as fill with ink text in light mode), Ink `#0A0B0F`. Dark bg `#08090D`, panels `#10121A`/`#171A24`/`#1F2330`, border `rgba(255,255,255,.08)`. Light "Lab Paper" bg `#F3F2EC`, panels `#FFFFFF`/`#F8F7F2`, border `rgba(10,11,15,.09)`.
- Semantic: cyan `#22D3EE` data/I2C/selection, emerald `#10B981` power/pass, amber `#F59E0B` warn/PWM, rose `#F43F5E` fault, violet `#A78BFA` touch/ADC.
- Type: Unbounded (display/wordmark), Inter (UI), JetBrains Mono tabular-nums (data). Installed: `@fontsource-variable/{inter,jetbrains-mono,unbounded}` — import in `main.tsx`.
- Motifs: perfboard dot-grid backgrounds, chamfered-corner primary buttons (clip-path), uppercase mono micro-labels with ⌁, volt focus rings.
- Tagline idea: "Wire it. Code it. Zap it."

## Infra state
- Firebase project **`zap-esp32-lab`** (owner account is the logged-in firebase CLI user). Web app id `1:152241599483:web:c9a492105933a2aac6515e`. Web config (public, safe to commit) → put in `src/cloud/firebaseConfig.ts`:
  `apiKey AIzaSyD0CTjM8oZWKpLtPoNx7ilbY4JZoIEnac4, authDomain zap-esp32-lab.firebaseapp.com, projectId zap-esp32-lab, storageBucket zap-esp32-lab.firebasestorage.app, messagingSenderId 152241599483, appId 1:152241599483:web:c9a492105933a2aac6515e`
- `firebase.json`, `.firebaserc`, `firestore.rules` (users/{uid} owner-only), `firestore.indexes.json` exist. **`firebase deploy --only firestore,auth --project zap-esp32-lab --non-interactive` failed once with IAM 403 (new-project propagation) — retry.** If still failing, Firestore DB may need creating: `firebase firestore:databases:create "(default)" --location nam5`.
- After Cloudflare deploy: add the `*.workers.dev` host to Firebase Auth → Settings → Authorized domains (Google popup fails otherwise; email/password works). Can be done via Identity Toolkit REST `projects/zap-esp32-lab/config` PATCH `authorizedDomains`, else tell user.
- Cloudflare: global `wrangler` 4.71 logged in. Plan: Workers static assets, `wrangler.jsonc` `{ name: "zap", compatibility_date, assets: { directory: "./dist", not_found_handling: "single-page-application" } }`, `wrangler deploy`. Add `public/_headers` with `Content-Type: application/wasm` for `/mpy/*.wasm` if needed.

## Verified MicroPython facts (tested in Node)
- `@micropython/micropython-webassembly-browser` (installed) sets `globalThis.loadMicroPython` (no ESM export). **Requires JSPI**. `jsffi.run_sync(promise)` inside `runPythonAsync` blocks Python on a JS promise = real-time `time.sleep_ms`. Node needs `--experimental-wasm-jspi`; Chrome 137+ has it on.
- Fallback `@micropython/micropython-webassembly-pyscript` (installed, asyncify, no run_sync). Top-level `await` works in `runPythonAsync`; awaiting a JS promise from Python works. Worker transforms source (`toAsyncSource`).
- Errors throw `PythonError` whose `.message` is the full traceback.
- API: `mp.registerJsModule(name, obj)`, `mp.FS.writeFile/mkdir`, `mp.runPythonAsync(code)`, `loadMicroPython({stdout, stderr, linebuffer, heapsize, url})`. The .mjs finds its .wasm next to itself (scriptDirectory).
- **TODO:** add `scripts/copy-mpy.mjs` that copies `node_modules/@micropython/micropython-webassembly-browser/micropython.{mjs,wasm}` → `public/mpy/jspi/` and `.../micropython-webassembly-pyscript/micropython.{mjs,wasm}` → `public/mpy/asyncify/`; wire as `predev`/`prebuild` npm scripts. Worker imports `/mpy/jspi/micropython.mjs` or `/mpy/asyncify/micropython.mjs`.
- Unverified: whether a Python `bytearray` passed to JS arrives as Uint8Array or a proxy (worker `toArray` handles both; if broken, pass `list(self.buffer)` in ssd1306 shim). Whether `sys.modules['time'] = zap_time` overrides builtin `time` (believed yes) — verify in Node quickly.

## Files DONE
- `package.json` (deps installed: vite 8, react 19, three 0.187, r3f 9, drei 10, postprocessing, zustand 5, monaco react, lucide, firebase 13, tailwind 4, TS 7, playwright), `vite.config.ts`, `tsconfig.json`, `index.html`, `public/zap.svg`, `.gitignore`
- `src/contracts/types.ts` (spec types + NetlistSnapshot, SerialLine, RuntimeStatus, ToolMode, CameraPreset, ThemeMode, CloudUser, SyncStatus, ProgressDoc; PlacedComponent has `anchor?: hole id`)
- `src/contracts/pinout.ts` (ESP32 30-pin DOIT pins, ADC1/ADC2/touch/input-only/strapping tables, breadboard geometry `breadboardPinToWorld`, `holeNetKey`, `worldToHole`, `resolvePosition`, `pinWorld`, rails TP/TN/BP/BN). Convention: **TP=3V3, TN=GND, BP=5V, BN=GND**. ESP32 sits off-board at x=-11.4; wires go from its header pins.
- `src/contracts/runtimeBridge.ts` (registerRuntime/getRuntime, registerCloud/getCloud `ICloudService`, registerSfx/getSfx)
- `src/contracts/theme.ts` (BRAND, SCENE_THEME dark/light, WIRE_COLORS)
- `src/data/components.ts` (all 17 kinds, pin layouts at breadboard pitch, sizes, activeMa) — TS instead of JSON (deliberate)
- `src/data/missions.ts` (M1–M5 with starter/solution code, layouts via anchors, reference wires, criteria, rubric; SANDBOX) — TS instead of JSON
- `src/store/workbenchStore.ts` (full Zustand store + persist `zap_v1`; actions for missions, wiring undo/redo, autoWire, loadSolution, hints, tools, stimulus, sim frames, scope, serial, results/XP, theme, chrome toggles, toast, cloud user/sync, export/merge progress). Note: `codeByMission[id]` may be empty → UI must fall back to mission starterCode.
- `scripts/build-assets.mjs` → **8/8 forma-3d GLBs** generated in `public/models/` + `manifest.json` (Z-up mm scripts, GLB in metres Y-up → scale ×100 to scene units and fit to `ComponentDef.size`).
- `src/sim/simTypes.ts` (SensorContext, FirmwareSnapshot, worker message protocol)
- `src/sim/esp32Shims.ts` (machine Pin/PWM/ADC/TouchPad/I2C/SoftI2C/UART/Timer/WDT/time_pulse_us/deepsleep; time w/ JSPI blocking; ssd1306 with 5×7 font; neopixel; dht; network; PRELUDE injecting sys.modules + `__zsleep*` async helpers)
- `src/sim/micropython.worker.ts` (hardware bridge `_zaphw`, JSPI/asyncify modes, `toAsyncSource` transform, deep-sleep reboot loop ×40 time compression, 30 Hz FRAME + SERIAL, ERROR with line number). Not yet type-checked or run.

## Remaining work (in order)
Steps 1–10 DONE (2026-12-15): copy-mpy, solver, power, grader, audio, runtime controller, scene, UI, cloud, build clean, smoke 12/12, HANDOFF.md. All 5 missions verified passing in-browser (JSPI + asyncify).
11. Deploy: Cloudflare `wrangler deploy` (Workers static assets); retry `firebase deploy --only firestore,auth`; add the workers.dev host to Firebase Auth authorized domains.

## Commands
- `npm run dev` · `npm run build` · `npm run preview` · `npm run smoke` · `npm run assets`
