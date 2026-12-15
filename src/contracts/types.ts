// ZAP — frozen shared contracts. Sim, scene and UI import types ONLY from here.

export type ComponentKind =
  | 'esp32'
  | 'led'
  | 'resistor'
  | 'buzzer'
  | 'servo'
  | 'hcsr04'
  | 'oled_ssd1306'
  | 'dht11'
  | 'neopixel_ring'
  | 'ldr'
  | 'touch_pad'
  | 'lipo_battery'
  | 'tp4056'
  | 'mt3608'
  | 'relay_5v'
  | 'dc_fan'
  | 'grow_led_strip';

export type PinRole =
  | 'power_3v3' | 'power_5v' | 'power_vbat' | 'gnd'
  | 'gpio' | 'analog' | 'i2c_sda' | 'i2c_scl' | 'signal' | 'anode' | 'cathode' | 'passive';

export type Vec3 = [number, number, number];

export interface PinDef {
  id: string;
  label: string;
  role: PinRole;
  localPos: Vec3;
  gpioNum?: number;
  adcChannel?: 'ADC1' | 'ADC2';
  touchChannel?: number;
  inputOnly?: boolean;
  strapping?: boolean;
  warningNote?: string;
}

export interface ComponentDef {
  kind: ComponentKind;
  name: string;
  description: string;
  /** physical footprint in scene units (1 unit = 10 mm): [x, y, z] */
  size: Vec3;
  /** true when pins plug into breadboard holes */
  breadboardMounted: boolean;
  pins: PinDef[];
  defaultProps?: PlacedComponent['props'];
  /** typical current draw when active, mA */
  activeMa: number;
  color: string;
}

export interface PlacedComponent {
  instanceId: string;
  kind: ComponentKind;
  label: string;
  /** world position; for breadboard parts this is derived from `anchor` when present */
  position: Vec3;
  /** breadboard hole id the FIRST pin plugs into, e.g. 'E20' */
  anchor?: string;
  rotationY?: number; // radians, multiples of PI/2
  props?: {
    resistanceOhms?: number;
    color?: string;
    channelIndex?: number;
  };
}

export interface PinRef {
  componentId: string; // 'breadboard' for holes
  pinId: string;       // hole id 'A12' | rail 'TP12' 'TN12' 'BP12' 'BN12' | component pin id
}

export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
  color: string;
}

export type FaultSeverity = 'warning' | 'critical';
export type FaultCode =
  | 'RAIL_SHORT'
  | 'LED_OVERCURRENT'
  | 'LED_REVERSE_POLARITY'
  | 'PIN_INPUT_ONLY'
  | 'PIN_STRAPPING_HAZARD'
  | 'ADC2_WIFI_CONFLICT'
  | 'PIN_OVERVOLTAGE'
  | 'BROWNOUT_RESET'
  | 'GPIO_INDUCTIVE_OVERLOAD'
  | 'I2C_NO_ACK'
  | 'FLOATING_INPUT';

export interface ElectricalFault {
  id: string;
  code: FaultCode;
  severity: FaultSeverity;
  componentId?: string;
  pinId?: string;
  title: string;
  explanation: string;
  fixHint: string;
}

export interface ScopeSample {
  t: number;
  voltage: number;
  digital: 0 | 1;
}

export interface WorldStimulus {
  intruderDistanceCm: number;
  tempC: number;
  humidityPct: number;
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  touchPressed: [boolean, boolean, boolean];
  timeWarpHours: number;
  usbConnected: boolean;
}

export interface HardwareOutputs {
  gpioHigh: Record<number, boolean>;
  pwmFreq: Record<number, number>;
  pwmDuty: Record<number, number>;
  servoAngles: Record<string, number>;
  ledBrightness: Record<string, number>;
  ledBurned: Record<string, boolean>;
  buzzerHz: number;
  neopixels: [number, number, number][]; // 8 RGB tuples
  /** SSD1306 page format: 1024 bytes, 8 pages x 128 columns, bit0 = top row of page */
  oledBuffer: number[];
  relayClosed: boolean;
  fanRpm: number;
  growStripOn: boolean;
  wifiActive: boolean;
  deepSleepMs: number;
  activeCurrentMa: number;
  avgCurrentMa: number;
  batteryPct: number;
  projectedHours: number;
  busVoltage: number;
}

export interface MissionCriterionStatus {
  id: string;
  label: string;
  passed: boolean;
}

export interface MissionResult {
  missionId: string;
  passed: boolean;
  stars: 0 | 1 | 2 | 3;
  criteria: MissionCriterionStatus[];
}

export interface MissionSpec {
  id: string;
  order: number;
  title: string;
  subtitle: string;
  difficulty: 'Pilot' | 'Intermediate' | 'Boss';
  xpReward: number;
  brief: string;
  hints: string[];
  starterCode: string;
  solutionCode: string;
  initialComponents: PlacedComponent[];
  initialWires: Wire[];
  referenceWires: Wire[];
  requiredParts: ComponentKind[];
  activeStimuli: (keyof WorldStimulus)[];
  criteriaDefs: { id: string; label: string }[];
  starRubric: [string, string, string];
  concepts: string[];
}

// ---------- netlist snapshot (sim → schematic / flow / probe) ----------

export type NetKind = 'gnd' | '3v3' | '5v' | 'vbat' | 'gpio' | 'signal' | 'floating';

export interface NetInfo {
  key: string;
  label: string;
  kind: NetKind;
  voltage: number | null;
  nodes: PinRef[];
  gpio?: number;
  /** true when current is flowing through this net (for electron-flow FX) */
  active: boolean;
}

export interface NetlistSnapshot {
  nets: NetInfo[];
  /** 'componentId:pinId' -> net key */
  pinToNet: Record<string, string>;
  esp32Powered: boolean;
  /** 'componentId:pinId' -> ESP32 GPIO number it connects to */
  gpioLinks: Record<string, number>;
}

// ---------- runtime → main thread messages ----------

export type SerialLevel = 'out' | 'err' | 'sys';
export interface SerialLine {
  id: number;
  t: number;
  level: SerialLevel;
  text: string;
}

export type RuntimeStatus = 'idle' | 'booting' | 'running' | 'sleeping' | 'error' | 'stopped';

export type ToolMode = 'select' | 'wire' | 'probe';
export type CameraPreset = 'iso' | 'top' | 'pinout' | 'focus';
export type ThemeMode = 'dark' | 'light';
export type BottomTab = 'serial' | 'diagnostics' | 'power';

// ---------- cloud ----------

export interface CloudUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export type SyncStatus = 'offline' | 'signed_out' | 'syncing' | 'synced' | 'error';

/** progress document mirrored to Firestore users/{uid} */
export interface ProgressDoc {
  missionResults: Record<string, MissionResult>;
  totalXp: number;
  codeByMission: Record<string, string>;
  updatedAt: number;
}
