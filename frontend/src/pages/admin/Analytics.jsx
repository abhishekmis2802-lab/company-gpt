import { useEffect, useState } from 'react';
import { adminApi, errorMessage } from '../../services/api.js';
import { Page } from '../../components/Layout.jsx';
import { Card, Empty, ErrorBox, Spinner, Stat } from '../../components/ui.jsx';

function Bars({ rows, label, value, color = 'bg-brand-500' }) {
  const max = Math.max(1, ...rows.map((r) => r[value]));
  if (!rows.length) return <Empty>No data in this period.</Empty>;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r[label]} className="flex items-center gap-2 text-sm">
          <span className="w-28 shrink-0 truncate text-slate-600">{r[label]}</span>
          <div className="h-4 flex-1 rounded bg-slate-100"><div className={`h-4 rounded ${color}`} style={{ width: `${(r[value] / max) * 100}%` }} /></div>
          <span className="w-10 text-right tabular-nums">{r[value]}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Analytics() {
  const [days, setDays] = useState(30);
  const [a, setA] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setA(null); setError('');
    adminApi.analytics(days).then(setA).catch((e) => setError(errorMessage(e)));
  }, [days]);

  return (
    <Page
      title="Analytics"
      subtitle="Aggregated from recorded usage. Individual conversations are never shown here."
      action={
        <select aria-label="Date range" value={days} onChange={(e) => setDays(Number(e.target.value))} className="rounded-lg border px-3 py-2 text-sm">
          {[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      }
    >
      <ErrorBox message={error} />
      {!a && !error && <Spinner />}
      {a && (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Stat label="Questions" value={a.daily.reduce((s, d) => s + d.questions, 0)} />
            <Stat label="Unanswered" value={a.unansweredQuestions} />
            <Stat label="API errors" value={a.apiErrors} />
            <Stat label="Avg response (ms)" value={a.usage.avg_latency_ms} />
            <Stat label="Input tokens" value={a.usage.input_tokens.toLocaleString()} />
            <Stat label="Output tokens" value={a.usage.output_tokens.toLocaleString()} />
            <Stat label="👍 Helpful" value={a.feedback.helpful} />
            <Stat label="👎 Not helpful" value={a.feedback.unhelpful} />
          </div>
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <Card title="Questions per day"><Bars rows={a.daily} label="day" value="questions" /></Card>
            <Card title="Active users per day"><Bars rows={a.daily} label="day" value="active_users" color="bg-emerald-500" /></Card>
            <Card title="Questions by department"><Bars rows={a.questionsByDepartment} label="department" value="questions" color="bg-violet-500" /></Card>
            <Card title="Usage by role (customer vs staff)"><Bars rows={a.questionsByRole} label="role" value="questions" color="bg-amber-500" /></Card>
          </div>
          <p className="mt-4 text-xs text-slate-500">Token counts are provider-reported. Free-tier usage is limited by requests per minute/day; watch “API errors” for rate-limit pressure.</p>
        </>
      )}
    </Page>
  );
}
