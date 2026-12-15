// ZAP — canonical component catalog (pin layouts, dimensions, defaults).
// Breadboard parts: first pin at local origin, further pins along +X at breadboard pitch.
import type { ComponentDef, ComponentKind, PinDef, PinRole, Vec3 } from '../contracts/types';
import { ESP32_PINS, ESP32_SIZE, PITCH } from '../contracts/pinout';

const P = PITCH;
const pin = (id: string, label: string, role: PinRole, i: number, z = 0): PinDef => ({
  id, label, role, localPos: [i * P, 0, z] as Vec3,
});

export const COMPONENTS: Record<ComponentKind, ComponentDef> = {
  esp32: {
    kind: 'esp32', name: 'ESP32 DevKit', description: 'ESP32-WROOM-32, dual-core 240 MHz, Wi-Fi + BLE, 30-pin DevKit.',
    size: ESP32_SIZE, breadboardMounted: false, pins: ESP32_PINS, activeMa: 80, color: '#111318',
  },
  led: {
    kind: 'led', name: 'LED 5 mm', description: 'Light-emitting diode. Needs a series resistor (220 Ω typical at 3.3 V).',
    size: [0.5, 0.9, 0.5], breadboardMounted: true,
    pins: [pin('A', 'Anode +', 'anode', 0), pin('K', 'Cathode −', 'cathode', 1)],
    defaultProps: { color: '#F43F5E' }, activeMa: 10, color: '#F43F5E',
  },
  resistor: {
    kind: 'resistor', name: 'Resistor', description: 'Limits current. Colour bands encode the value.',
    size: [1.0, 0.25, 0.25], breadboardMounted: true,
    pins: [pin('1', 'Lead 1', 'passive', 0), pin('2', 'Lead 2', 'passive', 4)],
    defaultProps: { resistanceOhms: 220 }, activeMa: 0, color: '#D6C3A1',
  },
  buzzer: {
    kind: 'buzzer', name: 'Piezo Buzzer', description: 'Passive piezo. Drive with PWM to play tones.',
    size: [1.2, 0.8, 1.2], breadboardMounted: true,
    pins: [pin('+', 'Buzzer +', 'signal', 0), pin('-', 'Buzzer −', 'gnd', 2)], activeMa: 15, color: '#16181F',
  },
  servo: {
    kind: 'servo', name: 'SG90 Micro Servo', description: '180° hobby servo. 50 Hz PWM, 0.5–2.5 ms pulse. Powered from 5 V.',
    size: [2.3, 2.9, 1.2], breadboardMounted: true,
    pins: [pin('GND', 'GND (brown)', 'gnd', 0), pin('VCC', 'VCC (red)', 'power_5v', 1), pin('SIG', 'Signal (orange)', 'signal', 2)],
    defaultProps: { channelIndex: 0 }, activeMa: 120, color: '#2563EB',
  },
  hcsr04: {
    kind: 'hcsr04', name: 'HC-SR04 Ultrasonic', description: 'Time-of-flight distance sensor, 2–400 cm. TRIG 10 µs pulse, ECHO width ∝ distance.',
    size: [4.5, 2.0, 0.3], breadboardMounted: true,
    pins: [pin('VCC', 'VCC', 'power_5v', 0), pin('TRIG', 'TRIG', 'signal', 1), pin('ECHO', 'ECHO', 'signal', 2), pin('GND', 'GND', 'gnd', 3)],
    activeMa: 15, color: '#1E5AA8',
  },
  oled_ssd1306: {
    kind: 'oled_ssd1306', name: 'SSD1306 OLED 128×64', description: '0.96" monochrome I²C display at 0x3C.',
    size: [2.7, 2.7, 0.3], breadboardMounted: true,
    pins: [pin('GND', 'GND', 'gnd', 0), pin('VCC', 'VCC', 'power_3v3', 1), pin('SCL', 'SCL', 'i2c_scl', 2), pin('SDA', 'SDA', 'i2c_sda', 3)],
    activeMa: 20, color: '#1E4FA8',
  },
  dht11: {
    kind: 'dht11', name: 'DHT11 Temp/Humidity', description: 'Single-wire digital temperature (±2 °C) and humidity (±5 %) sensor.',
    size: [1.2, 2.0, 0.6], breadboardMounted: true,
    pins: [pin('VCC', 'VCC', 'power_3v3', 0), pin('DATA', 'DATA', 'signal', 1), pin('GND', 'GND', 'gnd', 2)],
    activeMa: 2, color: '#3B82F6',
  },
  neopixel_ring: {
    kind: 'neopixel_ring', name: 'NeoPixel Ring ×8', description: 'WS2812B addressable RGB ring. ~60 mA per pixel at full white.',
    size: [3.2, 3.2, 0.3], breadboardMounted: true,
    pins: [pin('VCC', '5V', 'power_5v', 0), pin('DIN', 'DIN', 'signal', 1), pin('GND', 'GND', 'gnd', 2)],
    activeMa: 0, color: '#111318',
  },
  ldr: {
    kind: 'ldr', name: 'Photoresistor (LDR)', description: 'Resistance drops in light. Pair with 10 kΩ for a voltage divider into ADC1.',
    size: [0.5, 0.5, 0.5], breadboardMounted: true,
    pins: [pin('1', 'Lead 1', 'passive', 0), pin('2', 'Lead 2', 'passive', 1)], activeMa: 0, color: '#C2410C',
  },
  touch_pad: {
    kind: 'touch_pad', name: 'Copper Touch Pad', description: 'Capacitive electrode for ESP32 TouchPad channels.',
    size: [1.4, 0.05, 1.4], breadboardMounted: true,
    pins: [pin('PAD', 'Pad', 'signal', 0)], defaultProps: { channelIndex: 0 }, activeMa: 0, color: '#B87333',
  },
  lipo_battery: {
    kind: 'lipo_battery', name: '3.7 V LiPo 2000 mAh', description: 'Single-cell lithium polymer pack with protection PCB.',
    size: [3.4, 0.6, 5.0], breadboardMounted: true,
    pins: [pin('B+', 'BAT +', 'power_vbat', 0), pin('B-', 'BAT −', 'gnd', 1)], activeMa: 0, color: '#C0C4CC',
  },
  tp4056: {
    kind: 'tp4056', name: 'TP4056 Charger', description: 'LiPo charger + protection. B± to the cell, OUT± to the load.',
    size: [1.7, 0.4, 2.6], breadboardMounted: true,
    pins: [pin('B+', 'B+', 'power_vbat', 0), pin('B-', 'B−', 'gnd', 1), pin('OUT+', 'OUT+', 'power_vbat', 3), pin('OUT-', 'OUT−', 'gnd', 4)],
    activeMa: 1, color: '#1E5AA8',
  },
  mt3608: {
    kind: 'mt3608', name: 'MT3608 Boost 5 V', description: 'DC-DC step-up converter. 3.7 V in → 5 V out (~92 % efficient).',
    size: [1.7, 0.4, 3.6], breadboardMounted: true,
    pins: [pin('VIN+', 'VIN+', 'power_vbat', 0), pin('VIN-', 'VIN−', 'gnd', 1), pin('VOUT+', 'VOUT+', 'power_5v', 3), pin('VOUT-', 'VOUT−', 'gnd', 4)],
    activeMa: 2, color: '#1E5AA8',
  },
  relay_5v: {
    kind: 'relay_5v', name: '5 V Relay Module', description: 'Opto-isolated relay. IN switches COM↔NO. Coil from 5 V, never a GPIO.',
    size: [2.6, 1.9, 5.0], breadboardMounted: true,
    pins: [pin('VCC', 'VCC', 'power_5v', 0), pin('GND', 'GND', 'gnd', 1), pin('IN', 'IN', 'signal', 2), pin('COM', 'COM', 'passive', 4), pin('NO', 'NO', 'passive', 5)],
    activeMa: 70, color: '#2563EB',
  },
  dc_fan: {
    kind: 'dc_fan', name: '5 V DC Fan 40 mm', description: 'Brushless cooling fan, ~150 mA. Switch through a relay.',
    size: [4.0, 4.0, 1.0], breadboardMounted: true,
    pins: [pin('+', 'Fan +', 'power_5v', 0), pin('-', 'Fan −', 'gnd', 1)], activeMa: 150, color: '#16181F',
  },
  grow_led_strip: {
    kind: 'grow_led_strip', name: 'Grow LED Strip', description: 'Red/blue horticultural LED strip, 5 V, ~200 mA.',
    size: [6.0, 0.2, 0.8], breadboardMounted: true,
    pins: [pin('+', 'Strip +', 'power_5v', 0), pin('-', 'Strip −', 'gnd', 1)], activeMa: 200, color: '#E11D48',
  },
};

export const COMPONENT_KINDS = Object.keys(COMPONENTS) as ComponentKind[];

export function getPinDef(kind: ComponentKind, pinId: string): PinDef | undefined {
  return COMPONENTS[kind].pins.find((p) => p.id === pinId);
}
