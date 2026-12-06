import { useEffect, useMemo, useRef, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { ROLE, api, ballTone, fmtBall, fmtHours, go, qs, useApi } from '../lib';
import { Bar as PctBar, Button, Card, ErrorBox, Loading, PageHeader, cx } from '../components/ui';
import DataTable from '../components/DataTable';

const select = 'rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none';

const COLUMNS = [
  {
    key: 'full_name', label: 'Xodim', sort: (r) => r.full_name,
    render: (r) => (
      <div className="min-w-[160px]">
        <p className="font-medium text-ink">{r.full_name}</p>
        <p className="text-[12.5px] text-soft">{ROLE[r.role] || r.role}</p>
      </div>
    ),
    csv: (r) => `${r.full_name} (${ROLE[r.role] || r.role})`,
  },
  { key: 'department', label: "Bo'lim", render: (r) => r.department || <span className="text-faint">—</span> },
  { key: 'stages', label: 'Bosqich', align: 'right' },
  { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 50 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
  { key: 'late', label: 'Kechikkan', align: 'right', render: (r) => (r.late ? <span className="font-medium text-bad">{r.late}</span> : 0) },
  { key: 'late_h', label: 'Kechikish', align: 'right', render: (r) => (r.late_h ? fmtHours(r.late_h) : '—'), csv: (r) => Math.round(r.late_h * 10) / 10 },
  { key: 'checklist_pct', label: 'Checklist', render: (r) => <PctBar pct={r.checklist_pct} tone={r.checklist_pct !== null && r.checklist_pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.checklist_pct ?? '' },
  { key: 'trello', label: 'Trello ball', align: 'right', render: (r) => <span className={ballTone(r.trello)}>{fmtBall(r.trello)}</span> },
  { key: 'checklist', label: 'Checklist ball', align: 'right', render: (r) => <span className={ballTone(r.checklist)}>{fmtBall(r.checklist)}</span> },
  { key: 'vazifa', label: 'Vazifa ball', align: 'right', render: (r) => <span className={ballTone(r.vazifa)}>{fmtBall(r.vazifa)}</span> },
  { key: 'total', label: 'Jami ball', align: 'right', render: (r) => <span className={cx('font-semibold', ballTone(r.total))}>{fmtBall(r.total)}</span> },
  { key: 'open_now', label: 'Hozir ochiq', align: 'right', render: (r) => (r.late_now ? <span className="font-medium text-bad">{r.open_now} ({r.late_now} kech)</span> : r.open_now) },
];

export default function Employees({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/employees?${qs(period)}`);
  const [dept, setDept] = useState('');
  const [role, setRole] = useState('');
  const [adding, setAdding] = useState(false);

  const rows = useMemo(
    () => (data?.rows || []).filter((r) => (!dept || String(r.department_id ?? 'none') === dept) && (!role || r.role === role)),
    [data, dept, role]
  );
  const depts = useMemo(() => {
    const m = new Map();
    for (const r of data?.rows || []) m.set(String(r.department_id ?? 'none'), r.department || "Bo'limsiz");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'uz'));
  }, [data]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  return (
    <div className={cx(loading && 'opacity-60')}>
      <PageHeader
        title="Xodimlar"
        sub="Davrdagi bosqichlar, kechikish va uchala botdan kelgan ball. Qatorni bosing — xodimning batafsil sahifasi."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus size={15} aria-hidden /> Xodim qo'shish
          </Button>
        }
      />
      <Card pad={false}>
        <DataTable
          columns={COLUMNS}
          rows={rows}
          initialSort={{ key: 'total', dir: 1 }}
          exportName={`xodimlar_${period.from}_${period.to}`}
          onRowClick={(r) => go(`employees/${r.id}`)}
          rowTone={(r) => (r.late_now ? 'bad' : null)}
          toolbar={
            <>
              <select className={select} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Bo'lim">
                <option value="">Barcha bo'limlar</option>
                {depts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              <select className={select} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Rol">
                <option value="">Barcha rollar</option>
                {Object.entries(ROLE).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </>
          }
        />
      </Card>
      {adding && <AddEmployee onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </div>
  );
}

function AddEmployee({ onClose, onSaved }) {
  const ref = useRef(null);
  const [deps, setDeps] = useState([]);
  const [brigades, setBrigades] = useState([]);
  const [form, setForm] = useState({ full_name: '', phone_number: '', role: 'worker', department_id: '', brigade_id: '', trello_or_gmail: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    api('/api/employees/departments').then(setDeps).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    setBrigades([]);
    if (form.department_id) api(`/api/employees/brigades?department_id=${form.department_id}`).then(setBrigades).catch(() => {});
  }, [form.department_id]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value, ...(k === 'department_id' ? { brigade_id: '' } : {}) });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/employees', { method: 'POST', body: JSON.stringify(form) });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const field = 'mt-1.5 w-full rounded-lg border border-line bg-sunken px-3 py-2 text-[14px] text-ink focus:border-brand focus:outline-none';
  const label = 'block text-[13px] font-medium text-soft';

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(480px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <form onSubmit={submit}>
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-[16px] font-semibold">Yangi xodim</h2>
          <button type="button" onClick={() => ref.current.close()} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
        </header>
        <div className="space-y-4 px-5 py-4">
          <label className={label}>Ism-familiya<input required value={form.full_name} onChange={set('full_name')} className={field} /></label>
          <label className={label}>Telefon<input value={form.phone_number} onChange={set('phone_number')} placeholder="+998901234567" className={field} /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>Rol
              <select value={form.role} onChange={set('role')} className={field}>
                {['worker', 'brigadier', 'seller', 'observer', 'supervisor', 'admin'].map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}
              </select>
            </label>
            <label className={label}>Bo'lim
              <select value={form.department_id} onChange={set('department_id')} className={field}>
                <option value="">Bo'limsiz</option>
                {deps.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          </div>
          {brigades.length > 0 && (
            <label className={label}>Brigada
              <select value={form.brigade_id} onChange={set('brigade_id')} className={field}>
                <option value="">Tanlanmagan</option>
                {brigades.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
          )}
          <label className={label}>Trello username yoki Gmail
            <input value={form.trello_or_gmail} onChange={set('trello_or_gmail')} className={field} />
            <span className="mt-1 block text-[12px] font-normal text-faint">Trello'da kartaga qo'shilganini bot shu orqali taniydi.</span>
          </label>
          {error && <p className="text-[13px] text-bad" role="alert">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <Button type="button" onClick={() => ref.current.close()}>Bekor qilish</Button>
          <Button variant="primary" disabled={busy}>Xodimni saqlash</Button>
        </footer>
      </form>
    </dialog>
  );
}
