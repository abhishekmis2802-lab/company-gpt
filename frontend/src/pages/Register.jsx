import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi, errorMessage } from '../services/api.js';
import { Button, ErrorBox, Field, Spinner, inputCls } from '../components/ui.jsx';

export default function Register() {
  const nav = useNavigate();
  const [enabled, setEnabled] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { authApi.config().then((c) => setEnabled(c.allowRegistration)).catch(() => setEnabled(false)); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await authApi.register(form);
      nav('/login');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (enabled === null) return <div className="p-8"><Spinner /></div>;
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border bg-white p-8 shadow-sm">
        <img src="/logo.png" alt="Linear-AmpTech" className="mx-auto mb-1 h-20 w-auto" />
        <h1 className="text-2xl font-bold text-brand-700">Create account</h1>
        {!enabled ? (
          <p className="text-sm text-slate-600">Registration is currently disabled. Please contact your administrator.</p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <ErrorBox message={error} />
            <Field label="Name"><input className={inputCls} required value={form.name} onChange={set('name')} /></Field>
            <Field label="Email"><input className={inputCls} type="email" required value={form.email} onChange={set('email')} /></Field>
            <Field label="Password (min 10 characters)"><input className={inputCls} type="password" minLength={10} required value={form.password} onChange={set('password')} /></Field>
            <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</Button>
          </form>
        )}
        <Link className="block text-center text-sm text-brand-600 hover:underline" to="/login">Back to sign in</Link>
      </div>
    </div>
  );
}
