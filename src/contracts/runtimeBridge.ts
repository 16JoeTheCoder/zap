// Singleton bridges so UI/3D never import src/sim/* or src/cloud/* directly.
import type { CloudUser } from './types';

export interface IRuntimeController {
  start(code: string): Promise<void>;
  stop(): void;
  reset(): void;
  recomputeCircuit(): void;
  /** live per-load current breakdown for the Power tab */
  powerBreakdown(): { label: string; mA: number }[];
  /** battery-side average current, mA (0 on USB) */
  batteryMa(): number;
}

let runtime: IRuntimeController | null = null;
export function registerRuntime(ctrl: IRuntimeController): void { runtime = ctrl; }
export function getRuntime(): IRuntimeController {
  if (!runtime) throw new Error('ZAP runtime not registered');
  return runtime;
}

export interface ICloudService {
  readonly enabled: boolean;
  signInWithGoogle(): Promise<void>;
  signInWithEmail(email: string, password: string): Promise<void>;
  signUpWithEmail(email: string, password: string, displayName: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
  currentUser(): CloudUser | null;
}

const noopCloud: ICloudService = {
  enabled: false,
  async signInWithGoogle() { throw new Error('Cloud sync unavailable'); },
  async signInWithEmail() { throw new Error('Cloud sync unavailable'); },
  async signUpWithEmail() { throw new Error('Cloud sync unavailable'); },
  async sendPasswordReset() { throw new Error('Cloud sync unavailable'); },
  async signOut() { /* noop */ },
  currentUser() { return null; },
};
let cloud: ICloudService = noopCloud;
export function registerCloud(svc: ICloudService): void { cloud = svc; }
export function getCloud(): ICloudService { return cloud; }

/** tactile sound bridge (implemented by sim/audioEngine) */
export interface ISfx {
  snap(): void; click(): void; relay(): void; spark(): void; pass(): void;
}
let sfx: ISfx = { snap() {}, click() {}, relay() {}, spark() {}, pass() {} };
export function registerSfx(s: ISfx): void { sfx = s; }
export function getSfx(): ISfx { return sfx; }
