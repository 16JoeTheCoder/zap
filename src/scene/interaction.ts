// ZAP — pointer interaction shared by holes, pins and parts.
import type { PinRef } from '../contracts/types';
import { useWorkbench } from '../store/workbenchStore';
import { getSfx } from '../contracts/runtimeBridge';
import { holeNetKey } from '../contracts/pinout';

const same = (a: PinRef | null, b: PinRef | null) => !!a && !!b && a.componentId === b.componentId && a.pinId === b.pinId;

export function netKeyForRef(ref: PinRef): string | null {
  const s = useWorkbench.getState();
  if (ref.componentId === 'breadboard') {
    const hk = holeNetKey(ref.pinId);
    return (hk && s.netlist.pinToNet[`hole:${hk}`]) || null;
  }
  return s.netlist.pinToNet[`${ref.componentId}:${ref.pinId}`] ?? null;
}

export function pinClick(ref: PinRef) {
  const s = useWorkbench.getState();
  if (s.toolMode === 'wire') {
    const start = s.pendingWireStart;
    if (!start) { s.setPendingWireStart(ref); getSfx().click(); return; }
    if (same(start, ref)) { s.setPendingWireStart(null); return; }
    s.addWire(start, ref);
    getSfx().snap();
    return;
  }
  if (s.toolMode === 'probe') {
    const key = netKeyForRef(ref);
    s.setProbedNet(key);
    getSfx().click();
    if (!key) s.showToast({ tone: 'info', title: 'Nothing connected here', body: 'Probe a hole or pin that has a part or wire on it.' });
    return;
  }
  if (ref.componentId !== 'breadboard') s.selectComponent(ref.componentId);
}

let hoverT = 0;
export function pinHover(ref: PinRef | null) {
  const s = useWorkbench.getState();
  if (same(s.hoverPin, ref) || (!ref && !s.hoverPin)) return;
  const now = performance.now();
  if (ref || now - hoverT > 16) { hoverT = now; s.setHoverPin(ref); }
}
