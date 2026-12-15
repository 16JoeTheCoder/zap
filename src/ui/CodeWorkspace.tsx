import { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import './monacoSetup';
import { Terminal, ShieldAlert, BatteryMedium, Trash2, RotateCcw, Crosshair, AlertTriangle, OctagonAlert, CheckCircle2 } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { getMission, SANDBOX_CODE, SANDBOX_ID } from '../data/missions';
import { getRuntime } from '../contracts/runtimeBridge';
import type { BottomTab } from '../contracts/types';
import { MOD } from './helpers';

type MonacoEditor = Parameters<OnMount>[0];
type MonacoNS = Parameters<OnMount>[1];

function CodeEditor() {
  const id = useWorkbench((s) => s.activeMissionId);
  const code = useWorkbench((s) => s.codeByMission[s.activeMissionId]);
  const setCode = useWorkbench((s) => s.setCode);
  const theme = useWorkbench((s) => s.theme);
  const fallback = id === SANDBOX_ID ? SANDBOX_CODE : getMission(id)?.starterCode ?? '';
  const ed = useRef<MonacoEditor | null>(null);
  const ns = useRef<MonacoNS | null>(null);
  const deco = useRef<string[]>([]);

  useEffect(() => {
    const onErr = (e: Event) => {
      const line = (e as CustomEvent<number | null>).detail;
      const editor = ed.current, m = ns.current;
      if (!editor || !m) return;
      deco.current = editor.deltaDecorations(deco.current, line ? [{
        range: new m.Range(line, 1, line, 1),
        options: { isWholeLine: true, className: 'zap-error-line', glyphMarginClassName: 'zap-error-glyph', linesDecorationsClassName: 'zap-error-bar' },
      }] : []);
      if (line) editor.revealLineInCenterIfOutsideViewport(line);
    };
    window.addEventListener('zap:error-line', onErr);
    return () => window.removeEventListener('zap:error-line', onErr);
  }, []);

  const onMount: OnMount = (editor, monaco) => {
    ed.current = editor;
    ns.current = monaco;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => window.dispatchEvent(new Event('zap:run')));
    editor.onDidChangeModelContent(() => { if (deco.current.length) deco.current = editor.deltaDecorations(deco.current, []); });
  };

  return (
    <Editor
      key={id}
      height="100%"
      language="python"
      theme={theme === 'dark' ? 'zap-dark' : 'zap-light'}
      value={code || fallback}
      onChange={(v) => setCode(v ?? '')}
      onMount={onMount}
      loading={<div className="h-full grid place-items-center micro">Loading editor…</div>}
      options={{
        fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
        fontSize: 13,
        lineHeight: 20,
        fontLigatures: true,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'all',
        padding: { top: 12, bottom: 12 },
        tabSize: 4,
        insertSpaces: true,
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        glyphMargin: true,
        lineNumbersMinChars: 3,
        folding: false,
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        overviewRulerBorder: false,
        automaticLayout: true,
        guides: { indentation: true },
        bracketPairColorization: { enabled: false },
      }}
    />
  );
}

function SerialPanel() {
  const logs = useWorkbench((s) => s.serialLogs);
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [logs]);
  return (
    <div
      ref={ref}
      data-testid="serial-output"
      className="h-full overflow-y-auto px-3 py-2 mono text-[12px] leading-[1.6] select-text"
      onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
      role="log"
      aria-live="polite"
    >
      {logs.length === 0 && <div className="text-faint">Serial @ 115200 baud — press <span className="kbd">Run</span> to boot the ESP32.</div>}
      {logs.map((l) => (
        <div key={l.id} className={`whitespace-pre-wrap break-words ${l.level === 'err' ? 'text-rose' : l.level === 'sys' ? 'text-faint' : 'text-ink'}`}>
          {l.text || ' '}
        </div>
      ))}
    </div>
  );
}

function DiagnosticsPanel() {
  const faults = useWorkbench((s) => s.faults);
  const focus = useWorkbench((s) => s.focusComponent);
  return (
    <div data-testid="diagnostics-panel" className="h-full overflow-y-auto p-2.5 space-y-2">
      {faults.length === 0 && (
        <div className="h-full grid place-items-center text-center">
          <div>
            <CheckCircle2 className="size-6 mx-auto text-emerald" />
            <div className="text-[13px] text-ink mt-2">All clear</div>
            <div className="text-[12px] text-dim mt-0.5">No shorts, overloads or pin conflicts detected.</div>
          </div>
        </div>
      )}
      {faults.map((f) => (
        <article key={f.id} className="rounded-lg border border-line bg-panel-2 p-3 anim-in" data-fault={f.code}>
          <div className="flex items-start gap-2">
            {f.severity === 'critical' ? <OctagonAlert className="size-4 text-rose shrink-0 mt-[1px]" /> : <AlertTriangle className="size-4 text-amber shrink-0 mt-[1px]" />}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h4 className="text-[13px] font-medium text-ink">{f.title}</h4>
              </div>
              <div className="micro mt-0.5" style={{ color: f.severity === 'critical' ? 'var(--rose)' : 'var(--amber)' }}>{f.code.replace(/_/g, ' ')}</div>
              <p className="text-[12.5px] text-dim leading-[1.55] mt-1.5">{f.explanation}</p>
              <p className="text-[12.5px] leading-[1.55] mt-1.5 text-ink"><span className="mono text-[10.5px] text-volt-text mr-1.5">FIX</span>{f.fixHint}</p>
            </div>
            {f.componentId && (
              <button className="btn btn-ghost btn-icon !h-7 !w-7" title="Show me" aria-label="Focus component" onClick={() => focus(f.componentId!)}>
                <Crosshair className="size-3.5" />
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

function PowerPanel() {
  const o = useWorkbench((s) => s.outputs);
  const usb = useWorkbench((s) => s.stimulus.usbConnected);
  const powered = useWorkbench((s) => s.netlist.esp32Powered);
  const [tick, setTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const breakdown = useMemo(() => { try { return getRuntime().powerBreakdown(); } catch { return []; } }, [tick, o]);
  const battMa = useMemo(() => { try { return getRuntime().batteryMa(); } catch { return 0; } }, [tick, o]);
  const target = 24;
  const hrsPct = Math.min(100, (o.projectedHours / 48) * 100);
  const Stat = ({ k, v, sub, c }: { k: string; v: string; sub?: string; c?: string }) => (
    <div className="rounded-lg border border-line bg-panel-2 px-3 py-2.5">
      <div className="micro">{k}</div>
      <div className="mono text-[18px] mt-1 text-ink" style={c ? { color: c } : undefined}>{v}</div>
      {sub && <div className="text-[11px] text-faint mt-0.5">{sub}</div>}
    </div>
  );
  return (
    <div className="h-full overflow-y-auto p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Stat k="Supply" v={usb ? 'USB 5 V' : powered ? 'LiPo → boost' : 'None'} sub={`bus ${o.busVoltage.toFixed(2)} V`} c={!powered ? 'var(--rose)' : undefined} />
        <Stat k="Draw now" v={`${o.activeCurrentMa.toFixed(0)} mA`} sub={`avg ${o.avgCurrentMa.toFixed(1)} mA${o.deepSleepMs ? ' · duty-cycled' : ''}`} />
        <Stat k="Battery" v={usb ? 'Charging' : `${o.batteryPct.toFixed(0)} %`} sub={usb ? 'TP4056 topping up' : `${battMa.toFixed(1)} mA from cell`} c={!usb && o.batteryPct < 20 ? 'var(--rose)' : undefined} />
        <Stat k="Autonomy" v={usb ? '∞' : `${o.projectedHours.toFixed(1)} h`} sub={`target ${target} h`} c={!usb ? (o.projectedHours >= target ? 'var(--emerald)' : 'var(--amber)') : undefined} />
      </div>
      {!usb && (
        <div className="mt-3">
          <div className="flex justify-between micro mb-1"><span>0 h</span><span>24 h target</span><span>48 h</span></div>
          <div className="relative h-2 rounded-full bg-panel-3 overflow-hidden">
            <div className="h-full transition-[width] duration-500" style={{ width: `${hrsPct}%`, background: o.projectedHours >= target ? 'var(--emerald)' : 'var(--amber)' }} />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-ink/50" />
          </div>
        </div>
      )}
      <div className="micro mt-4 mb-1.5">⌁ Load breakdown</div>
      <div className="rounded-lg border border-line divide-y divide-line">
        {breakdown.length === 0 && <div className="px-3 py-2 text-[12px] text-faint">Nothing is drawing current.</div>}
        {breakdown.map((b, i) => (
          <div key={i} className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
            <span className="flex-1 text-dim truncate">{b.label}</span>
            <div className="w-24 h-1 rounded-full bg-panel-3 overflow-hidden"><div className="h-full bg-cyan" style={{ width: `${Math.min(100, (b.mA / 250) * 100)}%` }} /></div>
            <span className="mono w-16 text-right text-ink">{b.mA.toFixed(1)} mA</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CodeWorkspace() {
  const tab = useWorkbench((s) => s.bottomTab);
  const setTab = useWorkbench((s) => s.setBottomTab);
  const faults = useWorkbench((s) => s.faults);
  const clearSerial = useWorkbench((s) => s.clearSerial);
  const id = useWorkbench((s) => s.activeMissionId);
  const setCode = useWorkbench((s) => s.setCode);
  const width = useWorkbench((s) => s.rightPaneWidth);
  const setWidth = useWorkbench((s) => s.setRightPaneWidth);
  const crit = faults.filter((f) => f.severity === 'critical').length;
  const [split, setSplit] = useState(0.56);
  const col = useRef<HTMLDivElement>(null);

  // jump to diagnostics when a new critical fault appears
  const lastCrit = useRef(0);
  useEffect(() => {
    if (crit > lastCrit.current) setTab('diagnostics');
    lastCrit.current = crit;
  }, [crit, setTab]);

  const dragX = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX, startW = width;
    const move = (ev: PointerEvent) => setWidth(startW - (ev.clientX - startX));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const dragY = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = col.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const move = (ev: PointerEvent) => setSplit(Math.max(0.2, Math.min(0.85, (ev.clientY - r.top) / r.height)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const tabs: { id: BottomTab; label: string; icon: React.ReactNode; badge?: React.ReactNode }[] = [
    { id: 'serial', label: 'Serial', icon: <Terminal className="size-3.5" /> },
    { id: 'diagnostics', label: 'Diagnostics', icon: <ShieldAlert className="size-3.5" />, badge: faults.length ? <span className={`mono text-[10px] px-1 rounded ${crit ? 'bg-rose text-white' : 'bg-amber text-volt-ink'}`}>{faults.length}</span> : null },
    { id: 'power', label: 'Power', icon: <BatteryMedium className="size-3.5" /> },
  ];

  return (
    <div className="relative shrink-0 flex flex-col border-l border-line bg-panel min-h-0" style={{ width }} ref={col}>
      <div className="absolute -left-[3px] top-0 bottom-0 w-[6px] cursor-col-resize z-20 hover:bg-volt/40 transition-colors" onPointerDown={dragX} role="separator" aria-orientation="vertical" aria-label="Resize code pane" />
      <div className="h-9 shrink-0 flex items-center gap-2 px-3 border-b border-line">
        <span className="mono text-[12px] text-ink flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-volt" />main.py</span>
        <span className="micro">MicroPython 1.30 · ESP32</span>
        <div className="flex-1" />
        <span className="micro hidden xl:inline">{MOD}↵ run</span>
        <button className="btn btn-ghost btn-icon !h-7 !w-7" title="Revert to starter code" aria-label="Revert to starter code"
          onClick={() => { const m = getMission(id); setCode(m ? m.starterCode : SANDBOX_CODE); }}>
          <RotateCcw className="size-3.5" />
        </button>
      </div>
      <div style={{ height: `${split * 100}%` }} className="min-h-0 relative">
        <CodeEditor />
      </div>
      <div className="h-[6px] -my-[3px] relative z-10 cursor-row-resize hover:bg-volt/40 transition-colors" onPointerDown={dragY} role="separator" aria-label="Resize console" />
      <div className="flex-1 min-h-0 flex flex-col border-t border-line">
        <div className="h-8 shrink-0 flex items-center px-1.5 border-b border-line" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}>
              {t.icon}{t.label}{t.badge}
            </button>
          ))}
          <div className="flex-1" />
          {tab === 'serial' && <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={clearSerial} aria-label="Clear serial" title="Clear"><Trash2 className="size-3.5" /></button>}
        </div>
        <div className="flex-1 min-h-0 bg-panel-2/40">
          {tab === 'serial' && <SerialPanel />}
          {tab === 'diagnostics' && <DiagnosticsPanel />}
          {tab === 'power' && <PowerPanel />}
        </div>
      </div>
    </div>
  );
}
