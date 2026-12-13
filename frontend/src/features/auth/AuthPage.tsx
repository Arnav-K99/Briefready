import { useState } from 'react';
import type { FormEvent } from 'react';
import { FirebaseError } from 'firebase/app';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { Link, Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { useAuth } from './AuthProvider';
import { firebaseAuth } from './firebase';

const judgeAccount = { email: 'demo@gmail.com', password: 'demo@123' };

function authMessage(error: unknown) {
  if (!(error instanceof FirebaseError)) return 'Sign-in is temporarily unavailable. Try again.';
  switch (error.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Check your email and password and try again.';
    case 'auth/invalid-refresh-token':
    case 'auth/user-token-expired':
      return 'Your sign-in session expired. Sign in again.';
    case 'auth/email-already-in-use':
      return 'An account already uses that email. Sign in instead.';
    case 'auth/weak-password':
      return 'Choose a stronger password.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/network-request-failed':
      return 'Could not reach the sign-in service. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    default:
      return 'Sign-in is temporarily unavailable. Try again.';
  }
}

function safeNext(value: string | null) {
  return value && /^(\/review|\/projects(?:\/[a-f0-9]{32})?)$/.test(value) ? value : '/projects';
}

export function RequireAuth() {
  const { user, ready } = useAuth();
  const { pathname } = useLocation();
  if (!ready) return <p role="status">Checking your session…</p>;
  if (!user) return <Navigate to={{ pathname: '/sign-in', search: new URLSearchParams({ next: pathname }).toString() }} replace />;
  return <Outlet />;
}

export function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const { user, ready } = useAuth();
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const signUp = mode === 'sign-up';
  const title = signUp ? 'Create an account' : 'Sign in';
  const next = safeNext(searchParams.get('next'));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    await authenticate(String(values.get('email')).trim(), String(values.get('password')));
  }

  async function authenticate(email: string, password: string) {
    if (!firebaseAuth || pending) return;
    setError('');
    setPending(true);
    try {
      const signInOrCreate = signUp ? createUserWithEmailAndPassword : signInWithEmailAndPassword;
      await signInOrCreate(firebaseAuth, email, password);
    } catch (failure) {
      setError(authMessage(failure));
      setPending(false);
    }
  }

  if (user) return <Navigate to={next} replace />;

  return (
    <section className="account-page">
      <div className="page-intro">
        <h1>{title}</h1>
        <p>{signUp ? 'Save client requests and return to them later.' : 'Access your saved client requests.'}</p>
      </div>
      {!ready ? <p role="status">Checking your session…</p> : firebaseAuth ? (
        <form className="surface account-form" onSubmit={submit}>
          <div className="form-field">
            <label htmlFor="account-email">Email address</label>
            <input id="account-email" name="email" type="email" autoComplete="username" placeholder={signUp ? undefined : judgeAccount.email} required />
          </div>
          <div className="form-field">
            <label htmlFor="account-password">Password</label>
            <input
              id="account-password"
              name="password"
              type="password"
              placeholder={signUp ? undefined : judgeAccount.password}
              autoComplete={signUp ? 'new-password' : 'current-password'}
              required
              minLength={signUp ? 6 : undefined}
              aria-describedby={signUp ? 'password-help' : undefined}
            />
            {signUp && <p id="password-help" className="text-muted text-sm">Use at least 6 characters.</p>}
          </div>
          {!signUp && <div className="form-field">
            <p className="text-sm">Shared judge account · {judgeAccount.email} · {judgeAccount.password}</p>
            <Button disabled={pending} onClick={() => void authenticate(judgeAccount.email, judgeAccount.password)}>
              Sign in with shared account
            </Button>
          </div>}
          {error && <p className="field-error" role="alert">{error}</p>}
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? (signUp ? 'Creating account…' : 'Signing in…') : title}
          </Button>
        </form>
      ) : <p className="surface p-5">Account access is unavailable in this setup. You can still use the project intake and samples.</p>}
      <div className="account-links">
        {firebaseAuth && <Link to={{ pathname: signUp ? '/sign-in' : '/sign-up', search: new URLSearchParams({ next }).toString() }}>
          {signUp ? 'Already have an account? Sign in' : 'Create an account'}
        </Link>}
        <Link to="/">Continue as guest</Link>
      </div>
    </section>
  );
}
