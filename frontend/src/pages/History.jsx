import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { chatApi, errorMessage } from '../services/api.js';
import { Page } from '../components/Layout.jsx';
import { Button, Card, Empty, ErrorBox, Spinner } from '../components/ui.jsx';

export default function History() {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    chatApi.history(page).then(setData).catch((e) => setError(errorMessage(e)));
  }, [page]);
  useEffect(load, [load]);

  const remove = async (id) => {
    if (!window.confirm('Delete this conversation permanently?')) return;
    try { await chatApi.remove(id); load(); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <Page title="Chat history" subtitle="Only you can see your conversations.">
      <ErrorBox message={error} />
      {!data && !error && <Spinner />}
      {data && (
        <Card>
          {data.items.length === 0 ? <Empty>You have no conversations yet.</Empty> : (
            <ul className="divide-y">
              {data.items.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <Link to={`/chat/${c.id}`} className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium hover:text-brand-600">{c.title}</div>
                    <div className="text-xs text-slate-400">{new Date(c.updated_at).toLocaleString()}</div>
                  </Link>
                  <Button variant="ghost" onClick={() => remove(c.id)}>Delete</Button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
            <span>{data.total} conversation{data.total === 1 ? '' : 's'}</span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        </Card>
      )}
    </Page>
  );
}
