// ZAP — Pilot missions. Rails convention: TP = 3V3, TN = GND (top), BP = 5V, BN = GND (bottom).
import type { MissionSpec, PlacedComponent, Wire, ComponentKind } from '../contracts/types';
import { ESP32_DEFAULT_POSITION } from '../contracts/pinout';

const C = {
  red: '#F43F5E', black: '#0A0B0F', volt: '#E4FF3D', cyan: '#22D3EE', green: '#10B981', amber: '#F59E0B', violet: '#A78BFA', white: '#F5F5F4',
};
let wid = 0;
const w = (from: string, to: string, color: string): Wire => {
  const ref = (s: string) => {
    const [c, p] = s.includes(':') ? s.split(':') : ['breadboard', s];
    return { componentId: c, pinId: p };
  };
  return { id: `ref_${++wid}`, from: ref(from), to: ref(to), color };
};
const part = (instanceId: string, kind: ComponentKind, label: string, anchor: string, props?: PlacedComponent['props'], rotationY?: number): PlacedComponent =>
  ({ instanceId, kind, label, anchor, position: [0, 0, 0], props, rotationY });
const esp32: PlacedComponent = { instanceId: 'esp32', kind: 'esp32', label: 'ESP32 DevKit', position: ESP32_DEFAULT_POSITION };

const stdPower = () => [
  w('esp32:3V3', 'TP5', C.red), w('esp32:GND_R', 'TN5', C.black),
  w('esp32:VIN', 'BP5', C.amber), w('esp32:GND_L', 'BN5', C.black),
];

// ------------------------------------------------------------------ M1
const m1Wires: Wire[] = [
  ...stdPower(),
  w('G10', 'BP10', C.amber), w('G11', 'esp32:GPIO5', C.cyan), w('G12', 'esp32:GPIO18', C.violet), w('G13', 'TN13', C.black),
  w('G20', 'TN19', C.black), w('G21', 'BP21', C.amber), w('G22', 'esp32:GPIO13', C.volt),
  w('C30', 'esp32:GPIO25', C.green), w('C32', 'BN31', C.black),
  w('B36', 'esp32:GPIO26', C.red), w('B41', 'BN41', C.black),
];

const M1: MissionSpec = {
  id: 'm1_laser_gate', order: 1, title: 'Laser-Gate Sentinel', subtitle: 'Ultrasonic tripwire · servo gate · siren',
  difficulty: 'Pilot', xpReward: 150,
  brief: 'Something keeps raiding the parts drawer. Arm an HC-SR04 tripwire: when anything comes closer than 25 cm, swing the SG90 gate to 90°, scream through the piezo and light the red LED. When the coast is clear (> 40 cm), stand down.',
  hints: [
    'HC-SR04 needs 5 V on VCC (bottom + rail). TRIG → GPIO5, ECHO → GPIO18.',
    'Measure the echo with machine.time_pulse_us(echo, 1, 30000). Distance in cm = pulse_us / 58.',
    'SG90 expects 50 Hz with a 0.5–2.5 ms pulse. duty_u16 = pulse_us × 65535 / 20000.',
    'The LED MUST go through the 220 Ω resistor or it burns. Cathode (short leg) to GND.',
  ],
  starterCode: `# M1 · Laser-Gate Sentinel
from machine import Pin, PWM, time_pulse_us
import time

trig = Pin(5, Pin.OUT)
echo = Pin(18, Pin.IN)
servo = PWM(Pin(13), freq=50)
buzzer = PWM(Pin(25), freq=1000, duty=0)
led = Pin(26, Pin.OUT)

def set_angle(deg):
    # TODO: convert 0..180 deg to a 500..2500 us pulse inside a 20 ms frame
    pass

def read_cm():
    trig.value(0)
    time.sleep_us(2)
    trig.value(1)
    time.sleep_us(10)
    trig.value(0)
    t = time_pulse_us(echo, 1, 30000)
    return t / 58 if t > 0 else 999

while True:
    d = read_cm()
    # TODO: d < 25 -> gate 90, siren on, LED on
    # TODO: d > 40 -> gate 0, siren off, LED off
    time.sleep_ms(120)
`,
  solutionCode: `# M1 · Laser-Gate Sentinel — reference solution
from machine import Pin, PWM, time_pulse_us
import time

trig = Pin(5, Pin.OUT)
echo = Pin(18, Pin.IN)
servo = PWM(Pin(13), freq=50)
buzzer = PWM(Pin(25), freq=1000, duty=0)
led = Pin(26, Pin.OUT)

def set_angle(deg):
    us = 500 + int(deg * 2000 / 180)
    servo.duty_u16(int(us * 65535 / 20000))

def read_cm():
    trig.value(0)
    time.sleep_us(2)
    trig.value(1)
    time.sleep_us(10)
    trig.value(0)
    t = time_pulse_us(echo, 1, 30000)
    return t / 58 if t > 0 else 999

print("ZAP sentinel armed")
while True:
    d = read_cm()
    if d < 25:
        set_angle(90)
        buzzer.freq(1800)
        buzzer.duty(512)
        led.value(1)
        print("INTRUDER %d cm" % int(d))
    elif d > 40:
        set_angle(0)
        buzzer.duty(0)
        led.value(0)
    time.sleep_ms(120)
`,
  initialComponents: [
    esp32,
    part('sonar', 'hcsr04', 'HC-SR04', 'J10'),
    part('gate', 'servo', 'Gate Servo', 'J20'),
    part('siren', 'buzzer', 'Siren', 'E30'),
    part('r1', 'resistor', '220 Ω', 'D36', { resistanceOhms: 220 }),
    part('led1', 'led', 'Alarm LED', 'E40', { color: '#F43F5E' }),
  ],
  initialWires: stdPower(),
  referenceWires: m1Wires,
  requiredParts: ['esp32', 'hcsr04', 'servo', 'buzzer', 'resistor', 'led'],
  activeStimuli: ['intruderDistanceCm'],
  criteriaDefs: [
    { id: 'sensing', label: 'Sonar wired & echo measured' },
    { id: 'trigger', label: '< 25 cm → gate ≥ 75°, siren > 200 Hz, LED on' },
    { id: 'standdown', label: '> 40 cm → gate ≤ 20°, siren silent' },
    { id: 'safe', label: 'No burnt LED, no shorts' },
  ],
  starRubric: ['All criteria pass', 'Zero electrical faults', 'No Auto-Wire or solution used'],
  concepts: ['Digital I/O', 'PWM', 'Pulse timing', 'Current limiting'],
};

// ------------------------------------------------------------------ M2
const m2Wires: Wire[] = [
  ...stdPower(),
  w('G10', 'TN10', C.black), w('G11', 'TP11', C.red), w('G12', 'esp32:GPIO22', C.cyan), w('G13', 'esp32:GPIO21', C.violet),
  w('G20', 'TP19', C.red), w('G21', 'esp32:GPIO4', C.green), w('G22', 'TN22', C.black),
  w('G30', 'BP30', C.amber), w('G31', 'esp32:GPIO14', C.volt), w('G32', 'TN33', C.black),
];
const M2: MissionSpec = {
  id: 'm2_cyberdeck_hud', order: 2, title: 'Cyberdeck HUD', subtitle: 'I²C OLED · DHT11 · NeoPixel mood ring',
  difficulty: 'Pilot', xpReward: 200,
  brief: 'Build a pocket telemetry deck: read temperature and humidity from the DHT11, draw a crisp HUD on the 128×64 OLED over I²C, and tint the NeoPixel ring by temperature — cold blue, comfy green, hot red.',
  hints: [
    'Default I²C pins: SDA = GPIO21, SCL = GPIO22. OLED runs on 3V3.',
    'Call sensor.measure() before temperature() / humidity().',
    'oled.fill(0) clears, oled.text(s, x, y) draws, oled.show() pushes the frame.',
    'ring[i] = (r, g, b) then ring.write(). Change the colour when temperature crosses thresholds.',
  ],
  starterCode: `# M2 · Cyberdeck HUD
from machine import Pin, I2C
import ssd1306, dht, neopixel, time

i2c = I2C(0, scl=Pin(22), sda=Pin(21))
oled = ssd1306.SSD1306_I2C(128, 64, i2c)
sensor = dht.DHT11(Pin(4))
ring = neopixel.NeoPixel(Pin(14), 8)

while True:
    sensor.measure()
    t = sensor.temperature()
    h = sensor.humidity()
    oled.fill(0)
    oled.text("ZAP CYBERDECK", 0, 0)
    # TODO: draw temperature + humidity, then oled.show()
    # TODO: colour the ring by temperature
    time.sleep_ms(500)
`,
  solutionCode: `# M2 · Cyberdeck HUD — reference solution
from machine import Pin, I2C
import ssd1306, dht, neopixel, time

i2c = I2C(0, scl=Pin(22), sda=Pin(21))
oled = ssd1306.SSD1306_I2C(128, 64, i2c)
sensor = dht.DHT11(Pin(4))
ring = neopixel.NeoPixel(Pin(14), 8)

def temp_color(t):
    if t < 22:
        return (0, 80, 255)
    if t < 30:
        return (0, 255, 120)
    return (255, 40, 0)

while True:
    sensor.measure()
    t = sensor.temperature()
    h = sensor.humidity()
    oled.fill(0)
    oled.text("ZAP CYBERDECK", 0, 0)
    oled.hline(0, 10, 128, 1)
    oled.text("TEMP %d C" % t, 0, 20)
    oled.text("HUM  %d %%" % h, 0, 34)
    oled.rect(0, 50, 128, 12, 1)
    oled.fill_rect(2, 52, int(124 * h / 100), 8, 1)
    oled.show()
    c = temp_color(t)
    for i in range(8):
        ring[i] = c
    ring.write()
    print("T=%d H=%d" % (t, h))
    time.sleep_ms(500)
`,
  initialComponents: [
    esp32,
    part('oled', 'oled_ssd1306', 'OLED HUD', 'J10'),
    part('dht', 'dht11', 'DHT11', 'J20'),
    part('ring', 'neopixel_ring', 'Mood Ring', 'J30'),
  ],
  initialWires: stdPower(),
  referenceWires: m2Wires,
  requiredParts: ['esp32', 'oled_ssd1306', 'dht11', 'neopixel_ring'],
  activeStimuli: ['tempC', 'humidityPct'],
  criteriaDefs: [
    { id: 'oled', label: 'OLED acknowledges on I²C and shows pixels' },
    { id: 'dht', label: 'DHT11 wired and measured' },
    { id: 'ring', label: 'Ring colour reacts to temperature' },
    { id: 'safe', label: 'No electrical faults' },
  ],
  starRubric: ['All criteria pass', 'Zero electrical faults', 'No Auto-Wire or solution used'],
  concepts: ['I²C bus', 'Framebuffers', 'One-wire sensors', 'Addressable LEDs'],
};

// ------------------------------------------------------------------ M3
const m3Wires: Wire[] = [
  ...stdPower(),
  w('H10', 'TP10', C.red), w('H15', 'TN15', C.black), w('I11', 'esp32:GPIO32', C.violet),
  w('H20', 'TP19', C.red), w('H25', 'TN25', C.black), w('I21', 'esp32:GPIO33', C.violet),
  w('G35', 'TN35', C.black), w('G36', 'BP36', C.amber), w('G37', 'esp32:GPIO13', C.volt),
  w('G45', 'TN45', C.black), w('G46', 'BP46', C.amber), w('G47', 'esp32:GPIO12', C.cyan),
];
const M3: MissionSpec = {
  id: 'm3_solar_tracker', order: 3, title: 'Solar Tracker Gimbal', subtitle: 'LDR dividers · ADC1 · closed-loop servos',
  difficulty: 'Intermediate', xpReward: 250,
  brief: 'Point a solar panel at the sun. Two LDR voltage dividers feed the ADC; compare east vs west and nudge the pan servo until they balance. The firmware also streams telemetry over Wi-Fi — so choose your ADC pins wisely.',
  hints: [
    'Divider: 3V3 → LDR → node → 10 kΩ → GND. The node goes to the ADC pin.',
    'Wi-Fi disables ADC2. Use ADC1 only: GPIO32, 33, 34, 35, 36, 39.',
    'adc.atten(ADC.ATTN_11DB) gives the full 0–3.3 V range (0–4095).',
    'If east > west the sun is east of you — increase the pan angle. Proportional steps converge smoothly.',
  ],
  starterCode: `# M3 · Solar Tracker Gimbal
from machine import Pin, ADC, PWM
import network, time

wlan = network.WLAN(network.STA_IF)
wlan.active(True)   # telemetry uplink — ADC2 is now off-limits!

east = ADC(Pin(32)); east.atten(ADC.ATTN_11DB)
west = ADC(Pin(33)); west.atten(ADC.ATTN_11DB)
pan = PWM(Pin(13), freq=50)
tilt = PWM(Pin(12), freq=50)

def servo(p, deg):
    deg = max(0, min(180, deg))
    p.duty_u16(int((500 + deg * 2000 / 180) * 65535 / 20000))

pan_deg = 90
while True:
    e = east.read()
    w = west.read()
    # TODO: steer pan_deg toward the brighter side, then servo(pan, pan_deg)
    time.sleep_ms(60)
`,
  solutionCode: `# M3 · Solar Tracker Gimbal — reference solution
from machine import Pin, ADC, PWM
import network, time

wlan = network.WLAN(network.STA_IF)
wlan.active(True)   # telemetry uplink — ADC2 is now off-limits!

east = ADC(Pin(32)); east.atten(ADC.ATTN_11DB)
west = ADC(Pin(33)); west.atten(ADC.ATTN_11DB)
pan = PWM(Pin(13), freq=50)
tilt = PWM(Pin(12), freq=50)

def servo(p, deg):
    deg = max(0, min(180, deg))
    p.duty_u16(int((500 + deg * 2000 / 180) * 65535 / 20000))

pan_deg = 90
n = 0
while True:
    e = east.read()
    w = west.read()
    err = e - w
    step = max(-6, min(6, err // 50))
    pan_deg = max(0, min(180, pan_deg + step))
    servo(pan, pan_deg)
    servo(tilt, int((e + w) / 2 * 90 / 4095))
    n += 1
    if n % 10 == 0:
        print("E%4d W%4d pan %3d" % (e, w, pan_deg))
    time.sleep_ms(60)
`,
  initialComponents: [
    esp32,
    part('ldr_e', 'ldr', 'LDR East', 'F10'),
    part('r_e', 'resistor', '10 kΩ', 'G11', { resistanceOhms: 10000 }),
    part('ldr_w', 'ldr', 'LDR West', 'F20'),
    part('r_w', 'resistor', '10 kΩ', 'G21', { resistanceOhms: 10000 }),
    part('pan', 'servo', 'Pan Servo', 'J35', { channelIndex: 0 }),
    part('tilt', 'servo', 'Tilt Servo', 'J45', { channelIndex: 1 }),
  ],
  initialWires: stdPower(),
  referenceWires: m3Wires,
  requiredParts: ['esp32', 'ldr', 'resistor', 'servo'],
  activeStimuli: ['sunAzimuthDeg', 'sunElevationDeg'],
  criteriaDefs: [
    { id: 'dividers', label: 'Both LDR dividers read on ADC1' },
    { id: 'noadc2', label: 'No ADC2 / Wi-Fi conflict' },
    { id: 'track', label: 'Pan follows the sun (≥ 30° swing)' },
    { id: 'safe', label: 'No electrical faults' },
  ],
  starRubric: ['All criteria pass', 'Zero electrical faults', 'No Auto-Wire or solution used'],
  concepts: ['Voltage dividers', 'ADC1 vs ADC2', 'Closed-loop control', 'Wi-Fi side effects'],
};

// ------------------------------------------------------------------ M4
const m4Wires: Wire[] = [
  ...stdPower(),
  w('A10', 'esp32:GPIO4', C.violet), w('A16', 'esp32:GPIO13', C.violet), w('A22', 'esp32:GPIO14', C.violet),
  w('B30', 'esp32:GPIO25', C.green), w('B32', 'BN31', C.black),
  w('G40', 'BP40', C.amber), w('G41', 'esp32:GPIO26', C.volt), w('G42', 'TN42', C.black),
];
const M4: MissionSpec = {
  id: 'm4_touch_synth', order: 4, title: 'Capacitive Touch Synth', subtitle: 'TouchPad · tones · light ring',
  difficulty: 'Intermediate', xpReward: 250,
  brief: 'Three copper pads, one piezo, one ring of light. Turn the ESP32’s capacitive touch channels into a tiny synth: each pad plays its own note and paints the ring its own colour.',
  hints: [
    'Touch-capable pins: 4, 0, 2, 15, 13, 12, 14, 27, 33, 32. Pads go to GPIO4, 13, 14.',
    'TouchPad.read() DROPS when a finger lands. Untouched ≈ 600, touched ≈ 120.',
    'Different pads → different buzzer.freq(). Silence with duty(0).',
    'ring.fill((r, g, b)) then ring.write().',
  ],
  starterCode: `# M4 · Capacitive Touch Synth
from machine import Pin, PWM, TouchPad
import neopixel, time

pads = [TouchPad(Pin(4)), TouchPad(Pin(13)), TouchPad(Pin(14))]
notes = [262, 330, 392]          # C4 E4 G4
colors = [(255, 0, 80), (0, 200, 255), (180, 255, 0)]
buzzer = PWM(Pin(25), freq=440, duty=0)
ring = neopixel.NeoPixel(Pin(26), 8)

while True:
    # TODO: find the touched pad (read() < 300), play its note, light the ring
    time.sleep_ms(30)
`,
  solutionCode: `# M4 · Capacitive Touch Synth — reference solution
from machine import Pin, PWM, TouchPad
import neopixel, time

pads = [TouchPad(Pin(4)), TouchPad(Pin(13)), TouchPad(Pin(14))]
notes = [262, 330, 392]          # C4 E4 G4
colors = [(255, 0, 80), (0, 200, 255), (180, 255, 0)]
buzzer = PWM(Pin(25), freq=440, duty=0)
ring = neopixel.NeoPixel(Pin(26), 8)

while True:
    hit = -1
    for i in range(3):
        if pads[i].read() < 300:
            hit = i
    if hit >= 0:
        buzzer.freq(notes[hit])
        buzzer.duty(512)
        ring.fill(colors[hit])
    else:
        buzzer.duty(0)
        ring.fill((0, 0, 0))
    ring.write()
    time.sleep_ms(30)
`,
  initialComponents: [
    esp32,
    part('pad0', 'touch_pad', 'Pad C', 'C10', { channelIndex: 0 }),
    part('pad1', 'touch_pad', 'Pad E', 'C16', { channelIndex: 1 }),
    part('pad2', 'touch_pad', 'Pad G', 'C22', { channelIndex: 2 }),
    part('synth', 'buzzer', 'Piezo', 'E30'),
    part('ring', 'neopixel_ring', 'Light Ring', 'J40'),
  ],
  initialWires: stdPower(),
  referenceWires: m4Wires,
  requiredParts: ['esp32', 'touch_pad', 'buzzer', 'neopixel_ring'],
  activeStimuli: ['touchPressed'],
  criteriaDefs: [
    { id: 'pads', label: 'Pads on touch-capable GPIOs' },
    { id: 'notes', label: '2+ pads play distinct notes' },
    { id: 'light', label: 'Ring lights while touched' },
    { id: 'safe', label: 'No electrical faults' },
  ],
  starRubric: ['All criteria pass', 'Zero electrical faults', 'No Auto-Wire or solution used'],
  concepts: ['Capacitive sensing', 'PWM tones', 'Event loops'],
};

// ------------------------------------------------------------------ M5
const m5Wires: Wire[] = [
  w('F3', 'F8', C.red), w('F4', 'F9', C.black),
  w('F11', 'F16', C.red), w('F12', 'F17', C.black),
  w('G19', 'BP19', C.amber), w('G20', 'BN21', C.black),
  w('esp32:VIN', 'BP5', C.amber), w('esp32:GND_L', 'BN5', C.black),
  w('esp32:3V3', 'TP5', C.red), w('esp32:GND_R', 'TN5', C.black),
  w('G30', 'TP30', C.red), w('G31', 'esp32:GPIO4', C.green), w('G32', 'TN33', C.black),
  w('C40', 'BP40', C.amber), w('C41', 'BN41', C.black), w('C42', 'esp32:GPIO27', C.volt),
  w('C44', 'BP45', C.amber), w('C45', 'G50', C.cyan), w('D45', 'G56', C.cyan),
  w('G51', 'TN51', C.black), w('G57', 'TN57', C.black),
];
const M5: MissionSpec = {
  id: 'm5_smart_greenhouse', order: 5, title: 'Off-Grid Greenhouse', subtitle: 'LiPo → TP4056 → MT3608 · relay · deep sleep',
  difficulty: 'Boss', xpReward: 400,
  brief: 'Unplug USB. Power the whole greenhouse from a single 3.7 V LiPo: TP4056 protection → MT3608 boost to 5 V → ESP32 VIN and the relay. When it gets hot, the relay kicks on the fan and grow light. Survive 24 h on one charge — that means machine.deepsleep().',
  hints: [
    'Chain: LiPo B± → TP4056 B±, TP4056 OUT± → MT3608 VIN±, MT3608 VOUT+ → 5 V rail (bottom +).',
    'ESP32 VIN takes 5 V from the boost rail. Tie every GND together.',
    'Relay VCC on 5 V, IN on GPIO27. Load path: 5 V → COM, NO → fan + and strip +, their − to GND.',
    'A busy loop draws ~120 mA from the cell ≈ 16 h. Measure, act, then deepsleep(60000).',
  ],
  starterCode: `# M5 · Off-Grid Greenhouse
from machine import Pin, deepsleep
import dht, time

relay = Pin(27, Pin.OUT)
sensor = dht.DHT11(Pin(4))

while True:
    sensor.measure()
    t = sensor.temperature()
    relay.value(1 if t >= 30 else 0)
    print("T=%dC" % t)
    time.sleep_ms(2000)
    # TODO: a busy loop will never last 24 h — use deepsleep()
`,
  solutionCode: `# M5 · Off-Grid Greenhouse — reference solution
from machine import Pin, deepsleep
import dht, time

relay = Pin(27, Pin.OUT)
sensor = dht.DHT11(Pin(4))

sensor.measure()
t = sensor.temperature()
h = sensor.humidity()
hot = t >= 30
relay.value(1 if hot else 0)
print("T=%dC H=%d%% fan+grow %s" % (t, h, "ON" if hot else "OFF"))
time.sleep_ms(1500)   # run the fan burst
relay.value(0)
deepsleep(60000)      # wake every minute
`,
  initialComponents: [
    esp32,
    part('cell', 'lipo_battery', 'LiPo 2000 mAh', 'J3'),
    part('charger', 'tp4056', 'TP4056', 'H8'),
    part('boost', 'mt3608', 'MT3608 5 V', 'H16'),
    part('dht', 'dht11', 'DHT11', 'J30'),
    part('relay', 'relay_5v', 'Relay', 'E40'),
    part('fan', 'dc_fan', 'Cooling Fan', 'J50'),
    part('grow', 'grow_led_strip', 'Grow Light', 'J56'),
  ],
  initialWires: [],
  referenceWires: m5Wires,
  requiredParts: ['esp32', 'lipo_battery', 'tp4056', 'mt3608', 'relay_5v', 'dc_fan', 'grow_led_strip', 'dht11'],
  activeStimuli: ['tempC', 'humidityPct', 'timeWarpHours', 'usbConnected'],
  criteriaDefs: [
    { id: 'offgrid', label: 'Runs with USB unplugged (LiPo → boost)' },
    { id: 'relay', label: 'Heat ≥ 30 °C switches fan via relay' },
    { id: 'autonomy', label: 'Projected autonomy ≥ 24 h' },
    { id: 'nobrownout', label: 'Zero brownouts or GPIO overloads' },
  ],
  starRubric: ['All criteria pass', 'Zero electrical faults', 'No Auto-Wire or solution used'],
  concepts: ['Power budgets', 'Boost converters', 'Relays & inductive loads', 'Deep sleep'],
};

export const MISSIONS: MissionSpec[] = [M1, M2, M3, M4, M5];
export const SANDBOX_ID = 'sandbox';
export const SANDBOX_CODE = `# ZAP Sandbox — anything goes
from machine import Pin
import time

led = Pin(2, Pin.OUT)
while True:
    led.value(not led.value())
    print("blink")
    time.sleep_ms(500)
`;
export const SANDBOX_COMPONENTS: PlacedComponent[] = [esp32];

export function getMission(id: string): MissionSpec | undefined {
  return MISSIONS.find((m) => m.id === id);
}
