// ZAP smoke test: builds must exist (npm run build). Serves dist via `vite preview` and drives Chromium.
// Usage: npm run smoke  [-- --url=https://deployed.host]  (skips local preview when --url is given)
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const argUrl = process.argv.find((a) => a.startsWith('--url='))?.slice(6);
const PORT = 4173;
const BASE = argUrl ?? `http://localhost:${PORT}`;
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` — ${detail}` : ''}`); };

async function waitForServer(url, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

let server = null;
if (!argUrl) {
  server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', shell: process.platform === 'win32' });
  if (!(await waitForServer(BASE))) { console.error('preview server did not start'); server.kill(); process.exit(1); }
}

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=WebAssemblyJSPromiseIntegration'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource.*(googleapis|firebase)/i.test(m.text())) errors.push(m.text()); });

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });

  // 1. shell
  await page.getByTestId('btn-welcome-start').click({ timeout: 15000 });
  check('welcome dismissed', true);
  await page.getByTestId('canvas-container').locator('canvas').waitFor({ timeout: 20000 });
  check('3D canvas mounted', true);
  const options = await page.getByTestId('mission-select').locator('option').count();
  check('mission select lists 5 missions + sandbox', options === 6, `${options} options`);

  // 2. theme toggle
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.getByTestId('theme-toggle').click();
  const after = await page.evaluate(() => document.documentElement.dataset.theme);
  check('theme toggles', before !== after, `${before} → ${after}`);
  await page.getByTestId('theme-toggle').click();

  // 3. M1 end-to-end
  await page.getByTestId('mission-select').selectOption('m1_laser_gate');
  await page.getByTestId('btn-autowire').click();
  await page.getByTestId('btn-load-solution').click();
  await page.waitForSelector('.monaco-editor', { timeout: 20000 });
  await page.getByTestId('btn-run').click();
  await page.getByTestId('serial-output').getByText('ZAP sentinel armed').waitFor({ timeout: 30000 });
  check('MicroPython boots and prints', true, await page.evaluate(() => window.__ZAP_DEBUG__?.().mode));
  await page.getByTestId('stimulus-distance').fill('15');
  await page.waitForFunction(() => window.__ZAP_DEBUG__?.().liveResult?.passed === true, null, { timeout: 20000 });
  const dbg = await page.evaluate(() => { const d = window.__ZAP_DEBUG__(); return { stars: d.liveResult.stars, servo: d.outputs.servoAngles, buzz: d.outputs.buzzerHz }; });
  check('M1 passes (gate, siren, LED)', true, JSON.stringify(dbg));
  await page.getByTestId('btn-stop').click();
  check('stop works', await page.getByTestId('btn-run').isVisible());

  // 4. diagnostics + fault engine
  await page.getByTestId('tab-diagnostics').click();
  check('diagnostics panel', await page.getByTestId('diagnostics-panel').isVisible());
  await page.evaluate(() => {
    const s = window.__ZAP_STORE__.getState();
    s.addWire({ componentId: 'esp32', pinId: '3V3' }, { componentId: 'breadboard', pinId: 'TN19' });
  });
  await page.waitForFunction(() => window.__ZAP_DEBUG__?.().faults.includes('RAIL_SHORT'), null, { timeout: 5000 });
  check('short circuit detected', true);
  await page.evaluate(() => window.__ZAP_STORE__.getState().undo());
  await page.getByTestId('btn-reset').click();

  // 5. persistence key
  const persisted = await page.evaluate(() => { const raw = localStorage.getItem('zap_v1'); return raw ? JSON.parse(raw).state : null; });
  check('progress persisted under zap_v1', !!persisted?.missionResults?.m1_laser_gate, `stars=${persisted?.missionResults?.m1_laser_gate?.stars}`);

  // 6. auth dialog
  await page.getByTestId('btn-signin').click();
  check('auth dialog opens', await page.getByTestId('auth-dialog').isVisible());
  await page.keyboard.press('Escape');

  await page.screenshot({ path: 'smoke-final.png' });
  check('no runtime errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('smoke run', false, String(e).split('\n')[0]);
  await page.screenshot({ path: 'smoke-failure.png' }).catch(() => {});
} finally {
  await browser.close();
  if (server) {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill();
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
