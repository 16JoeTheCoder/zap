import { useEffect, useRef } from 'react';
import { MousePointer2, Spline, Activity, Undo2, Redo2, Box, Square, Cpu, Focus, ScanEye, Zap, Network, PanelLeftOpen, Trash2, X, ArrowLeft, ArrowRight, ArrowUp, ArrowDown } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { WIRE_COLORS } from '../contracts/theme';
import { COMPONENTS, getPinDef } from '../data/components';
import { holeGroupLabel, parseHole } from '../contracts/pinout';
import type { CameraPreset, ToolMode } from '../contracts/types';
import { MOD, formatOhms, fmtV } from './helpers';
import { MiniOscilloscope } from './MiniOscilloscope';

function IconBtn({ active, onClick, label, kbd, children, testId }: { active?: boolean; onClick: () => void; label: string; kbd?: string; children: React.ReactNode; testId?: string }) {
  return (
    <button
      data-testid={testId}
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={kbd ? `${label} (${kbd})` : label}
      className={`relative size-8 grid place-items-center rounded-md transition-colors ${active ? 'bg-volt text-volt-ink' : 'text-dim hover:text-ink hover:bg-panel-3'}`}
    >
      {children}
    </button>
  );
}

function ToolDock() {
  const mode = useWorkbench((s) => s.toolMode);
  const setMode = useWorkbench((s) => s.setToolMode);
  const color = useWorkbench((s) => s.wireColor);
  const setColor = useWorkbench((s) => s.setWireColor);
  const undo = useWorkbench((s) => s.undo);
  const redo = useWorkbench((s) => s.redo);
  const canUndo = useWorkbench((s) => s.wireHistory.past.length > 0);
  const canRedo = useWorkbench((s) => s.wireHistory.future.length > 0);
  const tools: { id: ToolMode; label: string; kbd: string; icon: React.ReactNode }[] = [
    { id: 'select', label: 'Select', kbd: 'V', icon: <MousePointer2 className="size-4" /> },
    { id: 'wire', label: 'Wire', kbd: 'W', icon: <Spline className="size-4" /> },
    { id: 'probe', label: 'Probe', kbd: 'P', icon: <Activity className="size-4" /> },
  ];
  return (
    <div className="glass rounded-lg p-1 flex items-center gap-0.5 pointer-events-auto">
      {tools.map((t) => (
        <IconBtn key={t.id} testId={`tool-${t.id}`} active={mode === t.id} onClick={() => setMode(t.id)} label={t.label} kbd={t.kbd}>{t.icon}</IconBtn>
      ))}
      {mode === 'wire' && (
        <>
          <div className="w-px h-5 bg-line mx-1" />
          {WIRE_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} aria-label={`Wire colour ${c}`} className="size-5 rounded-[5px] grid place-items-center" style={{ outline: color === c ? '2px solid var(--text)' : 'none', outlineOffset: 1 }}>
              <span className="size-3.5 rounded-[4px] border border-line-strong" style={{ background: c }} />
            </button>
          ))}
        </>
      )}
      <div className="w-px h-5 bg-line mx-1" />
      <IconBtn onClick={undo} label="Undo wire" kbd={`${MOD} Z`}><Undo2 className={`size-4 ${canUndo ? '' : 'opacity-35'}`} /></IconBtn>
      <IconBtn onClick={redo} label="Redo wire" kbd={`${MOD} ⇧ Z`}><Redo2 className={`size-4 ${canRedo ? '' : 'opacity-35'}`} /></IconBtn>
    </div>
  );
}

function ViewDock() {
  const preset = useWorkbench((s) => s.cameraPreset);
  const setPreset = useWorkbench((s) => s.setCameraPreset);
  const xray = useWorkbench((s) => s.xrayMode);
  const flow = useWorkbench((s) => s.electronFlowMode);
  const schem = useWorkbench((s) => s.schematicOpen);
  const toggleXray = useWorkbench((s) => s.toggleXray);
  const toggleFlow = useWorkbench((s) => s.toggleFlow);
  const setSchem = useWorkbench((s) => s.setSchematicOpen);
  const sel = useWorkbench((s) => s.selectedComponentId);
  const cams: { id: CameraPreset; label: string; icon: React.ReactNode }[] = [
    { id: 'iso', label: 'Isometric', icon: <Box className="size-4" /> },
    { id: 'top', label: 'Top down', icon: <Square className="size-4" /> },
    { id: 'pinout', label: 'ESP32 pinout', icon: <Cpu className="size-4" /> },
  ];
  return (
    <div className="glass rounded-lg p-1 flex items-center gap-0.5 pointer-events-auto">
      {cams.map((c) => <IconBtn key={c.id} active={preset === c.id} onClick={() => setPreset(c.id)} label={c.label}>{c.icon}</IconBtn>)}
      <IconBtn active={preset === 'focus'} onClick={() => sel && setPreset('focus')} label={sel ? 'Focus selection' : 'Select a part to focus'}><Focus className={`size-4 ${sel ? '' : 'opacity-35'}`} /></IconBtn>
      <div className="w-px h-5 bg-line mx-1" />
      <IconBtn active={xray} onClick={toggleXray} label="X-ray pins" kbd="X"><ScanEye className="size-4" /></IconBtn>
      <IconBtn active={flow} onClick={toggleFlow} label="Electron flow" kbd="E"><Zap className="size-4" /></IconBtn>
      <IconBtn active={schem} onClick={() => setSchem(!schem)} label="Netlist / schematic" kbd="N" testId="btn-schematic"><Network className="size-4" /></IconBtn>
    </div>
  );
}

function PinTooltip() {
  const hover = useWorkbench((s) => s.hoverPin);
  const comps = useWorkbench((s) => s.components);
  const netlist = useWorkbench((s) => s.netlist);
  const pending = useWorkbench((s) => s.pendingWireStart);
  const tool = useWorkbench((s) => s.toolMode);
  if (!hover && !pending) return null;
  let title = '', sub = '', note = '';
  if (hover) {
    if (hover.componentId === 'breadboard') {
      const h = parseHole(hover.pinId);
      title = hover.pinId;
      sub = holeGroupLabel(hover.pinId);
      if (h?.kind === 'rail') note = { TP: '3V3 by convention', TN: 'GND', BP: '5V by convention', BN: 'GND' }[h.rail];
      const key = netlist.pinToNet[`hole:${h?.kind === 'rail' ? `RAIL_${h.rail}` : h ? `${'ABCDE'.includes(h.row) ? 'COL_L' : 'COL_U'}${h.col}` : ''}`];
      const net = netlist.nets.find((n) => n.key === key);
      if (net) sub += ` · ${net.label} · ${fmtV(net.voltage)}`;
    } else {
      const c = comps.find((x) => x.instanceId === hover.componentId);
      const pd = c ? getPinDef(c.kind, hover.pinId) : undefined;
      title = `${c?.label ?? hover.componentId} · ${pd?.label ?? hover.pinId}`;
      const net = netlist.nets.find((n) => n.key === netlist.pinToNet[`${hover.componentId}:${hover.pinId}`]);
      sub = [pd?.adcChannel, pd?.touchChannel !== undefined ? `TOUCH${pd.touchChannel}` : '', net ? `${net.label} · ${fmtV(net.voltage)}` : 'unconnected'].filter(Boolean).join(' · ');
      note = pd?.warningNote ?? '';
    }
  }
  return (
    <div className="glass rounded-lg px-3 py-2 max-w-[340px] pointer-events-none anim-in" role="status">
      {hover ? (
        <>
          <div className="mono text-[12px] text-ink">{title}</div>
          <div className="text-[11.5px] text-dim mt-0.5">{sub}</div>
          {note && <div className="text-[11.5px] text-amber mt-1">{note}</div>}
        </>
      ) : null}
      {pending && tool === 'wire' && <div className={`micro ${hover ? 'mt-1.5' : ''}`}>Click the other end · Esc cancels</div>}
    </div>
  );
}

function SelectionCard() {
  const id = useWorkbench((s) => s.selectedComponentId);
  const c = useWorkbench((s) => s.components.find((x) => x.instanceId === s.selectedComponentId));
  const remove = useWorkbench((s) => s.removeComponent);
  const select = useWorkbench((s) => s.selectComponent);
  const setProps = useWorkbench((s) => s.setComponentProps);
  if (!id || !c) return null;
  const def = COMPONENTS[c.kind];
  const nudge = (dc: number, dr: number) => window.dispatchEvent(new CustomEvent('zap:nudge', { detail: { dc, dr } }));
  return (
    <div className="glass rounded-lg w-[270px] p-3 pointer-events-auto anim-in" data-testid="selection-card">
      <div className="flex items-start gap-2">
        <span className="size-2.5 rounded-[3px] mt-1.5" style={{ background: def.color }} />
        <div className="flex-1 min-w-0">
          <div className="text-[13px] font-medium text-ink truncate">{c.label}</div>
          <div className="micro mt-0.5">{def.name}{c.anchor ? ` · ${c.anchor}` : ''}</div>
        </div>
        <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={() => select(null)} aria-label="Close"><X className="size-3.5" /></button>
      </div>
      <p className="text-[12px] text-dim leading-[1.5] mt-2">{def.description}</p>
      <div className="flex flex-wrap gap-1 mt-2">
        {def.pins.map((p) => <span key={p.id} className="mono text-[10.5px] px-1.5 py-0.5 rounded border border-line text-dim">{p.label}</span>)}
      </div>
      {c.kind === 'resistor' && (
        <div className="mt-2.5">
          <div className="micro mb-1">Value</div>
          <div className="flex flex-wrap gap-1">
            {[100, 220, 330, 1000, 4700, 10000].map((v) => (
              <button key={v} onClick={() => setProps(c.instanceId, { resistanceOhms: v })} className={`mono text-[11px] h-6 px-1.5 rounded border ${c.props?.resistanceOhms === v ? 'bg-volt text-volt-ink border-transparent' : 'border-line text-ink hover:bg-panel-3'}`}>{formatOhms(v)}</button>
            ))}
          </div>
        </div>
      )}
      {c.kind === 'led' && (
        <div className="mt-2.5 flex gap-1.5">
          {['#F43F5E', '#10B981', '#3B82F6', '#F59E0B', '#F5F5F4'].map((col) => (
            <button key={col} onClick={() => setProps(c.instanceId, { color: col })} aria-label={`LED colour ${col}`} className="size-5 rounded-full border border-line-strong" style={{ background: col, outline: c.props?.color === col ? '2px solid var(--text)' : 'none', outlineOffset: 1 }} />
          ))}
        </div>
      )}
      {c.kind === 'touch_pad' && (
        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="micro mr-1">Finger</span>
          {[0, 1, 2].map((i) => (
            <button key={i} onClick={() => setProps(c.instanceId, { channelIndex: i })} className={`mono text-[11px] h-6 px-2 rounded border ${c.props?.channelIndex === i ? 'bg-volt text-volt-ink border-transparent' : 'border-line text-ink'}`}>{'CEG'[i]}</button>
          ))}
        </div>
      )}
      {c.anchor && (
        <div className="mt-2.5 flex items-center gap-1">
          <span className="micro mr-auto">Move · arrows</span>
          <button className="btn btn-icon !h-6 !w-6" onClick={() => nudge(-1, 0)} aria-label="Move left"><ArrowLeft className="size-3" /></button>
          <button className="btn btn-icon !h-6 !w-6" onClick={() => nudge(0, -1)} aria-label="Move up"><ArrowUp className="size-3" /></button>
          <button className="btn btn-icon !h-6 !w-6" onClick={() => nudge(0, 1)} aria-label="Move down"><ArrowDown className="size-3" /></button>
          <button className="btn btn-icon !h-6 !w-6" onClick={() => nudge(1, 0)} aria-label="Move right"><ArrowRight className="size-3" /></button>
        </div>
      )}
      {c.kind !== 'esp32' && (
        <button className="btn w-full justify-center mt-2.5 hover:!text-rose" onClick={() => remove(c.instanceId)}><Trash2 className="size-3.5" /> Remove part <span className="kbd ml-1">Del</span></button>
      )}
    </div>
  );
}

function StatusStrip() {
  const powered = useWorkbench((s) => s.netlist.esp32Powered);
  const o = useWorkbench((s) => s.outputs);
  const faults = useWorkbench((s) => s.faults);
  const setTab = useWorkbench((s) => s.setBottomTab);
  const crit = faults.some((f) => f.severity === 'critical');
  return (
    <div className="glass rounded-lg h-9 px-3 flex items-center gap-3.5 pointer-events-auto mono text-[11.5px]">
      <span className="flex items-center gap-1.5">
        <span className="size-1.5 rounded-full" style={{ background: powered ? 'var(--emerald)' : 'var(--rose)', boxShadow: powered ? '0 0 6px var(--emerald)' : undefined }} />
        <span className="text-dim">ESP32</span><span className="text-ink">{powered ? 'ON' : 'OFF'}</span>
      </span>
      <span className="text-dim">BUS <span className="text-ink">{o.busVoltage.toFixed(2)}V</span></span>
      <span className="text-dim">I <span className="text-ink">{o.activeCurrentMa.toFixed(0)}mA</span></span>
      {o.wifiActive && <span className="text-cyan">WIFI</span>}
      <button onClick={() => setTab('diagnostics')} className={`flex items-center gap-1 ${faults.length ? (crit ? 'text-rose' : 'text-amber') : 'text-emerald'}`} data-testid="hud-faults">
        {faults.length ? `${faults.length} FAULT${faults.length > 1 ? 'S' : ''}` : 'NO FAULTS'}
      </button>
    </div>
  );
}

export function FloatingHud() {
  const leftOpen = useWorkbench((s) => s.leftRailOpen);
  const setLeftOpen = useWorkbench((s) => s.setLeftRailOpen);
  const probed = useWorkbench((s) => s.probedNetKey);
  const runtime = useWorkbench((s) => s.runtimeStatus);
  const welcome = useRef(false);
  useEffect(() => { welcome.current = true; }, []);
  return (
    <div className="absolute inset-0 pointer-events-none z-10">
      <div className="absolute top-3 left-3 flex items-center gap-2">
        {!leftOpen && (
          <button className="glass rounded-lg size-10 grid place-items-center pointer-events-auto text-dim hover:text-ink" onClick={() => setLeftOpen(true)} aria-label="Open mission panel"><PanelLeftOpen className="size-4" /></button>
        )}
        <ToolDock />
      </div>
      <div className="absolute top-3 right-3"><ViewDock /></div>
      <div className="absolute top-16 right-3"><SelectionCard /></div>
      <div className="absolute bottom-14 left-1/2 -translate-x-1/2"><PinTooltip /></div>
      <div className="absolute bottom-3 left-3"><StatusStrip /></div>
      {probed && <div className="absolute bottom-3 right-3 pointer-events-auto"><MiniOscilloscope /></div>}
      {runtime === 'sleeping' && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 glass rounded-full px-3 h-7 flex items-center gap-2 micro !text-violet">
          <span className="size-1.5 rounded-full bg-violet anim-pulse" /> Deep sleep · 0.6 mA
        </div>
      )}
    </div>
  );
}
