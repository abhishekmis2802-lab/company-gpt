import { useCallback, useEffect, useRef, useState } from 'react';
import { adminApi, docsApi, errorMessage } from '../../services/api.js';
import { Page } from '../../components/Layout.jsx';
import { Badge, Button, Card, Empty, ErrorBox, Field, STATUS_LABEL, STATUS_TONE, Spinner, inputCls } from '../../components/ui.jsx';

const VIS = [
  ['public', 'Public (customers + everyone)'],
  ['internal', 'Internal (all employees)'],
  ['department', 'Department only'],
  ['hr', 'HR only'],
  ['admin', 'Administrators only'],
];

function AccessForm({ doc, departments, onSave, onCancel, label }) {
  const [visibility, setVisibility] = useState(doc.visibility || 'internal');
  const [departmentId, setDepartmentId] = useState(doc.department_id || '');
  return (
    <div className="mt-2 rounded-lg border bg-slate-50 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Access level"><select className={inputCls} value={visibility} onChange={(e) => setVisibility(e.target.value)}>{VIS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        {visibility === 'department' && (
          <Field label="Department"><select className={inputCls} value={departmentId} onChange={(e) => setDepartmentId(Number(e.target.value))}><option value="">Select…</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
        )}
      </div>
      <div className="mt-3 flex gap-2">
        <Button disabled={visibility === 'department' && !departmentId} onClick={() => onSave(visibility, visibility === 'department' ? departmentId : null)}>{label}</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

export default function Documents() {
  const [data, setData] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(null); // {id, mode}
  const fileRef = useRef(null);
  const [title, setTitle] = useState('');

  const load = useCallback(async () => {
    try {
      const [d, j] = await Promise.all([docsApi.list({ pageSize: 100 }), adminApi.jobs()]);
      setData(d);
      setJobs(j.items.slice(0, 8));
    } catch (e) { setError(errorMessage(e)); }
  }, []);

  useEffect(() => { load(); adminApi.departments().then(setDepartments).catch(() => {}); }, [load]);
  // Poll while anything is processing
  useEffect(() => {
    if (!data?.items.some((d) => d.status === 'processing')) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [data, load]);

  const act = async (fn, okMsg) => {
    setError(''); setNotice('');
    try { await fn(); if (okMsg) setNotice(okMsg); setEditing(null); await load(); } catch (e) { setError(errorMessage(e)); }
  };

  const upload = async (e) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setUploading(true); setError(''); setNotice('');
    try {
      await docsApi.upload(file, title);
      setNotice('Uploaded. Assign an access level and approve it to start indexing.');
      setTitle(''); fileRef.current.value = '';
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setUploading(false); }
  };

  return (
    <Page title="Documents" subtitle="Documents are not indexed until you assign access and approve them.">
      <ErrorBox message={error} />
      {notice && <div role="status" className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">{notice}</div>}
      <Card title="Upload a document" className="mb-6">
        <form onSubmit={upload} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="File (PDF, DOCX, XLSX, TXT — max 15 MB)"><input ref={fileRef} type="file" accept=".pdf,.docx,.xlsx,.txt,.md" required className="w-full text-sm" /></Field>
          <Field label="Title (optional)"><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} /></Field>
          <Button type="submit" disabled={uploading}>{uploading ? 'Uploading…' : 'Upload'}</Button>
        </form>
      </Card>

      <Card title="All documents">
        {!data && !error && <Spinner />}
        {data?.items.length === 0 && <Empty>No documents yet. Upload your first document above.</Empty>}
        <ul className="divide-y">
          {data?.items.map((d) => (
            <li key={d.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{d.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {d.file_name} · v{d.version} · {d.visibility ? `${d.visibility}${d.department ? ` (${d.department})` : ''}` : 'access not assigned'} · {d.chunk_count} chunks
                  </div>
                  {d.status === 'failed' && <div className="mt-1 text-xs text-red-600">Error: {d.error_message}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
                  {['pending_approval', 'failed', 'archived', 'uploaded'].includes(d.status) && <Button onClick={() => setEditing({ id: d.id, mode: 'approve' })}>Approve…</Button>}
                  {d.status === 'indexed' && <Button variant="secondary" onClick={() => setEditing({ id: d.id, mode: 'access' })}>Edit access</Button>}
                  {['indexed', 'failed'].includes(d.status) && d.visibility && <Button variant="secondary" onClick={() => act(() => docsApi.reindex(d.id), 'Re-indexing started.')}>Re-index</Button>}
                  {d.status !== 'archived' && <Button variant="secondary" onClick={() => window.confirm('Archive? Its content will no longer be retrievable.') && act(() => docsApi.archive(d.id), 'Archived.')}>{d.status === 'pending_approval' ? 'Reject' : 'Archive'}</Button>}
                  <Button variant="danger" onClick={() => window.confirm('Permanently delete this document and its indexed content?') && act(() => docsApi.remove(d.id), 'Deleted.')}>Delete</Button>
                </div>
              </div>
              {editing?.id === d.id && (
                <AccessForm
                  doc={d}
                  departments={departments}
                  label={editing.mode === 'approve' ? 'Approve & index' : 'Save access'}
                  onCancel={() => setEditing(null)}
                  onSave={(vis, dep) => act(() => (editing.mode === 'approve' ? docsApi.approve(d.id, vis, dep) : docsApi.update(d.id, { visibility: vis, departmentId: dep })), editing.mode === 'approve' ? 'Indexing started.' : 'Access updated; takes effect immediately.')}
                />
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Recent ingestion jobs" className="mt-6">
        {jobs.length === 0 ? <Empty>No ingestion jobs yet.</Empty> : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500"><tr><th className="py-1">Document</th><th>Status</th><th>Stage</th><th>Chunks</th></tr></thead>
            <tbody>{jobs.map((j) => (
              <tr key={j.id} className="border-t"><td className="py-1.5">{j.document_title || '(deleted)'}</td><td><Badge tone={j.status === 'completed' ? 'green' : j.status === 'failed' ? 'red' : 'blue'}>{j.status}</Badge></td><td className="text-slate-500">{j.error || j.stage}</td><td>{j.chunks}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </Page>
  );
}
