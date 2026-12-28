import { useEffect, useState } from 'react';
import { adminApi, errorMessage } from '../../services/api.js';
import { Page } from '../../components/Layout.jsx';
import { Button, Card, Empty, ErrorBox, Spinner } from '../../components/ui.jsx';

export default function Settings() {
  const [settings, setSettings] = useState(null);
  const [logs, setLogs] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => { adminApi.settings().then(setSettings).catch((e) => setError(errorMessage(e))); }, []);
  useEffect(() => { adminApi.audit(page).then(setLogs).catch((e) => setError(errorMessage(e))); }, [page]);

  const toggle = async () => {
    const next = settings.allow_registration === 'true' ? 'false' : 'true';
    try { await adminApi.saveSettings({ allow_registration: next }); setSettings({ ...settings, allow_registration: next }); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <Page title="Settings & audit log">
      <ErrorBox message={error} />
      <Card title="Customer self-registration" className="mb-6">
        {!settings ? <Spinner /> : (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-slate-600">When enabled, visitors can create <strong>customer</strong> accounts (public documents only). Staff accounts are always created by administrators.</p>
            <Button variant={settings.allow_registration === 'true' ? 'danger' : 'primary'} onClick={toggle}>{settings.allow_registration === 'true' ? 'Disable' : 'Enable'}</Button>
          </div>
        )}
      </Card>
      <Card title="Audit log">
        {!logs ? <Spinner /> : logs.items.length === 0 ? <Empty>No audit events yet.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500"><tr><th className="py-1">Time</th><th>User</th><th>Action</th><th>Target</th></tr></thead>
              <tbody>{logs.items.map((l) => (
                <tr key={l.id} className="border-t"><td className="whitespace-nowrap py-1.5 text-slate-500">{new Date(l.created_at).toLocaleString()}</td><td>{l.user_email || '—'}</td><td className="font-mono text-xs">{l.action}</td><td className="max-w-xs truncate text-xs text-slate-500">{l.target}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button variant="secondary" disabled={!logs || logs.items.length < 25} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      </Card>
    </Page>
  );
}
