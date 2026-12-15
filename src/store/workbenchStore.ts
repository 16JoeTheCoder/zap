// ZAP — single source of UI/sim state. Persisted to localStorage key `zap_v1`.
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
  BottomTab, CameraPreset, CloudUser, ComponentKind, ElectricalFault, HardwareOutputs, MissionResult,
  NetlistSnapshot, PinRef, PlacedComponent, ProgressDoc, RuntimeStatus, ScopeSample, SerialLevel, SerialLine,
  SyncStatus, ThemeMode, ToolMode, Wire, WorldStimulus,
} from '../contracts/types';
import { MISSIONS, SANDBOX_CODE, SANDBOX_COMPONENTS, SANDBOX_ID, getMission } from '../data/missions';
import { COMPONENTS } from '../data/components';
import { BB_COLS, parseHole } from '../contracts/pinout';

export const STORAGE_KEY = 'zap_v1';

export const defaultStimulus = (): WorldStimulus => ({
  intruderDistanceCm: 80, tempC: 24, humidityPct: 55, sunAzimuthDeg: 0, sunElevationDeg: 50,
  touchPressed: [false, false, false], timeWarpHours: 0, usbConnected: true,
});

export const defaultOutputs = (): HardwareOutputs => ({
  gpioHigh: {}, pwmFreq: {}, pwmDuty: {}, servoAngles: {}, ledBrightness: {}, ledBurned: {},
  buzzerHz: 0, neopixels: Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]),
  oledBuffer: new Array(1024).fill(0), relayClosed: false, fanRpm: 0, growStripOn: false, wifiActive: false,
  deepSleepMs: 0, activeCurrentMa: 0, avgCurrentMa: 0, batteryPct: 100, projectedHours: 0, busVoltage: 0,
});

const emptyNetlist = (): NetlistSnapshot => ({ nets: [], pinToNet: {}, esp32Powered: false, gpioLinks: {} });

interface Layout { components: PlacedComponent[]; wires: Wire[] }

export interface WorkbenchState {
  // mission / layout
  activeMissionId: string;
  sandboxMode: boolean;
  components: PlacedComponent[];
  wires: Wire[];
  wireHistory: { past: Wire[][]; future: Wire[][] };
  /** bumps whenever the layout is replaced wholesale (mission load, reset, auto-wire): parts are fresh */
  layoutEpoch: number;
  layoutByMission: Record<string, Layout>;
  codeByMission: Record<string, string>;
  assistsUsed: Record<string, boolean>;
  hintLevel: Record<string, number>;
  // runtime
  isRunning: boolean;
  runtimeStatus: RuntimeStatus;
  runtimeMode: 'jspi' | 'asyncify' | null;
  // tools
  toolMode: ToolMode;
  wireColor: string;
  pendingWireStart: PinRef | null;
  hoverPin: PinRef | null;
  selectedComponentId: string | null;
  probedNetKey: string | null;
  xrayMode: boolean;
  electronFlowMode: boolean;
  ghostHintsMode: boolean;
  cameraPreset: CameraPreset;
  cameraNonce: number;
  // sim
  stimulus: WorldStimulus;
  outputs: HardwareOutputs;
  faults: ElectricalFault[];
  netlist: NetlistSnapshot;
  netVoltages: Record<string, number>;
  scopeBuffers: Record<string, ScopeSample[]>;
  serialLogs: SerialLine[];
  liveResult: MissionResult | null;
  missionResults: Record<string, MissionResult>;
  totalXp: number;
  // chrome
  theme: ThemeMode;
  leftRailOpen: boolean;
  schematicOpen: boolean;
  rightPaneWidth: number;
  bottomTab: BottomTab;
  paletteOpen: boolean;
  authOpen: boolean;
  exportOpen: boolean;
  welcomeSeen: boolean;
  muted: boolean;
  toast: { id: number; title: string; body?: string; tone: 'volt' | 'pass' | 'fault' | 'info' } | null;
  // cloud
  user: CloudUser | null;
  syncStatus: SyncStatus;

  // actions
  loadMission(id: string): void;
  resetLayout(): void;
  addComponent(kind: ComponentKind): void;
  removeComponent(id: string): void;
  moveComponent(id: string, anchor: string): void;
  setComponentProps(id: string, props: NonNullable<PlacedComponent['props']>): void;
  addWire(from: PinRef, to: PinRef): void;
  removeWire(id: string): void;
  undo(): void;
  redo(): void;
  autoWire(): void;
  setCode(code: string): void;
  loadSolution(): void;
  revealHint(): void;
  setToolMode(m: ToolMode): void;
  setWireColor(c: string): void;
  setPendingWireStart(p: PinRef | null): void;
  setHoverPin(p: PinRef | null): void;
  selectComponent(id: string | null): void;
  setProbedNet(key: string | null): void;
  toggleXray(): void;
  toggleFlow(): void;
  toggleGhost(): void;
  setCameraPreset(p: CameraPreset): void;
  focusComponent(id: string): void;
  setStimulus(p: Partial<WorldStimulus>): void;
  setTouch(i: number, v: boolean): void;
  setRuntime(p: { isRunning?: boolean; runtimeStatus?: RuntimeStatus; runtimeMode?: 'jspi' | 'asyncify' | null }): void;
  setSimFrame(p: { outputs?: HardwareOutputs; faults?: ElectricalFault[]; netlist?: NetlistSnapshot; netVoltages?: Record<string, number> }): void;
  pushScope(netKey: string, samples: ScopeSample[]): void;
  appendSerial(level: SerialLevel, text: string): void;
  clearSerial(): void;
  setLiveResult(r: MissionResult | null): void;
  commitMissionResult(r: MissionResult): { improved: boolean; xpGained: number };
  setTheme(t: ThemeMode): void;
  toggleTheme(): void;
  setLeftRailOpen(v: boolean): void;
  setSchematicOpen(v: boolean): void;
  setRightPaneWidth(w: number): void;
  setBottomTab(t: BottomTab): void;
  setPaletteOpen(v: boolean): void;
  setAuthOpen(v: boolean): void;
  setExportOpen(v: boolean): void;
  setWelcomeSeen(v: boolean): void;
  toggleMute(): void;
  showToast(t: Omit<NonNullable<WorkbenchState['toast']>, 'id'>): void;
  dismissToast(): void;
  setUser(u: CloudUser | null): void;
  setSyncStatus(s: SyncStatus): void;
  exportProgress(): ProgressDoc;
  mergeProgress(doc: ProgressDoc): void;
}

const missionLayout = (id: string): Layout => {
  if (id === SANDBOX_ID) return { components: SANDBOX_COMPONENTS.map((c) => ({ ...c })), wires: [] };
  const m = getMission(id) ?? MISSIONS[0];
  return { components: m.initialComponents.map((c) => ({ ...c })), wires: m.initialWires.map((w) => ({ ...w })) };
};
const missionCode = (id: string) => (id === SANDBOX_ID ? SANDBOX_CODE : getMission(id)?.starterCode ?? SANDBOX_CODE);
const sameRef = (a: PinRef, b: PinRef) => a.componentId === b.componentId && a.pinId === b.pinId;
let serialId = 0;
let toastId = 0;
let wireSeq = Date.now() % 100000;

const xpFor = (missionId: string, stars: number) => {
  const m = getMission(missionId);
  return m ? Math.round((m.xpReward * stars) / 3) : 0;
};

/** find free breadboard columns for a new part in sandbox / missions */
function findFreeAnchor(components: PlacedComponent[], kind: ComponentKind): string {
  const def = COMPONENTS[kind];
  const span = Math.max(...def.pins.map((p) => Math.round(p.localPos[0] / 0.254))) + 1;
  const used = new Set<string>();
  for (const c of components) {
    if (!c.anchor) continue;
    const h = parseHole(c.anchor);
    if (!h || h.kind !== 'grid') continue;
    const d = COMPONENTS[c.kind];
    const s = Math.max(...d.pins.map((p) => Math.round(p.localPos[0] / 0.254))) + 1;
    const upper = 'FGHIJ'.includes(h.row);
    for (let k = -1; k <= s; k++) used.add(`${upper ? 'U' : 'L'}${h.col + k}`);
  }
  for (const [half, row] of [['U', 'J'], ['L', 'E']] as const) {
    for (let col = 3; col + span <= BB_COLS - 1; col++) {
      let ok = true;
      for (let k = -1; k <= span; k++) if (used.has(`${half}${col + k}`)) { ok = false; break; }
      if (ok) return `${row}${col}`;
    }
  }
  return 'E30';
}

export const useWorkbench = create<WorkbenchState>()(
  persist(
    (set, get) => ({
      activeMissionId: MISSIONS[0].id,
      sandboxMode: false,
      ...missionLayout(MISSIONS[0].id),
      wireHistory: { past: [], future: [] },
      layoutEpoch: 0,
      layoutByMission: {},
      codeByMission: {},
      assistsUsed: {},
      hintLevel: {},
      isRunning: false,
      runtimeStatus: 'idle',
      runtimeMode: null,
      toolMode: 'select',
      wireColor: '#E4FF3D',
      pendingWireStart: null,
      hoverPin: null,
      selectedComponentId: null,
      probedNetKey: null,
      xrayMode: false,
      electronFlowMode: false,
      ghostHintsMode: false,
      cameraPreset: 'iso',
      cameraNonce: 0,
      stimulus: defaultStimulus(),
      outputs: defaultOutputs(),
      faults: [],
      netlist: emptyNetlist(),
      netVoltages: {},
      scopeBuffers: {},
      serialLogs: [],
      liveResult: null,
      missionResults: {},
      totalXp: 0,
      theme: 'dark',
      leftRailOpen: true,
      schematicOpen: false,
      rightPaneWidth: 440,
      bottomTab: 'serial',
      paletteOpen: false,
      authOpen: false,
      exportOpen: false,
      welcomeSeen: false,
      muted: false,
      toast: null,
      user: null,
      syncStatus: 'signed_out',

      loadMission(id) {
        const s = get();
        const layoutByMission = { ...s.layoutByMission, [s.activeMissionId]: { components: s.components, wires: s.wires } };
        const layout = layoutByMission[id] ?? missionLayout(id);
        set({
          activeMissionId: id, sandboxMode: id === SANDBOX_ID, layoutByMission,
          components: layout.components, wires: layout.wires, wireHistory: { past: [], future: [] },
          stimulus: defaultStimulus(), outputs: defaultOutputs(), faults: [], scopeBuffers: {}, probedNetKey: null,
          selectedComponentId: null, pendingWireStart: null, liveResult: null, ghostHintsMode: false,
          codeByMission: s.codeByMission[id] ? s.codeByMission : { ...s.codeByMission, [id]: missionCode(id) },
          cameraNonce: s.cameraNonce + 1, cameraPreset: 'iso', layoutEpoch: s.layoutEpoch + 1,
        });
      },
      resetLayout() {
        const id = get().activeMissionId;
        const layout = missionLayout(id);
        set((s) => ({ ...layout, wireHistory: { past: [...s.wireHistory.past, s.wires].slice(-50), future: [] }, faults: [], layoutEpoch: s.layoutEpoch + 1 }));
      },
      addComponent(kind) {
        const s = get();
        const n = s.components.filter((c) => c.kind === kind).length + 1;
        const def = COMPONENTS[kind];
        const instanceId = `${kind}_${Date.now().toString(36)}`;
        const comp: PlacedComponent = kind === 'esp32'
          ? { instanceId, kind, label: `${def.name} ${n}`, position: [-11.4, 0, 6.5] }
          : { instanceId, kind, label: `${def.name} ${n}`, position: [0, 0, 0], anchor: findFreeAnchor(s.components, kind), props: def.defaultProps ? { ...def.defaultProps } : undefined };
        set({ components: [...s.components, comp], selectedComponentId: instanceId });
      },
      removeComponent(id) {
        if (id === 'esp32') return;
        set((s) => ({
          components: s.components.filter((c) => c.instanceId !== id),
          wires: s.wires.filter((w) => w.from.componentId !== id && w.to.componentId !== id),
          selectedComponentId: s.selectedComponentId === id ? null : s.selectedComponentId,
        }));
      },
      moveComponent(id, anchor) {
        if (!parseHole(anchor)) return;
        set((s) => ({ components: s.components.map((c) => (c.instanceId === id && c.anchor ? { ...c, anchor } : c)) }));
      },
      setComponentProps(id, props) {
        set((s) => ({ components: s.components.map((c) => (c.instanceId === id ? { ...c, props: { ...c.props, ...props } } : c)) }));
      },
      addWire(from, to) {
        if (sameRef(from, to)) return;
        const s = get();
        if (s.wires.some((w) => (sameRef(w.from, from) && sameRef(w.to, to)) || (sameRef(w.from, to) && sameRef(w.to, from)))) return;
        const wire: Wire = { id: `w_${++wireSeq}`, from, to, color: s.wireColor };
        set({ wires: [...s.wires, wire], wireHistory: { past: [...s.wireHistory.past, s.wires].slice(-50), future: [] }, pendingWireStart: null });
      },
      removeWire(id) {
        const s = get();
        set({ wires: s.wires.filter((w) => w.id !== id), wireHistory: { past: [...s.wireHistory.past, s.wires].slice(-50), future: [] } });
      },
      undo() {
        const { past, future } = get().wireHistory;
        if (!past.length) return;
        const prev = past[past.length - 1];
        set((s) => ({ wires: prev, wireHistory: { past: past.slice(0, -1), future: [s.wires, ...future].slice(0, 50) } }));
      },
      redo() {
        const { past, future } = get().wireHistory;
        if (!future.length) return;
        const next = future[0];
        set((s) => ({ wires: next, wireHistory: { past: [...past, s.wires].slice(-50), future: future.slice(1) } }));
      },
      autoWire() {
        const s = get();
        const m = getMission(s.activeMissionId);
        if (!m) return;
        set({
          components: m.initialComponents.map((c) => ({ ...c })),
          wires: m.referenceWires.map((w) => ({ ...w })),
          wireHistory: { past: [...s.wireHistory.past, s.wires].slice(-50), future: [] },
          assistsUsed: { ...s.assistsUsed, [m.id]: true },
          ghostHintsMode: false,
          layoutEpoch: s.layoutEpoch + 1,
        });
      },
      setCode(code) {
        set((s) => ({ codeByMission: { ...s.codeByMission, [s.activeMissionId]: code } }));
      },
      loadSolution() {
        const s = get();
        const m = getMission(s.activeMissionId);
        if (!m) return;
        set({ codeByMission: { ...s.codeByMission, [m.id]: m.solutionCode }, assistsUsed: { ...s.assistsUsed, [m.id]: true } });
      },
      revealHint() {
        set((s) => ({ hintLevel: { ...s.hintLevel, [s.activeMissionId]: (s.hintLevel[s.activeMissionId] ?? 0) + 1 } }));
      },
      setToolMode(toolMode) { set({ toolMode, pendingWireStart: null }); },
      setWireColor(wireColor) { set({ wireColor }); },
      setPendingWireStart(pendingWireStart) { set({ pendingWireStart }); },
      setHoverPin(hoverPin) { set({ hoverPin }); },
      selectComponent(selectedComponentId) { set({ selectedComponentId }); },
      setProbedNet(probedNetKey) { set({ probedNetKey }); },
      toggleXray() { set((s) => ({ xrayMode: !s.xrayMode })); },
      toggleFlow() { set((s) => ({ electronFlowMode: !s.electronFlowMode })); },
      toggleGhost() { set((s) => ({ ghostHintsMode: !s.ghostHintsMode })); },
      setCameraPreset(cameraPreset) { set((s) => ({ cameraPreset, cameraNonce: s.cameraNonce + 1 })); },
      focusComponent(id) { set((s) => ({ selectedComponentId: id, cameraPreset: 'focus', cameraNonce: s.cameraNonce + 1 })); },
      setStimulus(p) { set((s) => ({ stimulus: { ...s.stimulus, ...p } })); },
      setTouch(i, v) {
        set((s) => {
          const t = [...s.stimulus.touchPressed] as [boolean, boolean, boolean];
          t[i] = v;
          return { stimulus: { ...s.stimulus, touchPressed: t } };
        });
      },
      setRuntime(p) { set(p); },
      setSimFrame(p) { set(p); },
      pushScope(netKey, samples) {
        set((s) => {
          const prev = s.scopeBuffers[netKey] ?? [];
          const next = prev.concat(samples);
          return { scopeBuffers: { ...s.scopeBuffers, [netKey]: next.length > 600 ? next.slice(-600) : next } };
        });
      },
      appendSerial(level, text) {
        const lines = text.split('\n').map((t) => ({ id: ++serialId, t: Date.now(), level, text: t }));
        set((s) => {
          const next = s.serialLogs.concat(lines);
          return { serialLogs: next.length > 500 ? next.slice(-500) : next };
        });
      },
      clearSerial() { set({ serialLogs: [] }); },
      setLiveResult(liveResult) { set({ liveResult }); },
      commitMissionResult(r) {
        const s = get();
        const prev = s.missionResults[r.missionId];
        if (prev && prev.stars >= r.stars) return { improved: false, xpGained: 0 };
        const xpGained = xpFor(r.missionId, r.stars) - (prev ? xpFor(r.missionId, prev.stars) : 0);
        set({ missionResults: { ...s.missionResults, [r.missionId]: r }, totalXp: s.totalXp + xpGained });
        return { improved: true, xpGained };
      },
      setTheme(theme) { set({ theme }); },
      toggleTheme() { set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })); },
      setLeftRailOpen(leftRailOpen) { set({ leftRailOpen }); },
      setSchematicOpen(schematicOpen) { set({ schematicOpen }); },
      setRightPaneWidth(w) { set({ rightPaneWidth: Math.max(340, Math.min(760, w)) }); },
      setBottomTab(bottomTab) { set({ bottomTab }); },
      setPaletteOpen(paletteOpen) { set({ paletteOpen }); },
      setAuthOpen(authOpen) { set({ authOpen }); },
      setExportOpen(exportOpen) { set({ exportOpen }); },
      setWelcomeSeen(welcomeSeen) { set({ welcomeSeen }); },
      toggleMute() { set((s) => ({ muted: !s.muted })); },
      showToast(t) { set({ toast: { ...t, id: ++toastId } }); },
      dismissToast() { set({ toast: null }); },
      setUser(user) { set({ user }); },
      setSyncStatus(syncStatus) { set({ syncStatus }); },
      exportProgress() {
        const s = get();
        return { missionResults: s.missionResults, totalXp: s.totalXp, codeByMission: s.codeByMission, updatedAt: Date.now() };
      },
      mergeProgress(doc) {
        const s = get();
        const missionResults = { ...s.missionResults };
        for (const [id, r] of Object.entries(doc.missionResults ?? {})) {
          if (!missionResults[id] || missionResults[id].stars < r.stars) missionResults[id] = r;
        }
        const totalXp = Object.values(missionResults).reduce((a, r) => a + xpFor(r.missionId, r.stars), 0);
        set({ missionResults, totalXp, codeByMission: { ...(doc.codeByMission ?? {}), ...s.codeByMission } });
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        activeMissionId: s.activeMissionId, sandboxMode: s.sandboxMode, components: s.components, wires: s.wires,
        layoutByMission: s.layoutByMission, codeByMission: s.codeByMission, assistsUsed: s.assistsUsed, hintLevel: s.hintLevel,
        missionResults: s.missionResults, totalXp: s.totalXp, theme: s.theme, leftRailOpen: s.leftRailOpen,
        rightPaneWidth: s.rightPaneWidth, welcomeSeen: s.welcomeSeen, muted: s.muted, wireColor: s.wireColor,
      }),
    },
  ),
);

export const getState = () => useWorkbench.getState();
export const activeMission = () => getMission(useWorkbench.getState().activeMissionId);
