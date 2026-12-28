import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { chatApi, errorMessage } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Page } from '../components/Layout.jsx';
import { Card, Empty, ErrorBox, Spinner } from '../components/ui.jsx';

// Generic starter prompts (not company facts); answers always come from your indexed documents.
const STARTERS = [
  'What is the process for requesting leave?',
  'How do I submit an expense claim?',
  'Who should I contact for IT support?',
  'Summarise the onboarding checklist.',
];

export default function Dashboard() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [recent, setRecent] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => { chatApi.history().then((d) => setRecent(d.items.slice(0, 5))).catch((e) => setError(errorMessage(e))); }, []);

  const ask = (text) => nav('/chat', { state: { prefill: text } });

  return (
    <Page title={`Welcome, ${user.name.split(' ')[0]}`} subtitle="Search the company knowledge base or continue a conversation.">
      <div className="grid gap-5 md:grid-cols-3">
        <Card title="Search the knowledge base" className="md:col-span-3">
          <form onSubmit={(e) => { e.preventDefault(); q.trim() && ask(q.trim()); }} className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question about company policies and documents…" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Question" />
            <button className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">Ask</button>
          </form>
        </Card>
        <Card title="Suggested questions" className="md:col-span-1">
          <ul className="space-y-2">
            {STARTERS.map((s) => (
              <li key={s}><button onClick={() => ask(s)} className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-slate-50">{s}</button></li>
            ))}
          </ul>
        </Card>
        <Card title="Recent conversations" className="md:col-span-2" action={<Link className="text-sm text-brand-600 hover:underline" to="/history">View all</Link>}>
          <ErrorBox message={error} />
          {!recent && !error && <Spinner />}
          {recent?.length === 0 && <Empty>No conversations yet. Ask your first question above.</Empty>}
          <ul className="divide-y">
            {recent?.map((c) => (
              <li key={c.id}><Link to={`/chat/${c.id}`} className="flex justify-between py-2 text-sm hover:text-brand-600"><span className="truncate">{c.title}</span><span className="ml-3 shrink-0 text-xs text-slate-400">{new Date(c.updated_at).toLocaleDateString()}</span></Link></li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
