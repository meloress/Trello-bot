import { useState } from 'react';
import { STAGE_STATUS, fmtDt, fmtHours, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';

export default function Orders({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/orders?${qs(period)}`);
  const [tab, setTab] = useState('open');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const now = Date.now();

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader
        title="Zakaz bosqichlari"
        sub="Trello'da kartaga qo'shilgan har bir xodim — bitta bosqich. Muddat kartaning sanasidan olinadi."
        actions={
          <Segmented
            label="Ko'rinish"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'open', label: `Hozir ishda (${data.open.length})` },
              { id: 'done', label: `Davrda yakunlangan (${data.done.length})` },
            ]}
          />
        }
      />
      <Card pad={false}>
        {tab === 'open' ? (
          <DataTable
            key="open"
            rows={data.open}
            exportName="ochiq_bosqichlar"
            empty="Hozir Trello'da ochiq bosqich yo'q."
            rowTone={(r) => (r.late ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true },
              { key: 'department', label: "Bo'lim" },
              { key: 'who', label: 'Ijrochi', render: (r) => r.who || '—' },
              { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at), sort: (r) => r.started_at },
              { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline), sort: (r) => r.deadline },
              {
                key: 'late', label: 'Holat', sort: (r) => (r.late ? now - new Date(r.deadline).getTime() : -1),
                render: (r) =>
                  r.late ? <Status tone="bad">{fmtHours((now - new Date(r.deadline).getTime()) / 3600e3)} kech</Status>
                    : <Status tone={r.status === 'stopped' ? 'warn' : null}>{STAGE_STATUS[r.status] || r.status}</Status>,
                csv: (r) => (r.late ? 'kechikdi' : STAGE_STATUS[r.status] || r.status),
              },
            ]}
          />
        ) : (
          <DataTable
            key="done"
            rows={data.done}
            exportName={`bosqichlar_${period.from}_${period.to}`}
            empty="Bu davrda yakunlangan bosqich yo'q."
            rowTone={(r) => (r.scored && r.late_h > 0 ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true },
              { key: 'department', label: "Bo'lim" },
              { key: 'who', label: 'Ijrochi', render: (r) => r.who || '—' },
              { key: 'finished_at', label: 'Tugadi', render: (r) => fmtDt(r.finished_at), sort: (r) => r.finished_at },
              { key: 'work_h', label: 'Ish vaqti', align: 'right', render: (r) => fmtHours(r.work_h), csv: (r) => Math.round(r.work_h * 10) / 10 },
              { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline), sort: (r) => r.deadline },
              {
                key: 'late_h', label: 'Natija', sort: (r) => (r.scored ? r.late_h : null),
                render: (r) => (!r.scored ? <Status>Baholanmaydi</Status> : r.late_h > 0 ? <Status tone="bad">{fmtHours(r.late_h)} kech</Status> : <Status tone="good">O'z vaqtida</Status>),
                csv: (r) => (!r.scored ? 'baholanmaydi' : r.late_h > 0 ? `${Math.round(r.late_h * 10) / 10} soat kech` : "o'z vaqtida"),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
