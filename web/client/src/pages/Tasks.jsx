import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Clock, Plus, X, XCircle } from 'lucide-react';
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { VAZIFA_STATUS, ballTone, can, fmtBall, fmtDay, fmtDt, fmtHours, fmtNum, fmtPct, qs, runningSum, useApi, useDetail } from '../lib';
import { Bar as PctBar, Button, Card, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx, Empty } from '../components/ui';
import DataTable from '../components/DataTable';
import CancelPenalty from '../components/CancelPenalty';
import { fillDays } from '../components/charts';
import { Avatar } from './Employees';
import { NewTaskDialog, TaskControls } from './VazifaManage';

const nf = new Intl.NumberFormat('uz-UZ');
const fmtSum = (v) => (v ? `${nf.format(v).replace(/,/g, ' ')} so'm` : '—');
const one = (s) => (s || '').replace(/\s+/g, ' ').trim();
const nameWidth = () => (window.innerWidth < 640 ? 104 : 150);

const FILTERS = [
  { id: 'open', label: 'Ochiq', test: (t) => t.open },
  { id: 'overdue', label: "Muddati o'tgan", test: (t) => t.overdue },
  { id: 'review', label: 'Tekshiruvda', test: (t) => t.status === 'review' },
  { id: 'refused', label: 'Rad etilgan', test: (t) => t.status === 'refused' },
  { id: 'done', label: 'Yopilgan', test: (t) => t.status === 'done' },
  { id: 'all', label: 'Hammasi', test: () => true },
];

const EVENT = {
  created: 'Vazifa berildi', delivered: 'Ijrochiga yetib bordi', accepted: 'Qabul qildi',
  auto_accepted: "Avtomatik qabul (rad etish vaqti o'tdi)", refused: 'Rad etdi', reassigned: 'Boshqaga berildi',
  delegated: 'Ishchiga berildi', review: 'Bajarildi deb yubordi', returned: 'Qaytarildi (qayta ishlash)',
  done: 'Qabul qilindi, yopildi', cancelled: 'Bekor qilindi', deadline_changed: "Muddat o'zgardi",
  overdue: "Muddati o'tdi", penalty_cancelled: 'Jarima bekor qilindi',
};

export function TaskState({ t }) {
  if (t.overdue) return <Status tone="bad">{fmtHours(t.overdue_hours)} kechikmoqda</Status>;
  if (t.status === 'review') return <Status tone={t.review_stale ? 'warn' : null}><Camera size={13} aria-hidden /> Tekshiruvda{t.review_wait_h ? ` · ${fmtHours(t.review_wait_h)}` : ''}</Status>;
  if (t.status === 'refused') return <Status tone="warn"><XCircle size={13} aria-hidden /> Rad etildi — qaror kutilmoqda</Status>;
  if (t.status === 'done') return t.late ? <Status tone="bad">Yopildi · {fmtHours(t.late_hours)} kech</Status> : <Status tone="good">O'z vaqtida yopildi</Status>;
  if (t.status === 'cancelled') return <Status>Bekor qilindi</Status>;
  return <Status><Clock size={13} aria-hidden /> {VAZIFA_STATUS[t.status]}</Status>;
}

const activeNames = (t) => t.assignees.filter((a) => !a.removed_at).map((a) => a.name);

/** Hozir rahbar aralashishi kerak bo'lganlar (botning "Diqqat" ro'yxati bilan bir xil). */
function Attention({ rows, reviewHours, onOpen }) {
  if (!rows.length) return null;
  const why = {
    overdue: (t) => `muddati ${fmtHours(t.overdue_hours)} oldin o'tgan · ijrochi: ${activeNames(t).join(', ') || '—'}`,
    refused: (t) => {
      const r = [...t.assignees].reverse().find((a) => a.refused_at);
      return `${r ? `${r.name} rad etdi${r.refuse_reason ? `: «${one(r.refuse_reason)}»` : ''}` : 'rad etildi'} — ${t.creator} qaror qilishi kerak`;
    },
    review: (t) => `${fmtHours(t.review_wait_h)}dan beri ${t.creator} tekshirishini kutyapti (eslatma ${reviewHours} soatdan keyin)`,
  };
  const Icon = { overdue: AlertTriangle, refused: XCircle, review: Camera };
  return (
    <Card title={`Diqqat talab qiladi (${rows.length})`} hint="Muddati o'tganlar, rad etilib qaror kutayotganlar va uzoq tekshiruvda yotganlar" pad={false}>
      <ul className="divide-y divide-line">
        {rows.map((t) => {
          const I = Icon[t.reason];
          return (
            <li key={`${t.reason}-${t.id}`}>
              <button onClick={() => onOpen(t)} className="grid w-full grid-cols-[auto_1fr] gap-x-3 px-5 py-3 text-left hover:bg-sunken/70">
                <I size={16} className={cx('mt-0.5', t.reason === 'overdue' ? 'text-bad' : 'text-warn')} aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-ink">#{t.id} {one(t.title)}</span>
                  <span className="block text-[12.5px] text-soft">{why[t.reason](t)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Ijrochilar: berilgan vazifalari qanday yopilgan va hozir qo'lidagilar. */
function PeopleLoad({ rows }) {
  const data = rows.filter((p) => p.given || p.open).map((p) => ({
    name: p.name, ontime: p.on_time, late: p.late, open: p.open - p.overdue, overdue: p.overdue,
  })).sort((a, b) => (b.ontime + b.late + b.open + b.overdue) - (a.ontime + a.late + a.open + a.overdue));
  if (!data.length) return <Empty>Bu davrda ijrochiga berilgan vazifa yo'q.</Empty>;
  const series = [
    { key: 'ontime', label: "O'z vaqtida yopgan", color: 'var(--st-good)' },
    { key: 'late', label: 'Kech yopgan', color: 'var(--st-bad)' },
    { key: 'open', label: 'Hozir bajaryapti', color: 'var(--st-info)' },
    { key: 'overdue', label: "Hozir muddati o'tgan", color: 'var(--st-warn)' },
  ];
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-soft">
        {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</li>)}
      </ul>
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 40 + 30)}>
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

/** Kunlar bo'yicha: nechta vazifa berildi va nechtasi yopildi. */
function Flow({ daily, range }) {
  const data = fillDays(daily, range.from, range.to, { given: 0, closed: 0 });
  if (!daily.length) return <Empty>Bu davrda vazifa berilmagan va yopilmagan.</Empty>;
  const series = [
    { key: 'given', label: 'Berildi', color: 'var(--s-trello)' },
    { key: 'closed', label: 'Yopildi', color: 'var(--s-vazifa)' },
  ];
  return (
    <div>
      <ul className="mb-3 flex gap-4 text-[12.5px] text-soft">
        {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</li>)}
      </ul>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -18 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="day" tickFormatter={fmtDay} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} minTickGap={16} />
          <YAxis allowDecimals={false} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                <p className="mb-1 font-medium text-ink">{fmtDt(`${payload[0].payload.day}T00:00:00+05:00`, { time: false })}</p>
                {series.map((s) => <p key={s.key} className="flex justify-between gap-4 text-soft"><span>{s.label}</span><span className="num font-medium text-ink">{payload[0].payload[s.key]}</span></p>)}
              </div>
            ) : null} />
          {series.map((s) => <RBar key={s.key} dataKey={s.key} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={14} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Bitta vazifa: ijrochilar, jarima va to'liq tarix (kim, qachon, nima qildi). */
export function TaskDialog({ task, onClose, onChanged, self = false }) {
  const ref = useRef(null);
  const { data, error } = useDetail(task && `/api/a/${self ? 'me/' : ''}vazifa/${task.id}`, task);
  const events = data?.events;
  useEffect(() => { if (task && !ref.current.open) ref.current.showModal(); }, [task]);
  if (!task) return null;
  const detail = (e) => {
    const d = e.data || {};
    if (e.kind === 'deadline_changed') return `${fmtDt(d.old)} → ${fmtDt(d.new)}`;
    if (d.reason) return `«${one(d.reason)}»`;
    if (e.kind === 'penalty_cancelled') return `${e.target || ''} · ${fmtBall(d.score)}`;
    if (e.target && e.target !== e.actor) return e.target;
    return '';
  };
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(760px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold">#{task.id} {one(task.title)}</h2>
          <p className="mt-0.5 text-[13px] text-soft">
            {task.creator} berdi {fmtDt(task.created_at)} · muddat {fmtDt(task.deadline)}{task.department ? ` · ${task.department}` : ''}
          </p>
          <div className="mt-2"><TaskState t={task} /></div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div className="px-5 py-4">
        {task.description && <p className="mb-4 whitespace-pre-line text-[13.5px] text-ink">{task.description}</p>}
        <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="text-soft">Ijrochilar</dt>
            <dd className="mt-1 space-y-1">
              {task.assignees.length ? task.assignees.map((a, i) => (
                <p key={i} className="flex items-center gap-2">
                  <Avatar name={a.name} size={22} />
                  <span className={cx(a.removed_at && 'text-faint line-through')}>{a.name}</span>
                  <span className="text-[12px] text-faint">
                    {a.refused_at ? 'rad etdi' : a.removed_at ? 'almashtirildi' : a.accepted_at ? `qabul qildi ${fmtDt(a.accepted_at)}` : 'hali qabul qilmagan'}
                  </span>
                </p>
              )) : <span className="text-faint">yo'q</span>}
            </dd>
          </div>
          <div>
            <dt className="text-soft">Kechikish uchun jarima (sutkasiga)</dt>
            <dd className="mt-1">{task.penalty_ball ? `${fmtBall(-task.penalty_ball)} ball` : 'ball yo\'q'}{task.penalty_sum ? ` · ${fmtSum(task.penalty_sum)}` : ''}</dd>
            {(task.ball !== 0 || task.amount > 0) && (
              <>
                <dt className="mt-2 text-soft">Yozilgan jarima</dt>
                <dd className="mt-1"><span className={cx('font-semibold', ballTone(task.ball))}>{fmtBall(task.ball)}</span>{task.amount ? ` · ${fmtSum(task.amount)}` : ''}</dd>
              </>
            )}
          </div>
        </dl>
        {task.penalties.some((p) => p.ball < 0 || p.amount > 0) && (
          <>
            <h3 className="mb-2 mt-5 text-[14px] font-semibold">Jarimalar</h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {task.penalties.filter((p) => p.ball < 0 || p.amount > 0).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[13px]">
                  <Avatar name={p.name} size={22} />
                  <span className="min-w-[10rem] flex-1">
                    <span className={cx('font-medium', p.cancelled && 'text-faint line-through')}>{p.name}</span>
                    <span className={cx('ml-2', p.cancelled ? 'text-faint line-through' : 'text-bad')}>{fmtBall(p.ball)}{p.amount ? ` · ${fmtSum(p.amount)}` : ''}</span>
                    {p.hours > 0 && <span className="ml-2 text-[12px] text-faint">{fmtHours(p.hours)} kech</span>}
                  </span>
                  {p.cancelled ? <span className="text-[12.5px] text-faint">bekor qilingan</span>
                    : <CancelPenalty url={`/api/manage/vazifa/penalties/${p.id}/cancel`} what={`${p.name}ning jarimasi`} onDone={onChanged} />}
                </li>
              ))}
            </ul>
          </>
        )}
        <TaskControls key={task.id} task={task} onDone={() => { onChanged?.(); ref.current.close(); }} />
        <h3 className="mb-2 mt-5 text-[14px] font-semibold">Tarix</h3>
        {error ? <p className="text-[13px] text-bad" role="alert">Tarix yuklanmadi: {error}</p> : !events ? <p className="text-[13px] text-faint">Yuklanmoqda…</p> : events.length ? (
          <ol className="relative space-y-3 border-l border-line pl-4">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span className={cx('absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel',
                  e.kind === 'overdue' || e.kind === 'refused' ? 'bg-bad' : e.kind === 'done' ? 'bg-good' : 'bg-faint')} aria-hidden />
                <p className="text-[13.5px] text-ink">{EVENT[e.kind] || e.kind}{detail(e) ? <span className="text-soft"> · {detail(e)}</span> : ''}</p>
                <p className="text-[12px] text-faint">{fmtDt(e.at)} · {e.actor || e.data?.by || 'tizim'}</p>
              </li>
            ))}
          </ol>
        ) : <p className="text-[13px] text-faint">Tarix yozilmagan.</p>}
      </div>
    </dialog>
  );
}

export default function Tasks({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/vazifa?${qs(period)}`);
  const [filter, setFilter] = useState('open');
  const [picked, setPicked] = useState(null);
  const [creating, setCreating] = useState(false);
  const f = FILTERS.find((x) => x.id === filter);
  // "Ochiq" — davrdan qat'i nazar hammasi; qolganlari — davrda berilganlar + hozir ochiqlar
  const rows = useMemo(() => (data?.tasks || []).filter(f.test), [data, f]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <ErrorBox error="Vazifa boti jadvallari topilmadi" />;
  const { totals: t, now: n, prev } = data;
  const prevAny = prev.given > 0;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Vazifalar" sub="Vazifa botidagi topshiriqlar: kim berdi, kim bajaryapti, qanchasi o'z vaqtida yopildi"
        actions={can('vazifa.manage') && <Button variant="primary" onClick={() => setCreating(true)}><Plus size={15} aria-hidden /> Yangi vazifa</Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj="trello" label="Hozir ochiq" value={n.open} tone={n.overdue ? 'bad' : null}
          sub={`${n.overdue} tasi muddatidan o'tgan · ${n.review} tekshiruvda · ${n.refused} rad etilgan · ${n.sent} qabul kutyapti`}
          onClick={() => setFilter('open')} />
        <Metric obj="tasks" label="Davrda berildi" value={t.given}
          sub={`${t.done} yopildi · ${t.cancelled} bekor qilindi · ${t.given - t.done - t.cancelled} hali ochiq`}
          delta={{ cur: t.given, prev: prevAny ? prev.given : null, better: 'up', fmt: fmtNum }}
          spark={{ values: t.given && runningSum(fillDays(data.daily, data.range.from, data.range.to, { given: 0, closed: 0 }), (d) => d.given), label: 'Davr boshidan har kuni: berilgan vazifalar' }} />
        <Metric obj="ontime" label="O'z vaqtida yopildi" value={fmtPct(t.on_time_pct)}
          sub={t.done ? `${t.on_time} / ${t.done} vazifa · o'rtacha ${fmtHours(t.avg_close_h)}da yopiladi` : "davrda yopilgan vazifa yo'q"}
          tone={t.on_time_pct !== null && t.on_time_pct < 70 ? 'bad' : null}
          delta={t.on_time_pct !== null ? { cur: t.on_time_pct, prev: prev.on_time_pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric obj="ball" label="Kechikish jarimasi" value={fmtBall(t.ball)} sub={t.amount ? `${fmtSum(t.amount)} · davrda berilgan vazifalar bo'yicha` : "davrda berilgan vazifalar bo'yicha"}
          tone={t.ball < 0 ? 'bad' : null}
          delta={{ cur: t.ball, prev: prevAny ? prev.ball : null, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }} />
      </div>

      <Attention rows={data.attention} reviewHours={data.review_hours} onOpen={setPicked} />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Ijrochilar" hint="Davrda berilgan vazifalari qanday yopilgan va hozir qo'lidagilari">
          <PeopleLoad rows={data.people} />
        </Card>
        <Card title="Berilgan va yopilgan vazifalar" hint="Kunlar bo'yicha: ish oqimi to'planib qolmayaptimi">
          <Flow daily={data.daily} range={data.range} />
        </Card>
      </div>

      <Card title="Ijrochilar kesimi" hint="Eng ko'p jarima olgan tepada. Kechikish — bot faqat ishlayotgan vaqtni sanaydi (tekshiruvda yotgan vaqt emas)" pad={false}>
        <DataTable
          rows={data.people}
          search={false}
          exportName={`vazifa_ijrochilar_${period.from}_${period.to}`}
          empty="Bu davrda ijrochi yo'q."
          rowTone={(r) => (r.overdue ? 'bad' : null)}
          columns={[
            { key: 'name', label: 'Ijrochi', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Avatar name={r.name} size={26} />{r.name}</span>, csv: (r) => r.name },
            { key: 'given', label: 'Berildi', align: 'right' },
            { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
            { key: 'late', label: 'Kech yopgan', align: 'right', render: (r) => (r.late ? <span className="text-bad">{r.late} · {fmtHours(r.late_hours)}</span> : '—'), csv: (r) => r.late },
            { key: 'open', label: 'Hozir ochiq', align: 'right', render: (r) => (r.overdue ? <span className="font-medium text-bad">{r.open} ({r.overdue} kech)</span> : r.open || '—'), csv: (r) => r.open },
            { key: 'refused', label: 'Rad etgan', align: 'right', render: (r) => r.refused || '—' },
            { key: 'ball', label: 'Jarima', align: 'right', render: (r) => <span><span className={cx('font-semibold', ballTone(r.ball))}>{fmtBall(r.ball)}</span>{r.amount ? <span className="ml-1 text-[12px] text-faint">{fmtSum(r.amount)}</span> : null}</span>, csv: (r) => r.ball },
          ]}
        />
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Kim vazifa beryapti" hint="Tekshiruvni kutayotganlar — vazifa bergan odamning navbati" pad={false}>
          <DataTable
            rows={data.creators}
            search={false}
            empty="Bu davrda vazifa berilmagan."
            rowTone={(r) => (r.review_stale ? 'bad' : null)}
            columns={[
              { key: 'name', label: 'Kim', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Avatar name={r.name} size={26} />{r.name}</span>, csv: (r) => r.name },
              { key: 'given', label: 'Berdi', align: 'right' },
              { key: 'open', label: 'Ochiq', align: 'right' },
              { key: 'review', label: 'Tekshirishi kerak', align: 'right', render: (r) => (r.review ? <span className={cx(r.review_stale && 'font-medium text-bad')}>{r.review}{r.oldest_review_h ? ` · ${fmtHours(r.oldest_review_h)}` : ''}</span> : '—'), csv: (r) => r.review },
              { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
            ]}
          />
        </Card>
        <Card title="Bo'limlar kesimi" hint="Davrda berilgan vazifalar" pad={false}>
          <DataTable
            rows={data.departments}
            search={false}
            empty="Bu davrda vazifa berilmagan."
            columns={[
              { key: 'name', label: "Bo'lim", render: (r) => <span className="font-medium text-ink">{r.name}</span>, csv: (r) => r.name },
              { key: 'given', label: 'Berildi', align: 'right' },
              { key: 'open', label: 'Ochiq', align: 'right' },
              { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
              { key: 'ball', label: 'Jarima', align: 'right', render: (r) => <span className={cx('font-semibold', ballTone(r.ball))}>{fmtBall(r.ball)}</span>, csv: (r) => r.ball },
            ]}
          />
        </Card>
      </div>

      <Card pad={false}>
        <DataTable
          rows={rows}
          initialSort={{ key: 'deadline', dir: 1 }}
          exportName={`vazifalar_${period.from}_${period.to}`}
          empty={filter === 'open' ? "Hozir ochiq vazifa yo'q." : "Bu tanlovda vazifa yo'q."}
          onRowClick={setPicked}
          rowTone={(r) => (r.overdue ? 'bad' : null)}
          toolbar={<Segmented label="Holat" value={filter} onChange={setFilter}
            options={FILTERS.map((x) => ({ id: x.id, label: `${x.label} (${data.tasks.filter(x.test).length})` }))} />}
          columns={[
            {
              key: 'title', label: 'Vazifa', wrap: true, sort: (r) => r.id,
              render: (r) => <span><span className="text-faint">#{r.id}</span> {one(r.title)}<span className="block text-[12px] text-faint">{r.creator} berdi {fmtDt(r.created_at)}</span></span>,
              csv: (r) => `#${r.id} ${one(r.title)}`,
            },
            { key: 'creator', label: 'Kim berdi', hidden: true },
            { key: 'assignees', label: 'Ijrochi', render: (r) => activeNames(r).join(', ') || '—', csv: (r) => activeNames(r).join(', '), sort: (r) => activeNames(r).join(', ') },
            { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline), sort: (r) => r.deadline },
            {
              key: 'status', label: 'Holat', render: (r) => <TaskState t={r} />,
              csv: (r) => (r.overdue ? `muddati o'tgan ${r.overdue_hours} soat` : r.status === 'done' && r.late ? `yopildi, ${r.late_hours} soat kech` : VAZIFA_STATUS[r.status] || r.status),
              sort: (r) => (r.overdue ? -r.overdue_hours : 0),
            },
            { key: 'ball', label: 'Jarima', align: 'right', render: (r) => (r.ball ? <span className="font-medium text-bad">{fmtBall(r.ball)}</span> : '—') },
          ]}
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        Hisob Vazifa botining o'zinikidek: yopilgan vazifa "kech" — bot unga kechikish soati yozgan bo'lsa (faqat ishlayotgan vaqt sanaladi,
        tekshiruvda yotgan vaqt emas). "Muddati o'tgan" — hali bajarilayotgan va muddati o'tgan vazifa. Jarima — bekor qilinmaganlari.
      </p>
      <TaskDialog task={picked && (data.tasks.find((x) => x.id === picked.id) || picked)} onClose={() => setPicked(null)} onChanged={reload} />
      {creating && <NewTaskDialog onClose={() => setCreating(false)} onDone={reload} />}
    </div>
  );
}
