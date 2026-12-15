import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { BRAND } from '../contracts/theme';

/** probe scope: plots the probed net. PWM nets are drawn as their true square wave. */
export function MiniOscilloscope() {
  const key = useWorkbench((s) => s.probedNetKey);
  const net = useWorkbench((s) => s.netlist.nets.find((n) => n.key === s.probedNetKey));
  const pf = useWorkbench((s) => (net?.gpio !== undefined ? s.outputs.pwmFreq[net.gpio] ?? 0 : 0));
  const pd = useWorkbench((s) => (net?.gpio !== undefined ? s.outputs.pwmDuty[net.gpio] ?? 0 : 0));
  const pwm = pf ? { f: pf, d: pd } : null;
  const setProbed = useWorkbench((s) => s.setProbedNet);
  const theme = useWorkbench((s) => s.theme);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = cv.current;
      if (!c || !key) return;
      const dpr = window.devicePixelRatio || 1;
      const W = 300, H = 120;
      if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
      const g = c.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(10,11,15,0.07)';
      g.lineWidth = 1;
      for (let x = 0; x <= W; x += 30) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
      for (let y = 0; y <= H; y += 24) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(W, y + 0.5); g.stroke(); }
      const vmax = 5.5;
      const yOf = (v: number) => H - 8 - (v / vmax) * (H - 16);
      g.strokeStyle = theme === 'dark' ? BRAND.volt : '#5B6B00';
      g.lineWidth = 1.6;
      g.shadowColor = theme === 'dark' ? BRAND.volt : 'transparent';
      g.shadowBlur = 6;
      g.beginPath();
      if (pwm && pwm.d > 0 && pwm.d < 1) {
        // 3 periods across the screen, scrolling
        const period = W / 3;
        const shift = ((performance.now() / 1000) * 40) % period;
        for (let x = -period; x <= W + period; x += period) {
          const x0 = x - shift, x1 = x0 + period * pwm.d;
          g.moveTo(x0, yOf(0)); g.lineTo(x0, yOf(3.3)); g.lineTo(x1, yOf(3.3)); g.lineTo(x1, yOf(0)); g.lineTo(x0 + period, yOf(0));
        }
      } else {
        const buf = useWorkbench.getState().scopeBuffers[key] ?? [];
        const span = 6;
        const tEnd = buf.length ? buf[buf.length - 1].t : 0;
        buf.forEach((s, i) => {
          const x = W - ((tEnd - s.t) / span) * W;
          const y = yOf(s.voltage);
          if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
        });
      }
      g.stroke();
      g.shadowBlur = 0;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [key, pwm?.f, pwm?.d, theme]);

  if (!key) return null;
  return (
    <div className="glass rounded-lg p-2.5 w-[324px] anim-in" data-testid="scope">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="size-1.5 rounded-full bg-cyan anim-pulse" />
        <span className="micro !text-ink">Probe · {net?.label ?? key}</span>
        <span className="flex-1" />
        <span className="mono text-[12px] text-ink">{net?.voltage != null ? `${net.voltage.toFixed(2)} V` : 'float'}</span>
        <button className="btn btn-ghost btn-icon !h-6 !w-6" onClick={() => setProbed(null)} aria-label="Close probe"><X className="size-3.5" /></button>
      </div>
      <canvas ref={cv} style={{ width: 300, height: 120 }} className="block rounded-md bg-panel-2" />
      <div className="flex justify-between micro mt-1.5">
        <span>{pwm ? `PWM ${pwm.f} Hz · ${(pwm.d * 100).toFixed(1)}%` : '1 V/div · 1 s/div'}</span>
        {pwm && <span>{((pwm.d * 1e6) / pwm.f).toFixed(0)} µs high</span>}
      </div>
    </div>
  );
}
