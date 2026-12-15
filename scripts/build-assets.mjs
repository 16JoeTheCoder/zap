// ZAP — build-time hardware shells via forma-3d (GPL tooling stays out of the browser bundle).
// Writes public/models/<id>.glb + manifest.json. Failures never fail the build: the app
// renders dimension-matched procedural meshes when a model is missing.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'models');
mkdirSync(outDir, { recursive: true });

// Forma-Pipe is Z-up; units in mm. GLB is exported Y-up in metres.
const PARTS = {
  esp32_devkit: `units("mm")
pcb = box(28, 55, 1.6) | bevel(vertical, 1.2) | mat("soldermask", color=(0.05,0.06,0.07), roughness=0.55)
can = box(16, 18, 3.2, at=(0, -14, 2.4)) | bevel(vertical, 0.6) | mat("rf_shield", color=(0.78,0.8,0.83), metallic=0.95, roughness=0.25)
usb = box(9, 7.5, 3.2, at=(0, 25, 2.4)) | bevel(vertical, 1.2) | mat("usb", color=(0.72,0.74,0.78), metallic=0.9, roughness=0.3)
en = box(4, 3, 1.6, at=(-8, 22, 1.6)) | mat("btn", color=(0.12,0.12,0.14))
boot = box(4, 3, 1.6, at=(8, 22, 1.6)) | mat("btn", color=(0.12,0.12,0.14))`,
  breadboard_830: `units("mm")
body = box(165, 55, 8.5) | bevel(vertical, 1.5) | mat("abs", color=(0.92,0.91,0.88), roughness=0.7)
body = body | cut(box(160, 2.4, 4, at=(0, 0, 3)))`,
  oled_ssd1306: `units("mm")
pcb = box(27, 27, 1.6) | mat("pcb_blue", color=(0.08,0.24,0.6), roughness=0.5)
pcb = pcb | cut(cyl(1.0, 4), at=[(-11.5,-11.5,0),(11.5,-11.5,0),(-11.5,11.5,0),(11.5,11.5,0)])
glass = box(26, 15, 1.2, at=(0, 1.5, 1.4)) | mat("glass", color=(0.02,0.02,0.03), roughness=0.08, metallic=0.2)`,
  servo_sg90: `units("mm")
housing = box(23, 12.2, 22.7) | bevel(vertical, 0.6) | mat("servo_blue", color=(0.15,0.35,0.85,0.75), roughness=0.35, alpha=0.8)
ears = box(32.5, 12.2, 2.5, at=(0, 0, 4.5)) | mat("servo_blue", color=(0.15,0.35,0.85,0.75), roughness=0.35, alpha=0.8)
boss = cyl(5.8, 4, at=(5.4, 0, 13.3)) | mat("servo_blue", color=(0.15,0.35,0.85,0.75), roughness=0.35, alpha=0.8)`,
  hcsr04: `units("mm")
pcb = box(45, 1.6, 20) | mat("pcb_blue", color=(0.08,0.24,0.6), roughness=0.5)
left = cyl(8, 12, axis=y, at=(-13, -6.5, 0)) | mat("mesh_can", color=(0.8,0.82,0.85), metallic=0.9, roughness=0.35)
right = cyl(8, 12, axis=y, at=(13, -6.5, 0)) | mat("mesh_can", color=(0.8,0.82,0.85), metallic=0.9, roughness=0.35)`,
  dht11: `units("mm")
cage = box(12, 5.5, 15.5) | bevel(vertical, 0.8) | mat("dht_blue", color=(0.2,0.45,0.9), roughness=0.6)
cage = cage | cut(box(1.4, 8, 1.4), at=[(-5.2,0,-3.0),(-5.2,0,-0.4),(-5.2,0,2.2),(-5.2,0,4.8),(-2.6,0,-3.0),(-2.6,0,-0.4),(-2.6,0,2.2),(-2.6,0,4.8),(0.0,0,-3.0),(0.0,0,-0.4),(0.0,0,2.2),(0.0,0,4.8),(2.6,0,-3.0),(2.6,0,-0.4),(2.6,0,2.2),(2.6,0,4.8),(5.2,0,-3.0),(5.2,0,-0.4),(5.2,0,2.2),(5.2,0,4.8)])
carrier = box(15, 1.6, 22, at=(0, 3.5, -2)) | mat("pcb_blue", color=(0.08,0.24,0.6), roughness=0.5)`,
  relay_module: `units("mm")
pcb = box(26, 50, 1.6) | mat("pcb_blue", color=(0.08,0.24,0.6), roughness=0.5)
cube = box(15.5, 19, 15.5, at=(0, -4, 8.6)) | bevel(all, 0.5) | mat("relay_blue", color=(0.1,0.3,0.85), roughness=0.4)
term = box(15, 7.5, 10, at=(0, 18, 5.8)) | mat("terminal", color=(0.1,0.55,0.25), roughness=0.5)`,
  lipo_pack: `units("mm")
pouch = box(34, 50, 6) | bevel(vertical, 2.5) | bevel(top_rim, 1.2) | mat("pouch", color=(0.78,0.8,0.84), metallic=0.6, roughness=0.35)
collar = box(34, 6, 4, at=(0, 27, 0)) | mat("kapton", color=(0.85,0.55,0.1), roughness=0.5)`,
};

const manifest = { generatedAt: new Date().toISOString(), engine: 'forma-3d', models: {} };
let okCount = 0;
const tmp = join(tmpdir(), 'zap-forma');
mkdirSync(tmp, { recursive: true });

for (const [id, script] of Object.entries(PARTS)) {
    const out = join(outDir, `${id}.glb`);
  try {
    if (existsSync(out)) rmSync(out);
    execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["-y", "forma-3d", "eval", "--strict", "--scene", "--out", `${id}.glb`], {
      cwd: outDir, input: script, timeout: 60000, stdio: ["pipe", "pipe", "pipe"], shell: process.platform === "win32",
    });
    const bytes = statSync(out).size;
    manifest.models[id] = { path: `/models/${id}.glb`, ok: bytes > 0, bytes };
    okCount++;
    console.log(`  ✓ ${id}.glb ${bytes} B`);
  } catch (e) {
    const msg = String(e?.stderr ?? e?.message ?? e).split('\n').slice(0, 3).join(' ');
    manifest.models[id] = { path: `/models/${id}.glb`, ok: false, bytes: 0 };
    console.warn(`  ⚠ ${id} failed (procedural fallback will render): ${msg}`);
  }
}
if (okCount === 0) manifest.engine = 'fallback';
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`forma-3d: ${okCount}/${Object.keys(PARTS).length} models → public/models/manifest.json`);
