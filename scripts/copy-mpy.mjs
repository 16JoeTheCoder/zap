// Copy MicroPython WebAssembly runtimes into public/mpy so the worker can import them at runtime.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sets = [
  ['@micropython/micropython-webassembly-browser', 'jspi'],
  ['@micropython/micropython-webassembly-pyscript', 'asyncify'],
];
for (const [pkg, dest] of sets) {
  const out = join(root, 'public', 'mpy', dest);
  mkdirSync(out, { recursive: true });
  for (const f of ['micropython.mjs', 'micropython.wasm']) {
    const src = join(root, 'node_modules', pkg, f);
    if (!existsSync(src)) { console.error(`[copy-mpy] missing ${src}`); process.exit(1); }
    copyFileSync(src, join(out, f));
  }
  console.log(`[copy-mpy] ${pkg} -> public/mpy/${dest}`);
}
