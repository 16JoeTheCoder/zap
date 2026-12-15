// ZAP — 830-point breadboard: body, silkscreen, instanced (pickable) holes, net-group highlight.
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { useWorkbench } from '../store/workbenchStore';
import { SCENE_THEME, BRAND } from '../contracts/theme';
import { BB_COLS, BB_SIZE, BB_SURFACE_Y, PITCH, allHoleIds, breadboardPinToWorld, colX, holeNetKey, parseHole, worldToHole } from '../contracts/pinout';
import { pinClick, pinHover } from './interaction';

const HOLES = allHoleIds();
const HOLE_POS = HOLES.map((h) => breadboardPinToWorld(h)!);

function useSilkTexture(theme: 'dark' | 'light') {
  return useMemo(() => {
    const W = 2048, H = Math.round((2048 * BB_SIZE[2]) / BB_SIZE[0]);
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d')!;
    const T = SCENE_THEME[theme];
    g.fillStyle = T.breadboard;
    g.fillRect(0, 0, W, H);
    const sx = (x: number) => ((x + BB_SIZE[0] / 2) / BB_SIZE[0]) * W;
    const sz = (z: number) => ((z + BB_SIZE[2] / 2) / BB_SIZE[2]) * H;
    // centre channel
    g.fillStyle = theme === 'dark' ? '#cfcdc4' : '#e2e0d8';
    g.fillRect(0, sz(-0.16), W, sz(0.16) - sz(-0.16));
    // rail stripes
    const stripe = (z: number, c: string) => { g.fillStyle = c; g.fillRect(sx(colX(2)), sz(z) - 3, sx(colX(62)) - sx(colX(2)), 6); };
    stripe(-1.83, BRAND.rose); stripe(-2.53, '#2563EB'); stripe(1.83, BRAND.rose); stripe(2.53, '#2563EB');
    g.fillStyle = T.silk;
    g.font = `600 ${Math.round(H * 0.035)}px "JetBrains Mono Variable", monospace`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let c = 1; c <= BB_COLS; c++) {
      if (c !== 1 && c % 5 !== 0) continue;
      g.fillText(String(c), sx(colX(c)), sz(-1.66));
      g.fillText(String(c), sx(colX(c)), sz(1.66));
    }
    const rows: [string, number][] = [['J', -1.397], ['I', -1.143], ['H', -0.889], ['G', -0.635], ['F', -0.381], ['E', 0.381], ['D', 0.635], ['C', 0.889], ['B', 1.143], ['A', 1.397]];
    for (const [r, z] of rows) { g.fillText(r, sx(colX(0.2)), sz(z)); g.fillText(r, sx(colX(63.8)), sz(z)); }
    g.font = `700 ${Math.round(H * 0.045)}px "JetBrains Mono Variable", monospace`;
    g.fillStyle = BRAND.rose; g.fillText('+', sx(colX(1)), sz(-2.05)); g.fillText('+', sx(colX(1)), sz(2.05));
    g.fillStyle = '#2563EB'; g.fillText('−', sx(colX(1)), sz(-2.304)); g.fillText('−', sx(colX(1)), sz(2.304));
    g.fillStyle = T.silk; g.font = `600 ${Math.round(H * 0.03)}px "JetBrains Mono Variable", monospace`;
    g.textAlign = 'left';
    g.fillText('3V3', sx(colX(63)) - 4, sz(-2.05)); g.fillText('GND', sx(colX(63)) - 4, sz(-2.304));
    g.fillText('5V', sx(colX(63)) - 4, sz(2.05)); g.fillText('GND', sx(colX(63)) - 4, sz(2.304));
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [theme]);
}

export function Breadboard3D() {
  const theme = useWorkbench((s) => s.theme);
  const hover = useWorkbench((s) => s.hoverPin);
  const toolMode = useWorkbench((s) => s.toolMode);
  const T = SCENE_THEME[theme];
  const silk = useSilkTexture(theme);
  const inst = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const m = inst.current;
    if (!m) return;
    const o = new THREE.Object3D();
    HOLE_POS.forEach((p, i) => {
      o.position.set(p[0], p[1] + 0.002, p[2]);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, []);

  // highlight the electrical group of the hovered hole
  const group = useMemo(() => {
    if (!hover || hover.componentId !== 'breadboard') return null;
    const key = holeNetKey(hover.pinId);
    const p = parseHole(hover.pinId);
    if (!key || !p) return null;
    if (p.kind === 'rail') {
      const z = breadboardPinToWorld(hover.pinId)![2];
      return { kind: 'rail' as const, z, x0: colX(3), x1: colX(61) };
    }
    const lower = 'ABCDE'.includes(p.row);
    const zs = lower ? [0.381, 1.397] : [-1.397, -0.381];
    return { kind: 'col' as const, x: colX(p.col), z0: zs[0], z1: zs[1] };
  }, [hover]);
  const hoverPos = hover?.componentId === 'breadboard' ? breadboardPinToWorld(hover.pinId) : null;

  // pick the nearest hole under the pointer on the board surface (holes themselves are too small to hit)
  const holeAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => worldToHole(e.point.x, e.point.z, PITCH * 0.5);
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const h = holeAt(e);
    pinHover(h ? { componentId: 'breadboard', pinId: h } : null);
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.delta > 4) return;
    const h = holeAt(e);
    if (h) pinClick({ componentId: 'breadboard', pinId: h });
    else if (useWorkbench.getState().pendingWireStart) useWorkbench.getState().setPendingWireStart(null);
  };
  const holeSize = PITCH * 0.42;
  const accent = toolMode === 'probe' ? BRAND.cyan : BRAND.volt;

  return (
    <group>
      <mesh position={[0, BB_SURFACE_Y / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={BB_SIZE} />
        <meshStandardMaterial color={T.breadboard} roughness={0.78} />
      </mesh>
      <mesh position={[0, BB_SURFACE_Y + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow onPointerMove={onMove} onPointerOut={() => pinHover(null)} onClick={onClick}>
        <planeGeometry args={[BB_SIZE[0], BB_SIZE[2]]} />
        <meshStandardMaterial map={silk} roughness={0.8} />
      </mesh>
      <instancedMesh ref={inst} args={[undefined, undefined, HOLES.length]} raycast={() => null}>
        <boxGeometry args={[holeSize, 0.004, holeSize]} />
        <meshStandardMaterial color={T.breadboardHole} roughness={0.9} />
      </instancedMesh>
      {group?.kind === 'col' && (
        <mesh position={[group.x, BB_SURFACE_Y + 0.004, (group.z0 + group.z1) / 2]}>
          <boxGeometry args={[PITCH * 0.82, 0.004, group.z1 - group.z0 + PITCH * 0.8]} />
          <meshBasicMaterial color={accent} transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
      {group?.kind === 'rail' && (
        <mesh position={[(group.x0 + group.x1) / 2, BB_SURFACE_Y + 0.004, group.z]}>
          <boxGeometry args={[group.x1 - group.x0 + PITCH, 0.004, PITCH * 0.8]} />
          <meshBasicMaterial color={accent} transparent opacity={0.2} depthWrite={false} />
        </mesh>
      )}
      {hoverPos && (
        <mesh position={[hoverPos[0], hoverPos[1] + 0.01, hoverPos[2]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.075, 0.115, 24]} />
          <meshBasicMaterial color={accent} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}
