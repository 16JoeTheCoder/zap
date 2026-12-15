// ZAP — physical stimuli in the world: intruder + sonar cone, sun arc, USB cable, heat haze tint.
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { useWorkbench } from '../store/workbenchStore';
import { BRAND } from '../contracts/theme';
import { placePart } from './layout';
import { ESP32_DEFAULT_POSITION } from '../contracts/pinout';

function Intruder() {
  const comps = useWorkbench((s) => s.components);
  const dist = useWorkbench((s) => s.stimulus.intruderDistanceCm);
  const sonar = comps.find((c) => c.kind === 'hcsr04');
  const grp = useRef<THREE.Group>(null);
  const cone = useRef<THREE.Mesh>(null);
  const pl = useMemo(() => (sonar ? placePart(sonar) : null), [sonar]);
  const zTarget = pl ? pl.body[2] + pl.side * (1.6 + dist * 0.09) : 0;
  useFrame(({ clock }, dt) => {
    if (grp.current) grp.current.position.z += (zTarget - grp.current.position.z) * Math.min(1, dt * 8);
    if (cone.current) {
      const m = cone.current.material as THREE.MeshBasicMaterial;
      m.opacity = 0.05 + 0.04 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 9));
    }
  });
  if (!sonar || !pl) return null;
  const close = dist < 25;
  const coneLen = Math.abs(zTarget - pl.body[2]) - 1.2;
  return (
    <group>
      <mesh ref={cone} position={[pl.body[0], 1.3, pl.body[2] + pl.side * (1.2 + coneLen / 2)]} rotation={[pl.side > 0 ? -Math.PI / 2 : Math.PI / 2, 0, 0]}>
        <coneGeometry args={[1.6, coneLen, 32, 1, true]} />
        <meshBasicMaterial color={close ? BRAND.rose : BRAND.cyan} transparent opacity={0.07} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={grp} position={[pl.body[0], 0, zTarget]}>
        {/* a little raider bot */}
        <RoundedBox args={[1.8, 1.6, 1.4]} radius={0.25} position={[0, 1.2, 0]} castShadow>
          <meshStandardMaterial color={close ? '#3A1820' : '#2A2D36'} roughness={0.45} />
        </RoundedBox>
        <mesh position={[0, 1.35, pl.side * -0.71]}>
          <boxGeometry args={[1.2, 0.3, 0.02]} />
          <meshBasicMaterial color={close ? BRAND.rose : BRAND.volt} toneMapped={false} />
        </mesh>
        {[-0.5, 0.5].map((x) => (
          <mesh key={x} position={[x, 0.25, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.28, 0.28, 0.3, 16]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        ))}
        <mesh position={[0, 2.25, 0]}><cylinderGeometry args={[0.03, 0.03, 0.5, 6]} /><meshStandardMaterial color="#777" /></mesh>
        <mesh position={[0, 2.55, 0]}><sphereGeometry args={[0.1, 12, 12]} /><meshBasicMaterial color={close ? BRAND.rose : BRAND.emerald} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

export function sunDirection(az: number, el: number): THREE.Vector3 {
  const a = (az * Math.PI) / 180, e = (Math.max(2, el) * Math.PI) / 180;
  // azimuth 0 = straight behind the board (-Z); +az swings toward -X (east = left of the viewer)
  return new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

function Sun() {
  const az = useWorkbench((s) => s.stimulus.sunAzimuthDeg);
  const el = useWorkbench((s) => s.stimulus.sunElevationDeg);
  const p = sunDirection(az, el).multiplyScalar(16).add(new THREE.Vector3(1, 0, -2));
  return (
    <group>
      <mesh position={p}>
        <sphereGeometry args={[0.9, 32, 32]} />
        <meshBasicMaterial color="#FFE7A0" toneMapped={false} />
      </mesh>
      <mesh position={p}>
        <sphereGeometry args={[1.5, 32, 32]} />
        <meshBasicMaterial color="#FFB547" transparent opacity={0.18} toneMapped={false} depthWrite={false} />
      </mesh>
      <pointLight position={p} color="#FFD58A" intensity={60} distance={40} decay={1.6} />
    </group>
  );
}

function UsbCable() {
  const usb = useWorkbench((s) => s.stimulus.usbConnected);
  const esp = useWorkbench((s) => s.components.find((c) => c.kind === 'esp32'));
  const base = esp?.position ?? ESP32_DEFAULT_POSITION;
  const geo = useMemo(() => {
    const plugZ = usb ? 2.95 : 4.6;
    const pts = [
      new THREE.Vector3(base[0], usb ? 0.27 : 0.18, base[2] + plugZ + 0.4),
      new THREE.Vector3(base[0], 0.25, base[2] + plugZ + 1.6),
      new THREE.Vector3(base[0] - 1.2, 0.12, base[2] + plugZ + 3.6),
      new THREE.Vector3(base[0] - 4.5, 0.1, base[2] + plugZ + 5.5),
      new THREE.Vector3(base[0] - 12, 0.1, base[2] + plugZ + 6.5),
    ];
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.12, 10, false);
  }, [usb, base[0], base[2]]);
  if (!esp) return null;
  const plugZ = usb ? 2.95 : 4.6;
  return (
    <group>
      <mesh geometry={geo} castShadow>
        <meshStandardMaterial color="#1B1C21" roughness={0.55} />
      </mesh>
      <RoundedBox args={[0.9, 0.42, 1.1]} radius={0.12} position={[base[0], usb ? 0.27 : 0.21, base[2] + plugZ + 0.25]} castShadow>
        <meshStandardMaterial color="#25262C" roughness={0.4} />
      </RoundedBox>
      {usb && (
        <mesh position={[base[0], 0.5, base[2] + plugZ + 0.25]}>
          <boxGeometry args={[0.3, 0.02, 0.08]} />
          <meshBasicMaterial color={BRAND.emerald} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

export function StimulusProps3D() {
  const missionId = useWorkbench((s) => s.activeMissionId);
  const hasLdr = useWorkbench((s) => s.components.some((c) => c.kind === 'ldr'));
  return (
    <group>
      <Intruder />
      {(missionId === 'm3_solar_tracker' || hasLdr) && <Sun />}
      <UsbCable />
    </group>
  );
}
