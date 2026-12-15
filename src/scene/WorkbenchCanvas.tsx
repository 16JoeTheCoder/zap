// ZAP — the 3D workbench: camera rig, lights, perfboard mat, board, parts, wires, stimuli, FX.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useWorkbench } from '../store/workbenchStore';
import { SCENE_THEME, BRAND } from '../contracts/theme';
import { Breadboard3D } from './Breadboard3D';
import { PartMesh } from './PartMesh';
import { WireSystem } from './WireSystem';
import { StimulusProps3D, sunDirection } from './StimulusProps3D';
import { PostFX, BurnFX } from './VisualFX';
import { placePart } from './layout';
import { pinHover } from './interaction';

const PRESETS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  iso: { pos: [2.5, 15, 15.3], target: [-2.8, 0, -0.6] },
  top: { pos: [-2.6, 25, 0.6], target: [-2.6, 0, 0.4] },
  pinout: { pos: [-11.4, 9, 6.2], target: [-11.4, 0, 0] },
};

function CameraRig({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const nonce = useWorkbench((s) => s.cameraNonce);
  const preset = useWorkbench((s) => s.cameraPreset);
  const { camera, size } = useThree();
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; t: number } | null>(null);
  const aspect = size.width / Math.max(1, size.height);
  useEffect(() => {
    let p = PRESETS[preset];
    if (preset === 'focus') {
      const s = useWorkbench.getState();
      const c = s.components.find((x) => x.instanceId === s.selectedComponentId);
      if (c) {
        const b = placePart(c).body;
        p = { pos: [b[0] + 2.5, b[1] + 7, b[2] + 7.5], target: [b[0], b[1] + 0.6, b[2]] };
      } else p = PRESETS.iso;
    }
    if (!p) p = PRESETS.iso;
    const target = new THREE.Vector3(...p.target);
    // pull back on narrow canvases so the ESP32 and the whole board stay in frame
    const k = preset === 'iso' || preset === 'top' ? Math.min(2.0, Math.max(0.9, 1.45 / aspect)) : Math.min(1.8, Math.max(1, 1.2 / aspect));
    const pos = new THREE.Vector3(...p.pos).sub(target).multiplyScalar(k).add(target);
    goal.current = { pos, target, t: 0 };
  }, [nonce, preset, aspect > 1.4 ? 1 : aspect > 1 ? 2 : 3]);
  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    if (!g || !c) return;
    g.t += dt;
    const k = 1 - Math.pow(0.0015, dt);
    camera.position.lerp(g.pos, k);
    c.target.lerp(g.target, k);
    c.update();
    if (g.t > 1.6 || camera.position.distanceTo(g.pos) < 0.02) goal.current = null;
  });
  return null;
}

function Mat({ cursor }: { cursor: React.RefObject<THREE.Vector3 | null> }) {
  const theme = useWorkbench((s) => s.theme);
  const T = SCENE_THEME[theme];
  const tex = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d')!;
    g.fillStyle = T.mat;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = T.matDot;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.beginPath(); g.arc(16 + x * 32, 16 + y * 32, 2.2, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = T.matLine;
    g.lineWidth = 2;
    g.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(14, 14);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [T]);
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (cursor.current) cursor.current.copy(e.point);
    else (cursor as React.MutableRefObject<THREE.Vector3 | null>).current = e.point.clone();
    pinHover(null);
  };
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4) return;
    const s = useWorkbench.getState();
    if (s.pendingWireStart) s.setPendingWireStart(null);
    else if (s.toolMode === 'select') s.selectComponent(null);
  };
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-2.5, -0.001, 0]} receiveShadow onPointerMove={onMove} onClick={onClick}>
      <planeGeometry args={[80, 80]} />
      <meshStandardMaterial map={tex} roughness={0.92} />
    </mesh>
  );
}

function Lights() {
  const theme = useWorkbench((s) => s.theme);
  const mission = useWorkbench((s) => s.activeMissionId);
  const az = useWorkbench((s) => s.stimulus.sunAzimuthDeg);
  const el = useWorkbench((s) => s.stimulus.sunElevationDeg);
  const T = SCENE_THEME[theme];
  const key = useRef<THREE.DirectionalLight>(null);
  const sunMode = mission === 'm3_solar_tracker';
  const dir = sunMode ? sunDirection(az, el).multiplyScalar(20) : new THREE.Vector3(-6, 16, 9);
  useEffect(() => {
    const l = key.current;
    if (!l) return;
    l.target.position.set(-2.5, 0, 0);
    l.target.updateMatrixWorld();
  }, []);
  return (
    <>
      <ambientLight intensity={T.ambient} />
      <hemisphereLight args={[theme === 'dark' ? '#C9D6FF' : '#FFFFFF', theme === 'dark' ? '#0A0B0F' : '#CFCBBE', theme === 'dark' ? 0.55 : 0.8]} />
      <directionalLight
        ref={key}
        position={[dir.x - 2.5, dir.y, dir.z]}
        intensity={T.keyLight}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[10, 6, -12]} intensity={theme === 'dark' ? 0.9 : 0.4} color={T.rimColor} />
      <pointLight position={[-14, 5, 6]} intensity={theme === 'dark' ? 14 : 6} distance={20} color={BRAND.volt} decay={2} />
    </>
  );
}

function Scene() {
  const components = useWorkbench((s) => s.components);
  const theme = useWorkbench((s) => s.theme);
  const T = SCENE_THEME[theme];
  const controls = useRef<OrbitControlsImpl | null>(null);
  const cursor = useRef<THREE.Vector3 | null>(null);
  return (
    <>
      <color attach="background" args={[T.background]} />
      <fog attach="fog" args={[T.fog, 38, 80]} />
      <Lights />
      <Mat cursor={cursor} />
      <Breadboard3D />
      {components.map((c) => <PartMesh key={c.instanceId} comp={c} />)}
      <WireSystem cursor={cursor} />
      <StimulusProps3D />
      <BurnFX />
      <ContactShadows position={[-2.5, 0.002, 0]} scale={44} blur={2.4} opacity={theme === 'dark' ? 0.55 : 0.32} far={6} resolution={1024} frames={1} />
      <OrbitControls
        ref={controls}
        makeDefault
        target={[-2.6, 0, 0.4]}
        enableDamping
        dampingFactor={0.09}
        minDistance={3}
        maxDistance={46}
        maxPolarAngle={Math.PI * 0.47}
        mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
      />
      <CameraRig controls={controls} />
      <PostFX />
    </>
  );
}

export default function WorkbenchCanvas() {
  return (
    <div className="absolute inset-0" data-testid="canvas-container" onContextMenu={(e) => e.preventDefault()}>
      <Canvas
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 2]}
        camera={{ position: PRESETS.iso.pos, fov: 38, near: 0.1, far: 200 }}
        gl={{ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
        onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.05; }}
        onPointerMissed={() => pinHover(null)}
      >
        <Suspense fallback={null}>
          <Scene />
        </Suspense>
      </Canvas>
    </div>
  );
}
