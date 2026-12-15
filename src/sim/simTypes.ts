// ZAP — internal sim protocol (main thread <-> MicroPython worker). Not consumed by UI.

export interface SensorContext {
  powered: boolean;
  /** echo gpio -> round-trip pulse width (µs) or -1 */
  pulse: Record<number, number>;
  /** echo gpio -> trig gpio that must be an output */
  pulseTrig: Record<number, number>;
  /** gpio -> volts seen by the ADC (absent = floating) */
  adc: Record<number, number>;
  /** gpio -> raw touch value */
  touch: Record<number, number>;
  /** gpio -> [tempC, humidity] */
  dht: Record<number, [number, number]>;
  /** `${sda},${scl}` -> SSD1306 acknowledges */
  i2cAck: Record<string, boolean>;
  /** gpio -> externally driven level */
  pinInputs: Record<number, 0 | 1>;
}

export const emptyContext = (): SensorContext => ({
  powered: true, pulse: {}, pulseTrig: {}, adc: {}, touch: {}, dht: {}, i2cAck: {}, pinInputs: {},
});

export interface PinMode { mode: number; pull: number }

export interface FirmwareSnapshot {
  pinModes: Record<number, PinMode>;
  levels: Record<number, 0 | 1>;
  pwm: Record<number, { freq: number; duty: number }>;
  np: Record<number, number[]>;
  oled: { sda: number; scl: number; buffer: number[]; inverted: boolean } | null;
  oledAttached: { sda: number; scl: number } | null;
  i2cBuses: { sda: number; scl: number }[];
  wifi: boolean;
  adcPins: number[];
  touchPins: number[];
  readPins: number[];
  dhtReads: Record<number, number>;
  adc2Conflict: number[];
  inputOnlyViolations: number[];
  pulseReads: number;
  bootMs: number;
  activeMs: number;
  deepSleepMs: number;
  bootCount: number;
}

export const emptyFirmware = (): FirmwareSnapshot => ({
  pinModes: {}, levels: {}, pwm: {}, np: {}, oled: null, oledAttached: null, i2cBuses: [], wifi: false,
  adcPins: [], touchPins: [], readPins: [], dhtReads: {}, adc2Conflict: [], inputOnlyViolations: [], pulseReads: 0,
  bootMs: 0, activeMs: 0, deepSleepMs: 0, bootCount: 0,
});

export type ToWorker =
  | { type: 'START'; code: string; context: SensorContext; forceAsyncify?: boolean }
  | { type: 'CONTEXT'; context: SensorContext };

export type FromWorker =
  | { type: 'STATUS'; status: 'booting' | 'running' | 'sleeping' | 'error' | 'stopped'; mode?: 'jspi' | 'asyncify' }
  | { type: 'SERIAL'; lines: { level: 'out' | 'err' | 'sys'; text: string }[] }
  | { type: 'FRAME'; fw: FirmwareSnapshot }
  | { type: 'ERROR'; text: string; line: number | null }
  | { type: 'DEEPSLEEP'; ms: number; activeMs: number };
