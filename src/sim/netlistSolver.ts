// ZAP — electrical solver. Union-find netlist + source propagation + small resistive DC solve.
// Pure: given layout + firmware snapshot + stimulus, returns netlist, faults, outputs and sensor context.
import type {
  ElectricalFault, FaultCode, HardwareOutputs, NetInfo, NetKind, NetlistSnapshot, PinRef, PlacedComponent, Wire, WorldStimulus,
} from '../contracts/types';
import { COMPONENTS } from '../data/components';
import {
  TOUCH_MAP, holeGroupLabel, holeNetKey, isAdc1, isAdc2, isInputOnly, isStrapping, parseHole, pinWorld, resolvePosition, worldToHole,
} from '../contracts/pinout';
import { emptyContext, type FirmwareSnapshot, type SensorContext } from './simTypes';

export interface SolveInput {
  components: PlacedComponent[];
  wires: Wire[];
  stimulus: WorldStimulus;
  fw: FirmwareSnapshot;
  running: boolean;
  batteryPct: number;
}

export interface LoadDraw { id: string; label: string; mA: number }

export interface SolveResult {
  netlist: NetlistSnapshot;
  faults: ElectricalFault[];
  outputs: Partial<HardwareOutputs>;
  context: SensorContext;
  netVoltages: Record<string, number>;
  /** current drawn by each powered load (mA, at its supply) — consumed by powerEngine */
  loads: LoadDraw[];
  usbPowered: boolean;
  batteryPowered: boolean;
  vbat: number;
}

// ------------------------------------------------------------------ union-find
class DSU {
  parent = new Map<string, string>();
  find(a: string): string {
    let p = this.parent.get(a);
    if (p === undefined) { this.parent.set(a, a); return a; }
    if (p === a) return a;
    const r = this.find(p);
    this.parent.set(a, r);
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a), rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

const pk = (c: string, p: string) => `${c}:${p}`;
const refNode = (r: PinRef): string | null => (r.componentId === 'breadboard' ? holeNetKey(r.pinId) : pk(r.componentId, r.pinId));

const LED_VF = (color?: string) => {
  const c = (color ?? '').toLowerCase();
  if (['#f43f5e', '#ef4444', '#f59e0b', '#e4ff3d', '#facc15', '#fb923c'].includes(c)) return 2.0;
  return 2.9;
};
const LED_MAX_A = 0.03;
const LED_FULL_A = 0.012;

export class NetlistSolver {
  private burned = new Set<string>();
  private servoHold: Record<string, number> = {};

  reset() {
    this.burned.clear();
    this.servoHold = {};
  }

  solve(inp: SolveInput): SolveResult {
    const { components, wires, stimulus, fw, running } = inp;
    const byId = new Map(components.map((c) => [c.instanceId, c] as const));
    const mcu = components.find((c) => c.kind === 'esp32');

    // ---------- pass A: build base connectivity
    const base = new DSU();
    const holeOf = new Map<string, string>(); // pin node -> hole id it sits in
    const nodeRefs = new Map<string, PinRef>();
    for (const c of components) {
      const def = COMPONENTS[c.kind];
      const pos = resolvePosition(c, def.pins[0]?.localPos);
      for (const p of def.pins) {
        const n = pk(c.instanceId, p.id);
        base.find(n);
        nodeRefs.set(n, { componentId: c.instanceId, pinId: p.id });
        if (def.breadboardMounted && c.anchor) {
          const w = pinWorld(pos, c.rotationY, p.localPos);
          const hole = worldToHole(w[0], w[2], 0.09);
          if (hole) {
            const hk = holeNetKey(hole);
            if (hk) { base.union(n, hk); holeOf.set(n, hole); }
          }
        }
      }
    }
    const holeRefs = new Map<string, PinRef[]>(); // hole net key -> hole refs touched by wires
    for (const w of wires) {
      const a = refNode(w.from), b = refNode(w.to);
      if (!a || !b) continue;
      if (w.from.componentId !== 'breadboard' && !byId.has(w.from.componentId)) continue;
      if (w.to.componentId !== 'breadboard' && !byId.has(w.to.componentId)) continue;
      base.union(a, b);
      for (const r of [w.from, w.to]) if (r.componentId === 'breadboard') {
        const k = holeNetKey(r.pinId)!;
        const arr = holeRefs.get(k) ?? [];
        if (!arr.some((x) => x.pinId === r.pinId)) arr.push(r);
        holeRefs.set(k, arr);
      }
    }
    for (const c of components) {
      const id = c.instanceId;
      if (c.kind === 'esp32') base.union(pk(id, 'GND_L'), pk(id, 'GND_R'));
      if (c.kind === 'tp4056') { base.union(pk(id, 'B+'), pk(id, 'OUT+')); base.union(pk(id, 'B-'), pk(id, 'OUT-')); }
      if (c.kind === 'mt3608') base.union(pk(id, 'VIN-'), pk(id, 'VOUT-'));
    }

    // first electrical evaluation (relay open), then re-evaluate with relay contacts closed if energised
    let ev = this.evaluate(inp, base, mcu, false);
    if (ev.relayClosedIds.length) {
      const d2 = new DSU();
      for (const k of base.parent.keys()) d2.union(k, base.find(k));
      for (const id of ev.relayClosedIds) d2.union(pk(id, 'COM'), pk(id, 'NO'));
      ev = this.evaluate(inp, d2, mcu, true);
    }
    const dsu = ev.dsu;

    // ---------- outputs + faults
    const faults: ElectricalFault[] = [...ev.faults];
    const addFault = (code: FaultCode, severity: 'warning' | 'critical', title: string, explanation: string, fixHint: string, componentId?: string, pinId?: string) => {
      const id = `${code}:${componentId ?? ''}:${pinId ?? ''}`;
      if (!faults.some((f) => f.id === id)) faults.push({ id, code, severity, title, explanation, fixHint, componentId, pinId });
    };
    const R = (n: string) => dsu.find(n);
    const volt = ev.volt;
    const isGnd = (root: string) => ev.kind.get(root) === 'gnd';
    const vOf = (root: string) => volt.get(root);
    const gpioOfNet = ev.gpioOfNet;
    const powered = ev.esp32Powered;
    const outputs: Partial<HardwareOutputs> = {};
    const loads: LoadDraw[] = [];
    const activeNets = new Set<string>();
    const markActive = (...roots: string[]) => roots.forEach((r) => activeNets.add(r));

    // GPIO drive state (gated by MCU power)
    const gpioHigh: Record<number, boolean> = {};
    const pwmFreq: Record<number, number> = {};
    const pwmDuty: Record<number, number> = {};
    if (powered && running) {
      for (const [g, l] of Object.entries(fw.levels)) gpioHigh[+g] = !!l;
      for (const [g, p] of Object.entries(fw.pwm)) { pwmFreq[+g] = p.freq; pwmDuty[+g] = p.duty; gpioHigh[+g] = p.duty > 0.5; }
    }
    outputs.gpioHigh = gpioHigh; outputs.pwmFreq = pwmFreq; outputs.pwmDuty = pwmDuty;
    outputs.wifiActive = powered && running && fw.wifi;

    const supplyOk = (vccPin: string, gndPin: string, min: number) => {
      const v = vOf(R(vccPin));
      return v !== undefined && v >= min && isGnd(R(gndPin)) && ev.kind.get(R(vccPin)) !== 'gpio';
    };
    const gpioFor = (pin: string): number | undefined => gpioOfNet.get(R(pin));
    const gpioIsDriven = (g: number) => powered && running && (fw.pwm[g] !== undefined || fw.pinModes[g]?.mode === 3 || fw.pinModes[g]?.mode === 7);

    // ---- LEDs
    const ledBrightness: Record<string, number> = {};
    const ledBurned: Record<string, boolean> = {};
    for (const c of components.filter((x) => x.kind === 'led')) {
      const id = c.instanceId;
      const a = R(pk(id, 'A')), k = R(pk(id, 'K'));
      const vf = LED_VF(c.props?.color);
      const hi = ev.sideDrive(a), lo = ev.sideDrive(k);
      let b = 0;
      if (hi && lo) {
        const dv = hi.v - lo.v;
        const rs = hi.r + lo.r;
        if (dv > vf) {
          const i = rs > 0 ? (dv - vf) / rs : Infinity;
          if (i > LED_MAX_A) this.burned.add(id);
          else { b = Math.min(1, i / LED_FULL_A) * hi.duty * lo.duty; loads.push({ id, label: c.label, mA: i * 1000 * hi.duty }); }
          markActive(a, k, ...hi.via, ...lo.via);
        } else if (-dv > vf) {
          addFault('LED_REVERSE_POLARITY', 'warning', `${c.label} is reversed`, 'Current only flows from anode (long leg, +) to cathode (short leg, −). This LED is wired backwards so it stays dark.', 'Swap the two LED legs: anode toward the GPIO/resistor, cathode toward GND.', id, 'A');
        }
      }
      if (this.burned.has(id)) {
        ledBurned[id] = true;
        b = 0;
        addFault('LED_OVERCURRENT', 'critical', `${c.label} burned out`, 'Without a series resistor the LED pulls far more than its 20–30 mA limit and the junction cooks instantly.', 'Put a 220 Ω resistor in series with the LED, then Reset the layout to replace the LED.', id, 'A');
      }
      ledBrightness[id] = b;
    }
    outputs.ledBrightness = ledBrightness;
    outputs.ledBurned = ledBurned;

    // ---- servos
    const servoAngles: Record<string, number> = {};
    for (const c of components.filter((x) => x.kind === 'servo')) {
      const id = c.instanceId;
      let ang = this.servoHold[id] ?? (c.props?.channelIndex === 0 && id === 'pan' ? 90 : 0);
      const ok = supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 3.0);
      const g = gpioFor(pk(id, 'SIG'));
      if (ok) {
        loads.push({ id, label: c.label, mA: 12 });
        markActive(R(pk(id, 'VCC')), R(pk(id, 'GND')));
        if (g !== undefined && pwmFreq[g] && pwmFreq[g] >= 30 && pwmFreq[g] <= 400 && pwmDuty[g] > 0) {
          const pulse = (pwmDuty[g] * 1e6) / pwmFreq[g];
          if (pulse >= 300 && pulse <= 2800) {
            const target = Math.max(0, Math.min(180, ((pulse - 500) / 2000) * 180));
            if (Math.abs(target - ang) > 0.5) loads.push({ id: `${id}_move`, label: `${c.label} moving`, mA: 110 });
            ang = target;
            markActive(R(pk(id, 'SIG')));
          }
        }
      }
      if (ev.kind.get(R(pk(id, 'VCC'))) === 'gpio') addFault('GPIO_INDUCTIVE_OVERLOAD', 'critical', `${c.label} powered from a GPIO`, 'A servo motor pulls 100–700 mA spikes. A GPIO can source ~12 mA (40 mA abs max) and the back-EMF can kill the pin.', 'Power servo VCC from the 5 V rail; only the signal wire goes to the GPIO.', id, 'VCC');
      this.servoHold[id] = ang;
      servoAngles[id] = ang;
    }
    outputs.servoAngles = servoAngles;

    // ---- buzzers
    let buzzerHz = 0;
    for (const c of components.filter((x) => x.kind === 'buzzer')) {
      const id = c.instanceId;
      const g = gpioFor(pk(id, '+'));
      if (g === undefined || !isGnd(R(pk(id, '-')))) continue;
      if (pwmFreq[g] && pwmDuty[g] > 0.02 && pwmDuty[g] < 0.98) {
        buzzerHz = Math.max(buzzerHz, pwmFreq[g]);
        loads.push({ id, label: c.label, mA: 15 });
        markActive(R(pk(id, '+')), R(pk(id, '-')));
      }
    }
    outputs.buzzerHz = buzzerHz;

    // ---- neopixel rings
    const blank = (): [number, number, number][] => Array.from({ length: 8 }, () => [0, 0, 0]);
    let neopixels = blank();
    for (const c of components.filter((x) => x.kind === 'neopixel_ring')) {
      const id = c.instanceId;
      if (!supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 3.0)) continue;
      loads.push({ id: `${id}_idle`, label: `${c.label} idle`, mA: 4 });
      const g = gpioFor(pk(id, 'DIN'));
      if (g === undefined || !powered || !running) continue;
      const flat = fw.np[g];
      if (!flat) continue;
      const px = blank();
      let sum = 0;
      for (let i = 0; i < 8; i++) {
        px[i] = [flat[i * 3] ?? 0, flat[i * 3 + 1] ?? 0, flat[i * 3 + 2] ?? 0];
        sum += px[i][0] + px[i][1] + px[i][2];
      }
      if (sum > 0) { loads.push({ id, label: c.label, mA: (sum / 255) * 20 }); markActive(R(pk(id, 'VCC')), R(pk(id, 'DIN'))); }
      neopixels = px;
    }
    outputs.neopixels = neopixels;

    // ---- OLED / I2C
    const ctx = emptyContext();
    ctx.powered = powered;
    let oledBuffer = new Array(1024).fill(0);
    for (const c of components.filter((x) => x.kind === 'oled_ssd1306')) {
      const id = c.instanceId;
      if (!supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 3.0)) continue;
      loads.push({ id, label: c.label, mA: 8 });
      const sda = gpioFor(pk(id, 'SDA')), scl = gpioFor(pk(id, 'SCL'));
      if (sda === undefined || scl === undefined) continue;
      ctx.i2cAck[`${sda},${scl}`] = true;
      markActive(R(pk(id, 'SDA')), R(pk(id, 'SCL')), R(pk(id, 'VCC')));
      if (fw.oled && fw.oled.sda === sda && fw.oled.scl === scl && powered && running) {
        oledBuffer = fw.oled.inverted ? fw.oled.buffer.map((b) => (~b) & 0xff) : fw.oled.buffer.slice();
        const lit = oledBuffer.reduce((a, b) => a + (b ? 1 : 0), 0);
        if (lit) loads[loads.length - 1].mA = 8 + lit / 40;
      }
    }
    outputs.oledBuffer = oledBuffer;
    if (running && fw.oledAttached && !ctx.i2cAck[`${fw.oledAttached.sda},${fw.oledAttached.scl}`]) {
      addFault('I2C_NO_ACK', 'warning', 'OLED does not acknowledge (0x3C)', `Your code opened I²C on SDA=GPIO${fw.oledAttached.sda}, SCL=GPIO${fw.oledAttached.scl}, but no powered SSD1306 is wired to those pins, so every write gets NACK → OSError 19.`, 'Wire OLED SDA→GPIO21, SCL→GPIO22, VCC→3V3, GND→GND (or match the pins in your I2C() call).', components.find((x) => x.kind === 'oled_ssd1306')?.instanceId);
    }

    // ---- relay + its loads
    let relayClosed = false;
    for (const c of components.filter((x) => x.kind === 'relay_5v')) {
      const id = c.instanceId;
      if (ev.relayClosedIds.includes(id)) relayClosed = true;
      if (supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 4.0)) {
        loads.push({ id, label: c.label, mA: ev.relayClosedIds.includes(id) ? 72 : 12 });
        markActive(R(pk(id, 'VCC')));
      }
      if (ev.kind.get(R(pk(id, 'VCC'))) === 'gpio') addFault('GPIO_INDUCTIVE_OVERLOAD', 'critical', `${c.label} coil on a GPIO`, 'The relay coil needs ~70 mA at 5 V and kicks back a voltage spike when released. A 3.3 V GPIO cannot drive it.', 'Relay VCC → 5 V rail, GND → GND, and only IN → GPIO (the module has its own transistor + flyback diode).', id, 'VCC');
    }
    outputs.relayClosed = relayClosed;
    let fanRpm = 0, growStripOn = false;
    for (const c of components.filter((x) => x.kind === 'dc_fan' || x.kind === 'grow_led_strip')) {
      const id = c.instanceId;
      const vp = vOf(R(pk(id, '+')));
      const kp = ev.kind.get(R(pk(id, '+')));
      if (kp === 'gpio') {
        addFault('GPIO_INDUCTIVE_OVERLOAD', 'critical', `${c.label} driven straight from a GPIO`, `${c.kind === 'dc_fan' ? 'A motor' : 'An LED strip'} draws ${COMPONENTS[c.kind].activeMa} mA — over 10× what a GPIO can supply. The pin browns out the ESP32 or dies.`, 'Switch the load through the relay: 5 V → COM, NO → load +, load − → GND.', id, '+');
        continue;
      }
      if (vp !== undefined && vp >= 4 && isGnd(R(pk(id, '-')))) {
        if (c.kind === 'dc_fan') fanRpm = Math.max(fanRpm, Math.round(6200 * Math.min(1, vp / 5)));
        else growStripOn = true;
        loads.push({ id, label: c.label, mA: COMPONENTS[c.kind].activeMa });
        markActive(R(pk(id, '+')), R(pk(id, '-')));
      }
    }
    outputs.fanRpm = fanRpm;
    outputs.growStripOn = growStripOn;

    // ---- sensors -> context
    for (const c of components.filter((x) => x.kind === 'hcsr04')) {
      const id = c.instanceId;
      const ok = supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 4.5);
      const e = gpioFor(pk(id, 'ECHO')), t = gpioFor(pk(id, 'TRIG'));
      if (ok) { loads.push({ id, label: c.label, mA: 15 }); markActive(R(pk(id, 'VCC'))); }
      if (e === undefined) continue;
      const d = stimulus.intruderDistanceCm;
      ctx.pulse[e] = ok && t !== undefined && d >= 2 && d <= 400 ? d * 58 : -1;
      if (t !== undefined) ctx.pulseTrig[e] = t;
      if (ok) markActive(R(pk(id, 'ECHO')), R(pk(id, 'TRIG')));
    }
    for (const c of components.filter((x) => x.kind === 'dht11')) {
      const id = c.instanceId;
      const g = gpioFor(pk(id, 'DATA'));
      if (!supplyOk(pk(id, 'VCC'), pk(id, 'GND'), 3.0)) continue;
      loads.push({ id, label: c.label, mA: 1.5 });
      if (g === undefined) continue;
      ctx.dht[g] = [stimulus.tempC, stimulus.humidityPct];
      markActive(R(pk(id, 'DATA')), R(pk(id, 'VCC')));
    }
    for (const c of components.filter((x) => x.kind === 'touch_pad')) {
      const id = c.instanceId;
      const g = gpioFor(pk(id, 'PAD'));
      if (g === undefined || TOUCH_MAP[g] === undefined) continue;
      const ch = Math.max(0, Math.min(2, c.props?.channelIndex ?? 0));
      ctx.touch[g] = stimulus.touchPressed[ch] ? 110 : 620;
    }
    // ADC + digital inputs from the resistive solve
    for (const [root, g] of gpioOfNet) {
      const v = ev.analog.get(root);
      if (v !== undefined) {
        ctx.adc[g] = v;
        ctx.pinInputs[g] = v > 1.65 ? 1 : 0;
      }
    }

    // ---- firmware-reported faults
    if (running && powered) {
      const conflict = new Set(fw.adc2Conflict);
      if (fw.wifi) for (const g of fw.adcPins) if (isAdc2(g)) conflict.add(g);
      for (const g of conflict) addFault('ADC2_WIFI_CONFLICT', 'critical', `ADC2 on GPIO${g} while Wi-Fi is on`, 'The Wi-Fi radio takes over the ADC2 peripheral. Any ADC2 read fails (or returns garbage) while WLAN is active.', 'Move the analog input to an ADC1 pin: GPIO32, 33, 34, 35, 36 or 39.', mcu?.instanceId, `GPIO${g}`);
      for (const g of fw.inputOnlyViolations) addFault('PIN_INPUT_ONLY', 'warning', `GPIO${g} is input-only`, 'GPIO34–39 have no output driver and no internal pull resistors. Writing to them or enabling PULL_UP does nothing.', 'Use an output-capable pin (e.g. GPIO25, 26, 27) and add an external pull resistor if needed.', mcu?.instanceId, `GPIO${g}`);
      for (const g of fw.readPins) {
        const pm = fw.pinModes[g];
        if (!pm || pm.mode !== 1 || pm.pull) continue;
        if (fw.touchPins.includes(g) || fw.adcPins.includes(g)) continue;
        const root = [...gpioOfNet].find(([, gg]) => gg === g)?.[0];
        const driven = root !== undefined && (ev.analog.has(root) || ev.sensorDriven.has(root) || ev.kind.get(root) === 'gpio' && (vOf(root) !== undefined));
        if (!driven) addFault('FLOATING_INPUT', 'warning', `GPIO${g} input is floating`, 'An input with nothing driving it picks up noise and reads random 0/1 values.', `Enable an internal pull: Pin(${g}, Pin.IN, Pin.PULL_UP), or add a 10 kΩ resistor to 3V3/GND.`, mcu?.instanceId, `GPIO${g}`);
      }
    }

    // ---------- netlist snapshot
    const nets: NetInfo[] = [];
    const pinToNet: Record<string, string> = {};
    const gpioLinks: Record<string, number> = {};
    const groups = new Map<string, { pins: string[]; holes: string[] }>();
    for (const n of nodeRefs.keys()) {
      const r = R(n);
      const g = groups.get(r) ?? { pins: [], holes: [] };
      g.pins.push(n);
      groups.set(r, g);
    }
    for (const hk of holeRefs.keys()) {
      const r = R(hk);
      const g = groups.get(r) ?? { pins: [], holes: [] };
      g.holes.push(hk);
      groups.set(r, g);
    }
    const netVoltages: Record<string, number> = {};
    for (const [root, g] of groups) {
      const memberHoles = [...dsu.parent.keys()].filter((k) => (k.startsWith('RAIL_') || k.startsWith('COL_')) && R(k) === root).sort();
      const connected = g.pins.length + g.holes.length;
      if (connected === 0) continue;
      // skip lone pins that touch nothing
      const nodes: PinRef[] = g.pins.map((n) => nodeRefs.get(n)!);
      for (const hk of g.holes) nodes.push(...(holeRefs.get(hk) ?? []));
      if (nodes.length < 2 && memberHoles.length === 0) continue;
      const kind: NetKind = ev.kind.get(root) ?? (nodes.length > 1 ? 'signal' : 'floating');
      const gpio = gpioOfNet.get(root);
      const key = memberHoles.find((h) => h.startsWith('RAIL_')) ?? memberHoles[0] ?? g.pins.slice().sort()[0];
      let label: string;
      if (kind === 'gnd') label = 'GND';
      else if (kind === '3v3') label = '3V3';
      else if (kind === '5v') label = ev.esp32Powered || ev.usb ? '5V' : '5V BUS';
      else if (kind === 'vbat') label = 'VBAT';
      else if (gpio !== undefined) label = `GPIO${gpio}`;
      else if (memberHoles[0]) {
        const hr = holeRefs.get(memberHoles[0])?.[0]?.pinId ?? [...holeOf.entries()].find(([, h]) => holeNetKey(h) === memberHoles[0])?.[1];
        label = hr ? holeGroupLabel(hr) : memberHoles[0];
      } else {
        const r0 = nodes[0];
        label = `${byId.get(r0.componentId)?.label ?? r0.componentId}.${r0.pinId}`;
      }
      let voltage: number | null = vOf(root) ?? ev.analog.get(root) ?? null;
      if (gpio !== undefined && gpioIsDriven(gpio)) voltage = fw.pwm[gpio] ? 3.3 * (pwmDuty[gpio] ?? 0) : gpioHigh[gpio] ? 3.3 : 0;
      if (voltage !== null) netVoltages[key] = Math.round(voltage * 1000) / 1000;
      nets.push({ key, label, kind, voltage, nodes, gpio, active: activeNets.has(root) && (voltage ?? 0) > 0 || activeNets.has(root) && kind === 'gnd' });
      for (const n of g.pins) {
        pinToNet[n] = key;
        if (gpio !== undefined && !n.startsWith(`${mcu?.instanceId}:`)) gpioLinks[n] = gpio;
      }
      for (const hk of g.holes) for (const h of holeRefs.get(hk) ?? []) pinToNet[pk('breadboard', h.pinId)] = key;
      for (const h of memberHoles) pinToNet[`hole:${h}`] = key;
    }
    nets.sort((a, b) => (a.kind === b.kind ? a.label.localeCompare(b.label) : KIND_ORDER[a.kind] - KIND_ORDER[b.kind]));

    // strapping hazards: strapping GPIO hard-tied to a supply or through a resistor
    for (const [root, g] of gpioOfNet) {
      if (!isStrapping(g)) continue;
      const k = ev.kind.get(root);
      if (k === '3v3' || k === 'gnd' || k === '5v' || ev.pulledStrap.has(root)) {
        addFault('PIN_STRAPPING_HAZARD', 'warning', `Strapping pin GPIO${g} is pulled`, 'GPIO0, 2, 12 and 15 are sampled at reset to pick boot mode and flash voltage. A pull here can stop the board booting or flashing.', `Move this connection to a non-strapping pin (e.g. GPIO${g === 12 ? 27 : 25}).`, mcu?.instanceId, `GPIO${g}`);
      }
    }

    const netlist: NetlistSnapshot = { nets, pinToNet, esp32Powered: ev.esp32Powered, gpioLinks };
    void isAdc1; void isInputOnly; void parseHole;
    return {
      netlist, faults, outputs, context: ctx, netVoltages, loads,
      usbPowered: ev.usb && !!mcu, batteryPowered: ev.batteryFeedsMcu, vbat: ev.vbat,
    };
  }

  // ------------------------------------------------------------------ electrical evaluation
  private evaluate(inp: SolveInput, dsu: DSU, mcu: PlacedComponent | undefined, relayPass: boolean) {
    const { components, stimulus, fw, running } = inp;
    const R = (n: string) => dsu.find(n);
    const faults: ElectricalFault[] = [];
    const kind = new Map<string, NetKind>();
    const volt = new Map<string, number>();
    const sources = new Map<string, Set<string>>(); // root -> source tags
    const tag = (root: string, t: string) => { const s = sources.get(root) ?? new Set(); s.add(t); sources.set(root, s); };

    const usb = stimulus.usbConnected;
    const vbat = Math.round((3.0 + 1.2 * Math.max(0, Math.min(100, inp.batteryPct)) / 100) * 100) / 100;
    const batteryAlive = inp.batteryPct > 0.5;

    // ground references
    const gndRoots = new Set<string>();
    for (const c of components) {
      if (c.kind === 'esp32' && usb) { gndRoots.add(R(pk(c.instanceId, 'GND_L'))); }
      if (c.kind === 'lipo_battery') gndRoots.add(R(pk(c.instanceId, 'B-')));
    }
    // battery + boost
    const vbatRoots = new Set<string>();
    for (const c of components.filter((x) => x.kind === 'lipo_battery')) if (batteryAlive) vbatRoots.add(R(pk(c.instanceId, 'B+')));
    const fiveRoots = new Set<string>();
    for (const c of components.filter((x) => x.kind === 'mt3608')) {
      const id = c.instanceId;
      if (vbatRoots.has(R(pk(id, 'VIN+'))) && gndRoots.has(R(pk(id, 'VIN-')))) fiveRoots.add(R(pk(id, 'VOUT+')));
    }
    // MCU power
    let esp32Powered = false;
    let batteryFeedsMcu = false;
    const threeRoots = new Set<string>();
    if (mcu) {
      const id = mcu.instanceId;
      const gnd = R(pk(id, 'GND_L'));
      if (usb) { esp32Powered = true; fiveRoots.add(R(pk(id, 'VIN'))); }
      else if (fiveRoots.has(R(pk(id, 'VIN'))) && gndRoots.has(gnd)) { esp32Powered = true; batteryFeedsMcu = true; gndRoots.add(gnd); }
      else if (vbatRoots.has(R(pk(id, '3V3'))) && gndRoots.has(gnd)) { esp32Powered = true; batteryFeedsMcu = true; gndRoots.add(gnd); } // LiPo straight to 3V3 (marginal but works)
      if (esp32Powered) threeRoots.add(R(pk(id, '3V3')));
    }
    for (const r of gndRoots) tag(r, 'gnd');
    for (const r of threeRoots) tag(r, '3v3');
    for (const r of fiveRoots) tag(r, '5v');
    for (const r of vbatRoots) tag(r, 'vbat');

    // shorts
    for (const [root, s] of sources) {
      if (s.size > 1) {
        const list = [...s].map((x) => x.toUpperCase()).join(' ↔ ');
        const id = `RAIL_SHORT:${root}`;
        faults.push({
          id, code: 'RAIL_SHORT', severity: 'critical', title: `Short circuit: ${list}`,
          explanation: 'Two different supply levels are tied directly together. A real board would trip the USB polyfuse, cook the regulator or puff the LiPo.',
          fixHint: 'Undo the last power wire. Rails: top + = 3V3, top − = GND, bottom + = 5V, bottom − = GND.',
        });
        if (mcu && (s.has('3v3') || root === R(pk(mcu.instanceId, 'VIN')))) esp32Powered = false;
        kind.set(root, 'gnd'); volt.set(root, 0);
        continue;
      }
      const t = [...s][0];
      kind.set(root, t as NetKind);
      volt.set(root, t === 'gnd' ? 0 : t === '3v3' ? (esp32Powered ? 3.3 : 0) : t === '5v' ? 5 : vbat);
    }
    if (mcu && !esp32Powered) {
      // regulator off: 3V3 net dead
      const r3 = R(pk(mcu.instanceId, '3V3'));
      if (kind.get(r3) === '3v3') volt.set(r3, 0);
    }

    // GPIO nets
    const gpioOfNet = new Map<string, number>();
    if (mcu) {
      for (const p of COMPONENTS.esp32.pins) {
        if (p.gpioNum === undefined) continue;
        const root = R(pk(mcu.instanceId, p.id));
        const existing = kind.get(root);
        if (existing && existing !== 'gpio') {
          if ((existing === '5v' || existing === 'vbat') && esp32Powered) {
            faults.push({
              id: `PIN_OVERVOLTAGE:${p.id}`, code: 'PIN_OVERVOLTAGE', severity: 'critical', componentId: mcu.instanceId, pinId: p.id,
              title: `${existing === '5v' ? '5 V' : 'Battery voltage'} on GPIO${p.gpioNum}`,
              explanation: 'ESP32 GPIOs are 3.3 V only (absolute max 3.6 V). 5 V forward-biases the protection diodes and destroys the pin.',
              fixHint: 'Move this wire off the 5 V / battery net. Use a level shifter or a voltage divider for 5 V signals.',
            });
          }
          gpioOfNet.set(root, p.gpioNum);
          continue;
        }
        if (gpioOfNet.has(root) && gpioOfNet.get(root) !== p.gpioNum) continue;
        gpioOfNet.set(root, p.gpioNum);
        kind.set(root, 'gpio');
      }
    }
    const mcuOn = esp32Powered && running;
    const driven = (g: number) => mcuOn && (fw.pwm[g] !== undefined || fw.pinModes[g]?.mode === 3 || fw.pinModes[g]?.mode === 7 || fw.levels[g] !== undefined);
    const gpioState = (g: number): { v: number; duty: number } => {
      const p = fw.pwm[g];
      if (p) return { v: 3.3, duty: p.duty };
      return { v: fw.levels[g] ? 3.3 : 0, duty: 1 };
    };
    for (const [root, g] of gpioOfNet) if (kind.get(root) === 'gpio' && driven(g)) { const s = gpioState(g); volt.set(root, s.v * (fw.pwm[g] ? 1 : 1)); }

    // ---------- resistive network: resistors + LDRs
    type Edge = { a: string; b: string; r: number; id: string };
    const edges: Edge[] = [];
    const ldrs = components.filter((c) => c.kind === 'ldr').slice().sort((a, b) => ldrX(a) - ldrX(b));
    const servoPan = components.find((c) => c.instanceId === 'pan') ?? components.find((c) => c.kind === 'servo');
    const pan = servoPan ? this.servoHold[servoPan.instanceId] ?? 90 : 90;
    const k = 0.35 + 0.65 * Math.sin((Math.max(0, Math.min(90, stimulus.sunElevationDeg)) * Math.PI) / 180);
    const rel = ((stimulus.sunAzimuthDeg - (pan - 90)) * Math.PI) / 180;
    ldrs.forEach((c, i) => {
      let b = 0.5 * k;
      if (ldrs.length >= 2) b = (0.5 + (i === 0 ? 1 : -1) * 0.45 * Math.sin(rel)) * k;
      b = Math.max(0, Math.min(1, b));
      edges.push({ a: R(pk(c.instanceId, '1')), b: R(pk(c.instanceId, '2')), r: 1000 * Math.pow(200, 1 - b), id: c.instanceId });
    });
    for (const c of components.filter((x) => x.kind === 'resistor')) {
      edges.push({ a: R(pk(c.instanceId, '1')), b: R(pk(c.instanceId, '2')), r: Math.max(1, c.props?.resistanceOhms ?? 220), id: c.instanceId });
    }
    const fixedV = (root: string): number | undefined => {
      const kk = kind.get(root);
      if (kk === 'gnd' || kk === '3v3' || kk === '5v' || kk === 'vbat') return volt.get(root);
      if (kk === 'gpio') { const g = gpioOfNet.get(root)!; if (driven(g)) { const s = gpioState(g); return s.v * s.duty; } }
      return undefined;
    };
    const analog = solveResistive(edges.filter((e) => e.a !== e.b), fixedV);
    const pulledStrap = new Set<string>();
    for (const e of edges) {
      for (const [x, y] of [[e.a, e.b], [e.b, e.a]] as const) {
        const g = gpioOfNet.get(x);
        if (g !== undefined && isStrapping(g)) { const kk = kind.get(y); if (kk === 'gnd' || kk === '3v3' || kk === '5v') pulledStrap.add(x); }
      }
    }
    // nets driven by sensor outputs (echo, dht data)
    const sensorDriven = new Set<string>();
    for (const c of components) {
      if (c.kind === 'hcsr04') sensorDriven.add(R(pk(c.instanceId, 'ECHO')));
      if (c.kind === 'dht11') sensorDriven.add(R(pk(c.instanceId, 'DATA')));
    }

    /** drive seen from an LED terminal: directly on a driven net, or one resistor hop away */
    const sideDrive = (root: string): { v: number; r: number; duty: number; via: string[] } | null => {
      const direct = fixedV(root);
      if (direct !== undefined) {
        const g = gpioOfNet.get(root);
        const duty = g !== undefined && fw.pwm[g] && mcuOn ? fw.pwm[g].duty : 1;
        return { v: g !== undefined && fw.pwm[g] && mcuOn ? 3.3 : direct, r: 0, duty, via: [] };
      }
      for (const e of edges) {
        const other = e.a === root ? e.b : e.b === root ? e.a : null;
        if (!other) continue;
        const v = fixedV(other);
        if (v === undefined) continue;
        const g = gpioOfNet.get(other);
        const pwm = g !== undefined && fw.pwm[g] && mcuOn;
        return { v: pwm ? 3.3 : v, r: e.r, duty: pwm ? fw.pwm[g!].duty : 1, via: [other] };
      }
      return null;
    };

    // relay coil
    const relayClosedIds: string[] = [];
    for (const c of components.filter((x) => x.kind === 'relay_5v')) {
      const id = c.instanceId;
      const vcc = volt.get(R(pk(id, 'VCC')));
      const gndOk = kind.get(R(pk(id, 'GND'))) === 'gnd';
      const g = gpioOfNet.get(R(pk(id, 'IN')));
      const inHigh = g !== undefined && driven(g) && (fw.pwm[g] ? fw.pwm[g].duty > 0.5 : !!fw.levels[g]);
      if (vcc !== undefined && vcc >= 4 && gndOk && inHigh && kind.get(R(pk(id, 'VCC'))) !== 'gpio') relayClosedIds.push(id);
    }
    void relayPass;

    return {
      dsu, faults, kind, volt, gpioOfNet, analog, sideDrive, relayClosedIds, esp32Powered, usb, vbat,
      batteryFeedsMcu, pulledStrap, sensorDriven,
    };
  }
}

const KIND_ORDER: Record<NetKind, number> = { '5v': 0, vbat: 1, '3v3': 2, gnd: 3, gpio: 4, signal: 5, floating: 6 };

function ldrX(c: PlacedComponent): number {
  const def = COMPONENTS[c.kind];
  return resolvePosition(c, def.pins[0]?.localPos)[0];
}

/** nodal analysis on a tiny resistor network. Returns voltages for unknown nets connected to a fixed net. */
function solveResistive(edges: { a: string; b: string; r: number }[], fixed: (n: string) => number | undefined): Map<string, number> {
  const out = new Map<string, number>();
  if (!edges.length) return out;
  const nodes = new Set<string>();
  for (const e of edges) { nodes.add(e.a); nodes.add(e.b); }
  const unknown = [...nodes].filter((n) => fixed(n) === undefined);
  if (!unknown.length) return out;
  // keep only unknowns reachable from a fixed node
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.b);
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.a);
  }
  const reach = new Set<string>();
  const stack = [...nodes].filter((n) => fixed(n) !== undefined);
  while (stack.length) {
    const n = stack.pop()!;
    for (const m of adj.get(n) ?? []) if (!reach.has(m) && fixed(m) === undefined) { reach.add(m); stack.push(m); }
  }
  const idx = new Map<string, number>();
  [...reach].forEach((n, i) => idx.set(n, i));
  const N = idx.size;
  if (!N) return out;
  const A = Array.from({ length: N }, () => new Array(N + 1).fill(0));
  for (const e of edges) {
    const g = 1 / e.r;
    const ia = idx.get(e.a), ib = idx.get(e.b);
    const fa = fixed(e.a), fb = fixed(e.b);
    if (ia !== undefined) { A[ia][ia] += g; if (ib !== undefined) A[ia][ib] -= g; else if (fb !== undefined) A[ia][N] += g * fb; }
    if (ib !== undefined) { A[ib][ib] += g; if (ia !== undefined) A[ib][ia] -= g; else if (fa !== undefined) A[ib][N] += g * fa; }
  }
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < N; c++) {
    let p = c;
    for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-15) continue;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < N; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k <= N; k++) A[r][k] -= f * A[c][k];
    }
  }
  for (const [n, i] of idx) if (Math.abs(A[i][i]) > 1e-15) out.set(n, A[i][N] / A[i][i]);
  return out;
}
