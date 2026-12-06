import { useMemo, useState } from 'react';
import { VAZIFA_STATUS, fmtBall, fmtDt, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';

const OPEN = ['sent', 'accepted', 'refused', 'review'];
const select = 'rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none';

export default function Tasks({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/vazifa?${qs(period)}`);
  const [status, setStatus] = useState('');
  const rows = useMemo(() => (data?.rows || []).filter((r) => !status || (status === 'open' ? OPEN.includes(r.status) : r.status === status)), [data, status]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (data.rows === null) return <ErrorBox error="Vazifa boti jadvallari topilmadi" />;
  const all = data.rows;
  const count = (f) => all.filter(f).length;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Vazifalar" sub="Vazifa botidagi topshiriqlar: ochiqlari hammasi, yopilganlari tanlangan davr bo'yicha" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Ochiq" value={count((r) => OPEN.includes(r.status))} />
        <Metric label="Muddati o'tgan" value={count((r) => r.late)} tone={count((r) => r.late) ? 'bad' : null} />
        <Metric label="Tekshiruvda" value={count((r) => r.status === 'review')} />
        <Metric label="Yopilgan" value={count((r) => r.status === 'done')} sub="tanlangan davrda" />
      </div>
      <Card pad={false}>
        <DataTable
          rows={rows}
          exportName={`vazifalar_${period.from}_${period.to}`}
          empty="Topshiriq yo'q."
          rowTone={(r) => (r.late ? 'bad' : null)}
          toolbar={
            <select className={select} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Holat">
              <option value="">Barcha holatlar</option>
              <option value="open">Faqat ochiqlar</option>
              {Object.entries(VAZIFA_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          }
          columns={[
            { key: 'id', label: '#', align: 'right' },
            { key: 'title', label: 'Vazifa', wrap: true },
            { key: 'creator', label: 'Kim berdi' },
            { key: 'assignees', label: 'Ijrochi', render: (r) => r.assignees || '—' },
            { key: 'created_at', label: 'Berildi', render: (r) => fmtDt(r.created_at), sort: (r) => r.created_at },
            { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline), sort: (r) => r.deadline },
            {
              key: 'status', label: 'Holat',
              render: (r) => (r.late ? <Status tone="bad">Muddati o'tdi</Status> : <Status tone={r.status === 'done' ? 'good' : null}>{VAZIFA_STATUS[r.status] || r.status}</Status>),
              csv: (r) => (r.late ? "muddati o'tdi" : VAZIFA_STATUS[r.status] || r.status),
            },
            { key: 'penalty_ball', label: 'Jarima (sutkasiga)', align: 'right', render: (r) => (r.penalty_ball ? fmtBall(-r.penalty_ball) : '—') },
          ]}
        />
      </Card>
    </div>
  );
}
