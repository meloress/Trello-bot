import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { STAGE_STATUS, fmtDt, fmtHours, fmtNum, fmtPct, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { OrderDialog, OrderState, Pipeline, STAGE } from '../components/Orders';

const KEYS = ['KONTROL', 'KROY', 'RASPIL', 'SEH', 'UST'];
const one = (s) => (s || '').replace(/\s+/g, ' ').trim();
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const days = (n) => `${fmtNum(n)} kun`;

// Bosqich katagi: rang yolg'iz emas — legenda + sichqoncha ustida matn.
const SEG = {
  ontime: { label: "Rejada tugagan", cls: 'bg-good' },
  late: { label: 'Kech tugagan', cls: 'bg-bad' },
  now: { label: 'Hozir shu bosqichda', cls: 'bg-brand' },
  now_late: { label: 'Hozir, rejadan chiqqan', cls: 'bg-bad/40 ring-1 ring-inset ring-bad' },
  done: { label: "Tugagan (reja yo'q)", cls: 'bg-faint' },
  skipped: { label: "O'tkazib yuborilgan", cls: 'bg-[repeating-linear-gradient(45deg,rgb(var(--line))_0_2px,transparent_2px_5px)]' },
  wait: { label: 'Hali kelmagan', cls: 'bg-sunken ring-1 ring-inset ring-line' },
};

function segOf(v, key) {
  const s = v.stages.find((x) => x.key === key);
  if (!v.finished && v.current === key) return v.stage_late > 0 ? 'now_late' : 'now';
  if (!s) return 'wait';
  if (s.real_e) return s.late_days === null ? 'done' : s.late_days > 0 ? 'late' : 'ontime';
  if (s.done) return 'skipped';
  return 'wait';
}

/** Zakazning 5 bosqichi bir qatorda: reja bilan solishtirilgan holat. */
function Strip({ v }) {
  return (
    <span className="flex gap-[3px]" role="img" aria-label={KEYS.map((k) => `${STAGE[k]}: ${SEG[segOf(v, k)].label}`).join(', ')}>
      {KEYS.map((k) => {
        const st = segOf(v, k);
        const s = v.stages.find((x) => x.key === k);
        const extra = s?.late_days > 0 ? ` (+${s.late_days} kun)` : '';
        return <span key={k} className={cx('h-[14px] w-[26px] rounded-[3px]', SEG[st].cls)} title={`${STAGE[k]}: ${SEG[st].label}${extra}${s?.who ? ` — ${s.who}` : ''}`} />;
      })}
    </span>
  );
}

/** Har bosqichga haqiqatda o'rtacha necha kun ketdi va reja qancha edi — qaysi bosqich zakazni ushlab qolyapti. */
function StageDurations({ pipeline }) {
  const data = pipeline.filter((p) => p.done && p.avg_days !== null).map((p) => ({ name: STAGE[p.key], real: p.avg_days, plan: p.avg_plan_days, done: p.done }));
  if (!data.length) return <p className="py-10 text-center text-[13.5px] text-faint">Bu davrda tugagan bosqich yo'q.</p>;
  return (
    <>
      <ul className="mb-3 flex gap-4 text-[12.5px] text-soft">
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--s-trello)' }} aria-hidden />Haqiqiy (o'rtacha)</li>
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--st-none)' }} aria-hidden />Reja (o'rtacha)</li>
      </ul>
      <ResponsiveContainer width="100%" height={Math.max(140, data.length * 58)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v} kun`} />
          <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={84} />
          <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                <p className="mb-1 font-medium text-ink">{payload[0].payload.name} · {payload[0].payload.done} zakaz</p>
                <p className="text-soft">Haqiqiy: <span className="num font-medium text-ink">{payload[0].payload.real !== null ? days(payload[0].payload.real) : '—'}</span></p>
                <p className="text-soft">Reja: <span className="num font-medium text-ink">{payload[0].payload.plan !== null ? days(payload[0].payload.plan) : '—'}</span></p>
              </div>
            ) : null} />
          <Bar dataKey="real" fill="var(--s-trello)" radius={[0, 4, 4, 0]} maxBarSize={16} />
          <Bar dataKey="plan" fill="var(--st-none)" radius={[0, 4, 4, 0]} maxBarSize={16} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

/** Trello'dagi shaxsiy bosqichlar (kartaga qo'shilgan har xodim — bitta hold). */
function Holds({ data, period }) {
  const [tab, setTab] = useState('open');
  const now = Date.now();
  return (
    <Card title="Trello'dagi shaxsiy bosqichlar" hint="Kartaga qo'shilgan har bir xodim — bitta bosqich; ball shu bo'yicha yoziladi. Muddat kartaning sanasidan"
      actions={<Segmented label="Ko'rinish" value={tab} onChange={setTab} options={[
        { id: 'open', label: `Hozir ishda (${data.open.length})` }, { id: 'done', label: `Davrda tugagan (${data.done.length})` }]} />} pad={false}>
      {tab === 'open' ? (
        <DataTable key="open" rows={data.open} exportName="ochiq_bosqichlar" empty="Hozir Trello'da ochiq bosqich yo'q." rowTone={(r) => (r.late ? 'bad' : null)}
          columns={[
            { key: 'title', label: 'Zakaz', wrap: true, render: (r) => one(r.title), csv: (r) => one(r.title) },
            { key: 'department', label: "Bo'lim" },
            { key: 'who', label: 'Ijrochi', render: (r) => r.who || '—' },
            { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at), sort: (r) => r.started_at },
            { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline), sort: (r) => r.deadline },
            {
              key: 'late', label: 'Holat', sort: (r) => (r.late ? now - new Date(r.deadline).getTime() : -1),
              render: (r) => (r.late ? <Status tone="bad">{fmtHours((now - new Date(r.deadline).getTime()) / 3600e3)} kech</Status>
                : <Status tone={r.status === 'stopped' ? 'warn' : null}>{STAGE_STATUS[r.status] || r.status}</Status>),
              csv: (r) => (r.late ? 'kechikdi' : STAGE_STATUS[r.status] || r.status),
            },
          ]} />
      ) : (
        <DataTable key="done" rows={data.done} exportName={`bosqichlar_${period.from}_${period.to}`} empty="Bu davrda tugagan bosqich yo'q."
          rowTone={(r) => (r.scored && r.late_h > 0 ? 'bad' : null)}
          columns={[
            { key: 'title', label: 'Zakaz', wrap: true, render: (r) => one(r.title), csv: (r) => one(r.title) },
            { key: 'department', label: "Bo'lim" },
            { key: 'who', label: 'Ijrochi', render: (r) => r.who || '—' },
            { key: 'finished_at', label: 'Tugadi', render: (r) => fmtDt(r.finished_at), sort: (r) => r.finished_at },
            { key: 'work_h', label: 'Ish vaqti', align: 'right', render: (r) => fmtHours(r.work_h), csv: (r) => Math.round(r.work_h * 10) / 10 },
            {
              key: 'late_h', label: 'Natija', sort: (r) => (r.scored ? r.late_h : null),
              render: (r) => (!r.scored ? <Status>Baholanmaydi</Status> : r.late_h > 0 ? <Status tone="bad">{fmtHours(r.late_h)} kech</Status> : <Status tone="good">O'z vaqtida</Status>),
              csv: (r) => (!r.scored ? 'baholanmaydi' : r.late_h > 0 ? `${Math.round(r.late_h * 10) / 10} soat kech` : "o'z vaqtida"),
            },
          ]} />
      )}
    </Card>
  );
}

const FILTERS = [
  { id: 'open', label: 'Ishlab chiqarishda', rows: (o) => o.list },
  { id: 'late', label: 'Kechikayotgan', rows: (o) => o.list.filter((v) => v.state === 'late') },
  { id: 'stopped', label: 'Stopda', rows: (o) => o.list.filter((v) => v.stopped) },
  { id: 'kontrol', label: 'Kontrolda', rows: (o) => o.list.filter((v) => v.current === 'KONTROL') },
  { id: 'delivered', label: 'Davrda topshirilgan', rows: (o) => o.delivered.list },
];

export default function Orders({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/orders?${qs(period)}`);
  const [filter, setFilter] = useState('open');
  const [order, setOrder] = useState(null);
  const o = data?.orders;
  const rows = useMemo(() => (o ? FILTERS.find((f) => f.id === filter).rows(o) : []), [o, filter]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const stScored = o ? o.pipeline.reduce((t, p) => t + p.scored, 0) : 0;
  const stLate = o ? o.pipeline.reduce((t, p) => t + p.late, 0) : 0;
  const stPct = pct(stScored - stLate, stScored);
  const prev = data.prev;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Zakaz bosqichlari"
        sub="Har bir zakaz Kontroldan Ustanovkagacha: reja va haqiqat (botning zakaz tahlili, guruhdagi rasmlar bilan bir xil)" />

      {o ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Ishlab chiqarishda" value={o.open} tone={o.states.late ? 'bad' : null}
              sub={`${o.states.late} kechikmoqda · ${o.states.stopped} stopda · ${o.states.kontrol} kontrolda · ${o.states.ontime} vaqtida`}
              onClick={() => setFilter('open')} />
            <Metric label="Davrda topshirildi" value={o.delivered.count}
              sub={o.delivered.count ? `o'rtacha ${days(o.delivered.avg_lead_days)}da (zakazdan yopilguncha)` : "bu davrda topshirilgan zakaz yo'q"}
              delta={{ cur: o.delivered.count, prev: prev?.delivered.count || null, better: 'up', fmt: fmtNum }} onClick={() => setFilter('delivered')} />
            <Metric label="Topshirish o'z vaqtida" value={fmtPct(o.delivered.on_time_pct)}
              sub={o.delivered.count ? `${o.delivered.on_time} / ${o.delivered.count} zakaz${o.delivered.avg_late_days ? ` · kechikkanda o'rtacha +${days(o.delivered.avg_late_days)}` : ''}` : "bu davrda topshirilgan zakaz yo'q"}
              tone={o.delivered.on_time_pct !== null && o.delivered.on_time_pct < 70 ? 'bad' : null}
              delta={o.delivered.on_time_pct !== null ? { cur: o.delivered.on_time_pct, prev: prev?.delivered.on_time_pct ?? null, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
            <Metric label="Bosqichlar rejada" value={fmtPct(stPct)} sub={`${stScored - stLate} / ${stScored} bosqich rejadagi sanagacha tugagan`}
              tone={stPct !== null && stPct < 60 ? 'bad' : null}
              delta={stPct !== null ? { cur: stPct, prev: prev ? pct(prev.stages.scored - prev.stages.late, prev.stages.scored) : null, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
          </div>

          <Pipeline o={o} />

          <Card title="Bosqichlar davomiyligi: haqiqiy va reja" hint="Davrda tugagan bosqichlarga o'rtacha ketgan kun (stop vaqti rejaga qo'shilgan) — qaysi bosqich zakazni ushlab qolyapti">
            <StageDurations pipeline={o.pipeline} />
          </Card>

          <Card title="Zakazlar reestri" hint="Bosing — har bosqich bo'yicha reja, haqiqiy sanalar va kim ishlagani" pad={false}>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 border-b border-line px-5 py-3 text-[12.5px] text-soft">
              {Object.entries(SEG).map(([k, x]) => <span key={k} className="flex items-center gap-1.5"><span className={cx('h-3 w-4 rounded-[3px]', x.cls)} aria-hidden />{x.label}</span>)}
            </div>
            <DataTable
              rows={rows.map((v) => ({ ...v, id: v.number }))}
              exportName={`zakazlar_${filter}_${period.from}_${period.to}`}
              empty="Bu tanlovda zakaz yo'q."
              onRowClick={setOrder}
              rowTone={(r) => (!r.finished && r.state === 'late') || (r.finished && r.late_days > 0) ? 'bad' : null}
              toolbar={<Segmented label="Zakazlar" value={filter} onChange={setFilter}
                options={FILTERS.map((f) => ({ id: f.id, label: `${f.label} (${f.rows(o).length})` }))} />}
              columns={[
                {
                  key: 'title', label: 'Zakaz', wrap: true, sort: (r) => r.number,
                  render: (r) => <span><span className="font-medium text-ink">{one(r.title)}</span>
                    <span className="block text-[12px] text-faint">{r.seller ? `sotuvchi ${r.seller}` : ''}{r.routes?.length ? `${r.seller ? ' · ' : ''}${r.routes.join(', ').toLowerCase()}` : ''}</span></span>,
                  csv: (r) => one(r.title),
                },
                { key: 'strip', label: 'Bosqichlar', render: (r) => <Strip v={r} />, csv: (r) => KEYS.map((k) => `${STAGE[k]}: ${SEG[segOf(r, k)].label}`).join('; '), sort: (r) => KEYS.indexOf(r.current) },
                { key: 'age_days', label: 'Yoshi', align: 'right', render: (r) => (r.finished ? (r.lead_days !== null ? days(r.lead_days) : '—') : r.age_days !== null ? days(r.age_days) : '—'), sort: (r) => (r.finished ? r.lead_days : r.age_days) },
                { key: 'deadline', label: 'Topshirish', render: (r) => (r.deadline ? fmtDt(r.deadline, { time: false }) : '—'), sort: (r) => r.deadline },
                { key: 'state', label: 'Holat', render: (r) => <OrderState v={r} />, sort: (r) => (r.finished ? r.late_days : r.left), csv: (r) => (r.finished ? (r.late_days > 0 ? `${r.late_days} kun kech topshirildi` : "o'z vaqtida") : r.left !== null ? `${r.left} kun qoldi` : '') },
              ]}
            />
          </Card>
        </>
      ) : (
        <Card title="Zakazlar"><p className="text-[13.5px] text-faint">Botning zakaz tahlili hali yig'ilmagan — ertalabki hisobotdan keyin paydo bo'ladi.</p></Card>
      )}

      <Holds data={data} period={period} />
      <p className="text-[12.5px] leading-relaxed text-faint">
        Zakazlar bo'limi — botning ertalabki zakaz tahlilidan (har kuni {o?.updated_at ? `yangilangan: ${fmtDt(o.updated_at)}` : 'ertalab yangilanadi'}); "bugun"ga bog'liq
        qiymatlar (qolgan kun, hozirgi bosqich kechikishi) sahifa ochilganda qayta hisoblanadi. "Yoshi" — zakaz tushganidan beri (topshirilganda — yopilguncha) o'tgan kun.
      </p>
      <OrderDialog order={order} onClose={() => setOrder(null)} />
    </div>
  );
}
