import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ballTone, fmtBall, fmtHours, qs, useApi } from '../lib';
import { Bar as PctBar, Card, ErrorBox, Loading, PageHeader, cx } from '../components/ui';
import DataTable from '../components/DataTable';

/** Bo'limlar bo'yicha o'rtacha ish vaqti vs SLA: qaysi bosqich zakazni ushlab qolyapti. */
function WorkVsSla({ rows }) {
  const data = rows.filter((d) => d.stages > 0).map((d) => ({ name: d.name, work: Math.round(d.avg_work_h * 10) / 10, sla: d.default_sla_hours }));
  if (!data.length) return <p className="py-8 text-center text-[13.5px] text-faint">Bu davrda yakunlangan bosqich yo'q.</p>;
  return (
    <>
    <ul className="mb-3 flex gap-4 text-[12.5px] text-soft">
      <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--s-trello)' }} aria-hidden />Haqiqiy (o'rtacha)</li>
      <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--st-none)' }} aria-hidden />Reja (SLA)</li>
    </ul>
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 64)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke="var(--grid)" />
        <XAxis type="number" stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v} soat`} />
        <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={130} />
        <Tooltip
          cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
          content={({ active, payload }) =>
            active && payload?.length ? (
              <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                <p className="mb-1 font-medium text-ink">{payload[0].payload.name}</p>
                <p className="text-soft">O'rtacha ish vaqti: <span className="num font-medium text-ink">{fmtHours(payload[0].payload.work)}</span></p>
                <p className="text-soft">Reja (SLA): <span className="num font-medium text-ink">{payload[0].payload.sla ? fmtHours(payload[0].payload.sla) : 'belgilanmagan'}</span></p>
              </div>
            ) : null
          }
        />
        <Bar dataKey="work" fill="var(--s-trello)" radius={[0, 4, 4, 0]} maxBarSize={18} />
        <Bar dataKey="sla" fill="var(--st-none)" radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
    </>
  );
}

export default function Departments({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/departments?${qs(period)}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className={cx('space-y-6', loading && 'opacity-60')}>
      <PageHeader title="Bo'limlar" sub="Nazorat Trello bo'limlari: davrdagi natija va hozirgi yuklama" />
      <Card title="Haqiqiy ish vaqti va reja" hint="Bitta bosqichga o'rtacha ketgan vaqt (to'xtatilgan vaqtsiz) bo'lim rejasi bilan, soatda">
        <WorkVsSla rows={data.rows} />
      </Card>
      <Card pad={false}>
        <DataTable
          rows={data.rows}
          exportName={`bolimlar_${period.from}_${period.to}`}
          rowTone={(r) => (r.late_now ? 'bad' : null)}
          columns={[
            { key: 'name', label: "Bo'lim", render: (r) => <span className="font-medium text-ink">{r.name}</span>, csv: (r) => r.name },
            { key: 'staff', label: 'Xodim', align: 'right' },
            { key: 'default_sla_hours', label: 'Reja (SLA)', align: 'right', render: (r) => (r.default_sla_hours ? fmtHours(r.default_sla_hours) : '—') },
            { key: 'stages', label: 'Bosqich', align: 'right' },
            { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 50 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
            { key: 'avg_work_h', label: "O'rtacha ish vaqti", align: 'right', render: (r) => (r.stages ? fmtHours(r.avg_work_h) : '—'), csv: (r) => Math.round(r.avg_work_h * 10) / 10 },
            { key: 'avg_late_h', label: "O'rtacha kechikish", align: 'right', render: (r) => (r.avg_late_h ? fmtHours(r.avg_late_h) : '—'), csv: (r) => Math.round(r.avg_late_h * 10) / 10 },
            { key: 'open_now', label: 'Hozir ochiq', align: 'right', render: (r) => (r.late_now ? <span className="font-medium text-bad">{r.open_now} ({r.late_now} kech)</span> : r.open_now) },
            { key: 'ball', label: 'Ball', align: 'right', render: (r) => <span className={cx('font-semibold', ballTone(r.ball))}>{fmtBall(r.ball)}</span> },
          ]}
        />
      </Card>
      <p className="text-[12.5px] text-faint">O'z vaqtida foizi faqat muddati bor va 10 daqiqadan uzoq bosqichlardan hisoblanadi.</p>
    </div>
  );
}
