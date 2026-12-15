import { lazy, Suspense, useEffect } from 'react';
import { useWorkbench } from './store/workbenchStore';
import { TopBar } from './ui/TopBar';
import { LeftMissionRail } from './ui/LeftMissionRail';
import { FloatingHud } from './ui/FloatingHud';
import { SchematicDrawer, CommandPalette, Toast, WelcomeOverlay } from './ui/Overlays';
import { AuthDialog } from './ui/AuthDialog';
import { runCode, stopCode } from './ui/helpers';
import { parseHole } from './contracts/pinout';
import { ZapGlyph } from './ui/BrandMark';

const WorkbenchCanvas = lazy(() => import('./scene/WorkbenchCanvas'));
const CodeWorkspace = lazy(() => import('./ui/CodeWorkspace').then((m) => ({ default: m.CodeWorkspace })));

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useWorkbench.getState();
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable || !!t.closest('.monaco-editor'));
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); s.setPaletteOpen(!s.paletteOpen); return; }
      if (mod && e.key === 'Enter') { e.preventDefault(); if (s.isRunning) stopCode(); else runCode(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) s.redo(); else s.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); return; }
      if (mod || e.altKey) return;
      switch (e.key.toLowerCase()) {
        case 'v': s.setToolMode('select'); break;
        case 'w': s.setToolMode('wire'); break;
        case 'p': s.setToolMode('probe'); break;
        case 'x': s.toggleXray(); break;
        case 'e': s.toggleFlow(); break;
        case 'n': s.setSchematicOpen(!s.schematicOpen); break;
        case 'escape':
          if (s.pendingWireStart) s.setPendingWireStart(null);
          else if (s.paletteOpen) s.setPaletteOpen(false);
          else if (s.selectedComponentId) s.selectComponent(null);
          else if (s.probedNetKey) s.setProbedNet(null);
          break;
        case 'delete':
        case 'backspace':
          if (s.selectedComponentId) { e.preventDefault(); s.removeComponent(s.selectedComponentId); }
          break;
        case 'arrowleft': case 'arrowright': case 'arrowup': case 'arrowdown':
          if (s.selectedComponentId) {
            e.preventDefault();
            const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
            const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
            nudge(dc, dr);
          }
          break;
      }
    };
    const onNudge = (e: Event) => { const d = (e as CustomEvent<{ dc: number; dr: number }>).detail; nudge(d.dc, d.dr); };
    const onRun = () => runCode();
    window.addEventListener('keydown', onKey);
    window.addEventListener('zap:nudge', onNudge);
    window.addEventListener('zap:run', onRun);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('zap:nudge', onNudge); window.removeEventListener('zap:run', onRun); };
  }, []);
}

const ROWS = 'JIHGFEDCBA';
function nudge(dc: number, dr: number) {
  const s = useWorkbench.getState();
  const c = s.components.find((x) => x.instanceId === s.selectedComponentId);
  if (!c?.anchor) return;
  const h = parseHole(c.anchor);
  if (!h || h.kind !== 'grid') return;
  const ri = Math.max(0, Math.min(9, ROWS.indexOf(h.row) + dr));
  const col = Math.max(1, Math.min(63, h.col + dc));
  s.moveComponent(c.instanceId, `${ROWS[ri]}${col}`);
}

function useThemeSync() {
  const theme = useWorkbench((s) => s.theme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#08090D' : '#F3F2EC');
  }, [theme]);
}

function Loading({ label }: { label: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center perfboard">
      <div className="flex flex-col items-center gap-3">
        <ZapGlyph size={34} className="anim-pulse" />
        <span className="micro">{label}</span>
      </div>
    </div>
  );
}

export default function App() {
  useShortcuts();
  useThemeSync();
  const leftOpen = useWorkbench((s) => s.leftRailOpen);
  return (
    <div className="h-full flex flex-col">
      <TopBar />
      <div className="flex-1 flex min-h-0">
        {leftOpen && <LeftMissionRail />}
        <main className="relative flex-1 min-w-0 bg-bg" aria-label="3D workbench">
          <Suspense fallback={<Loading label="Warming up the bench" />}>
            <WorkbenchCanvas />
          </Suspense>
          <FloatingHud />
          <SchematicDrawer />
        </main>
        <Suspense fallback={<div className="w-[440px] shrink-0 border-l border-line bg-panel relative"><Loading label="Loading editor" /></div>}>
          <CodeWorkspace />
        </Suspense>
      </div>
      <CommandPalette />
      <AuthDialog />
      <WelcomeOverlay />
      <Toast />
    </div>
  );
}
