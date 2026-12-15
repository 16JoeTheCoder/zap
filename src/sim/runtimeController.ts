// ZAP — runtime orchestration: worker lifecycle, circuit solve loop, sensors, scope, grading, sfx.
import type { IRuntimeController } from '../contracts/runtimeBridge';
import { registerRuntime } from '../contracts/runtimeBridge';
import type { ElectricalFault, HardwareOutputs } from '../contracts/types';
import { useWorkbench, defaultOutputs } from '../store/workbenchStore';
import { getMission } from '../data/missions';
import { NetlistSolver } from './netlistSolver';
import { computePower, type PowerBreakdownItem } from './powerEngine';
import { MissionGrader } from './missionGrader';
import { audio } from './audioEngine';
import { emptyFirmware, type FirmwareSnapshot, type FromWorker, type SensorContext, type ToWorker } from './simTypes';

/** latest power breakdown for the Power tab (not persisted, not in the store to avoid churn) */
export let powerBreakdown: PowerBreakdownItem[] = [];
export let powerBatteryMa = 0;

class RuntimeController implements IRuntimeController {
  private worker: Worker | null = null;
  private fw: FirmwareSnapshot = emptyFirmware();
  private solver = new NetlistSolver();
  private grader = new MissionGrader();
  private lastCtx = '';
  private code = '';
  private brownedOut = false;
  private sleeping = false;
  private solveQueued = false;
  private lastRelay = false;
  private lastBurned = new Set<string>();
  private committedStars = 0;
  private scopeT0 = performance.now();
  private lastContext: SensorContext | null = null;
  private forceAsyncify = false;

  constructor() {
    const st = useWorkbench;
    let prev = st.getState();
    st.subscribe((s) => {
      const was = prev;
      prev = s;
      if (s.components !== was.components || s.wires !== was.wires || s.stimulus !== was.stimulus) this.queueSolve();
      if (s.layoutEpoch !== was.layoutEpoch) { this.solver.reset(); this.queueSolve(); }
      if (s.activeMissionId !== was.activeMissionId) {
        this.stop();
        this.solver.reset();
        this.grader.reset(s.activeMissionId);
        this.queueSolve();
      }
      if (s.muted !== was.muted) audio.setMuted(s.muted);
    });
    audio.setMuted(st.getState().muted);
    this.forceAsyncify = /[?&]asyncify\b/.test(location.search);
    this.queueSolve();
  }

  async start(code: string): Promise<void> {
    this.kill();
    this.code = code;
    this.fw = emptyFirmware();
    this.sleeping = false;
    this.brownedOut = false;
    this.committedStars = 0;
    const s = useWorkbench.getState();
    this.grader.reset(s.activeMissionId);
    s.setLiveResult(null);
    s.setRuntime({ isRunning: true, runtimeStatus: 'booting' });
    s.setSimFrame({ outputs: { ...defaultOutputs(), batteryPct: s.outputs.batteryPct } });
    const res = this.solveNow();
    if (!res.netlist.esp32Powered) {
      this.brownedOut = true;
      s.appendSerial('sys', 'Brownout detector was triggered — ESP32 has no supply. Waiting for power…');
      return;
    }
    this.spawn();
  }

  private spawn() {
    const w = new Worker(new URL('./micropython.worker.ts', import.meta.url), { type: 'module' });
    this.worker = w;
    w.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    w.onerror = (e) => {
      const s = useWorkbench.getState();
      s.appendSerial('err', `Runtime worker crashed: ${e.message || 'unknown error'}`);
      s.setRuntime({ runtimeStatus: 'error' });
    };
    const ctx = this.lastContext ?? this.solveNow().context;
    this.lastCtx = JSON.stringify(ctx);
    const msg: ToWorker = { type: 'START', code: this.code, context: ctx, forceAsyncify: this.forceAsyncify };
    w.postMessage(msg);
  }

  private kill() {
    if (this.worker) { this.worker.terminate(); this.worker = null; }
  }

  stop(): void {
    const s = useWorkbench.getState();
    const wasRunning = s.isRunning;
    this.kill();
    this.fw = emptyFirmware();
    this.sleeping = false;
    this.brownedOut = false;
    audio.setBuzzer(0);
    audio.setFan(0);
    s.setRuntime({ isRunning: false, runtimeStatus: wasRunning ? 'stopped' : s.runtimeStatus === 'error' ? 'error' : 'idle' });
    if (wasRunning) s.appendSerial('sys', '— halted —');
    this.queueSolve();
  }

  reset(): void {
    const s = useWorkbench.getState();
    this.solver.reset();
    if (s.isRunning) {
      s.appendSerial('sys', 'rst:0xc (SW_CPU_RESET) · EN pressed');
      void this.start(this.code || currentCode());
    } else {
      this.queueSolve();
    }
  }

  recomputeCircuit(): void { this.queueSolve(); }
  powerBreakdown() { return powerBreakdown; }
  batteryMa() { return powerBatteryMa; }

  private onMessage(m: FromWorker) {
    const s = useWorkbench.getState();
    switch (m.type) {
      case 'STATUS':
        this.sleeping = m.status === 'sleeping';
        s.setRuntime({ runtimeStatus: m.status, runtimeMode: m.mode ?? s.runtimeMode, isRunning: m.status !== 'error' && m.status !== 'stopped' ? true : s.isRunning && m.status !== 'error' });
        if (m.status === 'error' || m.status === 'stopped') {
          s.setRuntime({ isRunning: false });
          audio.setBuzzer(0);
          audio.setFan(0);
        }
        this.queueSolve();
        break;
      case 'SERIAL':
        for (const l of m.lines) s.appendSerial(l.level, l.text);
        break;
      case 'FRAME':
        this.fw = m.fw;
        this.queueSolve();
        break;
      case 'ERROR':
        s.showToast({ tone: 'fault', title: m.line ? `Traceback · line ${m.line}` : 'MicroPython error', body: lastLine(m.text) });
        window.dispatchEvent(new CustomEvent('zap:error-line', { detail: m.line }));
        break;
      case 'DEEPSLEEP':
        this.fw = { ...this.fw, deepSleepMs: m.ms, activeMs: m.activeMs };
        this.queueSolve();
        break;
    }
  }

  private queueSolve() {
    if (this.solveQueued) return;
    this.solveQueued = true;
    requestAnimationFrame(() => { this.solveQueued = false; this.solveNow(); });
  }

  private solveNow() {
    const s = useWorkbench.getState();
    const running = !!this.worker && s.isRunning && !this.brownedOut;
    const fw = running ? this.fw : emptyFirmware();
    const res = this.solver.solve({
      components: s.components, wires: s.wires, stimulus: s.stimulus, fw, running: running && !this.sleeping, batteryPct: s.outputs.batteryPct,
    });
    const hasMcu = s.components.some((c) => c.kind === 'esp32');
    const pw = computePower({
      stimulus: s.stimulus, fw, loads: res.loads, esp32Powered: res.netlist.esp32Powered, usbPowered: res.usbPowered,
      batteryPowered: res.batteryPowered, vbat: res.vbat, running, sleeping: this.sleeping, hasMcu,
    });
    powerBreakdown = pw.breakdown;
    powerBatteryMa = pw.batteryMa;
    const faults: ElectricalFault[] = [...res.faults, ...pw.faults];
    const outputs: HardwareOutputs = { ...defaultOutputs(), ...res.outputs, ...pw.outputs };
    this.lastContext = res.context;

    // brownout handling: chip resets when power vanishes, reboots when it returns
    if (s.isRunning) {
      if (!res.netlist.esp32Powered && !this.brownedOut) {
        this.brownedOut = true;
        this.kill();
        this.fw = emptyFirmware();
        s.appendSerial('err', 'Brownout detector was triggered');
        s.setRuntime({ runtimeStatus: 'booting' });
      } else if (res.netlist.esp32Powered && this.brownedOut) {
        this.brownedOut = false;
        s.appendSerial('sys', 'Power restored — rebooting');
        this.spawn();
      }
    }

    // push sensor context to the worker when it changes
    if (this.worker) {
      const c = JSON.stringify(res.context);
      if (c !== this.lastCtx) {
        this.lastCtx = c;
        const msg: ToWorker = { type: 'CONTEXT', context: res.context };
        this.worker.postMessage(msg);
      }
    }

    // sfx edges
    if (outputs.relayClosed !== this.lastRelay) { this.lastRelay = outputs.relayClosed; audio.relay(); }
    for (const [id, b] of Object.entries(outputs.ledBurned)) if (b && !this.lastBurned.has(id)) { this.lastBurned.add(id); audio.spark(); s.showToast({ tone: 'fault', title: 'LED burned out', body: 'No current-limiting resistor. Add 220 Ω in series.' }); }
    if (!Object.keys(outputs.ledBurned).length) this.lastBurned.clear();
    audio.setBuzzer(running ? outputs.buzzerHz : 0);
    audio.setFan(outputs.fanRpm);

    // scope sample for the probed net
    if (s.probedNetKey) {
      const net = res.netlist.nets.find((n) => n.key === s.probedNetKey);
      if (net) {
        const v = net.voltage ?? 0;
        s.pushScope(net.key, [{ t: (performance.now() - this.scopeT0) / 1000, voltage: v, digital: v > 1.65 ? 1 : 0 }]);
      }
    }

    s.setSimFrame({ outputs, faults, netlist: res.netlist, netVoltages: res.netVoltages });

    // grading
    const mission = getMission(s.activeMissionId);
    if (mission) {
      const result = this.grader.grade({
        missionId: mission.id, components: s.components, outputs, faults, netlist: res.netlist, context: res.context, fw,
        stimulus: s.stimulus, runtimeStatus: useWorkbench.getState().runtimeStatus, assistsUsed: !!s.assistsUsed[mission.id],
      });
      if (result && running) {
        const prev = s.liveResult;
        if (!prev || JSON.stringify(prev) !== JSON.stringify(result)) s.setLiveResult(result);
        if (result.passed && result.stars > this.committedStars) {
          this.committedStars = result.stars;
          const { improved, xpGained } = s.commitMissionResult(result);
          if (improved) {
            audio.pass();
            s.showToast({ tone: 'pass', title: `Mission complete · ${'★'.repeat(result.stars)}${'☆'.repeat(3 - result.stars)}`, body: xpGained ? `+${xpGained} XP — ${mission.title}` : mission.title });
          }
        }
      }
    }
    return res;
  }

  /** debug snapshot for tests / console */
  debug() {
    const s = useWorkbench.getState();
    return {
      mission: s.activeMissionId, status: s.runtimeStatus, mode: s.runtimeMode, running: s.isRunning,
      esp32Powered: s.netlist.esp32Powered, faults: s.faults.map((f) => f.code), outputs: s.outputs,
      liveResult: s.liveResult, nets: s.netlist.nets.map((n) => ({ key: n.key, label: n.label, kind: n.kind, v: n.voltage, n: n.nodes.length })),
      context: this.lastContext, fw: this.fw, serialTail: s.serialLogs.slice(-12).map((l) => l.text),
    };
  }
}

function lastLine(t: string) {
  const lines = t.trim().split('\n');
  return lines[lines.length - 1] ?? t;
}

export function currentCode(): string {
  const s = useWorkbench.getState();
  return s.codeByMission[s.activeMissionId] || getMission(s.activeMissionId)?.starterCode || '';
}

export const runtime = new RuntimeController();
registerRuntime(runtime);
declare global {
  interface Window { __ZAP_DEBUG__?: () => unknown; __CIRCUITFORGE_DEBUG__?: () => unknown; __ZAP_STORE__?: typeof useWorkbench }
}
window.__ZAP_DEBUG__ = () => runtime.debug();
window.__CIRCUITFORGE_DEBUG__ = window.__ZAP_DEBUG__;
window.__ZAP_STORE__ = useWorkbench;
