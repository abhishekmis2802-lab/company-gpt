import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { isStaff, useAuth } from '../context/AuthContext.jsx';
import { authApi, errorMessage } from '../services/api.js';
import { Button, ErrorBox, Field, inputCls } from '../components/ui.jsx';

export default function Login() {
  const { user, login, loading } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [canRegister, setCanRegister] = useState(false);

  useEffect(() => { authApi.config().then((c) => setCanRegister(c.allowRegistration)).catch(() => {}); }, []);

  if (!loading && user) return <Navigate to={isStaff(user) ? '/dashboard' : '/chat'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const u = await login(email, password);
      nav(isStaff(u) ? '/dashboard' : '/chat');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border bg-white p-8 shadow-sm">
        <div>
          <img src="/logo.png" alt="Linear-AmpTech" className="mx-auto mb-3 h-28 w-auto" />
          <h1 className="sr-only">Linear-AmpTech</h1>
          <p className="text-center text-sm text-slate-500">Sign in to your company assistant</p>
        </div>
        <ErrorBox message={error} />
        <Field label="Email"><input className={inputCls} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        {canRegister && <p className="text-center text-sm text-slate-500">New customer? <Link className="text-brand-600 hover:underline" to="/register">Create an account</Link></p>}
      </form>
    </div>
  );
}
