// ZAP — procedural, dimension-true part meshes driven by live sim outputs.
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import type { PlacedComponent, Vec3 } from '../contracts/types';
import { useWorkbench } from '../store/workbenchStore';
import { BRAND, SCENE_THEME } from '../contracts/theme';
import { COMPONENTS } from '../data/components';
import { BB_SURFACE_Y, ESP32_PINS } from '../contracts/pinout';
import { placePart } from './layout';
import { pinClick, pinHover } from './interaction';
import { getMission } from '../data/missions';

const GOLD = '#C9A24A';
const PCB_BLUE = '#14408F';
const BLACK = '#121318';

function Metal({ color = '#B9BEC7', rough = 0.32 }: { color?: string; rough?: number }) {
  return <meshStandardMaterial color={color} metalness={0.9} roughness={rough} />;
}

/** thin lead from a pin hole up to a body attachment point */
function Lead({ from, to, color = '#C8CCD3', r = 0.018 }: { from: Vec3; to: Vec3; color?: string; r?: number }) {
  const { pos, quat, len } = useMemo(() => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const d = b.clone().sub(a);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { pos: a.add(b).multiplyScalar(0.5), quat: q, len: d.length() };
  }, [from, to]);
  return (
    <mesh position={pos} quaternion={quat}>
      <cylinderGeometry args={[r, r, len, 6]} />
      <meshStandardMaterial color={color} metalness={0.8} roughness={0.35} />
    </mesh>
  );
}

/** soft cable from a breadboard pin down to a tethered body */
function Cable({ from, to, color }: { from: Vec3; to: Vec3; color: string }) {
  const geo = useMemo(() => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.max(a.y, b.y) + 0.6;
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(a.x, a.y + 0.35, a.z), mid, new THREE.Vector3(b.x, b.y + 0.25, b.z), b]);
    return new THREE.TubeGeometry(curve, 28, 0.04, 6, false);
  }, [from, to]);
  return (
    <mesh geometry={geo} castShadow>
      <meshStandardMaterial color={color} roughness={0.55} />
    </mesh>
  );
}

const BAND = ['#111', '#7B3F00', '#E11D48', '#F97316', '#FACC15', '#16A34A', '#2563EB', '#7C3AED', '#6B7280', '#F5F5F4'];
function resistorBands(ohms: number): string[] {
  const e = Math.max(0, Math.floor(Math.log10(Math.max(10, ohms))) - 1);
  const sig = Math.round(ohms / Math.pow(10, e));
  return [BAND[Math.floor(sig / 10) % 10], BAND[sig % 10], BAND[Math.min(9, e)], GOLD];
}

function useOledTexture() {
  const tex = useMemo(() => {
    const data = new Uint8Array(128 * 64 * 4);
    const t = new THREE.DataTexture(data, 128, 64, THREE.RGBAFormat);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = true;
    t.needsUpdate = true;
    return t;
  }, []);
  const last = useRef<number[] | null>(null);
  useFrame(() => {
    const buf = useWorkbench.getState().outputs.oledBuffer;
    if (buf === last.current) return;
    last.current = buf;
    const d = tex.image.data as Uint8Array;
    for (let page = 0; page < 8; page++) {
      for (let x = 0; x < 128; x++) {
        const b = buf[page * 128 + x] ?? 0;
        for (let bit = 0; bit < 8; bit++) {
          const y = page * 8 + bit;
          const i = ((63 - y) * 128 + x) * 4;
          const on = (b >> bit) & 1;
          d[i] = on ? 140 : 4; d[i + 1] = on ? 230 : 6; d[i + 2] = on ? 255 : 10; d[i + 3] = 255;
        }
      }
    }
    tex.flipY = false;
    tex.needsUpdate = true;
  });
  return tex;
}

function useEsp32Silk() {
  return useMemo(() => {
    const W = 280, H = 550;
    const cv = document.createElement('canvas');
    cv.width = W * 2; cv.height = H * 2;
    const g = cv.getContext('2d')!;
    g.scale(2, 2);
    g.fillStyle = '#0E1512';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#D9DED7';
    g.font = '600 13px "JetBrains Mono Variable", monospace';
    g.textBaseline = 'middle';
    for (const p of ESP32_PINS) {
      const x = ((p.localPos[0] + 1.4) / 2.8) * W;
      const y = ((p.localPos[2] + 2.75) / 5.5) * H;
      const label = p.id === 'GND_L' || p.id === 'GND_R' ? 'GND' : p.gpioNum !== undefined ? `D${p.gpioNum}` : p.id === 'VIN' ? 'VIN' : p.id;
      g.textAlign = p.localPos[0] < 0 ? 'left' : 'right';
      g.fillStyle = p.role.startsWith('power') ? '#FDA4AF' : p.role === 'gnd' ? '#94A3B8' : '#E5E7EB';
      g.fillText(label, x + (p.localPos[0] < 0 ? 16 : -16), y);
    }
    g.fillStyle = '#9CA3AF';
    g.font = '700 15px "Unbounded Variable", sans-serif';
    g.textAlign = 'center';
    g.save(); g.translate(W / 2, H * 0.72); g.rotate(-Math.PI / 2); g.fillText('ESP32 · DEVKIT', 0, 0); g.restore();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
}

// ---------------------------------------------------------------- ESP32
function Esp32Body({ id }: { id: string }) {
  const silk = useEsp32Silk();
  const gpio2 = useWorkbench((s) => !!s.outputs.gpioHigh[2]);
  const powered = useWorkbench((s) => s.netlist.esp32Powered);
  const hover = useWorkbench((s) => s.hoverPin);
  const pending = useWorkbench((s) => s.pendingWireStart);
  return (
    <group>
      <mesh position={[0, 0.08, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.8, 0.16, 5.5]} />
        <meshStandardMaterial color="#0B1410" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.161, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.8, 5.5]} />
        <meshStandardMaterial map={silk} roughness={0.55} />
      </mesh>
      {/* WROOM module + RF can */}
      <mesh position={[0, 0.2, -1.55]} castShadow>
        <boxGeometry args={[1.8, 0.08, 2.5]} />
        <meshStandardMaterial color="#14161B" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.32, -1.25]} castShadow>
        <boxGeometry args={[1.6, 0.16, 1.75]} />
        <Metal color="#C7CBD2" rough={0.28} />
      </mesh>
      <mesh position={[0, 0.25, -2.55]}>
        <boxGeometry args={[1.7, 0.02, 0.32]} />
        <meshStandardMaterial color="#B88A2C" metalness={0.7} roughness={0.4} />
      </mesh>
      {/* USB + buttons + LEDs */}
      <mesh position={[0, 0.27, 2.55]} castShadow>
        <boxGeometry args={[0.8, 0.26, 0.6]} />
        <Metal />
      </mesh>
      {[-0.95, 0.95].map((x) => (
        <group key={x} position={[x, 0.22, 2.2]}>
          <mesh><boxGeometry args={[0.42, 0.1, 0.32]} /><Metal color="#9EA3AA" /></mesh>
          <mesh position={[0, 0.07, 0]}><cylinderGeometry args={[0.09, 0.09, 0.08, 12]} /><meshStandardMaterial color={BLACK} /></mesh>
        </group>
      ))}
      <mesh position={[-0.45, 0.19, 1.75]}>
        <boxGeometry args={[0.12, 0.05, 0.08]} />
        <meshStandardMaterial color="#F43F5E" emissive="#F43F5E" emissiveIntensity={powered ? 4 : 0} toneMapped={!powered} />
      </mesh>
      <mesh position={[0.45, 0.19, 1.75]}>
        <boxGeometry args={[0.12, 0.05, 0.08]} />
        <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={gpio2 && powered ? 6 : 0} toneMapped={!(gpio2 && powered)} />
      </mesh>
      {/* headers */}
      {[-1.27, 1.27].map((x) => (
        <mesh key={x} position={[x, 0.24, 0]} castShadow>
          <boxGeometry args={[0.25, 0.16, 15 * 0.254]} />
          <meshStandardMaterial color={BLACK} roughness={0.7} />
        </mesh>
      ))}
      {ESP32_PINS.map((p) => {
        const isHover = hover?.componentId === id && hover.pinId === p.id;
        const isPending = pending?.componentId === id && pending.pinId === p.id;
        return (
          <group key={p.id} position={[p.localPos[0], 0.33, p.localPos[2]]}>
            <mesh raycast={() => null}>
              <boxGeometry args={isHover || isPending ? [0.13, 0.08, 0.13] : [0.07, 0.06, 0.07]} />
              <meshStandardMaterial color={isHover || isPending ? BRAND.volt : GOLD} metalness={0.9} roughness={0.25}
                emissive={isHover || isPending ? BRAND.volt : '#000'} emissiveIntensity={isHover || isPending ? 0.8 : 0} />
            </mesh>
            <mesh
              visible={false}
              onPointerMove={(e) => { e.stopPropagation(); pinHover({ componentId: id, pinId: p.id }); }}
              onPointerOut={() => pinHover(null)}
              onClick={(e) => { e.stopPropagation(); if (e.delta < 5) pinClick({ componentId: id, pinId: p.id }); }}
            >
              <boxGeometry args={[0.5, 0.3, 0.25]} />
              <meshBasicMaterial />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------- per-kind bodies (local frame: origin = body centre on board surface)
function Led({ c, span }: { c: PlacedComponent; span: number }) {
  const b = useWorkbench((s) => s.outputs.ledBrightness[c.instanceId] ?? 0);
  const burned = useWorkbench((s) => !!s.outputs.ledBurned[c.instanceId]);
  const color = c.props?.color ?? BRAND.rose;
  const h = 0.42;
  return (
    <group>
      <Lead from={[-span / 2, 0, 0]} to={[-0.08, h, 0]} />
      <Lead from={[span / 2, 0, 0]} to={[0.08, h, 0]} />
      <mesh position={[0, h + 0.03, 0]}>
        <cylinderGeometry args={[0.29, 0.29, 0.06, 24]} />
        <meshPhysicalMaterial color={burned ? '#3A2A22' : color} transparent opacity={0.85} roughness={0.15} transmission={0.3} />
      </mesh>
      <mesh position={[0, h + 0.27, 0]} castShadow>
        <capsuleGeometry args={[0.25, 0.32, 6, 18]} />
        <meshPhysicalMaterial
          color={burned ? '#2C211C' : color}
          emissive={color}
          emissiveIntensity={burned ? 0 : b * 7}
          toneMapped={b < 0.05}
          transparent
          opacity={0.9}
          roughness={0.12}
          clearcoat={1}
        />
      </mesh>
      {b > 0.05 && !burned && <pointLight position={[0, h + 0.5, 0]} color={color} intensity={b * 2.5} distance={3.5} decay={2} />}
    </group>
  );
}

function Resistor({ c, span }: { c: PlacedComponent; span: number }) {
  const bands = resistorBands(c.props?.resistanceOhms ?? 220);
  const y = 0.22;
  return (
    <group>
      <Lead from={[-span / 2, 0, 0]} to={[-span / 2, y, 0]} />
      <Lead from={[span / 2, 0, 0]} to={[span / 2, y, 0]} />
      <Lead from={[-span / 2, y, 0]} to={[span / 2, y, 0]} />
      <mesh position={[0, y, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.1, 0.42, 6, 16]} />
        <meshStandardMaterial color="#D9C7A3" roughness={0.5} />
      </mesh>
      {bands.map((col, i) => (
        <mesh key={i} position={[-0.18 + i * 0.11 + (i === 3 ? 0.04 : 0), y, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.104, 0.104, 0.04, 16]} />
          <meshStandardMaterial color={col} roughness={0.5} metalness={i === 3 ? 0.8 : 0} />
        </mesh>
      ))}
    </group>
  );
}

function Buzzer({ c }: { c: PlacedComponent }) {
  const hz = useWorkbench((s) => s.outputs.buzzerHz);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const k = hz > 0 ? 1 + Math.sin(clock.elapsedTime * 60) * 0.015 : 1;
    ref.current.scale.set(k, 1, k);
  });
  void c;
  return (
    <group ref={ref}>
      <mesh position={[0, 0.42, 0]} castShadow>
        <cylinderGeometry args={[0.6, 0.6, 0.8, 32]} />
        <meshStandardMaterial color="#17181D" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.83, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.02, 16]} />
        <meshStandardMaterial color="#000" />
      </mesh>
      <mesh position={[0, 0.83, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.25, 0.3, 32]} />
        <meshBasicMaterial color={hz > 0 ? BRAND.amber : '#2A2C33'} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Sonar({ side }: { side: number }) {
  const zf = side < 0 ? -1 : 1;
  return (
    <group position={[0, 0.25, 0]}>
      <mesh position={[0, 1.0, 0]} castShadow>
        <boxGeometry args={[4.5, 2.0, 0.08]} />
        <meshStandardMaterial color="#1E5AA8" roughness={0.5} />
      </mesh>
      {[-1.3, 1.3].map((x) => (
        <group key={x} position={[x, 1.05, zf * 0.62]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.8, 0.8, 1.2, 32]} />
            <Metal color="#C9CDD4" rough={0.4} />
          </mesh>
          <mesh position={[0, 0, zf * 0.61]} rotation={[zf > 0 ? 0 : Math.PI, 0, 0]}>
            <circleGeometry args={[0.7, 32]} />
            <meshStandardMaterial color="#2B2D33" roughness={0.95} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 1.05, zf * 0.06]}>
        <boxGeometry args={[0.5, 0.3, 0.06]} />
        <Metal color="#9EA3AA" />
      </mesh>
    </group>
  );
}

function Oled() {
  const tex = useOledTexture();
  return (
    <group position={[0, 0.25, 0]}>
      <mesh position={[0, 1.35, 0]} castShadow>
        <boxGeometry args={[2.7, 2.7, 0.1]} />
        <meshStandardMaterial color="#1E4FA8" roughness={0.5} />
      </mesh>
      <mesh position={[0, 1.5, 0.07]}>
        <boxGeometry args={[2.6, 1.6, 0.05]} />
        <meshStandardMaterial color="#050507" roughness={0.1} metalness={0.3} />
      </mesh>
      <mesh position={[0, 1.52, 0.1]}>
        <planeGeometry args={[2.3, 1.15]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Dht() {
  return (
    <group position={[0, 0.2, 0]}>
      <RoundedBox args={[1.2, 1.55, 0.55]} radius={0.06} position={[0, 0.85, 0]} castShadow>
        <meshStandardMaterial color="#3B82F6" roughness={0.6} />
      </RoundedBox>
      {Array.from({ length: 12 }).map((_, i) => (
        <mesh key={i} position={[-0.36 + (i % 4) * 0.24, 0.5 + Math.floor(i / 4) * 0.3, 0.28]}>
          <boxGeometry args={[0.13, 0.13, 0.02]} />
          <meshStandardMaterial color="#1D3F7A" />
        </mesh>
      ))}
    </group>
  );
}

function Ring() {
  const px = useWorkbench((s) => s.outputs.neopixels);
  const R = 1.35;
  return (
    <group position={[0, 0.25 + 1.6, 0]}>
      <mesh castShadow>
        <ringGeometry args={[1.05, 1.6, 48]} />
        <meshStandardMaterial color="#111318" roughness={0.5} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 0, -0.04]}>
        <torusGeometry args={[1.33, 0.27, 6, 48]} />
        <meshStandardMaterial color="#0D0E12" roughness={0.6} />
      </mesh>
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
        const [r, g, b] = px[i] ?? [0, 0, 0];
        const lit = r + g + b > 0;
        const col = new THREE.Color(r / 255, g / 255, b / 255);
        return (
          <group key={i} position={[Math.cos(a) * R, Math.sin(a) * R, 0.06]}>
            <mesh>
              <boxGeometry args={[0.34, 0.34, 0.1]} />
              <meshStandardMaterial color={lit ? col : '#E8E6DF'} emissive={col} emissiveIntensity={lit ? 5 : 0} toneMapped={!lit} roughness={0.3} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Ldr({ span }: { span: number }) {
  return (
    <group>
      <Lead from={[-span / 2, 0, 0]} to={[-0.06, 0.45, 0]} />
      <Lead from={[span / 2, 0, 0]} to={[0.06, 0.45, 0]} />
      <mesh position={[0, 0.5, 0]} rotation={[0, 0, 0]} castShadow>
        <cylinderGeometry args={[0.26, 0.26, 0.12, 24]} />
        <meshStandardMaterial color="#F5F1E6" roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.565, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.06, 0.2, 24, 1, 0, Math.PI * 1.6]} />
        <meshStandardMaterial color="#C2410C" />
      </mesh>
    </group>
  );
}

function TouchPadBody({ c }: { c: PlacedComponent }) {
  const ch = c.props?.channelIndex ?? 0;
  const pressed = useWorkbench((s) => s.stimulus.touchPressed[Math.max(0, Math.min(2, ch))]);
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const s = useWorkbench.getState();
    s.setTouch(ch, true);
    const up = () => { useWorkbench.getState().setTouch(ch, false); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointerup', up);
  };
  return (
    <group>
      <RoundedBox args={[1.5, 0.08, 1.5]} radius={0.03} position={[0, 0.04, 0]} receiveShadow onPointerDown={onDown}>
        <meshStandardMaterial color="#1A1C22" roughness={0.7} />
      </RoundedBox>
      <mesh position={[0, 0.09, 0]} onPointerDown={onDown}>
        <boxGeometry args={[1.25, 0.02, 1.25]} />
        <meshStandardMaterial color="#C77B3B" metalness={0.95} roughness={pressed ? 0.15 : 0.32} emissive={BRAND.violet} emissiveIntensity={pressed ? 0.6 : 0} />
      </mesh>
      {pressed && (
        <mesh position={[0, 0.45, 0.05]} rotation={[0.25, 0, 0]}>
          <capsuleGeometry args={[0.28, 0.7, 8, 16]} />
          <meshStandardMaterial color="#E3B48F" roughness={0.6} />
        </mesh>
      )}
    </group>
  );
}

function Lipo() {
  return (
    <group>
      <RoundedBox args={[3.4, 0.6, 5.0]} radius={0.18} position={[0, 0.3, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#C5C9D1" metalness={0.75} roughness={0.32} />
      </RoundedBox>
      <mesh position={[0, 0.605, 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.6, 3.0]} />
        <meshStandardMaterial color="#0A0B0F" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0.61, -0.7]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.6, 0.5]} />
        <meshBasicMaterial color={BRAND.volt} />
      </mesh>
    </group>
  );
}

function SmallPcb({ w, d, extra }: { w: number; d: number; extra: 'tp' | 'mt' }) {
  return (
    <group position={[0, 0.32, 0]}>
      <mesh castShadow>
        <boxGeometry args={[w, 0.08, d]} />
        <meshStandardMaterial color={PCB_BLUE} roughness={0.5} />
      </mesh>
      {extra === 'tp' ? (
        <>
          <mesh position={[0, 0.1, -d / 2 + 0.25]}><boxGeometry args={[0.9, 0.3, 0.6]} /><Metal /></mesh>
          <mesh position={[0, 0.08, 0.2]}><boxGeometry args={[0.5, 0.08, 0.4]} /><meshStandardMaterial color={BLACK} /></mesh>
          <mesh position={[-0.45, 0.06, 0.8]}><boxGeometry args={[0.12, 0.04, 0.08]} /><meshStandardMaterial color="#F43F5E" emissive="#F43F5E" emissiveIntensity={2} toneMapped={false} /></mesh>
        </>
      ) : (
        <>
          <mesh position={[0, 0.2, 0.3]}><boxGeometry args={[0.9, 0.38, 0.9]} /><meshStandardMaterial color="#2B2D33" roughness={0.6} /></mesh>
          <mesh position={[0.35, 0.18, -0.9]}><boxGeometry args={[0.45, 0.32, 0.9]} /><meshStandardMaterial color="#2563EB" roughness={0.5} /></mesh>
          <mesh position={[0.35, 0.36, -1.25]}><cylinderGeometry args={[0.07, 0.07, 0.06, 10]} /><Metal color="#D6B45A" /></mesh>
        </>
      )}
    </group>
  );
}

function Relay({ c, side }: { c: PlacedComponent; side: number }) {
  const closed = useWorkbench((s) => s.outputs.relayClosed);
  void c;
  const zf = side > 0 ? 1 : -1;
  return (
    <group position={[0, 0.4, zf * 2.1]}>
      <mesh castShadow>
        <boxGeometry args={[2.6, 0.08, 5.0]} />
        <meshStandardMaterial color="#1D4ED8" roughness={0.5} />
      </mesh>
      <RoundedBox args={[1.55, 1.55, 1.9]} radius={0.05} position={[0, 0.82, zf * 0.4]} castShadow>
        <meshStandardMaterial color="#1E40AF" roughness={0.35} />
      </RoundedBox>
      <mesh position={[0, 0.3, zf * 2.05]} castShadow>
        <boxGeometry args={[1.6, 0.55, 0.7]} />
        <meshStandardMaterial color="#0E7C4A" roughness={0.5} />
      </mesh>
      {[-0.5, 0, 0.5].map((x) => (
        <mesh key={x} position={[x, 0.59, zf * 2.05]}><cylinderGeometry args={[0.12, 0.12, 0.04, 12]} /><Metal /></mesh>
      ))}
      <mesh position={[-0.9, 0.08, zf * -1.6]}>
        <boxGeometry args={[0.14, 0.06, 0.1]} />
        <meshStandardMaterial color={BRAND.emerald} emissive={BRAND.emerald} emissiveIntensity={closed ? 5 : 0} toneMapped={!closed} />
      </mesh>
    </group>
  );
}

function ServoBody({ c, isPanWithPanel }: { c: PlacedComponent; isPanWithPanel: boolean }) {
  const angle = useWorkbench((s) => s.outputs.servoAngles[c.instanceId] ?? 0);
  const horn = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (!horn.current) return;
    const target = ((angle - 90) * Math.PI) / 180;
    horn.current.rotation.y += (target - horn.current.rotation.y) * Math.min(1, dt * 9);
  });
  return (
    <group>
      <RoundedBox args={[2.3, 2.2, 1.2]} radius={0.06} position={[0, 1.1, 0]} castShadow>
        <meshPhysicalMaterial color="#2F5FE0" roughness={0.3} transmission={0.15} transparent opacity={0.92} />
      </RoundedBox>
      <mesh position={[0, 1.6, 0]} castShadow>
        <boxGeometry args={[3.25, 0.22, 1.2]} />
        <meshStandardMaterial color="#2F5FE0" roughness={0.35} />
      </mesh>
      <mesh position={[0.55, 2.35, 0]}>
        <cylinderGeometry args={[0.55, 0.55, 0.3, 24]} />
        <meshStandardMaterial color="#2F5FE0" roughness={0.35} />
      </mesh>
      <group ref={horn} position={[0.55, 2.55, 0]}>
        <mesh><cylinderGeometry args={[0.2, 0.2, 0.2, 16]} /><meshStandardMaterial color="#F5F5F4" /></mesh>
        <mesh position={[0, 0.06, -0.65]}><boxGeometry args={[0.3, 0.1, 1.5]} /><meshStandardMaterial color="#F5F5F4" roughness={0.5} /></mesh>
        {isPanWithPanel && (
          <group position={[0, 0.5, 0]} rotation={[0.5, 0, 0]}>
            <mesh castShadow><boxGeometry args={[2.4, 0.08, 1.6]} /><meshStandardMaterial color="#1E293B" metalness={0.4} roughness={0.25} /></mesh>
            {Array.from({ length: 12 }).map((_, i) => (
              <mesh key={i} position={[-0.9 + (i % 4) * 0.6, 0.05, -0.45 + Math.floor(i / 4) * 0.45]}>
                <boxGeometry args={[0.55, 0.01, 0.4]} />
                <meshStandardMaterial color="#1D4ED8" metalness={0.6} roughness={0.15} />
              </mesh>
            ))}
          </group>
        )}
      </group>
    </group>
  );
}

function Fan() {
  const rpm = useWorkbench((s) => s.outputs.fanRpm);
  const blades = useRef<THREE.Group>(null);
  useFrame((_, dt) => { if (blades.current) blades.current.rotation.z += (rpm / 60) * Math.PI * 2 * dt * 0.08; });
  return (
    <group position={[0, 2.0, 0]}>
      <RoundedBox args={[4.0, 4.0, 1.0]} radius={0.25} castShadow>
        <meshStandardMaterial color="#15161B" roughness={0.6} />
      </RoundedBox>
      <mesh position={[0, 0, 0.51]}>
        <circleGeometry args={[1.85, 48]} />
        <meshStandardMaterial color="#060608" />
      </mesh>
      <group ref={blades} position={[0, 0, 0.55]}>
        <mesh><cylinderGeometry args={[0.55, 0.55, 0.1, 24]} /><meshStandardMaterial color="#202228" /></mesh>
        {Array.from({ length: 7 }).map((_, i) => (
          <mesh key={i} rotation={[0, 0, (i / 7) * Math.PI * 2]} position={[0, 0, 0]}>
            <boxGeometry args={[0.36, 1.75, 0.04]} />
            <meshStandardMaterial color="#26282F" roughness={0.5} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function GrowStrip() {
  const on = useWorkbench((s) => s.outputs.growStripOn);
  return (
    <group position={[0, 0.1, 0]}>
      <mesh castShadow><boxGeometry args={[6.0, 0.08, 0.8]} /><meshStandardMaterial color="#F2F2EE" roughness={0.6} /></mesh>
      {Array.from({ length: 12 }).map((_, i) => {
        const col = i % 3 === 2 ? '#3B82F6' : '#F43F5E';
        return (
          <mesh key={i} position={[-2.6 + i * 0.475, 0.08, 0]}>
            <boxGeometry args={[0.24, 0.07, 0.24]} />
            <meshStandardMaterial color={on ? col : '#EAE7DE'} emissive={col} emissiveIntensity={on ? 5 : 0} toneMapped={!on} />
          </mesh>
        );
      })}
      {on && <pointLight position={[0, 0.8, 0]} color="#E879F9" intensity={4} distance={6} />}
    </group>
  );
}

// ---------------------------------------------------------------- part wrapper
export function PartMesh({ comp }: { comp: PlacedComponent }) {
  const selected = useWorkbench((s) => s.selectedComponentId === comp.instanceId);
  const missionId = useWorkbench((s) => s.activeMissionId);
  const toolMode = useWorkbench((s) => s.toolMode);
  const xray = useWorkbench((s) => s.xrayMode);
  const theme = useWorkbench((s) => s.theme);
  const pl = useMemo(() => placePart(comp), [comp]);
  const def = COMPONENTS[comp.kind];
  const span = pl.pins.length > 1 ? Math.abs(pl.pins[pl.pins.length - 1].world[0] - pl.pins[0].world[0]) : 0;
  const local = (w: Vec3): Vec3 => [w[0] - pl.body[0], w[1] - pl.body[1], w[2] - pl.body[2]];

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (toolMode !== 'select' || e.delta > 4) return;
    e.stopPropagation();
    useWorkbench.getState().selectComponent(comp.instanceId);
  };

  let body: React.ReactNode = null;
  switch (comp.kind) {
    case 'esp32': body = <Esp32Body id={comp.instanceId} />; break;
    case 'led': body = <Led c={comp} span={span} />; break;
    case 'resistor': body = <Resistor c={comp} span={span} />; break;
    case 'buzzer': body = <Buzzer c={comp} />; break;
    case 'hcsr04': body = <Sonar side={pl.side} />; break;
    case 'oled_ssd1306': body = <Oled />; break;
    case 'dht11': body = <Dht />; break;
    case 'neopixel_ring': body = <Ring />; break;
    case 'ldr': body = <Ldr span={span} />; break;
    case 'touch_pad': body = <TouchPadBody c={comp} />; break;
    case 'lipo_battery': body = <Lipo />; break;
    case 'tp4056': body = <SmallPcb w={1.7} d={2.6} extra="tp" />; break;
    case 'mt3608': body = <SmallPcb w={1.7} d={3.6} extra="mt" />; break;
    case 'relay_5v': body = <Relay c={comp} side={pl.side} />; break;
    case 'servo': body = <ServoBody c={comp} isPanWithPanel={missionId === 'm3_solar_tracker' && comp.instanceId === 'pan'} />; break;
    case 'dc_fan': body = <Fan />; break;
    case 'grow_led_strip': body = <GrowStrip />; break;
  }

  const cableColors: Record<string, string> = {
    GND: '#6B4423', VCC: '#DC2626', SIG: '#F59E0B', 'B+': '#DC2626', 'B-': '#111', '+': '#DC2626', '-': '#111', PAD: '#B87333',
  };
  const mountedPins = def.breadboardMounted && !pl.tethered && comp.kind !== 'esp32';
  const T = SCENE_THEME[theme];

  return (
    <group onClick={onClick}>
      <group position={pl.body} rotation={[0, comp.kind === 'esp32' ? 0 : pl.rot, 0]}>
        {body}
        {selected && (
          <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[Math.max(def.size[0], def.size[2]) * 0.62, Math.max(def.size[0], def.size[2]) * 0.62 + 0.06, 48]} />
            <meshBasicMaterial color={BRAND.volt} toneMapped={false} transparent opacity={0.9} />
          </mesh>
        )}
      </group>
      {/* header pins standing in holes for mounted modules */}
      {mountedPins && pl.pins.map((p) => (
        <mesh key={p.id} position={[p.world[0], BB_SURFACE_Y + 0.06, p.world[2]]}>
          <boxGeometry args={[0.06, 0.14, 0.06]} />
          <meshStandardMaterial color={GOLD} metalness={0.9} roughness={0.3} />
        </mesh>
      ))}
      {pl.tethered && pl.pins.map((p, i) => {
        const n = pl.pins.length;
        const attach: Vec3 = [pl.body[0] + (i - (n - 1) / 2) * 0.18, comp.kind === 'servo' ? 1.0 : comp.kind === 'dc_fan' ? 0.4 : 0.3, pl.body[2] + (pl.side < 0 ? 0.6 : -0.6) * (comp.kind === 'lipo_battery' ? 4.1 : comp.kind === 'touch_pad' ? 1.25 : 1)];
        return <Cable key={p.id} from={[p.world[0], BB_SURFACE_Y, p.world[2]]} to={attach} color={cableColors[p.id] ?? '#444'} />;
      })}
      {xray && pl.pins.map((p) => (
        <mesh key={`x${p.id}`} position={[p.world[0], (p.world[1] || BB_SURFACE_Y) + 0.03, p.world[2]]}>
          <sphereGeometry args={[0.05, 8, 8]} />
          <meshBasicMaterial color={BRAND.cyan} toneMapped={false} />
        </mesh>
      ))}
      {void T}
      {void local}
    </group>
  );
}

export function usePanAngle() {
  return useWorkbench((s) => s.outputs.servoAngles['pan'] ?? 90);
}
export { getMission };
