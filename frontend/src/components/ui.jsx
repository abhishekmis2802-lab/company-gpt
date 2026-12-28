export function Button({ variant = 'primary', className = '', ...p }) {
  const styles = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300',
    secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:text-slate-400',
    danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300',
    ghost: 'text-slate-600 hover:bg-slate-100',
  };
  return (
    <button
      {...p}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    />
  );
}

export const Card = ({ title, action, children, className = '' }) => (
  <section className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm ${className}`}>
    {(title || action) && (
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
    )}
    {children}
  </section>
);

const TONES = {
  green: 'bg-green-100 text-green-800',
  yellow: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
  blue: 'bg-blue-100 text-blue-800',
  gray: 'bg-slate-100 text-slate-700',
};
export const Badge = ({ tone = 'gray', children }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>
);

export const Spinner = ({ label = 'Loading' }) => (
  <div role="status" className="flex items-center gap-2 text-sm text-slate-500">
    <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-600" />
    {label}…
  </div>
);

export const ErrorBox = ({ message }) =>
  message ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{message}</div> : null;

export const Empty = ({ children }) => <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</div>;

export const Field = ({ label, children }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium text-slate-700">{label}</span>
    {children}
  </label>
);
export const inputCls = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500';

export const Stat = ({ label, value }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="text-sm text-slate-500">{label}</div>
    <div className="mt-1 text-2xl font-semibold">{value ?? '—'}</div>
  </div>
);

export const STATUS_TONE = { indexed: 'green', processing: 'blue', pending_approval: 'yellow', uploaded: 'gray', failed: 'red', archived: 'gray' };
export const STATUS_LABEL = { indexed: 'Indexed', processing: 'Processing', pending_approval: 'Pending approval', uploaded: 'Uploaded', failed: 'Failed', archived: 'Archived' };
export const ROLE_LABEL = { customer: 'Customer', employee: 'Employee', manager: 'Department Manager', hr: 'HR', admin: 'Administrator' };
