// ZAP — Firebase Auth + Firestore progress mirror (users/{uid}). localStorage stays the offline source of truth.
import { initializeApp } from 'firebase/app';
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut, updateProfile, type User,
} from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc } from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';
import { registerCloud, type ICloudService } from '../contracts/runtimeBridge';
import type { CloudUser, ProgressDoc } from '../contracts/types';
import { useWorkbench } from '../store/workbenchStore';

const toCloudUser = (u: User): CloudUser => ({ uid: u.uid, displayName: u.displayName, email: u.email, photoURL: u.photoURL });

export function initCloud() {
  let app;
  try { app = initializeApp(firebaseConfig); } catch (e) { console.warn('[zap] firebase init failed', e); return; }
  const auth = getAuth(app);
  const db = getFirestore(app);
  let current: User | null = null;
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastPushed = '';

  const push = async () => {
    if (!current) return;
    const s = useWorkbench.getState();
    const docData: ProgressDoc = s.exportProgress();
    const fingerprint = JSON.stringify({ r: docData.missionResults, x: docData.totalXp, c: docData.codeByMission });
    if (fingerprint === lastPushed) { s.setSyncStatus('synced'); return; }
    s.setSyncStatus('syncing');
    try {
      await setDoc(doc(db, 'users', current.uid), { ...docData, displayName: current.displayName ?? null }, { merge: true });
      lastPushed = fingerprint;
      useWorkbench.getState().setSyncStatus('synced');
    } catch (e) {
      console.warn('[zap] sync push failed', e);
      useWorkbench.getState().setSyncStatus(navigator.onLine ? 'error' : 'offline');
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = setTimeout(() => void push(), 15000);
    }
  };
  const schedulePush = () => {
    if (!current) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => void push(), 1500);
  };

  onAuthStateChanged(auth, async (u) => {
    current = u;
    const s = useWorkbench.getState();
    if (!u) { s.setUser(null); s.setSyncStatus('signed_out'); lastPushed = ''; return; }
    s.setUser(toCloudUser(u));
    s.setSyncStatus('syncing');
    try {
      const snap = await getDoc(doc(db, 'users', u.uid));
      if (snap.exists()) useWorkbench.getState().mergeProgress(snap.data() as ProgressDoc);
      await push();
    } catch (e) {
      console.warn('[zap] sync pull failed', e);
      useWorkbench.getState().setSyncStatus(navigator.onLine ? 'error' : 'offline');
    }
  });

  useWorkbench.subscribe((s, p) => {
    if (s.missionResults !== p.missionResults || s.totalXp !== p.totalXp || s.codeByMission !== p.codeByMission) schedulePush();
  });
  window.addEventListener('online', schedulePush);

  const svc: ICloudService = {
    enabled: true,
    async signInWithGoogle() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    },
    async signInWithEmail(email, password) { await signInWithEmailAndPassword(auth, email, password); },
    async signUpWithEmail(email, password, displayName) {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName) {
        await updateProfile(cred.user, { displayName });
        useWorkbench.getState().setUser(toCloudUser(cred.user));
      }
    },
    async sendPasswordReset(email) { await sendPasswordResetEmail(auth, email); },
    async signOut() { await signOut(auth); },
    currentUser() { return current ? toCloudUser(current) : null; },
  };
  registerCloud(svc);
}
