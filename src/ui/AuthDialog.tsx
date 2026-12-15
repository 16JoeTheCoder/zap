import { useEffect, useState } from 'react';
import { X, Mail, Loader2 } from 'lucide-react';
import { useWorkbench } from '../store/workbenchStore';
import { getCloud } from '../contracts/runtimeBridge';
import { ZapGlyph } from './BrandMark';

type Mode = 'signin' | 'signup' | 'reset';

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function friendly(e: unknown): string {
  const code = String((e as { code?: string })?.code ?? (e as Error)?.message ?? e);
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Email or password is incorrect.';
  if (code.includes('email-already-in-use')) return 'That email already has an account — sign in instead.';
  if (code.includes('weak-password')) return 'Use at least 6 characters.';
  if (code.includes('invalid-email')) return 'That email address looks off.';
  if (code.includes('popup-closed')) return 'Google sign-in was closed before finishing.';
  if (code.includes('unauthorized-domain')) return 'Google sign-in is not enabled for this domain yet — use email instead.';
  if (code.includes('network')) return 'Network error. Check your connection and retry.';
  if (code.includes('unavailable')) return 'Cloud sync is unavailable right now.';
  return 'Something went wrong. Please try again.';
}

export function AuthDialog() {
  const open = useWorkbench((s) => s.authOpen);
  const setOpen = useWorkbench((s) => s.setAuthOpen);
  const user = useWorkbench((s) => s.user);
  const showToast = useWorkbench((s) => s.showToast);
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => { if (open) { setErr(''); setInfo(''); } }, [open, mode]);
  useEffect(() => { if (user && open) setOpen(false); }, [user, open, setOpen]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, setOpen]);
  if (!open) return null;
  const cloud = getCloud();

  const go = async (fn: () => Promise<void>, ok?: string) => {
    setBusy(true); setErr(''); setInfo('');
    try {
      await fn();
      if (ok) setInfo(ok);
      else showToast({ tone: 'pass', title: 'Signed in', body: 'Your stars and code now sync across devices.' });
    } catch (e) { setErr(friendly(e)); } finally { setBusy(false); }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'signin') void go(() => cloud.signInWithEmail(email, pw));
    else if (mode === 'signup') void go(() => cloud.signUpWithEmail(email, pw, name || email.split('@')[0]));
    else void go(() => cloud.sendPasswordReset(email), 'Reset link sent — check your inbox.');
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-[3px] grid place-items-center p-4" onMouseDown={() => setOpen(false)}>
      <div className="relative w-[400px] max-w-full panel rounded-2xl p-6 anim-in" style={{ boxShadow: 'var(--shadow)' }} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal aria-labelledby="auth-title" data-testid="auth-dialog">
        <button className="btn btn-ghost btn-icon absolute right-3 top-3 !h-7 !w-7" onClick={() => setOpen(false)} aria-label="Close"><X className="size-4" /></button>
        <ZapGlyph size={32} />
        <h2 id="auth-title" className="font-display text-[20px] font-semibold tracking-[-0.02em] mt-4 text-ink">
          {mode === 'signin' ? 'Welcome back' : mode === 'signup' ? 'Create your lab account' : 'Reset password'}
        </h2>
        <p className="text-[13px] text-dim mt-1">{mode === 'reset' ? 'We’ll email you a reset link.' : 'Sync stars, XP and firmware across every device.'}</p>
        {!cloud.enabled && <p className="text-[12.5px] text-amber mt-3">Cloud sync is offline in this build. Progress still saves locally.</p>}
        {mode !== 'reset' && (
          <>
            <button className="btn w-full justify-center h-10 mt-5 text-[13.5px]" disabled={busy || !cloud.enabled} onClick={() => void go(() => cloud.signInWithGoogle())} data-testid="btn-google">
              <GoogleG /> Continue with Google
            </button>
            <div className="flex items-center gap-3 my-4"><div className="h-px flex-1 bg-line" /><span className="micro">or email</span><div className="h-px flex-1 bg-line" /></div>
          </>
        )}
        <form onSubmit={submit} className={`space-y-2.5 ${mode === 'reset' ? 'mt-5' : ''}`}>
          {mode === 'signup' && <input className="field" placeholder="Display name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" aria-label="Display name" />}
          <input className="field" type="email" required placeholder="you@lab.dev" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-label="Email" />
          {mode !== 'reset' && <input className="field" type="password" required minLength={6} placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} aria-label="Password" />}
          {err && <p className="text-[12.5px] text-rose" role="alert">{err}</p>}
          {info && <p className="text-[12.5px] text-emerald" role="status">{info}</p>}
          <button type="submit" className="btn btn-volt chamfer w-full justify-center h-10 text-[13.5px]" disabled={busy || !cloud.enabled}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />}
            {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </button>
        </form>
        <div className="flex items-center justify-between mt-4 text-[12.5px]">
          {mode === 'signin' ? (
            <>
              <button className="text-dim hover:text-ink" onClick={() => setMode('reset')}>Forgot password?</button>
              <button className="text-ink font-medium hover:underline" onClick={() => setMode('signup')}>Create account</button>
            </>
          ) : (
            <button className="text-dim hover:text-ink" onClick={() => setMode('signin')}>← Back to sign in</button>
          )}
        </div>
      </div>
    </div>
  );
}
