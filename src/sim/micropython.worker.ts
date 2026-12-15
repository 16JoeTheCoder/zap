/// <reference lib="webworker" />
// ZAP — dedicated MicroPython runtime worker.
// JSPI browsers: official @micropython/micropython-webassembly-browser, time.sleep blocks via jsffi.run_sync.
// Others: asyncify build + source transform (sleep -> await, def -> async def) so the SAME code runs.
import { PRELUDE, shimFiles } from './esp32Shims';
import { emptyContext, emptyFirmware, type FirmwareSnapshot, type FromWorker, type SensorContext, type ToWorker } from './simTypes';

declare const self: DedicatedWorkerGlobalScope;

interface MpInstance {
  FS: { mkdir(p: string): void; writeFile(p: string, d: string): void };
  registerJsModule(name: string, mod: object): void;
  runPythonAsync(code: string): Promise<unknown>;
}
type LoadMp = (o: { stdout?: (l: string) => void; stderr?: (l: string) => void; heapsize?: number; linebuffer?: boolean }) => Promise<MpInstance>;

const VALID_GPIO = new Set([0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39]);
const ADC2 = new Set([0, 2, 4, 12, 13, 14, 15, 25, 26, 27]);
const TOUCH = new Set([4, 0, 2, 15, 13, 12, 14, 27, 33, 32]);
const INPUT_ONLY = new Set([34, 35, 36, 39]);

const JSPI = typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function';

let ctx: SensorContext = emptyContext();
let fw: FirmwareSnapshot = emptyFirmware();
let bootT = performance.now();
let sleepAccount = 0;
let deepSleepRequested = -1;
let lastFrame = 0;
let serialQueue: { level: 'out' | 'err' | 'sys'; text: string }[] = [];
let mode: 'jspi' | 'asyncify' = JSPI ? 'jspi' : 'asyncify';
const adc2Set = new Set<number>();
const readSet = new Set<number>();
const adcSet = new Set<number>();
const touchSet = new Set<number>();
const inputOnlySet = new Set<number>();

const post = (m: FromWorker) => self.postMessage(m);

function flush(force = false) {
  const now = performance.now();
  if (!force && now - lastFrame < 33) return;
  lastFrame = now;
  fw.adc2Conflict = [...adc2Set];
  fw.readPins = [...readSet];
  fw.adcPins = [...adcSet];
  fw.touchPins = [...touchSet];
  fw.inputOnlyViolations = [...inputOnlySet];
  fw.activeMs = Math.max(0, now - bootT - sleepAccount * 0) ;
  post({ type: 'FRAME', fw: { ...fw } });
  if (serialQueue.length) {
    post({ type: 'SERIAL', lines: serialQueue });
    serialQueue = [];
  }
}
setInterval(() => flush(), 33);

function serial(level: 'out' | 'err' | 'sys', text: string) {
  serialQueue.push({ level, text });
  if (serialQueue.length > 200) serialQueue = serialQueue.slice(-200);
}

const noise = (a: number) => (Math.random() - 0.5) * a;

function toArray(v: unknown): number[] {
  if (Array.isArray(v)) return v as number[];
  if (v instanceof Uint8Array) return Array.from(v);
  if (v && typeof (v as { length?: number }).length === 'number') {
    const o = v as ArrayLike<number>;
    const out: number[] = [];
    for (let i = 0; i < o.length; i++) out.push(Number(o[i]));
    return out;
  }
  return [];
}

const hw = {
  jspi: () => mode === 'jspi',
  pin_check: (g: number) => VALID_GPIO.has(g),
  pin_init(g: number, m: number, pull: number) {
    const prev = fw.pinModes[g] ?? { mode: 1, pull: 0 };
    const next = { mode: m === -1 ? prev.mode : m, pull: pull === -1 ? prev.pull : pull };
    fw.pinModes = { ...fw.pinModes, [g]: next };
    if (INPUT_ONLY.has(g) && (next.mode === 3 || next.mode === 7 || next.pull > 0)) inputOnlySet.add(g);
    if (fw.pwm[g] && next.mode !== 3) { const p = { ...fw.pwm }; delete p[g]; fw.pwm = p; }
    flush();
  },
  pin_write(g: number, v: number) {
    if (!fw.pinModes[g]) fw.pinModes = { ...fw.pinModes, [g]: { mode: 3, pull: 0 } };
    if (INPUT_ONLY.has(g)) inputOnlySet.add(g);
    if (fw.pwm[g]) { const p = { ...fw.pwm }; delete p[g]; fw.pwm = p; }
    fw.levels = { ...fw.levels, [g]: v ? 1 : 0 };
    flush();
  },
  pin_read(g: number): number {
    readSet.add(g);
    const pm = fw.pinModes[g];
    if (pm && (pm.mode === 3 || pm.mode === 7) && !INPUT_ONLY.has(g)) return fw.levels[g] ?? 0;
    const ext = ctx.pinInputs[g];
    if (ext !== undefined) return ext;
    if (pm?.pull === 2) return 1;
    if (pm?.pull === 1) return 0;
    return Math.random() < 0.5 ? 0 : 1;
  },
  pwm_set(g: number, f: number, d: number) {
    const p = { ...fw.pwm };
    if (f <= 0) delete p[g];
    else p[g] = { freq: f, duty: Math.max(0, Math.min(1, d)) };
    fw.pwm = p;
    fw.pinModes = { ...fw.pinModes, [g]: { mode: 3, pull: 0 } };
    if (INPUT_ONLY.has(g)) inputOnlySet.add(g);
    flush();
  },
  adc_init(g: number) { adcSet.add(g); },
  adc_read(g: number): number {
    adcSet.add(g);
    if (fw.wifi && ADC2.has(g)) { adc2Set.add(g); flush(); return -1; }
    const v = ctx.adc[g];
    if (v === undefined) return Math.max(0, 0.6 + noise(1.1));
    return Math.max(0, v + noise(0.012));
  },
  touch_init(g: number) { touchSet.add(g); return TOUCH.has(g); },
  touch_read(g: number) {
    const v = ctx.touch[g];
    return Math.round((v ?? 640) + noise(16));
  },
  i2c_init(sda: number, scl: number) {
    if (!fw.i2cBuses.some((b) => b.sda === sda && b.scl === scl)) fw.i2cBuses = [...fw.i2cBuses, { sda, scl }];
  },
  i2c_ack: (sda: number, scl: number) => !!ctx.i2cAck[`${sda},${scl}`],
  oled_attach(sda: number, scl: number) { fw.oledAttached = { sda, scl }; flush(true); },
  oled_flush(sda: number, scl: number, buf: unknown, inv: number) {
    if (!ctx.i2cAck[`${sda},${scl}`]) return false;
    fw.oled = { sda, scl, buffer: toArray(buf), inverted: !!inv };
    flush();
    return true;
  },
  np_init(g: number, n: number) {
    fw.np = { ...fw.np, [g]: new Array(n * 3).fill(0) };
    fw.pinModes = { ...fw.pinModes, [g]: { mode: 3, pull: 0 } };
  },
  np_write(g: number, flat: unknown) { fw.np = { ...fw.np, [g]: toArray(flat) }; flush(); },
  dht_measure(g: number): number[] {
    fw.dhtReads = { ...fw.dhtReads, [g]: (fw.dhtReads[g] ?? 0) + 1 };
    const r = ctx.dht[g];
    flush();
    return r ? [r[0], r[1]] : [-999, 0];
  },
  wifi_active(v: number) {
    fw.wifi = !!v;
    if (v) serial('sys', 'I (wifi) STA started — ADC2 now reserved by the radio');
    flush(true);
  },
  deepsleep(ms: number) { deepSleepRequested = Math.max(0, ms); },
  account_sleep(ms: number) { sleepAccount += Math.max(0, ms); },
  sleep_p: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, Math.min(ms, 60000)))),
  sleep_us(us: number) { sleepAccount += us / 1000; },
  ticks_ms: () => performance.now() - bootT,
  epoch_s: () => Date.now() / 1000,
  localtime(secs: number) {
    const d = secs < 0 ? new Date() : new Date(secs * 1000);
    const start = new Date(d.getFullYear(), 0, 0);
    const yd = Math.floor((d.getTime() - start.getTime()) / 86400000);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), (d.getDay() + 6) % 7, yd];
  },
  serial_print(text: string, level: number) { serial(level === 1 ? 'err' : level === 2 ? 'sys' : 'out', String(text)); },
  pulse_in(g: number, _level: number, timeout: number): number {
    fw.pulseReads++;
    readSet.add(g);
    const v = ctx.pulse[g];
    const trig = ctx.pulseTrig[g];
    if (v === undefined || v < 0) return -1;
    if (trig !== undefined && fw.pinModes[trig]?.mode !== 3) return -1;
    if (v > timeout) return -1;
    return Math.round(v + noise(8));
  },
  reset_cause: () => (fw.bootCount > 1 ? 4 : 1),
};

// ---------------------------------------------------------- asyncify source transform
export function toAsyncSource(src: string): string {
  const lines = src.replace(/\t/g, '    ').split('\n');
  const funcNames = new Set<string>();
  const methodNames = new Set<string>();
  let classIndent = -1;
  for (const line of lines) {
    const ind = line.length - line.trimStart().length;
    const cm = /^\s*class\s+\w+/.exec(line);
    if (cm) { classIndent = ind; continue; }
    if (classIndent >= 0 && line.trim() && ind <= classIndent) classIndent = -1;
    const dm = /^\s*def\s+(\w+)\s*\(/.exec(line);
    if (dm && !dm[1].startsWith('__')) (classIndent >= 0 && ind > classIndent ? methodNames : funcNames).add(dm[1]);
  }
  const strRe = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*)/g;
  const transformCode = (code: string) => {
    let out = code;
    out = out.replace(/(^|\n)(\s*)def\s+(?!__)(\w+)\s*\(/g, '$1$2async def $3(');
    out = out.replace(/(?<![\w.])(?:u?time\.)?(sleep_ms|sleep_us|sleep)\s*\(/g, (m, fn: string, off: number, full: string) => {
      const before = full.slice(Math.max(0, off - 10), off);
      if (/def\s+$/.test(before)) return m;
      return `await __z${fn}(`;
    });
    for (const n of funcNames) {
      out = out.replace(new RegExp(`(?<![\\w.])(?<!def )${n}\\s*\\(`, 'g'), `await ${n}(`);
    }
    for (const n of methodNames) {
      out = out.replace(new RegExp(`([A-Za-z_][\\w]*(?:\\.[A-Za-z_]\\w*)*)\\.${n}\\s*\\(`, 'g'), `await $1.${n}(`);
    }
    out = out.replace(/async def await /g, 'async def ');
    return out;
  };
  // transform code regions only (skip strings/comments)
  const joined = lines.join('\n');
  let result = '';
  let last = 0;
  for (const m of joined.matchAll(strRe)) {
    result += transformCode(joined.slice(last, m.index));
    result += m[0];
    last = (m.index ?? 0) + m[0].length;
  }
  result += transformCode(joined.slice(last));
  return result;
}

// ---------------------------------------------------------- boot loop
async function loadRuntime(): Promise<LoadMp> {
  const url = mode === 'jspi' ? '/mpy/jspi/micropython.mjs' : '/mpy/asyncify/micropython.mjs';
  await import(/* @vite-ignore */ url);
  return (globalThis as unknown as { loadMicroPython: LoadMp }).loadMicroPython;
}

function errorLine(text: string): number | null {
  const all = [...text.matchAll(/File "<stdin>", line (\d+)/g)];
  return all.length ? Number(all[all.length - 1][1]) : null;
}

async function bootOnce(code: string, loadMp: LoadMp): Promise<'done' | 'deepsleep' | 'reset' | 'error'> {
  bootT = performance.now();
  sleepAccount = 0;
  deepSleepRequested = -1;
  fw.bootCount++;
  fw.bootMs = bootT;
  const mp = await loadMp({
    heapsize: 2 * 1024 * 1024,
    linebuffer: true,
    stdout: (l) => serial('out', l),
    stderr: (l) => serial('err', l),
  });
  try { mp.FS.mkdir('/zap'); } catch { /* exists */ }
  for (const [p, src] of Object.entries(shimFiles())) mp.FS.writeFile(p, src);
  mp.registerJsModule('_zaphw', hw);
  await mp.runPythonAsync(PRELUDE);
  post({ type: 'STATUS', status: 'running', mode });
  const program = mode === 'jspi' ? code : toAsyncSource(code);
  try {
    await mp.runPythonAsync(program);
    flush(true);
    return 'done';
  } catch (e) {
    const text = String((e as Error)?.message ?? e);
    if (deepSleepRequested >= 0 || text.includes('__zap_deepsleep__')) return 'deepsleep';
    if (text.includes('__zap_reset__')) return 'reset';
    const clean = text.replace(/\n$/, '');
    serial('err', clean);
    flush(true);
    post({ type: 'ERROR', text: clean, line: errorLine(clean) });
    return 'error';
  }
}

async function run(code: string) {
  post({ type: 'STATUS', status: 'booting', mode });
  serial('sys', 'ets Jun  8 2016 00:22:57');
  serial('sys', 'rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)');
  serial('sys', `MicroPython v1.30 on ESP32 (ZAP sim · ${mode === 'jspi' ? 'JSPI real-time' : 'async compat'})`);
  let loadMp: LoadMp;
  try {
    loadMp = await loadRuntime();
  } catch (e) {
    // JSPI module failed to instantiate: fall back to asyncify build
    if (mode === 'jspi') {
      mode = 'asyncify';
      loadMp = await loadRuntime();
    } else throw e;
  }
  for (;;) {
    const res = await bootOnce(code, loadMp);
    if (res === 'deepsleep') {
      const ms = Math.max(0, deepSleepRequested);
      const activeMs = performance.now() - bootT;
      fw.deepSleepMs = ms;
      fw.activeMs = activeMs;
      flush(true);
      post({ type: 'DEEPSLEEP', ms, activeMs });
      post({ type: 'STATUS', status: 'sleeping', mode });
      serial('sys', `[deepsleep] ${ms} ms  (sim time-compressed ×40)`);
      flush(true);
      await new Promise((r) => setTimeout(r, Math.min(2500, Math.max(500, ms / 40))));
      // pins lose state in deep sleep
      fw.levels = {}; fw.pwm = {}; fw.np = {};
      serial('sys', 'ets Jun  8 2016 00:22:57');
      serial('sys', 'rst:0x5 (DEEPSLEEP_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)');
      continue;
    }
    if (res === 'reset') { serial('sys', 'rst:0xc (SW_CPU_RESET)'); fw.levels = {}; fw.pwm = {}; continue; }
    if (res === 'done') { serial('sys', 'MicroPython program finished. REPL idle.'); post({ type: 'STATUS', status: 'stopped', mode }); }
    if (res === 'error') post({ type: 'STATUS', status: 'error', mode });
    flush(true);
    return;
  }
}

self.onmessage = (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  if (msg.type === 'CONTEXT') { ctx = msg.context; return; }
  if (msg.type === 'START') {
    ctx = msg.context;
    if (msg.forceAsyncify) mode = 'asyncify';
    run(msg.code).catch((e) => {
      const text = String((e as Error)?.message ?? e);
      serial('err', `Runtime failed to start: ${text}`);
      flush(true);
      post({ type: 'ERROR', text, line: null });
      post({ type: 'STATUS', status: 'error', mode });
    });
  }
};
