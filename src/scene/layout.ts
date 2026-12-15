// ZAP — scene-side placement helpers: where each part's body sits and where every pin/hole is in world space.
import type { PinRef, PlacedComponent, Vec3 } from '../contracts/types';
import { COMPONENTS } from '../data/components';
import { breadboardPinToWorld, parseHole, pinWorld, resolvePosition } from '../contracts/pinout';

/** parts that sit on the mat and reach the breadboard through a short cable */
export const TETHERED = new Set(['servo', 'lipo_battery', 'dc_fan', 'grow_led_strip', 'touch_pad']);

export interface PartPlacement {
  /** world position of the part origin (first pin) */
  origin: Vec3;
  rot: number;
  pins: { id: string; world: Vec3 }[];
  /** world centre of the body footprint */
  body: Vec3;
  tethered: boolean;
  /** +1 when the part lives on the lower (A–E, +Z) half */
  side: 1 | -1;
}

export function placePart(c: PlacedComponent): PartPlacement {
  const def = COMPONENTS[c.kind];
  const origin = resolvePosition(c, def.pins[0]?.localPos);
  const rot = c.rotationY ?? 0;
  const pins = def.pins.map((p) => ({ id: p.id, world: pinWorld(origin, rot, p.localPos) }));
  const xs = pins.map((p) => p.world[0]);
  const zs = pins.map((p) => p.world[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = zs.reduce((a, b) => a + b, 0) / Math.max(1, zs.length);
  let side: 1 | -1 = 1;
  if (c.anchor) {
    const h = parseHole(c.anchor);
    if (h?.kind === 'grid') side = 'FGHIJ'.includes(h.row) ? -1 : 1;
    if (h?.kind === 'rail') side = h.rail.startsWith('T') ? -1 : 1;
  }
  const tethered = TETHERED.has(c.kind) && !!c.anchor;
  let body: Vec3 = [cx, origin[1], cz];
  if (c.kind === 'esp32') body = origin;
  else if (tethered) {
    const off = c.kind === 'touch_pad' ? 4.4 : c.kind === 'lipo_battery' ? 5.6 : c.kind === 'grow_led_strip' ? 7.6 : 4.4;
    body = [cx, 0, side > 0 ? Math.max(cz + 2.2, 2.75 + off - 1.6) : Math.min(cz - 2.2, -2.75 - off + 1.6)];
  }
  return { origin, rot, pins, body, tethered, side };
}

export function refWorld(ref: PinRef, comps: PlacedComponent[]): Vec3 | null {
  if (ref.componentId === 'breadboard') return breadboardPinToWorld(ref.pinId);
  const c = comps.find((x) => x.instanceId === ref.componentId);
  if (!c) return null;
  const pl = placePart(c);
  return pl.pins.find((p) => p.id === ref.pinId)?.world ?? null;
}

export const refKey = (r: PinRef) => `${r.componentId}:${r.pinId}`;
