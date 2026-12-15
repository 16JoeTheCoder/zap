// ZAP — post-processing + transient FX (LED burn sparks/smoke, power-on pulse).
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { EffectComposer, Bloom, Vignette, SMAA } from '@react-three/postprocessing';
import { useWorkbench } from '../store/workbenchStore';
import { placePart } from './layout';

export function PostFX() {
  const theme = useWorkbench((s) => s.theme);
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom mipmapBlur intensity={theme === 'dark' ? 0.9 : 0.55} luminanceThreshold={1.0} luminanceSmoothing={0.2} radius={0.7} />
      <Vignette eskil={false} offset={0.25} darkness={theme === 'dark' ? 0.55 : 0.22} />
      <SMAA />
    </EffectComposer>
  );
}

interface Burst { id: number; pos: THREE.Vector3; t0: number }

export function BurnFX() {
  const burned = useWorkbench((s) => s.outputs.ledBurned);
  const comps = useWorkbench((s) => s.components);
  const bursts = useRef<Burst[]>([]);
  const seen = useRef(new Set<string>());
  const sparks = useRef<THREE.InstancedMesh>(null);
  const smoke = useRef<THREE.InstancedMesh>(null);
  const N = 48;
  const seeds = useMemo(() => Array.from({ length: N }, () => new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.6, Math.random() - 0.5).normalize()), []);
  const tmp = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    for (const id of Object.keys(burned)) {
      if (seen.current.has(id)) continue;
      seen.current.add(id);
      const c = comps.find((x) => x.instanceId === id);
      if (!c) continue;
      const pl = placePart(c);
      bursts.current.push({ id: Date.now(), pos: new THREE.Vector3(pl.body[0], pl.body[1] + 0.75, pl.body[2]), t0: performance.now() });
    }
    for (const id of [...seen.current]) if (!burned[id]) seen.current.delete(id);
  }, [burned, comps]);

  useFrame(() => {
    const now = performance.now();
    bursts.current = bursts.current.filter((b) => now - b.t0 < 4000);
    const b = bursts.current[bursts.current.length - 1];
    const sm = sparks.current, sk = smoke.current;
    if (!sm || !sk) return;
    for (let i = 0; i < N; i++) {
      if (!b) { tmp.scale.setScalar(0); tmp.updateMatrix(); sm.setMatrixAt(i, tmp.matrix); sk.setMatrixAt(i % 16, tmp.matrix); continue; }
      const t = (now - b.t0) / 1000;
      const s = seeds[i];
      if (t < 0.6) {
        tmp.position.set(b.pos.x + s.x * t * 3, b.pos.y + s.y * t * 3 - 4 * t * t, b.pos.z + s.z * t * 3);
        tmp.scale.setScalar(1 - t / 0.6);
      } else tmp.scale.setScalar(0);
      tmp.updateMatrix();
      sm.setMatrixAt(i, tmp.matrix);
      if (i < 16) {
        const st = Math.max(0, t - 0.1);
        tmp.position.set(b.pos.x + Math.sin(i * 2.1 + st) * 0.25 * st, b.pos.y + st * 0.9 + (i / 16) * 0.4, b.pos.z + Math.cos(i * 1.7 + st) * 0.25 * st);
        tmp.scale.setScalar(st < 3.5 ? (0.15 + st * 0.18) * (1 - st / 3.5) : 0);
        tmp.updateMatrix();
        sk.setMatrixAt(i, tmp.matrix);
      }
    }
    sm.instanceMatrix.needsUpdate = true;
    sk.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={sparks} args={[undefined, undefined, N]} frustumCulled={false}>
        <sphereGeometry args={[0.035, 6, 6]} />
        <meshBasicMaterial color="#FFC861" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={smoke} args={[undefined, undefined, 16]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshStandardMaterial color="#5A5A5E" transparent opacity={0.35} depthWrite={false} roughness={1} />
      </instancedMesh>
    </group>
  );
}
