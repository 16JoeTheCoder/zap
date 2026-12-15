// ZAP — UI helpers (no sim imports).
import { useWorkbench } from '../store/workbenchStore';
import { getMission, MISSIONS, SANDBOX_CODE, SANDBOX_ID } from '../data/missions';
import { getRuntime } from '../contracts/runtimeBridge';
import { COMPONENTS } from '../data/components';

export function codeFor(id: string): string {
  const s = useWorkbench.getState();
  return s.codeByMission[id] || (id === SANDBOX_ID ? SANDBOX_CODE : getMission(id)?.starterCode ?? SANDBOX_CODE);
}

export function unlockAudio() {
  window.dispatchEvent(new Event('zap:unlock-audio'));
}

export function runCode() {
  unlockAudio();
  const s = useWorkbench.getState();
  s.clearSerial();
  void getRuntime().start(codeFor(s.activeMissionId));
}
export function stopCode() { getRuntime().stop(); }
export function resetBoard() { unlockAudio(); getRuntime().reset(); }

export function download(name: string, text: string, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

export function exportMainPy() {
  const s = useWorkbench.getState();
  download('main.py', codeFor(s.activeMissionId), 'text/x-python');
}

export function exportBom() {
  const s = useWorkbench.getState();
  const counts = new Map<string, number>();
  for (const c of s.components) {
    const key = c.kind === 'resistor' ? `resistor:${c.props?.resistanceOhms ?? 220}` : c.kind;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = [['qty', 'part', 'notes']];
  for (const [k, n] of counts) {
    const [kind, val] = k.split(':');
    const def = COMPONENTS[kind as keyof typeof COMPONENTS];
    rows.push([String(n), val ? `${def.name} ${formatOhms(Number(val))}` : def.name, def.description.replace(/,/g, ';')]);
  }
  rows.push([String(s.wires.length), 'Dupont jumper wire', 'male-male']);
  const m = getMission(s.activeMissionId);
  download(`zap-bom-${m ? m.id : 'sandbox'}.csv`, rows.map((r) => r.map((x) => `"${x}"`).join(',')).join('\n'), 'text/csv');
}

export function formatOhms(o: number) {
  if (o >= 1e6) return `${+(o / 1e6).toFixed(2)} MΩ`;
  if (o >= 1e3) return `${+(o / 1e3).toFixed(2)} kΩ`;
  return `${o} Ω`;
}

export const maxXp = () => MISSIONS.reduce((a, m) => a + m.xpReward, 0);

export function fmtV(v: number | null | undefined) {
  if (v === null || v === undefined) return '—';
  return `${v.toFixed(2)} V`;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';
