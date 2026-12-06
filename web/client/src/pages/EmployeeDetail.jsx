import { ArrowLeft } from 'lucide-react';
import { ROLE, STAGE_STATUS, VAZIFA_STATUS, ballTone, fmtBall, fmtDay, fmtDt, fmtHours, fmtPct, go, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { BallChart, fillDays } from '../components/charts';

const SOURCE = { trello: 'Trello', checklist: 'Checklist', vazifa: 'Vazifa bot' };

export default function EmployeeDetail({ period, param }) {
  const { data, error, loading, reload } = useApi(`/api/a/employees/${param}?${qs(period)}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const e = data.employee;
  if (!e) return <ErrorBox error="Xodim topilmadi yoki faol emas" />;

  const daily = new Map();
  for (const l of data.logs) {
    const day = new Date(new Date(l.created_at).getTime() + 5 * 3600e3).toISOString().slice(0, 10);
    const row = daily.get(day) || { day, trello: 0, checklist: 0, vazifa: 0 };
    row[l.source] += l.score;
    daily.set(day, row);
  }
  const name = `${e.full_name}`.replace(/\s+/g, '_');

  return (
    <div className={cx('space-y-6', loading && 'opacity-60')}>
      <button onClick={() => go('employees')} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-soft hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Xodimlar
      </button>
      <PageHeader title={e.full_name} sub={`${ROLE[e.role] || e.role}${e.department ? ` · ${e.department}` : ''}`} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Metric label="Jami ball" value={fmtBall(e.total)} sub={`${e.penalties} ta jarima`} tone={e.total < 0 ? 'bad' : e.total > 0 ? 'good' : null} />
        <Metric label="Trello / Checklist / Vazifa" value={<span className="text-[19px]">{fmtBall(e.trello)} / {fmtBall(e.checklist)} / {fmtBall(e.vazifa)}</span>} sub="ball manbalari" />
        <Metric label="Yakunlangan bosqich" value={e.stages} sub={`${e.scored} tasi muddatli`} />
        <Metric label="O'z vaqtida" value={fmtPct(e.on_time_pct)} sub={`${e.late} ta kechikkan · jami ${e.late_h ? fmtHours(e.late_h) : '0'}`} tone={e.late ? 'bad' : null} />
        <Metric label="Checklist javobi" value={fmtPct(e.checklist_pct)} sub={`${e.checklist_answered} / ${e.checklist_asked} savol`} />
        <Metric label="Hozir ochiq" value={e.open_now} sub={e.late_now ? `${e.late_now} tasi kechikkan` : 'kechikkan yo\'q'} tone={e.late_now ? 'bad' : null} />
      </div>

      <Card title="Ball kunlar bo'yicha">
        <BallChart data={fillDays([...daily.values()], data.range.from, data.range.to, { trello: 0, checklist: 0, vazifa: 0 })} height={200} />
      </Card>

      {data.open.length > 0 && (
        <Card title="Hozir ishlayotgan bosqichlari" pad={false}>
          <DataTable
            search={false}
            rows={data.open}
            rowTone={(r) => (r.late ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true },
              { key: 'department', label: "Bo'lim" },
              { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at) },
              { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline) },
              { key: 'status', label: 'Holat', render: (r) => (r.late ? <Status tone="bad">Kechikdi</Status> : <Status>{STAGE_STATUS[r.status] || r.status}</Status>) },
            ]}
          />
        </Card>
      )}

      <Card title="Ball tarixi" hint="Har bir jarima va bonus — sababi bilan" pad={false}>
        <DataTable
          rows={data.logs}
          exportName={`ball_${name}_${period.from}_${period.to}`}
          empty="Bu davrda ball yozilmagan."
          columns={[
            { key: 'created_at', label: 'Sana', render: (r) => fmtDt(r.created_at), sort: (r) => r.created_at },
            { key: 'source', label: 'Manba', render: (r) => SOURCE[r.source], csv: (r) => SOURCE[r.source] },
            { key: 'reason', label: 'Sabab', wrap: true },
            { key: 'score', label: 'Ball', align: 'right', render: (r) => <span className={cx('font-medium', ballTone(r.score))}>{fmtBall(r.score)}</span> },
          ]}
        />
      </Card>

      <Card title="Yakunlangan bosqichlar" hint="Trello'da shu xodim ushlab turgan zakaz bosqichlari" pad={false}>
        <DataTable
          rows={data.stages}
          exportName={`bosqichlar_${name}_${period.from}_${period.to}`}
          empty="Bu davrda yakunlangan bosqich yo'q."
          rowTone={(r) => (r.scored && r.late_h > 0 ? 'bad' : null)}
          columns={[
            { key: 'title', label: 'Zakaz', wrap: true },
            { key: 'department', label: "Bo'lim" },
            { key: 'started_at', label: 'Boshlandi', render: (r) => fmtDt(r.started_at), sort: (r) => r.started_at },
            { key: 'finished_at', label: 'Tugadi', render: (r) => fmtDt(r.finished_at), sort: (r) => r.finished_at },
            { key: 'work_h', label: 'Ish vaqti', align: 'right', render: (r) => fmtHours(r.work_h), csv: (r) => Math.round(r.work_h * 10) / 10 },
            { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline) },
            {
              key: 'late_h', label: 'Natija',
              render: (r) => (!r.scored ? <Status>Baholanmaydi</Status> : r.late_h > 0 ? <Status tone="bad">{fmtHours(r.late_h)} kech</Status> : <Status tone="good">O'z vaqtida</Status>),
              csv: (r) => (!r.scored ? 'baholanmaydi' : r.late_h > 0 ? `${Math.round(r.late_h * 10) / 10} soat kech` : "o'z vaqtida"),
            },
          ]}
        />
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Checklist kunlari" pad={false}>
          <DataTable
            search={false}
            rows={data.checklist || []}
            empty={data.checklist === null ? 'Checklist boti ulanmagan.' : "Bu davrda checklist savoli bo'lmagan."}
            rowTone={(r) => (r.answered < r.asked ? 'bad' : null)}
            columns={[
              { key: 'day', label: 'Kun', render: (r) => fmtDay(r.day) },
              { key: 'answered', label: 'Javob', align: 'right', render: (r) => `${r.answered} / ${r.asked}` },
              { key: 'penalty', label: 'Jarima', align: 'right', render: (r) => (r.cancelled ? <Status>Bekor qilingan</Status> : r.penalty ? <span className="text-bad">{fmtBall(-r.penalty)}</span> : '—') },
            ]}
          />
        </Card>
        <Card title="Vazifa bot topshiriqlari" pad={false}>
          <DataTable
            search={false}
            rows={data.vazifa || []}
            empty={data.vazifa === null ? 'Vazifa boti ulanmagan.' : "Bu davrda topshiriq yo'q."}
            columns={[
              { key: 'title', label: 'Vazifa' },
              { key: 'creator', label: 'Kim berdi' },
              { key: 'deadline', label: 'Muddat', render: (r) => fmtDt(r.deadline) },
              { key: 'status', label: 'Holat', render: (r) => <Status tone={r.status === 'done' ? 'good' : null}>{VAZIFA_STATUS[r.status] || r.status}</Status> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
