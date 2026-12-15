// ZAP — jumper wires (tube arcs), pending ghost wire, reference ghost hints and electron-flow beads.
import { useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import type { PinRef, Vec3, Wire } from '../contracts/types';
import { useWorkbench } from '../store/workbenchStore';
import { getMission } from '../data/missions';
import { BRAND } from '../contracts/theme';
import { refWorld } from './layout';
import { getSfx } from '../contracts/runtimeBridge';

export function wireCurve(a: Vec3, b: Vec3): THREE.CatmullRomCurve3 {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dist = A.distanceTo(B);
  const lift = 0.35 + Math.min(2.2, dist * 0.16);
  const up = 0.28;
  const m = A.clone().lerp(B, 0.5);
  m.y = Math.max(A.y, B.y) + lift;
  return new THREE.CatmullRomCurve3([
    A,
    new THREE.Vector3(A.x, A.y + up, A.z),
    new THREE.Vector3((A.x * 3 + B.x) / 4, (A.y + up + m.y) / 2 + lift * 0.2, (A.z * 3 + B.z) / 4),
    m,
    new THREE.Vector3((A.x + B.x * 3) / 4, (B.y + up + m.y) / 2 + lift * 0.2, (A.z + B.z * 3) / 4),
    new THREE.Vector3(B.x, B.y + up, B.z),
    B,
  ], false, 'centripetal');
}

const sameRef = (a: PinRef, b: PinRef) => a.componentId === b.componentId && a.pinId === b.pinId;
const sameWire = (a: Wire, b: Wire) => (sameRef(a.from, b.from) && sameRef(a.to, b.to)) || (sameRef(a.from, b.to) && sameRef(a.to, b.from));

function WireMesh({ w, a, b, active, flow }: { w: Wire; a: Vec3; b: Vec3; active: boolean; flow: boolean }) {
  const toolMode = useWorkbench((s) => s.toolMode);
  const [hover, setHover] = useState(false);
  const curve = useMemo(() => wireCurve(a, b), [a, b]);
  const geo = useMemo(() => new THREE.TubeGeometry(curve, 48, 0.042, 8, false), [curve]);
  const beads = useRef<THREE.InstancedMesh>(null);
  const tmp = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    const m = beads.current;
    if (!m) return;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const t = (clock.elapsedTime * 0.45 + i / n) % 1;
      tmp.position.copy(curve.getPointAt(t));
      tmp.scale.setScalar(active && flow ? 1 : 0);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  const removable = toolMode === 'select';
  return (
    <group>
      <mesh
        geometry={geo}
        castShadow
        onPointerOver={(e) => { if (removable) { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; } }}
        onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (!removable || e.delta > 4) return;
          e.stopPropagation();
          const s = useWorkbench.getState();
          s.removeWire(w.id);
          getSfx().click();
          s.showToast({ tone: 'info', title: 'Wire removed', body: 'Ctrl/⌘ Z to undo' });
          document.body.style.cursor = '';
        }}
      >
        <meshStandardMaterial color={w.color} roughness={0.42} emissive={hover ? BRAND.rose : '#000'} emissiveIntensity={hover ? 0.5 : 0} />
      </mesh>
      {[a, b].map((p, i) => (
        <mesh key={i} position={[p[0], p[1] + 0.12, p[2]]}>
          <boxGeometry args={[0.11, 0.24, 0.11]} />
          <meshStandardMaterial color="#1A1B20" roughness={0.6} />
        </mesh>
      ))}
      <instancedMesh ref={beads} args={[undefined, undefined, 4]}>
        <sphereGeometry args={[0.055, 8, 8]} />
        <meshBasicMaterial color={BRAND.volt} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

function GhostWire({ a, b, color = BRAND.volt, opacity = 0.45 }: { a: Vec3; b: Vec3; color?: string; opacity?: number }) {
  const geo = useMemo(() => new THREE.TubeGeometry(wireCurve(a, b), 40, 0.03, 6, false), [a, b]);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export function WireSystem({ cursor }: { cursor: React.RefObject<THREE.Vector3 | null> }) {
  const wires = useWorkbench((s) => s.wires);
  const comps = useWorkbench((s) => s.components);
  const netlist = useWorkbench((s) => s.netlist);
  const flow = useWorkbench((s) => s.electronFlowMode);
  const ghost = useWorkbench((s) => s.ghostHintsMode);
  const missionId = useWorkbench((s) => s.activeMissionId);
  const pending = useWorkbench((s) => s.pendingWireStart);
  const hover = useWorkbench((s) => s.hoverPin);
  const wireColor = useWorkbench((s) => s.wireColor);

  const placed = useMemo(() => wires.map((w) => ({ w, a: refWorld(w.from, comps), b: refWorld(w.to, comps) })).filter((x) => x.a && x.b) as { w: Wire; a: Vec3; b: Vec3 }[], [wires, comps]);
  const activeKeys = useMemo(() => new Set(netlist.nets.filter((n) => n.active).map((n) => n.key)), [netlist]);
  const netOf = (r: PinRef) => netlist.pinToNet[`${r.componentId}:${r.pinId}`];

  const hints = useMemo(() => {
    if (!ghost) return [];
    const m = getMission(missionId);
    if (!m) return [];
    return m.referenceWires.filter((rw) => !wires.some((w) => sameWire(w, rw)))
      .map((rw) => ({ id: rw.id, color: rw.color, a: refWorld(rw.from, comps), b: refWorld(rw.to, comps) }))
      .filter((x) => x.a && x.b) as { id: string; color: string; a: Vec3; b: Vec3 }[];
  }, [ghost, missionId, wires, comps]);

  const pendingA = pending ? refWorld(pending, comps) : null;
  const [, force] = useState(0);
  const lastCursor = useRef('');
  useFrame(() => {
    if (!pendingA || !cursor.current) return;
    const k = cursor.current.toArray().map((v) => v.toFixed(2)).join(',');
    if (k !== lastCursor.current) { lastCursor.current = k; force((n) => n + 1); }
  });
  let pendingB: Vec3 | null = null;
  if (pendingA) {
    const hb = hover ? refWorld(hover, comps) : null;
    pendingB = hb ?? (cursor.current ? [cursor.current.x, Math.max(0.9, cursor.current.y), cursor.current.z] : null);
  }

  return (
    <group>
      {placed.map(({ w, a, b }) => (
        <WireMesh key={w.id} w={w} a={a} b={b} flow={flow} active={activeKeys.has(netOf(w.from) ?? '') || activeKeys.has(netOf(w.to) ?? '')} />
      ))}
      {hints.map((h) => <GhostWire key={h.id} a={h.a} b={h.b} color={h.color} opacity={0.32} />)}
      {pendingA && pendingB && <GhostWire a={pendingA} b={pendingB} color={wireColor} opacity={0.75} />}
      {pendingA && (
        <mesh position={[pendingA[0], pendingA[1] + 0.05, pendingA[2]]}>
          <sphereGeometry args={[0.09, 16, 16]} />
          <meshBasicMaterial color={BRAND.volt} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
