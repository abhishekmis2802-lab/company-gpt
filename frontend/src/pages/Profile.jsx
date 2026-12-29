import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { Page } from '../components/Layout.jsx';
import { Button, Card, ErrorBox, Field, ROLE_LABEL, inputCls } from '../components/ui.jsx';
import { errorMessage } from '../services/api.js';

function ChangePassword() {
  const { user, changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setDone(false);
    if (next.length < 10) return setError('New password must be at least 10 characters.');
    if (next !== confirm) return setError('The new password and its confirmation do not match.');
    if (next === current) return setError('The new password must be different from the current one.');
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Change password" className="max-w-lg">
      {user.mustChangePassword && (
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          You are using a temporary password. Please choose your own password to continue.
        </p>
      )}
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox message={error} />
        {done && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">Password changed. Your other sessions were signed out.</p>}
        <Field label="Current password">
          <input className={inputCls} type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password (min 10 characters)">
          <input className={inputCls} type="password" autoComplete="new-password" minLength={10} required value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="Confirm new password">
          <input className={inputCls} type="password" autoComplete="new-password" minLength={10} required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
      </form>
    </Card>
  );
}

export default function Profile() {
  const { user } = useAuth();
  const rows = [
    ['Name', user.name],
    ['Email', user.email],
    ['Role', ROLE_LABEL[user.role]],
    ['Department', user.department || '—'],
  ];
  return (
    <Page title="Profile" subtitle="Your role and department decide which company documents you can access. Ask an administrator to change them.">
      <div className="space-y-5">
        <Card className="max-w-lg">
          <dl className="divide-y">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between py-2 text-sm"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
        </Card>
        <ChangePassword />
      </div>
    </Page>
  );
}
