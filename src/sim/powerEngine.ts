// ZAP — power budget: MCU + load currents, LiPo drain, deep-sleep duty cycle, brownouts.
import type { ElectricalFault, HardwareOutputs, WorldStimulus } from '../contracts/types';
import type { FirmwareSnapshot } from './simTypes';
import type { LoadDraw } from './netlistSolver';

export const BATTERY_MAH = 2000;
const ESP32_ACTIVE_MA = 45;
const ESP32_WIFI_MA = 110;
const ESP32_SLEEP_MA = 0.6;
const BOARD_OVERHEAD_MA = 10; // power LED + LDO quiescent
const BOOST_EFF = 0.9;

export interface PowerInput {
  stimulus: WorldStimulus;
  fw: FirmwareSnapshot;
  loads: LoadDraw[];
  esp32Powered: boolean;
  usbPowered: boolean;
  batteryPowered: boolean;
  vbat: number;
  running: boolean;
  sleeping: boolean;
  hasMcu: boolean;
}

export interface PowerBreakdownItem { label: string; mA: number }

export interface PowerResult {
  outputs: Pick<HardwareOutputs, 'activeCurrentMa' | 'avgCurrentMa' | 'batteryPct' | 'projectedHours' | 'busVoltage' | 'deepSleepMs'>;
  faults: ElectricalFault[];
  breakdown: PowerBreakdownItem[];
  /** battery-side average current (mA) */
  batteryMa: number;
}

export function computePower(p: PowerInput): PowerResult {
  const faults: ElectricalFault[] = [];
  const breakdown: PowerBreakdownItem[] = [];
  const mcuMa = p.esp32Powered ? (p.sleeping ? ESP32_SLEEP_MA : ESP32_ACTIVE_MA + BOARD_OVERHEAD_MA + (p.fw.wifi && p.running ? ESP32_WIFI_MA : 0)) : 0;
  if (p.esp32Powered) breakdown.push({ label: p.sleeping ? 'ESP32 deep sleep' : p.fw.wifi && p.running ? 'ESP32 + Wi-Fi radio' : 'ESP32 active', mA: mcuMa });
  let loadMa = 0;
  for (const l of p.loads) {
    // while the MCU sleeps its pins float: GPIO-driven loads stop; supply-fed modules keep idling
    loadMa += l.mA;
    breakdown.push({ label: l.label, mA: Math.round(l.mA * 10) / 10 });
  }
  const activeCurrentMa = mcuMa + loadMa;

  // duty cycle from the firmware's last deep-sleep cycle
  let avgCurrentMa = activeCurrentMa;
  if (p.fw.deepSleepMs > 0 && p.fw.activeMs > 0 && p.esp32Powered) {
    const awakeMa = (p.sleeping ? ESP32_ACTIVE_MA + BOARD_OVERHEAD_MA + (p.fw.wifi ? ESP32_WIFI_MA : 0) : mcuMa) + loadMa;
    const sleepLoads = p.loads.filter((l) => /idle|Relay|DHT/i.test(l.label) && !/moving/.test(l.label)).reduce((a, l) => a + Math.min(l.mA, 12), 0);
    const sleepMa = ESP32_SLEEP_MA + sleepLoads;
    const t = p.fw.activeMs + p.fw.deepSleepMs;
    avgCurrentMa = (awakeMa * p.fw.activeMs + sleepMa * p.fw.deepSleepMs) / t;
  }

  // battery-side current through the MT3608 boost (5 V out)
  const batteryMa = p.batteryPowered ? (avgCurrentMa * 5) / (Math.max(3.0, p.vbat) * BOOST_EFF) : 0;
  const drained = p.batteryPowered ? (batteryMa * Math.max(0, p.stimulus.timeWarpHours)) / BATTERY_MAH * 100 : 0;
  const batteryPct = p.usbPowered ? 100 : Math.max(0, Math.min(100, 100 - drained));
  const projectedHours = batteryMa > 0 ? (BATTERY_MAH * batteryPct) / 100 / batteryMa : 0;

  let busVoltage = 0;
  if (p.usbPowered) busVoltage = 5.0;
  else if (p.batteryPowered) busVoltage = batteryPct > 0.5 ? 5.0 - Math.min(0.25, activeCurrentMa / 2000) : 0;

  if (p.hasMcu && !p.stimulus.usbConnected && (!p.esp32Powered || busVoltage < 3.0)) {
    faults.push({
      id: 'BROWNOUT_RESET', code: 'BROWNOUT_RESET', severity: 'critical', componentId: 'esp32',
      title: 'Brownout: ESP32 has no power',
      explanation: batteryPct <= 0.5 && p.batteryPowered
        ? 'The LiPo is flat. Below ~3.0 V the protection cuts out and the boost converter collapses, so the brownout detector holds the ESP32 in reset.'
        : 'USB is unplugged and nothing else feeds VIN (5 V) with a shared ground. The brownout detector keeps the chip in reset.',
      fixHint: 'LiPo B± → TP4056 B±, TP4056 OUT± → MT3608 VIN±, MT3608 VOUT+ → bottom + rail → ESP32 VIN, and tie all grounds together.',
    });
  }

  return {
    outputs: {
      activeCurrentMa: Math.round(activeCurrentMa * 10) / 10,
      avgCurrentMa: Math.round(avgCurrentMa * 100) / 100,
      batteryPct: Math.round(batteryPct * 10) / 10,
      projectedHours: Math.round(projectedHours * 10) / 10,
      busVoltage: Math.round(busVoltage * 100) / 100,
      deepSleepMs: p.fw.deepSleepMs,
    },
    faults,
    breakdown,
    batteryMa,
  };
}
