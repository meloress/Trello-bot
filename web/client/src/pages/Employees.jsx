import { useEffect, useMemo, useRef, useState } from 'react';
import { BellOff, Link2Off, UserPlus, X } from 'lucide-react';
import { Bar as RBar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ROLE, api, ballTone, fmtBall, fmtPct, go, qs, useApi } from '../lib';
import { Bar as PctBar, Button, Card, ErrorBox, Loading, Metric, PageHeader, Segmented, cx } from '../components/ui';
import DataTable from '../components/DataTable';

const select = 'rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none';
const FIELD = ['worker', 'brigadier'];
const GROUPS = [
  { id: 'field', label: 'Ishchi va brigadirlar', test: (r) => FIELD.includes(r.role) },
  { id: 'sales', label: 'Sotuvchilar', test: (r) => r.role === 'seller' },
  { id: 'lead', label: 'Rahbariyat', test: (r) => ['admin', 'supervisor', 'observer'].includes(r.role) },
  { id: 'all', label: 'Hammasi', test: () => true },
];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const nameWidth = () => (window.innerWidth < 640 ? 112 : 170); // telefonda grafikka joy qolsin

export function Avatar({ name, size = 34 }) {
  const initials = (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand/10 font-semibold text-brand"
      style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
      {initials}
    </span>
  );
}

/** Ulanish belgisi: Trello (ish ballga tushishi uchun) va Telegram (bot xabarlari uchun). */
export function Links({ r }) {
  return (
    <>
      {!r.has_trello && (
        <span title="Trello akkaunti bog'lanmagan — Trello'dagi ishi hisoblanmaydi" className="inline-flex items-center text-warn">
          <Link2Off size={13} aria-hidden /><span className="sr-only">Trello bog'lanmagan</span>
        </span>
      )}
      {!r.has_telegram && (
        <span title="Telegram ulanmagan — bot xabarlari yetib bormaydi" className="inline-flex items-center text-warn">
          <BellOff size={13} aria-hidden /><span className="sr-only">Telegram ulanmagan</span>
        </span>
      )}
    </>
  );
}

const COLUMNS = [
  {
    key: 'full_name', label: 'Xodim', sort: (r) => r.full_name, csv: (r) => `${r.full_name} (${ROLE[r.role] || r.role})`,
    render: (r) => (
      <div className="flex min-w-[190px] items-center gap-2.5">
        <Avatar name={r.full_name} />
        <div>
          <p className="flex items-center gap-1.5 font-medium text-ink">{r.full_name}<Links r={r} /></p>
          <p className="text-[12.5px] text-soft">{ROLE[r.role] || r.role}</p>
        </div>
      </div>
    ),
  },
  { key: 'department', label: "Bo'lim", render: (r) => r.department || <span className="text-faint">—</span> },
  {
    key: 'op', label: "Zakaz bosqichlari rejada", sort: (r) => r.order_stages?.on_time_pct ?? null,
    csv: (r) => (r.order_stages?.done ? `${r.order_stages.on_time_pct}% (${r.order_stages.done} bosqich, ${r.order_stages.late} kech)` : ''),
    render: (r) => (r.order_stages?.done ? (
      <div>
        <PctBar pct={r.order_stages.on_time_pct} tone={r.order_stages.on_time_pct < 60 ? 'bad' : 'good'} />
        <p className="text-[12px] text-faint">{r.order_stages.done} bosqich{r.order_stages.late ? <span className="text-bad"> · {r.order_stages.late} kech</span> : ''}</p>
      </div>
    ) : <span className="text-faint">—</span>),
  },
  {
    key: 'on', label: "Hozir qo'lida", align: 'right', sort: (r) => r.order_stages?.now ?? null,
    csv: (r) => (r.order_stages ? `${r.order_stages.now} (${r.order_stages.now_late} kech)` : ''),
    render: (r) => (r.order_stages?.now ? (
      <span className={r.order_stages.now_late ? 'font-medium text-bad' : ''}>{r.order_stages.now}{r.order_stages.now_late ? ` (${r.order_stages.now_late} kech)` : ''}</span>
    ) : <span className="text-faint">—</span>),
  },
  {
    key: 'checklist_pct', label: 'Checklist', csv: (r) => r.checklist_pct ?? '',
    render: (r) => <PctBar pct={r.checklist_pct} tone={r.checklist_pct !== null && r.checklist_pct < 70 ? 'bad' : 'good'} />,
  },
  {
    key: 'src', label: 'Ball manbalari', sort: (r) => r.trello + r.checklist + r.vazifa,
    csv: (r) => `Trello ${r.trello}; Checklist ${r.checklist}; Vazifa ${r.vazifa}`,
    render: (r) => {
      const parts = [['Trello', r.trello], ['Checklist', r.checklist], ['Vazifa', r.vazifa]].filter(([, v]) => v);
      return parts.length ? (
        <span className="text-[12.5px] text-soft">{parts.map(([k, v], i) => (
          <span key={k}>{i ? ' · ' : ''}{k} <span className={cx('num font-medium', ballTone(v))}>{fmtBall(v)}</span></span>
        ))}</span>
      ) : <span className="text-faint">—</span>;
    },
  },
  {
    key: 'total', label: 'Jami ball', align: 'right', csv: (r) => r.total,
    render: (r) => (
      <div>
        <p className={cx('font-semibold', ballTone(r.total))}>{fmtBall(r.total)}</p>
        <p className="text-[11.5px] font-normal text-faint">oldin {fmtBall(r.prev_total ?? 0)}</p>
      </div>
    ),
  },
];

/** Ball reytingi: faqat balli bor xodimlar, eng ko'p yo'qotgan tepada. Rang + yozuv (ishora bilan). */
function BallRanking({ rows }) {
  const data = rows.filter((r) => r.total).sort((a, b) => a.total - b.total).map((r) => ({ id: r.id, name: r.full_name, total: r.total }));
  if (!data.length) return <p className="py-10 text-center text-[13.5px] text-faint">Bu davrda ball yozilmagan.</p>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(140, data.length * 38 + 30)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke="var(--grid)" />
        <XAxis type="number" stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => fmtBall(v)}
          tickCount={5} domain={[(min) => Math.min(0, Math.floor((min * 1.45) / 5) * 5), (max) => Math.max(0, Math.ceil((max * 1.3) / 5) * 5)]} />
        <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={nameWidth()} />
        <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
          content={({ active, payload }) => active && payload?.length ? (
            <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
              <p className="font-medium text-ink">{payload[0].payload.name}</p>
              <p className="text-soft">Jami ball: <span className="num font-medium text-ink">{fmtBall(payload[0].payload.total)}</span></p>
            </div>
          ) : null} />
        <RBar dataKey="total" radius={4} maxBarSize={20} onClick={(d) => go(`employees/${d.id}`)} cursor="pointer">
          {data.map((d) => <Cell key={d.id} fill={d.total < 0 ? 'var(--st-bad)' : 'var(--st-good)'} />)}
          <LabelList dataKey="total" content={({ x, y, width, height, value }) => (
            <text x={value < 0 ? Math.min(x, x + width) - 6 : Math.max(x, x + width) + 6} y={y + height / 2} dy={4} textAnchor={value < 0 ? 'end' : 'start'}
              fontSize={12} fill="var(--axis)">{fmtBall(value)}</text>
          )} />
        </RBar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Zakaz bosqichlari: kim nechta bosqich tugatgan, nechtasi rejada / kech, hozir qo'lida nechta. */
function StageLoad({ rows }) {
  const data = rows.filter((r) => r.order_stages && (r.order_stages.done || r.order_stages.now))
    .sort((a, b) => (b.order_stages.done + b.order_stages.now) - (a.order_stages.done + a.order_stages.now))
    .map((r) => ({ id: r.id, name: r.full_name, ontime: r.order_stages.done - r.order_stages.late, late: r.order_stages.late, now: r.order_stages.now }));
  if (!data.length) return <p className="py-10 text-center text-[13.5px] text-faint">Bu davrda bot tahlilida xodimga bog'langan bosqich yo'q.</p>;
  const series = [
    { key: 'ontime', label: 'Rejada tugatgan', color: 'var(--st-good)' },
    { key: 'late', label: 'Kech tugatgan', color: 'var(--st-bad)' },
    { key: 'now', label: "Hozir qo'lida", color: 'var(--st-info)' },
  ];
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-soft">
        {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</li>)}
      </ul>
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 42 + 30)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" allowDecimals={false} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={nameWidth()} />
          <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                <p className="mb-1 font-medium text-ink">{payload[0].payload.name}</p>
                {series.map((s) => <p key={s.key} className="flex justify-between gap-4 text-soft"><span>{s.label}</span><span className="num font-medium text-ink">{payload[0].payload[s.key]}</span></p>)}
              </div>
            ) : null} />
          {series.map((s) => <RBar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke="rgb(var(--panel))" strokeWidth={1} maxBarSize={22} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Readiness({ rows }) {
  const noTrello = rows.filter((r) => !r.has_trello && [...FIELD, 'seller'].includes(r.role));
  const noTg = rows.filter((r) => !r.has_telegram);
  if (!noTrello.length && !noTg.length) return null;
  const chip = (r) => (
    <button key={r.id} onClick={() => go(`employees/${r.id}`)} className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-[12.5px] text-ink hover:border-brand/50">
      {r.full_name}
    </button>
  );
  return (
    <section className="rounded-card border border-warn/40 bg-warn/[0.06] px-5 py-4">
      <h2 className="text-[15px] font-semibold text-ink">Ma'lumot to'liq emas — statistika shu xodimlarda kam ko'rsatadi</h2>
      {noTrello.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><Link2Off size={14} className="shrink-0 text-warn" aria-hidden />
            Trello akkaunti bog'lanmagan ({noTrello.length}): kartaga qo'shilsa ham bot ularni tanimaydi, ishi ballga tushmaydi</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{noTrello.map(chip)}</div>
        </div>
      )}
      {noTg.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><BellOff size={14} className="shrink-0 text-warn" aria-hidden />
            Telegram ulanmagan ({noTg.length}): botda ro'yxatdan o'tmagan, xabarlar yetib bormaydi</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{noTg.map(chip)}</div>
        </div>
      )}
    </section>
  );
}

export default function Employees({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/employees?${qs(period)}`);
  const [group, setGroup] = useState('field');
  const [dept, setDept] = useState('');
  const [adding, setAdding] = useState(false);

  const all = data?.rows || [];
  const rows = useMemo(() => {
    const g = GROUPS.find((x) => x.id === group);
    return all.filter((r) => g.test(r) && (!dept || String(r.department_id ?? 'none') === dept));
  }, [all, group, dept]);
  const depts = useMemo(() => {
    const m = new Map();
    for (const r of all) m.set(String(r.department_id ?? 'none'), r.department || "Bo'limsiz");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'uz'));
  }, [all]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const field = all.filter((r) => FIELD.includes(r.role));
  const os = rows.map((r) => r.order_stages).filter(Boolean);
  const done = os.reduce((t, o) => t + o.done, 0);
  const late = os.reduce((t, o) => t + o.late, 0);
  const scored = os.reduce((t, o) => t + o.scored, 0);
  const total = rows.reduce((t, r) => t + r.total, 0);
  const prevTotal = rows.reduce((t, r) => t + (r.prev_total || 0), 0);
  const prevAny = rows.some((r) => r.prev_penalties || r.prev_total);
  const cl = rows.filter((r) => r.checklist_asked);
  const clPct = pct(cl.reduce((t, r) => t + r.checklist_answered, 0), cl.reduce((t, r) => t + r.checklist_asked, 0));
  const roleCount = (roles) => all.filter((r) => roles.includes(r.role)).length;
  const onPlan = pct(scored - late, scored);

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader
        title="Xodimlar"
        sub="Har bir xodim: zakaz bosqichlari (bot tahlili), checklist intizomi va uchala botdan kelgan ball"
        actions={<Button variant="primary" onClick={() => setAdding(true)}><UserPlus size={15} aria-hidden /> Xodim qo'shish</Button>}
      />

      <Readiness rows={all} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Faol xodimlar" value={all.length}
          sub={`${roleCount(FIELD)} ishchi va brigadir · ${roleCount(['seller'])} sotuvchi · ${roleCount(['admin', 'supervisor', 'observer'])} rahbariyat`} />
        <Metric label="Jarimasiz ishlaganlar" value={`${field.filter((r) => r.total >= 0).length} / ${field.length}`}
          sub="ishchi va brigadirlardan, tanlangan davrda" tone={field.some((r) => r.total < 0) ? null : 'good'} />
        <Metric label="Zakaz bosqichlari rejada" value={fmtPct(onPlan)}
          sub={data.orders_ready ? `${done} bosqich tugatildi · ${late} tasi kech` : "bot tahlili hali yig'ilmagan"}
          tone={onPlan !== null && onPlan < 60 ? 'bad' : null} />
        <Metric label="Jami ball" value={fmtBall(total)} sub={`${rows.filter((r) => r.total < 0).length} xodimda jarima · checklist ${fmtPct(clPct)}`}
          tone={total < 0 ? 'bad' : total > 0 ? 'good' : null}
          delta={{ cur: Math.round(total * 100) / 100, prev: prevAny ? Math.round(prevTotal * 100) / 100 : null, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Zakaz bosqichlari: kim qanday ishlayapti" hint="Davrda tugatgan bosqichlari rejaga nisbatan va hozir qo'lidagilari (bot tahlili)">
          <StageLoad rows={rows} />
        </Card>
        <Card title="Ball reytingi" hint="Davrdagi jami ball — eng ko'p yo'qotgan tepada. Bosing — xodim sahifasi">
          <BallRanking rows={rows} />
        </Card>
      </div>

      <Card pad={false}>
        <DataTable
          columns={COLUMNS}
          rows={rows}
          initialSort={{ key: 'total', dir: 1 }}
          exportName={`xodimlar_${period.from}_${period.to}`}
          onRowClick={(r) => go(`employees/${r.id}`)}
          rowTone={(r) => (r.order_stages?.now_late || r.late_now ? 'bad' : null)}
          toolbar={
            <>
              <Segmented label="Guruh" value={group} onChange={setGroup} options={GROUPS.map((g) => ({ id: g.id, label: `${g.label} (${all.filter(g.test).length})` }))} />
              <select className={select} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Bo'lim">
                <option value="">Barcha bo'limlar</option>
                {depts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </>
          }
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        "Zakaz bosqichlari" — botning ertalabki zakaz tahlilida shu xodim "Kim" deb yozilgan bosqichlar (zakaz rasmlaridagi bilan bir xil).
        "Rejada" — tugatgan bosqichlarining rejadagi sanagacha yopilgan ulushi. Ball — Trello, Checklist va Vazifa botlari yozgan jarima va bonuslar.
      </p>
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
