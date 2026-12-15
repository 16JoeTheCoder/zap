import { useEffect, useRef, useState } from 'react';
import { Play, Square, RotateCcw, Command, Download, Sun, Moon, ChevronDown, Cloud, CloudOff, LogOut, FileCode2, ListChecks, Star } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { MISSIONS, SANDBOX_ID } from '../data/missions';
import { getCloud } from '../contracts/runtimeBridge';
import { BrandMark } from './BrandMark';
import { exportBom, exportMainPy, maxXp, MOD, resetBoard, runCode, stopCode } from './helpers';

function StatusPill() {
  const status = useWorkbench((s) => s.runtimeStatus);
  const mode = useWorkbench((s) => s.runtimeMode);
  const map: Record<string, { c: string; t: string }> = {
    idle: { c: 'var(--faint)', t: 'Idle' },
    booting: { c: 'var(--amber)', t: 'Booting' },
    running: { c: 'var(--emerald)', t: 'Running' },
    sleeping: { c: 'var(--violet)', t: 'Deep sleep' },
    error: { c: 'var(--rose)', t: 'Traceback' },
    stopped: { c: 'var(--faint)', t: 'Halted' },
  };
  const m = map[status] ?? map.idle;
  return (
    <div className="hidden md:flex items-center gap-2 h-[30px] px-2.5 rounded-md border border-line bg-panel-2" data-testid="runtime-status" title={mode ? `MicroPython · ${mode === 'jspi' ? 'JSPI real-time' : 'asyncify compat'}` : 'MicroPython'}>
      <span className={`size-1.5 rounded-full ${status === 'running' || status === 'booting' ? 'anim-pulse' : ''}`} style={{ background: m.c, boxShadow: status === 'running' ? `0 0 8px ${m.c}` : undefined }} />
      <span className="micro !text-dim !tracking-[0.1em]">{m.t}</span>
      {mode && <span className="micro !text-faint">· {mode === 'jspi' ? 'RT' : 'ASYNC'}</span>}
    </div>
  );
}

function MissionSelect() {
  const active = useWorkbench((s) => s.activeMissionId);
  const results = useWorkbench((s) => s.missionResults);
  const loadMission = useWorkbench((s) => s.loadMission);
  return (
    <div className="relative">
      <select
        data-testid="mission-select"
        aria-label="Mission"
        value={active}
        onChange={(e) => loadMission(e.target.value)}
        className="appearance-none h-[30px] pl-2.5 pr-8 rounded-md border border-line bg-panel-2 hover:bg-panel-3 text-[12.5px] font-medium text-ink cursor-pointer outline-none focus-visible:border-volt max-w-[44vw]"
      >
        {MISSIONS.map((m) => {
          const st = results[m.id]?.stars ?? 0;
          return <option key={m.id} value={m.id}>{`M${m.order} · ${m.title}${st ? '  ' + '★'.repeat(st) : ''}`}</option>;
        })}
        <option value={SANDBOX_ID}>Sandbox · free build</option>
      </select>
      <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 size-3.5 text-faint pointer-events-none" />
    </div>
  );
}

function XpMeter() {
  const xp = useWorkbench((s) => s.totalXp);
  const results = useWorkbench((s) => s.missionResults);
  const stars = Object.values(results).reduce((a, r) => a + r.stars, 0);
  const pct = Math.min(100, (xp / maxXp()) * 100);
  return (
    <div className="hidden lg:flex items-center gap-2.5 h-[30px] px-2.5 rounded-md border border-line bg-panel-2" title={`${xp} / ${maxXp()} XP`}>
      <Star className="size-3.5 text-amber" fill="currentColor" />
      <span className="mono text-[12px] text-ink">{stars}<span className="text-faint">/15</span></span>
      <div className="w-16 h-1 rounded-full bg-panel-3 overflow-hidden">
        <div className="h-full bg-volt transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>
      <span className="mono text-[12px] text-dim">{xp}<span className="text-faint"> XP</span></span>
    </div>
  );
}

function Menu({ trigger, children, align = 'right' }: { trigger: (open: () => void) => React.ReactNode; children: (close: () => void) => React.ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', h);
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      {trigger(() => setOpen((o) => !o))}
      {open && (
        <div className={`absolute top-[calc(100%+6px)] ${align === 'right' ? 'right-0' : 'left-0'} z-50 min-w-[220px] glass rounded-lg p-1 anim-in`}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ icon, label, hint, onClick, testId }: { icon?: React.ReactNode; label: string; hint?: string; onClick: () => void; testId?: string }) {
  return (
    <button data-testid={testId} onClick={onClick} className="w-full flex items-center gap-2.5 h-8 px-2.5 rounded-md text-[12.5px] text-ink hover:bg-panel-3 text-left">
      <span className="text-dim">{icon}</span>
      <span className="flex-1">{label}</span>
      {hint && <span className="micro">{hint}</span>}
    </button>
  );
}

function AccountMenu() {
  const user = useWorkbench((s) => s.user);
  const sync = useWorkbench((s) => s.syncStatus);
  const setAuthOpen = useWorkbench((s) => s.setAuthOpen);
  if (!user) {
    return (
      <button data-testid="btn-signin" className="btn" onClick={() => setAuthOpen(true)}>
        <Cloud className="size-3.5" /> <span className="hidden sm:inline">Sign in</span>
      </button>
    );
  }
  const initials = (user.displayName || user.email || '?').split(/[\s@.]/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join('');
  const syncText = { synced: 'Progress synced', syncing: 'Syncing…', error: 'Sync failed — retrying', offline: 'Offline', signed_out: 'Signed out' }[sync];
  return (
    <Menu
      trigger={(t) => (
        <button className="btn btn-ghost !px-1" onClick={t} data-testid="account-menu" aria-label="Account">
          {user.photoURL ? <img src={user.photoURL} alt="" className="size-[26px] rounded-md" referrerPolicy="no-referrer" />
            : <span className="size-[26px] rounded-md bg-volt text-volt-ink grid place-items-center text-[11px] font-bold">{initials}</span>}
        </button>
      )}
    >
      {(close) => (
        <>
          <div className="px-2.5 py-2">
            <div className="text-[13px] font-medium text-ink truncate">{user.displayName || 'Maker'}</div>
            <div className="text-[12px] text-dim truncate">{user.email}</div>
            <div className="mt-2 flex items-center gap-1.5 micro">
              {sync === 'error' || sync === 'offline' ? <CloudOff className="size-3" /> : <Cloud className="size-3" />} {syncText}
            </div>
          </div>
          <div className="h-px bg-line my-1" />
          <MenuItem icon={<LogOut className="size-3.5" />} label="Sign out" onClick={() => { close(); void getCloud().signOut(); }} />
        </>
      )}
    </Menu>
  );
}

export function TopBar() {
  const isRunning = useWorkbench((s) => s.isRunning);
  const theme = useWorkbench((s) => s.theme);
  const toggleTheme = useWorkbench((s) => s.toggleTheme);
  const setPaletteOpen = useWorkbench((s) => s.setPaletteOpen);
  return (
    <header className="h-12 shrink-0 flex items-center gap-2 px-3 border-b border-line bg-panel relative z-30">
      <BrandMark />
      <div className="w-px h-5 bg-line mx-1.5" />
      <MissionSelect />
      <div className="flex-1" />
      <div className="flex items-center gap-1.5">
        {!isRunning ? (
          <button data-testid="btn-run" className="btn btn-volt chamfer h-[30px] px-3.5" onClick={runCode} title="Run on the simulated ESP32 (Ctrl/⌘ Enter)">
            <Play className="size-3.5" fill="currentColor" /> Run
          </button>
        ) : (
          <button data-testid="btn-stop" className="btn chamfer h-[30px] px-3.5 !bg-rose !text-white !border-transparent !rounded-none" onClick={stopCode}>
            <Square className="size-3" fill="currentColor" /> Stop
          </button>
        )}
        <button data-testid="btn-reset" className="btn btn-icon" onClick={resetBoard} title="Reset (EN button)" aria-label="Reset board">
          <RotateCcw className="size-3.5" />
        </button>
        <StatusPill />
      </div>
      <div className="flex-1" />
      <div className="flex items-center gap-1.5">
        <XpMeter />
        <button className="btn hidden sm:inline-flex" onClick={() => setPaletteOpen(true)} aria-label="Command palette">
          <Command className="size-3.5" /> <span className="kbd">{MOD} K</span>
        </button>
        <Menu trigger={(t) => <button className="btn btn-icon" onClick={t} aria-label="Export" title="Export" data-testid="btn-export"><Download className="size-3.5" /></button>}>
          {(close) => (
            <>
              <div className="micro px-2.5 pt-1.5 pb-1">⌁ Export</div>
              <MenuItem icon={<FileCode2 className="size-3.5" />} label="main.py" hint="MicroPython" onClick={() => { close(); exportMainPy(); }} />
              <MenuItem icon={<ListChecks className="size-3.5" />} label="Bill of materials" hint="CSV" onClick={() => { close(); exportBom(); }} />
            </>
          )}
        </Menu>
        <button data-testid="theme-toggle" className="btn btn-icon" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme">
          {theme === 'dark' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>
        <AccountMenu />
      </div>
    </header>
  );
}
