// ZAP — mission grader. Stateful per run: criteria latch once observed; stars from faults + assists.
import type { ElectricalFault, HardwareOutputs, MissionResult, NetlistSnapshot, PlacedComponent, WorldStimulus } from '../contracts/types';
import { getMission } from '../data/missions';
import { isAdc1, TOUCH_MAP } from '../contracts/pinout';
import type { FirmwareSnapshot, SensorContext } from './simTypes';

export interface GradeInput {
  missionId: string;
  components: PlacedComponent[];
  outputs: HardwareOutputs;
  faults: ElectricalFault[];
  netlist: NetlistSnapshot;
  context: SensorContext;
  fw: FirmwareSnapshot;
  stimulus: WorldStimulus;
  runtimeStatus: string;
  assistsUsed: boolean;
}

export class MissionGrader {
  private latched = new Set<string>();
  private everFault = false;
  private everCode = new Set<string>();
  private colorByTemp = new Map<number, string>();
  private notes = new Set<number>();
  private panMin = Infinity;
  private panMax = -Infinity;
  private runStart = 0;
  private missionId = '';

  reset(missionId: string) {
    this.latched.clear();
    this.everFault = false;
    this.everCode.clear();
    this.colorByTemp.clear();
    this.notes.clear();
    this.panMin = Infinity;
    this.panMax = -Infinity;
    this.runStart = performance.now();
    this.missionId = missionId;
  }

  grade(g: GradeInput): MissionResult | null {
    const m = getMission(g.missionId);
    if (!m) return null;
    if (g.missionId !== this.missionId) this.reset(g.missionId);
    const live = g.runtimeStatus === 'running' || g.runtimeStatus === 'sleeping';
    for (const f of g.faults) { this.everFault = true; this.everCode.add(f.code); }
    const o = g.outputs;
    const critical = g.faults.some((f) => f.severity === 'critical');
    const latch = (id: string, cond: boolean) => { if (cond && live) this.latched.add(id); };
    const of = (k: string) => g.components.filter((c) => c.kind === k);
    const maxServo = Math.max(0, ...Object.values(o.servoAngles));
    const ringLit = o.neopixels.some((p) => p[0] + p[1] + p[2] > 30);
    const now: Record<string, boolean> = {};

    switch (m.id) {
      case 'm1_laser_gate': {
        const echoPins = Object.keys(g.context.pulse).map(Number);
        latch('sensing', g.fw.pulseReads > 0 && echoPins.some((e) => g.context.pulse[e] > 0));
        const led = Math.max(0, ...Object.values(o.ledBrightness));
        latch('trigger', g.stimulus.intruderDistanceCm < 25 && maxServo >= 75 && o.buzzerHz > 200 && led > 0.3 && this.latched.has('sensing'));
        const servos = Object.values(o.servoAngles);
        latch('standdown', g.stimulus.intruderDistanceCm > 40 && servos.length > 0 && Math.max(...servos) <= 20 && o.buzzerHz === 0 && this.latched.has('sensing'));
        now.safe = !Object.values(o.ledBurned).some(Boolean) && !g.faults.some((f) => f.code === 'RAIL_SHORT' || f.code === 'LED_OVERCURRENT');
        break;
      }
      case 'm2_cyberdeck_hud': {
        const lit = o.oledBuffer.reduce((a, b) => a + (b ? 1 : 0), 0);
        latch('oled', Object.values(g.context.i2cAck).some(Boolean) && lit > 20);
        latch('dht', Object.keys(g.context.dht).some((p) => (g.fw.dhtReads[+p] ?? 0) > 0));
        if (ringLit && live) {
          const p = o.neopixels[0];
          this.colorByTemp.set(Math.round(g.stimulus.tempC), p.map((x) => Math.round(x / 32)).join(','));
        }
        latch('ring', new Set(this.colorByTemp.values()).size >= 2);
        now.safe = g.faults.length === 0;
        break;
      }
      case 'm3_solar_tracker': {
        const adc1Read = g.fw.adcPins.filter((p) => isAdc1(p) && g.context.adc[p] !== undefined && g.context.adc[p] > 0.05);
        latch('dividers', adc1Read.length >= 2);
        now.noadc2 = this.latched.has('dividers') && !this.everCode.has('ADC2_WIFI_CONFLICT');
        const pan = g.components.find((c) => c.instanceId === 'pan') ?? of('servo')[0];
        if (pan && live && this.latched.has('dividers')) {
          const a = o.servoAngles[pan.instanceId];
          if (a !== undefined) { this.panMin = Math.min(this.panMin, a); this.panMax = Math.max(this.panMax, a); }
        }
        latch('track', this.panMax - this.panMin >= 30);
        now.safe = g.faults.length === 0;
        break;
      }
      case 'm4_touch_synth': {
        const pads = of('touch_pad');
        const padGpios = pads.map((p) => g.netlist.gpioLinks[`${p.instanceId}:PAD`]);
        latch('pads', pads.length >= 2 && padGpios.every((x) => x !== undefined && TOUCH_MAP[x] !== undefined) && g.fw.touchPins.length >= 2);
        const touching = g.stimulus.touchPressed.some(Boolean);
        if (touching && o.buzzerHz > 0 && live) this.notes.add(Math.round(o.buzzerHz));
        latch('notes', this.notes.size >= 2);
        latch('light', touching && ringLit);
        now.safe = g.faults.length === 0;
        break;
      }
      case 'm5_smart_greenhouse': {
        const offgrid = !g.stimulus.usbConnected && g.netlist.esp32Powered;
        latch('offgrid', offgrid && g.fw.bootCount > 0);
        latch('relay', g.stimulus.tempC >= 30 && o.relayClosed && o.fanRpm > 0);
        latch('autonomy', offgrid && g.fw.deepSleepMs > 0 && o.projectedHours >= 24);
        now.nobrownout = this.latched.has('offgrid') && !this.everCode.has('BROWNOUT_RESET') && !this.everCode.has('GPIO_INDUCTIVE_OVERLOAD');
        break;
      }
    }

    const criteria = m.criteriaDefs.map((c) => ({ id: c.id, label: c.label, passed: c.id in now ? now[c.id] && (live || this.latched.size > 0) : this.latched.has(c.id) }));
    const passed = criteria.every((c) => c.passed);
    let stars: 0 | 1 | 2 | 3 = 0;
    if (passed) {
      stars = 1;
      if (!this.everFault && !critical) stars = 2;
      if (stars === 2 && !g.assistsUsed) stars = 3;
    }
    void this.runStart;
    return { missionId: m.id, passed, stars, criteria };
  }
}
