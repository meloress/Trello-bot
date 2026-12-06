import { ArrowLeft, BellOff, Link2Off, Phone } from 'lucide-react';
import { ROLE, STAGE_STATUS, VAZIFA_STATUS, ballTone, fmtBall, fmtDay, fmtDt, fmtHours, fmtNum, fmtPct, go, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, Metric, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { BallChart, fillDays } from '../components/charts';
import { Avatar } from './Employees';
import { STAGE } from '../components/Orders';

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
  const os = e.order_stages;

  return (
    <div className={cx('space-y-6', loading && 'opacity-60')}>
      <button onClick={() => go('employees')} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-soft hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Xodimlar
      </button>
      <header className="flex flex-wrap items-center gap-4">
        <Avatar name={e.full_name} size={56} />
        <div className="min-w-0">
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink sm:text-[26px]">{e.full_name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-soft">
            <span>{ROLE[e.role] || e.role}{e.department ? ` · ${e.department}` : ''}</span>
            {e.phone_number && <a href={`tel:${e.phone_number}`} className="inline-flex items-center gap-1 hover:text-ink"><Phone size={13} aria-hidden />{e.phone_number}</a>}
            {!e.has_trello && <Status tone="warn"><Link2Off size={13} aria-hidden /> Trello bog'lanmagan</Status>}
            {!e.has_telegram && <Status tone="warn"><BellOff size={13} aria-hidden /> Telegram ulanmagan</Status>}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Jami ball" value={fmtBall(e.total)}
          sub={`${e.penalties} ta jarima · Trello ${fmtBall(e.trello)} · Checklist ${fmtBall(e.checklist)} · Vazifa ${fmtBall(e.vazifa)}`}
          tone={e.total < 0 ? 'bad' : e.total > 0 ? 'good' : null}
          delta={{ cur: e.total, prev: e.prev_total ?? 0, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }} />
        <Metric label="Zakaz bosqichlari rejada" value={fmtPct(os?.on_time_pct ?? null)}
          sub={os ? `${os.done} bosqich tugatdi · ${os.late} tasi kech${os.avg_late_days ? ` (o'rtacha +${fmtNum(os.avg_late_days)} kun)` : ''}` : "bot tahlili hali yig'ilmagan"}
          tone={os && os.on_time_pct !== null && os.on_time_pct < 60 ? 'bad' : null} />
        <Metric label="Hozir qo'lida" value={(os?.now || 0) + e.open_now}
          sub={`${os?.now || 0} zakaz bosqichi${os?.now_late ? ` (${os.now_late} tasi rejadan kech)` : ''} · ${e.open_now} Trello ishi`}
          tone={os?.now_late || e.late_now ? 'bad' : null} />
        <Metric label="Checklist javobi" value={fmtPct(e.checklist_pct)} sub={`${e.checklist_answered} / ${e.checklist_asked} savol`}
          tone={e.checklist_pct !== null && e.checklist_pct < 70 ? 'bad' : null}
          delta={e.checklist_pct !== null ? { cur: e.checklist_pct, prev: e.prev_checklist_pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
      </div>

      {data.order_items && (
        <Card title="Zakaz bosqichlari" hint="Botning zakaz tahlilida shu xodim bajargan bosqichlar: hozirgilari tepada, keyin davrda tugatganlari" pad={false}>
          <DataTable
            rows={data.order_items.map((i) => ({ ...i, id: `${i.number}-${i.key}` }))}
            exportName={`zakaz_bosqichlari_${name}_${period.from}_${period.to}`}
            empty="Bu davrda bot tahlilida shu xodimga bog'langan bosqich yo'q."
            rowTone={(r) => (r.late_days > 0 ? 'bad' : null)}
            columns={[
              { key: 'title', label: 'Zakaz', wrap: true, render: (r) => (r.title || '').replace(/\s+/g, ' ') },
              { key: 'key', label: 'Bosqich', render: (r) => STAGE[r.key] || r.key, csv: (r) => STAGE[r.key] || r.key },
              { key: 'plan_e', label: 'Reja', render: (r) => (r.plan_e ? `${fmtDt(r.plan_s, { time: false })} – ${fmtDt(r.plan_e, { time: false })}` : '—'), sort: (r) => r.plan_e },
              { key: 'real_e', label: 'Haqiqiy', render: (r) => `${fmtDt(r.real_s, { time: false })} – ${r.real_e ? fmtDt(r.real_e, { time: false }) : 'davom etmoqda'}`, sort: (r) => r.real_e || '9' },
              {
                key: 'late_days', label: 'Natija', sort: (r) => r.late_days,
                render: (r) => (r.late_days === null ? '—' : r.late_days > 0
                  ? <Status tone="bad">{r.current ? `rejadan ${r.late_days} kun o'tdi` : `+${r.late_days} kun kech`}</Status>
                  : <Status tone={r.current ? null : 'good'}>{r.current ? (r.late_days ? `${-r.late_days} kun bor` : 'bugun tugashi kerak') : "o'z vaqtida"}</Status>),
                csv: (r) => (r.late_days === null ? '' : r.late_days),
              },
            ]}
          />
        </Card>
      )}

      <Card title="Ball kunlar bo'yicha">
        <BallChart data={fillDays([...daily.values()], data.range.from, data.range.to, { trello: 0, checklist: 0, vazifa: 0 })} height={200} />
      </Card>

      {data.open.length > 0 && (
        <Card title="Trello'da hozir ochiq ishlari" hint="Kartaga a'zo qilingan, hali yopilmagan — ball shu muddatdan hisoblanadi" pad={false}>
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

      <Card title="Trello'da yopilgan ishlari" hint="Kartaga a'zo bo'lgan vaqtlari: muddati bo'lsa — ball shu bo'yicha yozilgan" pad={false}>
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
