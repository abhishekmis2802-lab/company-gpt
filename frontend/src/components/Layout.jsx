import { useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isAdmin, isStaff, useAuth } from '../context/AuthContext.jsx';
import { ROLE_LABEL, Spinner } from './ui.jsx';

export function ProtectedRoute({ admin = false, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-8"><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace />;
  if (admin && !isAdmin(user)) return <Navigate to="/" replace />; // UX only; the API enforces permissions
  // Temporary password issued by an administrator: the user must choose their own first.
  if (user.mustChangePassword && location.pathname !== '/profile') return <Navigate to="/profile" replace />;
  return children;
}

const link = ({ isActive }) =>
  `block rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100'}`;

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);

  const items = [
    ...(isStaff(user) ? [['/dashboard', 'Dashboard']] : []),
    ['/chat', 'Chat'],
    ['/history', 'Chat history'],
    ['/profile', 'Profile'],
  ];
  const adminItems = [
    ['/admin', 'Admin overview'],
    ['/admin/documents', 'Documents'],
    ['/admin/users', 'Users & roles'],
    ['/admin/analytics', 'Analytics'],
    ['/admin/settings', 'Settings & audit'],
  ];

  const menu = (
    <nav className="space-y-1" onClick={() => setOpen(false)}>
      {items.map(([to, label]) => <NavLink key={to} to={to} className={link}>{label}</NavLink>)}
      {isAdmin(user) && (
        <>
          <div className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">Administration</div>
          {adminItems.map(([to, label]) => <NavLink key={to} to={to} end={to === '/admin'} className={link}>{label}</NavLink>)}
        </>
      )}
    </nav>
  );

  return (
    <div className="flex h-screen flex-col md:flex-row">
      <header className="flex items-center justify-between border-b bg-white px-4 py-3 md:hidden">
        <img src="/logo.png" alt="Linear-AmpTech" className="h-9 w-auto" />
        <button aria-label="Toggle menu" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-2 hover:bg-slate-100">☰</button>
      </header>
      <aside className={`${open ? 'block' : 'hidden'} w-full shrink-0 overflow-y-auto border-r bg-white p-4 md:block md:w-60`}>
        <div className="mb-5 hidden md:block"><img src="/logo.png" alt="Linear-AmpTech" className="h-auto w-full max-w-[11rem]" /></div>
        {menu}
        <div className="mt-6 border-t pt-4 text-sm">
          <div className="font-medium">{user.name}</div>
          <div className="text-xs text-slate-500">{ROLE_LABEL[user.role]}{user.department ? ` · ${user.department}` : ''}</div>
          <button onClick={async () => { await logout(); nav('/login'); }} className="mt-2 text-sm text-brand-600 hover:underline">Sign out</button>
        </div>
      </aside>
      <main className="min-h-0 flex-1 overflow-y-auto"><Outlet /></main>
    </div>
  );
}

export const Page = ({ title, subtitle, children, action }) => (
  <div className="mx-auto max-w-6xl p-4 md:p-8">
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
);
