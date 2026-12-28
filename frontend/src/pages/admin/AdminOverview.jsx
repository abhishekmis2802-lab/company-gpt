import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi, errorMessage } from '../../services/api.js';
import { Page } from '../../components/Layout.jsx';
import { Card, ErrorBox, Spinner, Stat } from '../../components/ui.jsx';

export default function AdminOverview() {
  const [a, setA] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { adminApi.analytics(30).then(setA).catch((e) => setError(errorMessage(e))); }, []);

  return (
    <Page title="Admin overview" subtitle="Live figures from recorded usage (last 30 days where noted).">
      <ErrorBox message={error} />
      {!a && !error && <Spinner />}
      {a && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label="Total users" value={a.totals.users} />
            <Stat label="Total documents" value={a.totals.documents} />
            <Stat label="Indexed documents" value={a.totals.indexed_documents} />
            <Stat label="Conversations" value={a.totals.conversations} />
            <Stat label="Questions (30d)" value={a.daily.reduce((s, d) => s + d.questions, 0)} />
            <Stat label="Daily active users" value={a.active.dau} />
            <Stat label="Monthly active users" value={a.active.mau} />
            <Stat label="Unanswered (30d)" value={a.unansweredQuestions} />
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <Card title="Documents"><p className="mb-3 text-sm text-slate-500">Upload, approve, assign access and re-index.</p><Link className="text-sm text-brand-600 hover:underline" to="/admin/documents">Manage documents →</Link></Card>
            <Card title="Users & roles"><p className="mb-3 text-sm text-slate-500">Create users, assign roles and departments.</p><Link className="text-sm text-brand-600 hover:underline" to="/admin/users">Manage users →</Link></Card>
            <Card title="Analytics"><p className="mb-3 text-sm text-slate-500">Usage, tokens, feedback and trends.</p><Link className="text-sm text-brand-600 hover:underline" to="/admin/analytics">View analytics →</Link></Card>
          </div>
        </>
      )}
    </Page>
  );
}
