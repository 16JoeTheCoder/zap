// ZAP — MicroPython-side ESP32 shims. Mounted into the MicroPython FS under /zap and
// injected into sys.modules so `import machine, time, ...` hit our hardware bridge `_zaphw`.

const MACHINE = `
import _zaphw as _hw

class Pin:
    IN = 1
    OUT = 3
    OPEN_DRAIN = 7
    PULL_UP = 2
    PULL_DOWN = 1
    IRQ_RISING = 1
    IRQ_FALLING = 2
    def __init__(self, id, mode=-1, pull=-1, value=None):
        if isinstance(id, Pin):
            id = id.id
        self.id = int(id)
        if not _hw.pin_check(self.id):
            raise ValueError("invalid pin: GPIO%d does not exist on ESP32-WROOM" % self.id)
        if mode != -1 or pull != -1:
            _hw.pin_init(self.id, mode, pull)
        if value is not None:
            self.value(value)
    def init(self, mode=-1, pull=-1, value=None):
        _hw.pin_init(self.id, mode, pull)
        if value is not None:
            self.value(value)
    def value(self, v=None):
        if v is None:
            return _hw.pin_read(self.id)
        _hw.pin_write(self.id, 1 if v else 0)
    def on(self):
        _hw.pin_write(self.id, 1)
    def off(self):
        _hw.pin_write(self.id, 0)
    def toggle(self):
        _hw.pin_write(self.id, 0 if _hw.pin_read(self.id) else 1)
    def __call__(self, v=None):
        return self.value(v)
    def irq(self, handler=None, trigger=3):
        _hw.serial_print("[zap] Pin.irq is simulated as a no-op; poll the pin in your loop.", 1)
    def __repr__(self):
        return "Pin(%d)" % self.id

def _gpio(p):
    return p.id if isinstance(p, Pin) else int(p)

class PWM:
    def __init__(self, pin, freq=None, duty=None, duty_u16=None, duty_ns=None):
        self.gpio = _gpio(pin)
        self._f = int(freq) if freq else 5000
        self._d = 0.5
        if duty is not None:
            self._d = max(0, min(1023, duty)) / 1023
        if duty_u16 is not None:
            self._d = max(0, min(65535, duty_u16)) / 65535
        if duty_ns is not None:
            self._d = max(0.0, min(1.0, duty_ns * 1e-9 * self._f))
        self._push()
    def _push(self):
        _hw.pwm_set(self.gpio, self._f, self._d)
    def init(self, freq=None, duty=None, duty_u16=None, duty_ns=None):
        if freq:
            self._f = int(freq)
        if duty is not None:
            self._d = max(0, min(1023, duty)) / 1023
        if duty_u16 is not None:
            self._d = max(0, min(65535, duty_u16)) / 65535
        if duty_ns is not None:
            self._d = max(0.0, min(1.0, duty_ns * 1e-9 * self._f))
        self._push()
    def freq(self, f=None):
        if f is None:
            return self._f
        self._f = int(f)
        self._push()
    def duty(self, d=None):
        if d is None:
            return int(self._d * 1023)
        self._d = max(0, min(1023, d)) / 1023
        self._push()
    def duty_u16(self, d=None):
        if d is None:
            return int(self._d * 65535)
        self._d = max(0, min(65535, d)) / 65535
        self._push()
    def duty_ns(self, ns=None):
        if ns is None:
            return int(self._d / self._f * 1e9)
        self._d = max(0.0, min(1.0, ns * 1e-9 * self._f))
        self._push()
    def deinit(self):
        _hw.pwm_set(self.gpio, 0, 0)

class ADC:
    ATTN_0DB = 0
    ATTN_2_5DB = 1
    ATTN_6DB = 2
    ATTN_11DB = 3
    WIDTH_9BIT = 0
    WIDTH_10BIT = 1
    WIDTH_11BIT = 2
    WIDTH_12BIT = 3
    _FS = (1.1, 1.5, 2.2, 3.3)
    def __init__(self, pin, atten=None):
        self.gpio = _gpio(pin)
        self._atten = 0 if atten is None else atten
        _hw.adc_init(self.gpio)
    def atten(self, a):
        self._atten = a
    def width(self, w):
        pass
    def _volts(self):
        v = _hw.adc_read(self.gpio)
        if v < 0:
            raise OSError("ADC2 unavailable: Wi-Fi owns ADC2 (GPIO%d). Use ADC1: 32-39." % self.gpio)
        return v
    def read(self):
        return max(0, min(4095, int(self._volts() / self._FS[self._atten] * 4095)))
    def read_u16(self):
        return self.read() * 16
    def read_uv(self):
        return int(min(self._volts(), self._FS[self._atten]) * 1000000)

class TouchPad:
    def __init__(self, pin):
        self.gpio = _gpio(pin)
        if not _hw.touch_init(self.gpio):
            raise ValueError("Touch pad error: GPIO%d is not touch-capable" % self.gpio)
    def read(self):
        return _hw.touch_read(self.gpio)
    def config(self, v):
        pass

class I2C:
    def __init__(self, id=0, scl=None, sda=None, freq=400000):
        self.scl = _gpio(scl) if scl is not None else 22
        self.sda = _gpio(sda) if sda is not None else 21
        _hw.i2c_init(self.sda, self.scl)
    def scan(self):
        return [0x3C] if _hw.i2c_ack(self.sda, self.scl) else []
    def writeto(self, addr, buf, stop=True):
        if not _hw.i2c_ack(self.sda, self.scl):
            raise OSError(19)
        return len(buf)
    def writevto(self, addr, vector, stop=True):
        if not _hw.i2c_ack(self.sda, self.scl):
            raise OSError(19)
        return sum(len(b) for b in vector)
    def readfrom(self, addr, n, stop=True):
        if not _hw.i2c_ack(self.sda, self.scl):
            raise OSError(19)
        return bytes(n)

SoftI2C = I2C

class UART:
    def __init__(self, *a, **k):
        pass
    def write(self, b):
        _hw.serial_print(str(b), 0)
        return len(b)
    def read(self, *a):
        return None
    def any(self):
        return 0

class Timer:
    PERIODIC = 1
    ONE_SHOT = 0
    def __init__(self, *a, **k):
        pass
    def init(self, *a, **k):
        _hw.serial_print("[zap] machine.Timer callbacks are not simulated; use a while loop with time.sleep_ms().", 1)
    def deinit(self):
        pass

class WDT:
    def __init__(self, *a, **k):
        pass
    def feed(self):
        pass

def time_pulse_us(pin, level, timeout_us=1000000):
    return _hw.pulse_in(_gpio(pin), level, timeout_us)

def deepsleep(ms=0):
    _hw.deepsleep(int(ms))
    raise SystemExit("__zap_deepsleep__")

def lightsleep(ms=0):
    import zap_time
    zap_time.sleep_ms(int(ms))

def reset():
    raise SystemExit("__zap_reset__")

def soft_reset():
    raise SystemExit("__zap_reset__")

def freq(f=None):
    return 240000000

def unique_id():
    return b"\\x24\\x0a\\xc4\\x5a\\x9e\\x01"

def reset_cause():
    return _hw.reset_cause()

def idle():
    pass

def disable_irq():
    return 0

def enable_irq(s=0):
    pass

PWRON_RESET = 1
HARD_RESET = 2
WDT_RESET = 3
DEEPSLEEP_RESET = 4
SOFT_RESET = 5
`;

const TIME = `
import _zaphw as _hw

if _hw.jspi():
    import jsffi
    def _block(ms):
        if ms > 0:
            jsffi.run_sync(_hw.sleep_p(ms))
else:
    def _block(ms):
        pass

def sleep_ms(ms):
    ms = int(ms)
    _hw.account_sleep(ms)
    _block(ms)

def sleep(s):
    sleep_ms(int(s * 1000))

def sleep_us(us):
    _hw.sleep_us(int(us))

def ticks_ms():
    return int(_hw.ticks_ms()) & 0x3FFFFFFF

def ticks_us():
    return int(_hw.ticks_ms() * 1000) & 0x3FFFFFFF

def ticks_cpu():
    return ticks_us()

def ticks_add(t, d):
    return (t + d) & 0x3FFFFFFF

def ticks_diff(a, b):
    d = (a - b) & 0x3FFFFFFF
    if d >= 0x20000000:
        d -= 0x40000000
    return d

def time():
    return int(_hw.epoch_s())

def time_ns():
    return int(_hw.epoch_s() * 1000000000)

def localtime(secs=None):
    return tuple(_hw.localtime(-1 if secs is None else secs))

gmtime = localtime

def mktime(t):
    return int(_hw.epoch_s())
`;

const SSD1306 = `
import _zaphw as _hw

_FONT = (
${''}
)

class SSD1306:
    def __init__(self, width, height, external_vcc=False):
        self.width = width
        self.height = height
        self.pages = height // 8
        self.buffer = bytearray(self.pages * width)
        self._inverted = False
    def poweron(self):
        pass
    def poweroff(self):
        pass
    def contrast(self, c):
        pass
    def invert(self, i):
        self._inverted = bool(i)
    def rotate(self, r):
        pass
    def fill(self, c):
        v = 0xFF if c else 0
        b = self.buffer
        for i in range(len(b)):
            b[i] = v
    def pixel(self, x, y, c=None):
        if x < 0 or y < 0 or x >= self.width or y >= self.height:
            return 0 if c is None else None
        i = (y >> 3) * self.width + x
        m = 1 << (y & 7)
        if c is None:
            return 1 if self.buffer[i] & m else 0
        if c:
            self.buffer[i] |= m
        else:
            self.buffer[i] &= ~m & 0xFF
    def hline(self, x, y, w, c):
        for i in range(w):
            self.pixel(x + i, y, c)
    def vline(self, x, y, h, c):
        for i in range(h):
            self.pixel(x, y + i, c)
    def line(self, x0, y0, x1, y1, c):
        dx = abs(x1 - x0)
        dy = -abs(y1 - y0)
        sx = 1 if x0 < x1 else -1
        sy = 1 if y0 < y1 else -1
        err = dx + dy
        while True:
            self.pixel(x0, y0, c)
            if x0 == x1 and y0 == y1:
                break
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy
    def rect(self, x, y, w, h, c, f=False):
        if f:
            self.fill_rect(x, y, w, h, c)
            return
        self.hline(x, y, w, c)
        self.hline(x, y + h - 1, w, c)
        self.vline(x, y, h, c)
        self.vline(x + w - 1, y, h, c)
    def fill_rect(self, x, y, w, h, c):
        for j in range(h):
            for i in range(w):
                self.pixel(x + i, y + j, c)
    def ellipse(self, cx, cy, rx, ry, c, f=False, m=15):
        steps = 48
        import math
        for k in range(steps):
            a = 2 * math.pi * k / steps
            self.pixel(int(cx + rx * math.cos(a)), int(cy + ry * math.sin(a)), c)
    def text(self, s, x, y, c=1):
        s = str(s)
        for ch in s:
            o = ord(ch)
            if o < 32 or o > 126:
                o = 63
            base = (o - 32) * 5
            for col in range(5):
                bits = _FONT_BYTES[base + col]
                for row in range(7):
                    if bits & (1 << row):
                        self.pixel(x + col, y + row, c)
            x += 8
    def scroll(self, dx, dy):
        pass
    def blit(self, fb, x, y, key=-1, palette=None):
        pass
    def show(self):
        self._send()

class SSD1306_I2C(SSD1306):
    def __init__(self, width, height, i2c, addr=0x3C, external_vcc=False):
        self.i2c = i2c
        self.addr = addr
        super().__init__(width, height, external_vcc)
        _hw.oled_attach(i2c.sda, i2c.scl)
        if not _hw.i2c_ack(i2c.sda, i2c.scl):
            raise OSError(19)
    def _send(self):
        if not _hw.oled_flush(self.i2c.sda, self.i2c.scl, self.buffer, 1 if self._inverted else 0):
            raise OSError(19)

class SSD1306_SPI(SSD1306):
    def __init__(self, width, height, spi, dc, res, cs, external_vcc=False):
        super().__init__(width, height, external_vcc)
    def _send(self):
        pass
`;

const NEOPIXEL = `
import _zaphw as _hw

class NeoPixel:
    ORDER = (1, 0, 2, 3)
    def __init__(self, pin, n, bpp=3, timing=1):
        self.gpio = pin.id if hasattr(pin, 'id') else int(pin)
        self.n = n
        self.bpp = bpp
        self._px = [(0, 0, 0)] * n
        _hw.np_init(self.gpio, n)
    def __len__(self):
        return self.n
    def __setitem__(self, i, v):
        self._px[i] = (int(v[0]) & 255, int(v[1]) & 255, int(v[2]) & 255)
    def __getitem__(self, i):
        return self._px[i]
    def fill(self, v):
        c = (int(v[0]) & 255, int(v[1]) & 255, int(v[2]) & 255)
        for i in range(self.n):
            self._px[i] = c
    def write(self):
        flat = []
        for p in self._px:
            flat.append(p[0])
            flat.append(p[1])
            flat.append(p[2])
        _hw.np_write(self.gpio, flat)
`;

const DHT = `
import _zaphw as _hw

class DHTBase:
    def __init__(self, pin):
        self.gpio = pin.id if hasattr(pin, 'id') else int(pin)
        self._t = 0
        self._h = 0
    def measure(self):
        r = _hw.dht_measure(self.gpio)
        if r[0] < -100:
            raise OSError(116)
        self._t = r[0]
        self._h = r[1]

class DHT11(DHTBase):
    def temperature(self):
        return int(self._t)
    def humidity(self):
        return int(self._h)

class DHT22(DHTBase):
    def temperature(self):
        return round(self._t, 1)
    def humidity(self):
        return round(self._h, 1)
`;

const NETWORK = `
import _zaphw as _hw

STA_IF = 0
AP_IF = 1
STAT_IDLE = 0
STAT_CONNECTING = 1
STAT_GOT_IP = 1010

class WLAN:
    def __init__(self, iface=0):
        self._iface = iface
        self._active = False
        self._connected = False
    def active(self, v=None):
        if v is None:
            return self._active
        self._active = bool(v)
        _hw.wifi_active(1 if v else 0)
    def connect(self, ssid=None, key=None, *a, **k):
        if not self._active:
            raise OSError("Wifi Not Started")
        self._connected = True
        _hw.serial_print("[wifi] associated with '%s' (simulated)" % ssid, 2)
    def disconnect(self):
        self._connected = False
    def isconnected(self):
        return self._connected
    def status(self, *a):
        return STAT_GOT_IP if self._connected else STAT_IDLE
    def ifconfig(self, *a):
        return ('192.168.4.42', '255.255.255.0', '192.168.4.1', '1.1.1.1')
    def scan(self):
        return [(b'ZAP-LAB', b'\\x24\\x0a\\xc4\\x00\\x00\\x01', 6, -42, 3, False)]
    def config(self, *a, **k):
        if a and a[0] == 'mac':
            return b'\\x24\\x0a\\xc4\\x5a\\x9e\\x01'
        return None
`;

/** compact 5x7 font (ASCII 32..126), 5 column bytes per glyph */
export const FONT_5X7: number[] = [
  0x00,0x00,0x00,0x00,0x00, 0x00,0x00,0x5f,0x00,0x00, 0x00,0x07,0x00,0x07,0x00, 0x14,0x7f,0x14,0x7f,0x14,
  0x24,0x2a,0x7f,0x2a,0x12, 0x23,0x13,0x08,0x64,0x62, 0x36,0x49,0x55,0x22,0x50, 0x00,0x05,0x03,0x00,0x00,
  0x00,0x1c,0x22,0x41,0x00, 0x00,0x41,0x22,0x1c,0x00, 0x14,0x08,0x3e,0x08,0x14, 0x08,0x08,0x3e,0x08,0x08,
  0x00,0x50,0x30,0x00,0x00, 0x08,0x08,0x08,0x08,0x08, 0x00,0x60,0x60,0x00,0x00, 0x20,0x10,0x08,0x04,0x02,
  0x3e,0x51,0x49,0x45,0x3e, 0x00,0x42,0x7f,0x40,0x00, 0x42,0x61,0x51,0x49,0x46, 0x21,0x41,0x45,0x4b,0x31,
  0x18,0x14,0x12,0x7f,0x10, 0x27,0x45,0x45,0x45,0x39, 0x3c,0x4a,0x49,0x49,0x30, 0x01,0x71,0x09,0x05,0x03,
  0x36,0x49,0x49,0x49,0x36, 0x06,0x49,0x49,0x29,0x1e, 0x00,0x36,0x36,0x00,0x00, 0x00,0x56,0x36,0x00,0x00,
  0x08,0x14,0x22,0x41,0x00, 0x14,0x14,0x14,0x14,0x14, 0x00,0x41,0x22,0x14,0x08, 0x02,0x01,0x51,0x09,0x06,
  0x32,0x49,0x79,0x41,0x3e, 0x7e,0x11,0x11,0x11,0x7e, 0x7f,0x49,0x49,0x49,0x36, 0x3e,0x41,0x41,0x41,0x22,
  0x7f,0x41,0x41,0x22,0x1c, 0x7f,0x49,0x49,0x49,0x41, 0x7f,0x09,0x09,0x09,0x01, 0x3e,0x41,0x49,0x49,0x7a,
  0x7f,0x08,0x08,0x08,0x7f, 0x00,0x41,0x7f,0x41,0x00, 0x20,0x40,0x41,0x3f,0x01, 0x7f,0x08,0x14,0x22,0x41,
  0x7f,0x40,0x40,0x40,0x40, 0x7f,0x02,0x0c,0x02,0x7f, 0x7f,0x04,0x08,0x10,0x7f, 0x3e,0x41,0x41,0x41,0x3e,
  0x7f,0x09,0x09,0x09,0x06, 0x3e,0x41,0x51,0x21,0x5e, 0x7f,0x09,0x19,0x29,0x46, 0x46,0x49,0x49,0x49,0x31,
  0x01,0x01,0x7f,0x01,0x01, 0x3f,0x40,0x40,0x40,0x3f, 0x1f,0x20,0x40,0x20,0x1f, 0x3f,0x40,0x38,0x40,0x3f,
  0x63,0x14,0x08,0x14,0x63, 0x07,0x08,0x70,0x08,0x07, 0x61,0x51,0x49,0x45,0x43, 0x00,0x7f,0x41,0x41,0x00,
  0x02,0x04,0x08,0x10,0x20, 0x00,0x41,0x41,0x7f,0x00, 0x04,0x02,0x01,0x02,0x04, 0x40,0x40,0x40,0x40,0x40,
  0x00,0x01,0x02,0x04,0x00, 0x20,0x54,0x54,0x54,0x78, 0x7f,0x48,0x44,0x44,0x38, 0x38,0x44,0x44,0x44,0x20,
  0x38,0x44,0x44,0x48,0x7f, 0x38,0x54,0x54,0x54,0x18, 0x08,0x7e,0x09,0x01,0x02, 0x0c,0x52,0x52,0x52,0x3e,
  0x7f,0x08,0x04,0x04,0x78, 0x00,0x44,0x7d,0x40,0x00, 0x20,0x40,0x44,0x3d,0x00, 0x7f,0x10,0x28,0x44,0x00,
  0x00,0x41,0x7f,0x40,0x00, 0x7c,0x04,0x18,0x04,0x78, 0x7c,0x08,0x04,0x04,0x78, 0x38,0x44,0x44,0x44,0x38,
  0x7c,0x14,0x14,0x14,0x08, 0x08,0x14,0x14,0x18,0x7c, 0x7c,0x08,0x04,0x04,0x08, 0x48,0x54,0x54,0x54,0x20,
  0x04,0x3f,0x44,0x40,0x20, 0x3c,0x40,0x40,0x20,0x7c, 0x1c,0x20,0x40,0x20,0x1c, 0x3c,0x40,0x30,0x40,0x3c,
  0x44,0x28,0x10,0x28,0x44, 0x0c,0x50,0x50,0x50,0x3c, 0x44,0x64,0x54,0x4c,0x44, 0x00,0x08,0x36,0x41,0x00,
  0x00,0x00,0x7f,0x00,0x00, 0x00,0x41,0x36,0x08,0x00, 0x10,0x08,0x08,0x10,0x08,
];

function ssd1306Source(): string {
  const bytes = FONT_5X7.join(',');
  return SSD1306.replace('_FONT = (\n\n)', `_FONT_BYTES = bytes((${bytes}))`);
}

/** files written into the MicroPython VFS */
export function shimFiles(): Record<string, string> {
  return {
    '/zap/zap_machine.py': MACHINE,
    '/zap/zap_time.py': TIME,
    '/zap/ssd1306.py': ssd1306Source(),
    '/zap/neopixel.py': NEOPIXEL,
    '/zap/dht.py': DHT,
    '/zap/network.py': NETWORK,
  };
}

/** prelude run once per boot before the user program */
export const PRELUDE = `
import sys
if '/zap' not in sys.path:
    sys.path.insert(0, '/zap')
import zap_time, zap_machine
sys.modules['time'] = zap_time
sys.modules['utime'] = zap_time
sys.modules['machine'] = zap_machine
import _zaphw
async def __zsleep_ms(ms):
    _zaphw.account_sleep(int(ms))
    await _zaphw.sleep_p(int(ms))
async def __zsleep(s):
    await __zsleep_ms(int(s * 1000))
async def __zsleep_us(us):
    _zaphw.sleep_us(int(us))
    if us >= 1000:
        await _zaphw.sleep_p(int(us // 1000))
`;
