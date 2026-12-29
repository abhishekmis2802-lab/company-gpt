import { useCallback, useEffect, useState } from 'react';
import { adminApi, errorMessage } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Page } from '../../components/Layout.jsx';
import { Badge, Button, Card, ErrorBox, Field, ROLE_LABEL, Spinner, inputCls } from '../../components/ui.jsx';

const ROLES = Object.keys(ROLE_LABEL);

export default function Users() {
  const { user: me } = useAuth();
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [departments, setDepartments] = useState([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'employee', departmentId: '' });
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => adminApi.users(page).then(setData).catch((e) => setError(errorMessage(e))), [page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { adminApi.departments().then(setDepartments).catch(() => {}); }, []);

  const update = async (id, body) => {
    setError('');
    try { await adminApi.updateUser(id, body); await load(); } catch (e) { setError(errorMessage(e)); }
  };

  const create = async (e) => {
    e.preventDefault();
    setError(''); setCreating(true);
    try {
      await adminApi.createUser({ ...form, departmentId: form.departmentId ? Number(form.departmentId) : null });
      setForm({ name: '', email: '', password: '', role: 'employee', departmentId: '' });
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setCreating(false); }
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <Page title="Users & roles" subtitle="Roles and departments control which documents each person can retrieve.">
      <ErrorBox message={error} />
      <Card title="Add a user" className="mb-6">
        <form onSubmit={create} className="grid gap-3 md:grid-cols-3">
          <Field label="Name"><input className={inputCls} required value={form.name} onChange={set('name')} /></Field>
          <Field label="Email"><input className={inputCls} type="email" required value={form.email} onChange={set('email')} /></Field>
          <Field label="Temporary password (min 10) - the user must change it at first sign-in"><input className={inputCls} type="password" minLength={10} required value={form.password} onChange={set('password')} /></Field>
          <Field label="Role"><select className={inputCls} value={form.role} onChange={set('role')}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
          <Field label="Department"><select className={inputCls} value={form.departmentId} onChange={set('departmentId')}><option value="">None</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
          <div className="flex items-end"><Button type="submit" disabled={creating}>{creating ? 'Creating…' : 'Create user'}</Button></div>
        </form>
      </Card>

      <Card title="Users">
        {!data && !error && <Spinner />}
        {data && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500"><tr><th className="py-1">User</th><th>Role</th><th>Department</th><th>Status</th><th /></tr></thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id} className="border-t align-middle">
                    <td className="py-2"><div className="font-medium">{u.name}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                    <td><select aria-label={`Role for ${u.name}`} className="rounded border px-2 py-1 text-sm" value={u.role} disabled={u.id === me.id} onChange={(e) => update(u.id, { role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></td>
                    <td><select aria-label={`Department for ${u.name}`} className="rounded border px-2 py-1 text-sm" value={u.department_id || ''} onChange={(e) => update(u.id, { departmentId: e.target.value ? Number(e.target.value) : null })}><option value="">None</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></td>
                    <td><Badge tone={u.status === 'active' ? 'green' : 'gray'}>{u.status}</Badge></td>
                    <td className="text-right">
                      {u.id !== me.id && <Button variant="secondary" onClick={() => update(u.id, { status: u.status === 'active' ? 'inactive' : 'active' })}>{u.status === 'active' ? 'Deactivate' : 'Activate'}</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
              <span>{data.total} users</span>
              <div className="flex gap-2">
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          </div>
        )}
      </Card>
    </Page>
  );
}
