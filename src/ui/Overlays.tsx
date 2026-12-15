// ZAP — schematic drawer, command palette, toast, welcome.
import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Play, Square, RotateCcw, Sun, Moon, Spline, MousePointer2, Activity, Wand2, FileCheck2, Download, Cloud, Box, Cpu, Network, Trash2, Target, ArrowRight, CircleCheck, OctagonAlert, Info, Zap as ZapIcon } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { MISSIONS, SANDBOX_ID } from '../data/missions';
import { COMPONENTS } from '../data/components';
import type { NetKind } from '../contracts/types';
import { ZapGlyph } from './BrandMark';
import { exportBom, exportMainPy, fmtV, resetBoard, runCode, stopCode } from './helpers';

const KIND_COLOR: Record<NetKind, string> = {
  '5v': 'var(--rose)', vbat: 'var(--amber)', '3v3': 'var(--rose)', gnd: 'var(--dim)', gpio: 'var(--cyan)', signal: 'var(--violet)', floating: 'var(--faint)',
};

export function SchematicDrawer() {
  const open = useWorkbench((s) => s.schematicOpen);
  const setOpen = useWorkbench((s) => s.setSchematicOpen);
  const nets = useWorkbench((s) => s.netlist.nets);
  const comps = useWorkbench((s) => s.components);
  const probed = useWorkbench((s) => s.probedNetKey);
  const setProbed = useWorkbench((s) => s.setProbedNet);
  const select = useWorkbench((s) => s.selectComponent);
  if (!open) return null;
  const label = (cid: string) => comps.find((c) => c.instanceId === cid)?.label ?? cid;
  const pinLabel = (cid: string, pid: string) => {
    const c = comps.find((x) => x.instanceId === cid);
    const p = c ? COMPONENTS[c.kind].pins.find((x) => x.id === pid) : undefined;
    return p?.label ?? pid;
  };
  return (
    <div className="absolute left-3 right-3 bottom-14 z-20 max-h-[46%] glass rounded-xl flex flex-col anim-in" data-testid="schematic-drawer">
      <div className="h-10 shrink-0 flex items-center gap-2 px-3.5 border-b border-line">
        <Network className="size-4 text-dim" />
        <span className="text-[13px] font-medium text-ink">Netlist</span>
        <span className="micro">{nets.length} nets · click to probe</span>
        <div className="flex-1" />
        <button className="btn btn-ghost btn-icon !h-7 !w-7" onClick={() => setOpen(false)} aria-label="Close netlist"><X className="size-3.5" /></button>
      </div>
      <div className="overflow-y-auto p-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        {nets.length === 0 && <div className="text-[12.5px] text-dim p-3">No connections yet. Pick the Wire tool (W) and click two holes.</div>}
        {nets.map((n) => (
          <button
            key={n.key}
            onClick={() => setProbed(probed === n.key ? null : n.key)}
            className={`text-left rounded-lg border p-2.5 transition-colors ${probed === n.key ? 'border-cyan bg-panel-3' : 'border-line bg-panel-2 hover:border-line-strong'}`}
          >
            <div className="flex items-center gap-2">
              <span className="w-1 h-4 rounded-full" style={{ background: KIND_COLOR[n.kind] }} />
              <span className="mono text-[12px] text-ink font-medium">{n.label}</span>
              {n.active && <span className="size-1.5 rounded-full bg-volt anim-pulse" title="current flowing" />}
              <span className="flex-1" />
              <span className="mono text-[12px]" style={{ color: n.voltage != null && n.voltage > 0 ? 'var(--text)' : 'var(--faint)' }}>{fmtV(n.voltage)}</span>
            </div>
            <div className="flex flex-wrap gap-1 mt-2">
              {n.nodes.filter((x) => x.componentId !== 'breadboard').map((x) => (
                <span key={`${x.componentId}:${x.pinId}`} onClick={(e) => { e.stopPropagation(); select(x.componentId); }} className="mono text-[10.5px] px-1.5 py-0.5 rounded border border-line text-dim hover:text-ink">
                  {label(x.componentId)}<span className="text-faint">.</span>{pinLabel(x.componentId, x.pinId)}
                </span>
              ))}
              {n.nodes.filter((x) => x.componentId === 'breadboard').length > 0 && (
                <span className="mono text-[10.5px] px-1.5 py-0.5 text-faint">+{n.nodes.filter((x) => x.componentId === 'breadboard').length} holes</span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ command palette
interface Cmd { id: string; label: string; group: string; icon: React.ReactNode; hint?: string; run: () => void }

export function CommandPalette() {
  const open = useWorkbench((s) => s.paletteOpen);
  const setOpen = useWorkbench((s) => s.setPaletteOpen);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setQ(''); setI(0); setTimeout(() => input.current?.focus(), 10); } }, [open]);

  const cmds = useMemo<Cmd[]>(() => {
    const s = () => useWorkbench.getState();
    const ic = 'size-4';
    return [
      { id: 'run', group: 'Runtime', label: 'Run code', icon: <Play className={ic} />, hint: 'Ctrl ↵', run: runCode },
      { id: 'stop', group: 'Runtime', label: 'Stop', icon: <Square className={ic} />, run: stopCode },
      { id: 'reset', group: 'Runtime', label: 'Reset board (EN)', icon: <RotateCcw className={ic} />, run: resetBoard },
      ...MISSIONS.map((m) => ({ id: `m-${m.id}`, group: 'Missions', label: `M${m.order} · ${m.title}`, icon: <Target className={ic} />, hint: m.difficulty, run: () => s().loadMission(m.id) })),
      { id: 'sandbox', group: 'Missions', label: 'Sandbox · free build', icon: <Box className={ic} />, run: () => s().loadMission(SANDBOX_ID) },
      { id: 'select', group: 'Tools', label: 'Select tool', icon: <MousePointer2 className={ic} />, hint: 'V', run: () => s().setToolMode('select') },
      { id: 'wire', group: 'Tools', label: 'Wire tool', icon: <Spline className={ic} />, hint: 'W', run: () => s().setToolMode('wire') },
      { id: 'probe', group: 'Tools', label: 'Probe tool', icon: <Activity className={ic} />, hint: 'P', run: () => s().setToolMode('probe') },
      { id: 'net', group: 'View', label: 'Toggle netlist', icon: <Network className={ic} />, hint: 'N', run: () => s().setSchematicOpen(!s().schematicOpen) },
      { id: 'pinout', group: 'View', label: 'Camera · ESP32 pinout', icon: <Cpu className={ic} />, run: () => s().setCameraPreset('pinout') },
      { id: 'iso', group: 'View', label: 'Camera · isometric', icon: <Box className={ic} />, run: () => s().setCameraPreset('iso') },
      { id: 'theme', group: 'View', label: 'Toggle light / dark', icon: s().theme === 'dark' ? <Sun className={ic} /> : <Moon className={ic} />, run: () => s().toggleTheme() },
      { id: 'autowire', group: 'Assists', label: 'Auto-wire mission', icon: <Wand2 className={ic} />, run: () => s().autoWire() },
      { id: 'solution', group: 'Assists', label: 'Load reference solution', icon: <FileCheck2 className={ic} />, run: () => s().loadSolution() },
      { id: 'resetlayout', group: 'Assists', label: 'Reset layout to mission start', icon: <RotateCcw className={ic} />, run: () => s().resetLayout() },
      { id: 'clear', group: 'Assists', label: 'Clear serial', icon: <Trash2 className={ic} />, run: () => s().clearSerial() },
      { id: 'py', group: 'Export', label: 'Download main.py', icon: <Download className={ic} />, run: exportMainPy },
      { id: 'bom', group: 'Export', label: 'Download BOM (CSV)', icon: <Download className={ic} />, run: exportBom },
      { id: 'auth', group: 'Account', label: 'Sign in / sync progress', icon: <Cloud className={ic} />, run: () => s().setAuthOpen(true) },
    ];
  }, [open]);

  const filtered = cmds.filter((c) => `${c.group} ${c.label}`.toLowerCase().includes(q.toLowerCase()));
  if (!open) return null;
  const exec = (c: Cmd) => { setOpen(false); c.run(); };
  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-start justify-center pt-[14vh]" onMouseDown={() => setOpen(false)}>
      <div className="glass rounded-xl w-[560px] max-w-[92vw] overflow-hidden anim-in" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <div className="flex items-center gap-2.5 px-3.5 h-12 border-b border-line">
          <ZapGlyph size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(filtered.length - 1, x + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
              if (e.key === 'Enter' && filtered[i]) exec(filtered[i]);
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder="Run, switch mission, toggle view…"
            className="flex-1 bg-transparent outline-none text-[14px] text-ink placeholder:text-faint"
          />
          <span className="kbd">esc</span>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-1.5">
          {filtered.length === 0 && <div className="p-4 text-[13px] text-dim">No matches.</div>}
          {filtered.map((c, idx) => (
            <div key={c.id}>
              {(idx === 0 || filtered[idx - 1].group !== c.group) && <div className="micro px-2.5 pt-2 pb-1">{c.group}</div>}
              <button
                onMouseEnter={() => setI(idx)}
                onClick={() => exec(c)}
                className={`w-full flex items-center gap-3 h-9 px-2.5 rounded-md text-left text-[13px] ${idx === i ? 'bg-volt-soft text-ink' : 'text-ink'}`}
              >
                <span className={idx === i ? 'text-volt-text' : 'text-dim'}>{c.icon}</span>
                <span className="flex-1">{c.label}</span>
                {c.hint && <span className="micro">{c.hint}</span>}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ toast
export function Toast() {
  const t = useWorkbench((s) => s.toast);
  const dismiss = useWorkbench((s) => s.dismissToast);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(dismiss, t.tone === 'pass' ? 6000 : 4200);
    return () => clearTimeout(h);
  }, [t, dismiss]);
  if (!t) return null;
  const color = { volt: 'var(--volt)', pass: 'var(--emerald)', fault: 'var(--rose)', info: 'var(--cyan)' }[t.tone];
  const Icon = t.tone === 'pass' ? CircleCheck : t.tone === 'fault' ? OctagonAlert : t.tone === 'volt' ? ZapIcon : Info;
  return (
    <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[60] anim-in" key={t.id} role="status" aria-live="polite" data-testid="toast">
      <div className="glass rounded-lg pl-3 pr-2 py-2.5 flex items-start gap-2.5 min-w-[280px] max-w-[460px]" style={{ borderColor: color }}>
        <Icon className="size-4 shrink-0 mt-[1px]" style={{ color }} />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-medium text-ink">{t.title}</div>
          {t.body && <div className="text-[12px] text-dim mt-0.5 break-words">{t.body}</div>}
        </div>
        <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={dismiss} aria-label="Dismiss"><X className="size-3.5" /></button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ welcome
export function WelcomeOverlay() {
  const seen = useWorkbench((s) => s.welcomeSeen);
  const setSeen = useWorkbench((s) => s.setWelcomeSeen);
  const setAuth = useWorkbench((s) => s.setAuthOpen);
  useEffect(() => {
    if (seen) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter') setSeen(true); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [seen, setSeen]);
  if (seen) return null;
  const steps = [
    { k: '01', t: 'Wire it', d: 'Real 830-point breadboard. Rails, columns and the ESP32 header behave like the hardware.' },
    { k: '02', t: 'Code it', d: 'Genuine MicroPython in WebAssembly — machine, PWM, ADC, I²C, deep sleep.' },
    { k: '03', t: 'Zap it', d: 'Live electrical sim catches shorts, burnt LEDs and ADC2 traps before your solder does.' },
  ];
  return (
    <div className="fixed inset-0 z-[70] bg-bg/70 backdrop-blur-md grid place-items-center p-6" data-testid="welcome">
      <div className="relative w-[640px] max-w-full panel rounded-2xl overflow-hidden anim-in" style={{ boxShadow: 'var(--shadow)' }}>
        <div className="absolute inset-0 perfboard opacity-70 pointer-events-none" />
        <div className="relative p-8">
          <div className="flex items-center gap-3">
            <ZapGlyph size={40} />
            <div>
              <div className="font-display text-[30px] font-[800] tracking-[-0.03em] leading-none text-ink">ZAP</div>
              <div className="micro mt-1.5">ESP32 · MicroPython · Lab</div>
            </div>
          </div>
          <h2 className="font-display text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] mt-7 text-ink">
            Wire it. Code it. <span className="bg-volt text-volt-ink px-1.5">Zap it.</span>
          </h2>
          <p className="text-[14px] text-dim mt-3 max-w-[480px] leading-relaxed">Five missions from tripwire alarms to an off-grid greenhouse. Build the circuit in 3D, write the firmware, and watch real physics push back.</p>
          <div className="grid sm:grid-cols-3 gap-2.5 mt-6">
            {steps.map((s) => (
              <div key={s.k} className="rounded-lg border border-line bg-panel-2 p-3">
                <div className="mono text-[11px] text-volt-text">{s.k}</div>
                <div className="text-[13.5px] font-medium text-ink mt-1">{s.t}</div>
                <div className="text-[12px] text-dim mt-1 leading-[1.5]">{s.d}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-7">
            <button data-testid="btn-welcome-start" className="btn btn-volt chamfer h-10 px-5 text-[13.5px]" onClick={() => setSeen(true)} autoFocus>
              Start Mission 1 <ArrowRight className="size-4" />
            </button>
            <button className="btn h-10 px-4" onClick={() => { setSeen(true); setAuth(true); }}><Cloud className="size-4" /> Sign in to sync progress</button>
            <span className="micro ml-auto hidden sm:inline">Progress saves locally · no account needed</span>
          </div>
        </div>
      </div>
    </div>
  );
}
