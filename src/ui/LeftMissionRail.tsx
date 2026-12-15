import { useMemo } from 'react';
import { Check, Circle, Lightbulb, Wand2, FileCheck2, Ghost, PanelLeftClose, Plus, Usb, Hand, Thermometer, Droplets, Sun, Ruler, Clock, Star } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { getMission, SANDBOX_ID } from '../data/missions';
import { COMPONENT_KINDS, COMPONENTS } from '../data/components';
import type { WorldStimulus } from '../contracts/types';

function Section({ label, children, right }: { label: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="px-4 py-3.5 border-b border-line">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="micro">⌁ {label}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Slider({ label, icon, value, min, max, step = 1, unit, onChange, testId, accent }: {
  label: string; icon: React.ReactNode; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; testId?: string; accent?: string;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className="block mb-3 last:mb-0">
      <div className="flex items-center justify-between mb-1">
        <span className="flex items-center gap-1.5 text-[12px] text-dim">{icon}{label}</span>
        <span className="mono text-[12px] text-ink" style={accent ? { color: accent } : undefined}>{value}{unit}</span>
      </div>
      <input
        type="range" className="range" min={min} max={max} step={step} value={value} data-testid={testId}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
    </label>
  );
}

function StimulusPanel({ keys }: { keys: (keyof WorldStimulus)[] }) {
  const st = useWorkbench((s) => s.stimulus);
  const set = useWorkbench((s) => s.setStimulus);
  const setTouch = useWorkbench((s) => s.setTouch);
  const ic = 'size-3.5';
  return (
    <div>
      {keys.includes('intruderDistanceCm') && (
        <Slider label="Intruder distance" icon={<Ruler className={ic} />} value={st.intruderDistanceCm} min={2} max={200} unit=" cm" testId="stimulus-distance"
          accent={st.intruderDistanceCm < 25 ? 'var(--rose)' : undefined} onChange={(v) => set({ intruderDistanceCm: v })} />
      )}
      {keys.includes('tempC') && <Slider label="Temperature" icon={<Thermometer className={ic} />} value={st.tempC} min={0} max={50} unit=" °C" testId="stimulus-temp" accent={st.tempC >= 30 ? 'var(--amber)' : undefined} onChange={(v) => set({ tempC: v })} />}
      {keys.includes('humidityPct') && <Slider label="Humidity" icon={<Droplets className={ic} />} value={st.humidityPct} min={5} max={100} unit=" %" onChange={(v) => set({ humidityPct: v })} />}
      {keys.includes('sunAzimuthDeg') && <Slider label="Sun azimuth" icon={<Sun className={ic} />} value={st.sunAzimuthDeg} min={-80} max={80} unit="°" testId="stimulus-azimuth" onChange={(v) => set({ sunAzimuthDeg: v })} />}
      {keys.includes('sunElevationDeg') && <Slider label="Sun elevation" icon={<Sun className={ic} />} value={st.sunElevationDeg} min={5} max={90} unit="°" onChange={(v) => set({ sunElevationDeg: v })} />}
      {keys.includes('timeWarpHours') && <Slider label="Time warp" icon={<Clock className={ic} />} value={st.timeWarpHours} min={0} max={48} unit=" h" testId="stimulus-timewarp" onChange={(v) => set({ timeWarpHours: v })} />}
      {keys.includes('touchPressed') && (
        <div className="mb-3">
          <div className="flex items-center gap-1.5 text-[12px] text-dim mb-1.5"><Hand className={ic} />Touch pads <span className="text-faint">· hold</span></div>
          <div className="grid grid-cols-3 gap-1.5">
            {['C', 'E', 'G'].map((n, i) => (
              <button
                key={n}
                data-testid={`touch-${i}`}
                onPointerDown={(e) => { e.preventDefault(); setTouch(i, true); const up = () => { setTouch(i, false); window.removeEventListener('pointerup', up); }; window.addEventListener('pointerup', up); }}
                className={`h-10 rounded-md border text-[12px] font-medium transition-colors ${st.touchPressed[i] ? 'bg-violet text-white border-transparent' : 'bg-panel-2 border-line text-ink hover:bg-panel-3'}`}
              >Pad {n}</button>
            ))}
          </div>
        </div>
      )}
      {keys.includes('usbConnected') && (
        <button
          data-testid="stimulus-usb"
          onClick={() => set({ usbConnected: !st.usbConnected })}
          className="w-full flex items-center justify-between h-9 px-3 rounded-md border border-line bg-panel-2 hover:bg-panel-3"
        >
          <span className="flex items-center gap-2 text-[12.5px]"><Usb className={ic} /> USB power</span>
          <span className={`relative w-8 h-[18px] rounded-full transition-colors ${st.usbConnected ? 'bg-emerald' : 'bg-panel-3 border border-line-strong'}`}>
            <span className={`absolute top-[2px] size-[14px] rounded-full bg-white shadow transition-[left] ${st.usbConnected ? 'left-[16px]' : 'left-[2px]'}`} />
          </span>
        </button>
      )}
    </div>
  );
}

function PartsPalette() {
  const add = useWorkbench((s) => s.addComponent);
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {COMPONENT_KINDS.filter((k) => k !== 'esp32').map((k) => (
        <button key={k} onClick={() => add(k)} className="group flex items-center gap-2 h-9 px-2 rounded-md border border-line bg-panel-2 hover:bg-panel-3 hover:border-line-strong text-left" title={COMPONENTS[k].description}>
          <span className="size-2.5 rounded-[3px] shrink-0" style={{ background: COMPONENTS[k].color }} />
          <span className="text-[11.5px] text-ink truncate flex-1">{COMPONENTS[k].name}</span>
          <Plus className="size-3 text-faint group-hover:text-ink" />
        </button>
      ))}
    </div>
  );
}

export function LeftMissionRail() {
  const id = useWorkbench((s) => s.activeMissionId);
  const live = useWorkbench((s) => s.liveResult);
  const best = useWorkbench((s) => s.missionResults[id]);
  const hintLevel = useWorkbench((s) => s.hintLevel[id] ?? 0);
  const revealHint = useWorkbench((s) => s.revealHint);
  const autoWire = useWorkbench((s) => s.autoWire);
  const loadSolution = useWorkbench((s) => s.loadSolution);
  const ghost = useWorkbench((s) => s.ghostHintsMode);
  const toggleGhost = useWorkbench((s) => s.toggleGhost);
  const assisted = useWorkbench((s) => !!s.assistsUsed[id]);
  const setOpen = useWorkbench((s) => s.setLeftRailOpen);
  const isRunning = useWorkbench((s) => s.isRunning);
  const m = getMission(id);
  const sandbox = id === SANDBOX_ID;
  const stimKeys = useMemo<(keyof WorldStimulus)[]>(() => (m ? m.activeStimuli : ['intruderDistanceCm', 'tempC', 'humidityPct', 'sunAzimuthDeg', 'sunElevationDeg', 'touchPressed', 'usbConnected']), [m]);
  const diffColor = m?.difficulty === 'Boss' ? 'var(--rose)' : m?.difficulty === 'Intermediate' ? 'var(--amber)' : 'var(--emerald)';

  return (
    <aside className="w-[300px] shrink-0 border-r border-line bg-panel flex flex-col min-h-0" aria-label="Mission">
      <div className="px-4 pt-4 pb-3.5 border-b border-line relative">
        <button className="btn btn-ghost btn-icon absolute right-2 top-2.5 !h-7 !w-7" onClick={() => setOpen(false)} aria-label="Collapse mission panel"><PanelLeftClose className="size-3.5" /></button>
        {m ? (
          <>
            <div className="flex items-center gap-2 mb-2">
              <span className="micro !text-ink">M{m.order}</span>
              <span className="micro" style={{ color: diffColor }}>● {m.difficulty}</span>
              <span className="micro">+{m.xpReward} XP</span>
            </div>
            <h1 className="font-display text-[19px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink pr-6">{m.title}</h1>
            <p className="mono text-[11px] text-dim mt-1.5">{m.subtitle}</p>
            <div className="flex items-center gap-0.5 mt-2.5" aria-label={`${best?.stars ?? 0} of 3 stars`}>
              {[0, 1, 2].map((i) => <Star key={i} className="size-3.5" style={{ color: i < (best?.stars ?? 0) ? 'var(--amber)' : 'var(--line-strong)' }} fill="currentColor" />)}
              <span className="micro ml-2">{best ? 'Best run' : 'Not cleared'}</span>
            </div>
          </>
        ) : (
          <>
            <div className="micro mb-2">Free build</div>
            <h1 className="font-display text-[19px] font-semibold tracking-[-0.02em] text-ink">Sandbox</h1>
            <p className="text-[12.5px] text-dim mt-1.5 leading-relaxed">Drop parts, wire anything, run any MicroPython. The fault engine still watches your back.</p>
          </>
        )}
      </div>
      <div className="flex-1 overflow-y-auto min-h-0">
        {m && (
          <Section label="Brief">
            <p className="text-[13px] leading-[1.6] text-dim">{m.brief}</p>
            <div className="flex flex-wrap gap-1 mt-2.5">
              {m.concepts.map((c) => <span key={c} className="mono text-[10.5px] px-1.5 py-0.5 rounded border border-line text-dim">{c}</span>)}
            </div>
          </Section>
        )}
        {m && (
          <Section label="Objectives" right={live?.passed ? <span className="micro !text-emerald">● Cleared</span> : isRunning ? <span className="micro !text-amber anim-pulse">● Live</span> : null}>
            <ul className="space-y-1.5" data-testid="criteria-list">
              {m.criteriaDefs.map((c) => {
                const ok = live?.criteria.find((x) => x.id === c.id)?.passed ?? (best?.passed && !live ? true : false);
                return (
                  <li key={c.id} className="flex items-start gap-2 text-[12.5px] leading-snug" data-passed={ok}>
                    <span className={`mt-[1px] size-4 shrink-0 grid place-items-center rounded-[4px] ${ok ? 'bg-emerald text-white' : 'border border-line-strong text-transparent'}`}>
                      {ok ? <Check className="size-3" strokeWidth={3} /> : <Circle className="size-2" />}
                    </span>
                    <span className={ok ? 'text-ink' : 'text-dim'}>{c.label}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 grid grid-cols-3 gap-1">
              {m.starRubric.map((r, i) => (
                <div key={i} className="rounded-md border border-line px-1.5 py-1.5 text-center">
                  <div className="text-amber text-[11px] leading-none">{'★'.repeat(i + 1)}</div>
                  <div className="text-[10px] text-faint mt-1 leading-tight">{r}</div>
                </div>
              ))}
            </div>
          </Section>
        )}
        <Section label="World">
          <StimulusPanel keys={stimKeys} />
        </Section>
        {m && (
          <Section label="Hints" right={<span className="micro">{Math.min(hintLevel, m.hints.length)}/{m.hints.length}</span>}>
            <ol className="space-y-2">
              {m.hints.slice(0, hintLevel).map((h, i) => (
                <li key={i} className="flex gap-2 text-[12.5px] leading-[1.55] text-dim anim-in">
                  <span className="mono text-[10.5px] text-volt-text mt-[2px]">{String(i + 1).padStart(2, '0')}</span><span>{h}</span>
                </li>
              ))}
            </ol>
            {hintLevel < m.hints.length && (
              <button className="btn w-full justify-center mt-2" onClick={revealHint} data-testid="btn-hint"><Lightbulb className="size-3.5" /> Reveal hint</button>
            )}
          </Section>
        )}
        {m && (
          <Section label="Assists" right={assisted ? <span className="micro !text-amber">3rd ★ locked</span> : <span className="micro">costs 3rd ★</span>}>
            <div className="grid grid-cols-2 gap-1.5">
              <button data-testid="btn-autowire" className="btn justify-center" onClick={autoWire}><Wand2 className="size-3.5" /> Auto-wire</button>
              <button data-testid="btn-load-solution" className="btn justify-center" onClick={loadSolution}><FileCheck2 className="size-3.5" /> Solution</button>
              <button className={`btn justify-center col-span-2 ${ghost ? '!border-volt !text-volt-text' : ''}`} onClick={toggleGhost} aria-pressed={ghost}>
                <Ghost className="size-3.5" /> {ghost ? 'Hide' : 'Show'} wiring ghosts <span className="text-faint">· free</span>
              </button>
            </div>
          </Section>
        )}
        <Section label={sandbox ? 'Parts bin' : 'Extra parts'}>
          <PartsPalette />
        </Section>
      </div>
    </aside>
  );
}
