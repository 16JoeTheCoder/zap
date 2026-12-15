// ZAP — frozen geometry: ESP32 DevKit (30-pin DOIT) pinout + 830-point breadboard.
// Scene units: 1 unit = 10 mm. Breadboard pitch 2.54 mm = 0.254 units.
import type { PinDef, Vec3, PlacedComponent } from './types';

export const PITCH = 0.254;

// ---------- ESP32 capability tables ----------
export const ADC1_PINS = [32, 33, 34, 35, 36, 39] as const;
export const ADC2_PINS = [0, 2, 4, 12, 13, 14, 15, 25, 26, 27] as const;
export const TOUCH_MAP: Record<number, number> = { 4: 0, 0: 1, 2: 2, 15: 3, 13: 4, 12: 5, 14: 6, 27: 7, 33: 8, 32: 9 };
export const TOUCH_PINS = Object.keys(TOUCH_MAP).map(Number);
export const INPUT_ONLY_PINS = [34, 35, 36, 39] as const;
export const STRAPPING_PINS = [0, 2, 12, 15] as const;
export const I2C_DEFAULT = { sda: 21, scl: 22 } as const;

export const isAdc1 = (g: number) => (ADC1_PINS as readonly number[]).includes(g);
export const isAdc2 = (g: number) => (ADC2_PINS as readonly number[]).includes(g);
export const isInputOnly = (g: number) => (INPUT_ONLY_PINS as readonly number[]).includes(g);
export const isStrapping = (g: number) => (STRAPPING_PINS as readonly number[]).includes(g);

// ---------- ESP32 DevKit header ----------
// Board long axis on Z. Antenna at -Z, USB at +Z. Left header x=-1.27, right x=+1.27.
export const ESP32_SIZE: Vec3 = [2.8, 0.16, 5.5];
export const ESP32_PIN_Y = 0.32;
const LEFT = ['EN', 'GPIO36', 'GPIO39', 'GPIO34', 'GPIO35', 'GPIO32', 'GPIO33', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO14', 'GPIO12', 'GND_L', 'GPIO13', 'VIN'];
const RIGHT = ['GPIO23', 'GPIO22', 'GPIO1', 'GPIO3', 'GPIO21', 'GPIO19', 'GPIO18', 'GPIO5', 'GPIO17', 'GPIO16', 'GPIO4', 'GPIO2', 'GPIO15', 'GND_R', '3V3'];

function esp32Pin(id: string, x: number, i: number): PinDef {
  const z = -1.778 + i * PITCH;
  const localPos: Vec3 = [x, ESP32_PIN_Y, z];
  if (id === 'EN') return { id, label: 'EN', role: 'signal', localPos, warningNote: 'Reset line — pulling low reboots the chip.' };
  if (id.startsWith('GND')) return { id, label: 'GND', role: 'gnd', localPos };
  if (id === 'VIN') return { id, label: 'VIN 5V', role: 'power_5v', localPos, warningNote: '5 V in/out. Never route this to a GPIO.' };
  if (id === '3V3') return { id, label: '3V3', role: 'power_3v3', localPos };
  const g = Number(id.slice(4));
  const def: PinDef = { id, label: `D${g}`, role: 'gpio', localPos, gpioNum: g };
  if (isAdc1(g)) { def.adcChannel = 'ADC1'; def.role = 'analog'; }
  if (isAdc2(g)) def.adcChannel = 'ADC2';
  if (TOUCH_MAP[g] !== undefined) def.touchChannel = TOUCH_MAP[g];
  if (isInputOnly(g)) { def.inputOnly = true; def.warningNote = 'Input-only: no output driver, no internal pull-ups.'; }
  if (isStrapping(g)) { def.strapping = true; def.warningNote = 'Strapping pin: external pulls can block boot/flash.'; }
  if (g === 21) { def.role = 'i2c_sda'; def.label = 'D21 SDA'; }
  if (g === 22) { def.role = 'i2c_scl'; def.label = 'D22 SCL'; }
  if (g === 1 || g === 3) def.warningNote = 'UART0 (USB serial). Avoid for I/O.';
  if (isAdc2(g)) def.warningNote = (def.warningNote ? def.warningNote + ' ' : '') + 'ADC2 is unusable while Wi-Fi is active.';
  return def;
}

export const ESP32_PINS: PinDef[] = [
  ...LEFT.map((id, i) => esp32Pin(id, -1.27, i)),
  ...RIGHT.map((id, i) => esp32Pin(id, 1.27, i)),
];

export const ESP32_DEFAULT_POSITION: Vec3 = [-11.4, 0, 0];

// ---------- 830-point breadboard ----------
export const BB_COLS = 63;
export const BB_SIZE: Vec3 = [16.5, 0.85, 5.5];
export const BB_SURFACE_Y = 0.85;
export const ROWS_LOWER = ['A', 'B', 'C', 'D', 'E'] as const; // +Z side (toward viewer)
export const ROWS_UPPER = ['F', 'G', 'H', 'I', 'J'] as const; // -Z side
export type RailId = 'TP' | 'TN' | 'BP' | 'BN';
export const RAILS: RailId[] = ['TP', 'TN', 'BP', 'BN'];
export const RAIL_LABEL: Record<RailId, string> = { TP: 'Top +', TN: 'Top −', BP: 'Bottom +', BN: 'Bottom −' };

const ROW_Z: Record<string, number> = {
  E: 0.381, D: 0.635, C: 0.889, B: 1.143, A: 1.397,
  F: -0.381, G: -0.635, H: -0.889, I: -1.143, J: -1.397,
};
const RAIL_Z: Record<RailId, number> = { TP: -2.05, TN: -2.304, BP: 2.05, BN: 2.304 };

export const colX = (col: number) => (col - 32) * PITCH;

/** rail holes exist in groups of 5 */
export const railHasCol = (col: number) => col >= 3 && col <= 61 && (col - 3) % 6 !== 5;

export function parseHole(id: string): { kind: 'grid'; row: string; col: number } | { kind: 'rail'; rail: RailId; col: number } | null {
  const rail = /^(TP|TN|BP|BN)(\d{1,2})$/.exec(id);
  if (rail) {
    const col = Number(rail[2]);
    return railHasCol(col) ? { kind: 'rail', rail: rail[1] as RailId, col } : null;
  }
  const g = /^([A-J])(\d{1,2})$/.exec(id);
  if (g) {
    const col = Number(g[2]);
    return col >= 1 && col <= BB_COLS ? { kind: 'grid', row: g[1], col } : null;
  }
  return null;
}

/** world position of a breadboard hole (top surface). Breadboard is centred at origin. */
export function breadboardPinToWorld(id: string): Vec3 | null {
  const p = parseHole(id);
  if (!p) return null;
  if (p.kind === 'rail') return [colX(p.col), BB_SURFACE_Y, RAIL_Z[p.rail]];
  return [colX(p.col), BB_SURFACE_Y, ROW_Z[p.row]];
}

/** electrical net key of a breadboard hole */
export function holeNetKey(id: string): string | null {
  const p = parseHole(id);
  if (!p) return null;
  if (p.kind === 'rail') return `RAIL_${p.rail}`;
  return (ROWS_LOWER as readonly string[]).includes(p.row) ? `COL_L${p.col}` : `COL_U${p.col}`;
}

/** all hole ids of the board (grid + rails) */
export function allHoleIds(): string[] {
  const out: string[] = [];
  for (let c = 1; c <= BB_COLS; c++) for (const r of [...ROWS_UPPER, ...ROWS_LOWER]) out.push(`${r}${c}`);
  for (const rail of RAILS) for (let c = 1; c <= BB_COLS; c++) if (railHasCol(c)) out.push(`${rail}${c}`);
  return out;
}

/** human label for a net group, e.g. 'Col 12 (A–E)' */
export function holeGroupLabel(id: string): string {
  const p = parseHole(id);
  if (!p) return id;
  if (p.kind === 'rail') return `${RAIL_LABEL[p.rail]} rail`;
  return (ROWS_LOWER as readonly string[]).includes(p.row) ? `Col ${p.col} A–E` : `Col ${p.col} F–J`;
}

/** find the hole whose xz is within tolerance of a world point */
export function worldToHole(x: number, z: number, tol = 0.07): string | null {
  const col = Math.round(x / PITCH + 32);
  if (col < 1 || col > BB_COLS || Math.abs(colX(col) - x) > tol) return null;
  for (const [row, rz] of Object.entries(ROW_Z)) if (Math.abs(rz - z) <= tol) return `${row}${col}`;
  for (const rail of RAILS) if (Math.abs(RAIL_Z[rail] - z) <= tol && railHasCol(col)) return `${rail}${col}`;
  return null;
}

// ---------- transforms ----------
export function rotateY(v: Vec3, rot = 0): Vec3 {
  if (!rot) return v;
  const c = Math.cos(rot), s = Math.sin(rot);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

/**
 * Resolve the world position of a placed component.
 * Breadboard parts with an `anchor` hole: the first pin sits on that hole.
 */
export function resolvePosition(comp: PlacedComponent, firstPinLocal: Vec3 | undefined): Vec3 {
  if (comp.anchor && firstPinLocal) {
    const hole = breadboardPinToWorld(comp.anchor);
    if (hole) {
      const r = rotateY([firstPinLocal[0], 0, firstPinLocal[2]], comp.rotationY ?? 0);
      return [hole[0] - r[0], BB_SURFACE_Y, hole[2] - r[2]];
    }
  }
  return comp.position;
}

export function pinWorld(compPos: Vec3, rotY: number | undefined, local: Vec3): Vec3 {
  const r = rotateY(local, rotY ?? 0);
  return [compPos[0] + r[0], compPos[1] + r[1], compPos[2] + r[2]];
}
