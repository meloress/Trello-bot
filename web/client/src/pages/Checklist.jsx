import { ROLE, fmtBall, fmtPct, go, qs, useApi } from '../lib';
import { Bar as PctBar, Card, ErrorBox, Loading, Metric, PageHeader, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { PctLine, fillDays } from '../components/charts';

export default function Checklist({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/checklist?${qs(period)}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (data.people === null) return <ErrorBox error="Checklist boti jadvallari topilmadi" />;
  const asked = data.people.reduce((t, p) => t + p.asked, 0);
  const answered = data.people.reduce((t, p) => t + p.answered, 0);
  const penalty = data.people.reduce((t, p) => t + p.penalty, 0);

  return (
    <div className={cx('space-y-6', loading && 'opacity-60')}>
      <PageHeader title="Checklist" sub="Har kuni 19:00–21:00 beriladigan savollar: kim javob beryapti, kim yo'q" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Javob foizi" value={fmtPct(asked ? Math.round((answered / asked) * 1000) / 10 : null)} sub={`${answered} / ${asked} savol`} />
        <Metric label="Xodimlar" value={data.people.length} sub="davrda savol olganlar" />
        <Metric label="Javobsiz qolgan kunlar" value={data.people.reduce((t, p) => t + p.missed_days, 0)} sub="kamida bitta savol javobsiz" />
        <Metric label="Jarima" value={penalty ? fmtBall(-penalty) : '0'} sub="bekor qilinganlarsiz" tone={penalty ? 'bad' : null} />
      </div>
      <Card title="Javob foizi kunlar bo'yicha">
        <PctLine data={fillDays(data.daily, period.from, period.to, { pct: null })} />
      </Card>
      <Card pad={false}>
        <DataTable
          rows={data.people}
          exportName={`checklist_${period.from}_${period.to}`}
          onRowClick={(r) => r.employee_id && go(`employees/${r.employee_id}`)}
          rowTone={(r) => (r.pct !== null && r.pct < 70 ? 'bad' : null)}
          columns={[
            { key: 'full_name', label: 'Xodim', render: (r) => <span className="font-medium text-ink">{r.full_name}</span>, csv: (r) => r.full_name },
            { key: 'role', label: 'Rol', render: (r) => ROLE[r.role] || r.role || '—' },
            { key: 'pct', label: 'Javob foizi', render: (r) => <PctBar pct={r.pct} tone={r.pct !== null && r.pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.pct ?? '' },
            { key: 'answered', label: 'Javob / savol', align: 'right', render: (r) => `${r.answered} / ${r.asked}`, sort: (r) => r.answered },
            { key: 'days', label: 'Kun', align: 'right' },
            { key: 'missed_days', label: 'Javobsiz kun', align: 'right', render: (r) => (r.missed_days ? <span className="font-medium text-bad">{r.missed_days}</span> : 0) },
            { key: 'penalty', label: 'Jarima', align: 'right', render: (r) => (r.penalty ? <span className="text-bad">{fmtBall(-r.penalty)}</span> : '—') },
          ]}
        />
      </Card>
    </div>
  );
}
