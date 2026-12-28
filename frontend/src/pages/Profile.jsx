import { useAuth } from '../context/AuthContext.jsx';
import { Page } from '../components/Layout.jsx';
import { Card, ROLE_LABEL } from '../components/ui.jsx';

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
      <Card className="max-w-lg">
        <dl className="divide-y">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between py-2 text-sm"><dt className="text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
          ))}
        </dl>
      </Card>
    </Page>
  );
}
