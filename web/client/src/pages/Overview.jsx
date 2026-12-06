import { AlertTriangle, CheckCircle2, PauseCircle } from 'lucide-react';
import { ballTone, fmtBall, fmtDt, fmtHours, fmtPct, go, qs, useApi, ROLE } from '../lib';
import { Bar as PctBar, Card, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import { BallChart, StagesChart, fillDays } from '../components/charts';

const KIND = { trello: 'Trello', vazifa: 'Vazifa bot', claim: "Da'vo" };

function periodText(r) {
  const f = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  return r.from === r.to ? f(r.from) : `${f(r.from)} — ${f(r.to)}`;
}

/** Sahifaning asosiy qismi: hozir kim/nima kechikyapti. Bo'sh bo'lsa — xotirjam holat. */
function Attention({ rows }) {
  const now = Date.now();
  if (!rows.length) {
    return (
      <div className="flex items-center gap-4 rounded-card border border-good/30 bg-good/5 px-6 py-5">
        <CheckCircle2 size={28} className="shrink-0 text-good" aria-hidden />
        <div>
          <p className="font-display text-[18px] font-semibold text-ink">Hozir kechikayotgan ish yo'q</p>
          <p className="text-[14px] text-soft">Trello bosqichlari, Vazifa bot topshiriqlari va da'volar — hammasi muddatida.</p>
        </div>
      </div>
    );
  }
  return (
    <section className="overflow-hidden rounded-card border border-bad/30 bg-panel">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-line bg-bad/5 px-5 py-4">
        <p className="num font-display text-[34px] font-semibold leading-none text-bad">{rows.length}</p>
        <div>
          <p className="text-[16px] font-semibold text-ink">ish hozir e'tibor talab qiladi</p>
          <p className="text-[13px] text-soft">Muddati o'tgan yoki to'xtatilgan — eng eskisi tepada</p>
        </div>
      </header>
      <ul className="max-h-[360px] divide-y divide-line overflow-y-auto">
        {rows.map((r) => {
          const lateH = r.deadline ? (now - new Date(r.deadline).getTime()) / 3600e3 : null;
          return (
            <li key={`${r.kind}-${r.id}`} className="grid gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-ink" title={r.title}>{r.title}</p>
                <p className="text-[12.5px] text-soft">
                  {KIND[r.kind]} · {r.department} · {r.who || 'ijrochi yo\'q'}
                </p>
              </div>
              {r.status === 'stopped' ? (
                <Status tone="warn"><PauseCircle size={13} aria-hidden /> To'xtatilgan</Status>
              ) : r.kind === 'claim' ? (
                <Status tone="bad">Ko'rib chiqilmagan · {fmtDt(r.deadline)}</Status>
              ) : (
                <Status tone="bad">{fmtHours(lateH)} kechikdi</Status>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PeopleList({ title, hint, rows, value, empty }) {
  return (
    <Card title={title} hint={hint} pad={false}>
      {rows.length ? (
        <ol className="divide-y divide-line">
          {rows.map((e, i) => (
            <li key={e.id}>
              <button onClick={() => go(`employees/${e.id}`)} className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-sunken/70">
                <span className="num w-5 text-[13px] text-faint">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">{e.full_name}</span>
                  <span className="block truncate text-[12.5px] text-soft">{e.department || ROLE[e.role] || e.role}</span>
                </span>
                {value(e)}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-5 py-6 text-[13.5px] text-faint">{empty}</p>
      )}
    </Card>
  );
}

export default function Overview({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/overview?${qs(period)}`);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const { stages, open, ball, vazifa, checklist, claims, packing } = data;

  return (
    <div className={cx('space-y-6 transition-opacity', loading && 'opacity-60')}>
      <PageHeader title="Umumiy holat" sub={`Davr: ${periodText(data.range)} · ochiq ishlar — hozirgi holat`} />

      <Attention rows={data.attention} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Yakunlangan bosqich" value={stages.stages} sub={`${stages.scored} tasi muddatli`} onClick={() => go('orders')} />
        <Metric
          label="O'z vaqtida"
          value={fmtPct(stages.on_time_pct)}
          sub={`${stages.on_time} / ${stages.scored} muddatli bosqich`}
          tone={stages.on_time_pct === null ? null : stages.on_time_pct >= 80 ? 'good' : stages.on_time_pct < 50 ? 'bad' : null}
        />
        <Metric label="O'rtacha kechikish" value={stages.avg_late_h ? fmtHours(stages.avg_late_h) : '—'} sub="kechikkan bosqichlarda" />
        <Metric label="Hozir ochiq" value={open.open} sub={`${open.late} kechikkan · ${open.stopped} stop`} tone={open.late ? 'bad' : null} onClick={() => go('orders')} />
        <Metric label="Jami ball" value={fmtBall(ball.total)} sub={`${ball.penalties} jarima · ${ball.penalized} xodim`} tone={ball.total < 0 ? 'bad' : ball.total > 0 ? 'good' : null} onClick={() => go('employees')} />
        <Metric label="Checklist javobi" value={checklist ? fmtPct(checklist.pct) : '—'} sub={checklist ? `${checklist.answered} / ${checklist.asked} savol` : 'bot ulanmagan'} onClick={() => go('checklist')} />
        <Metric label="Vazifalar" value={vazifa ? vazifa.open : '—'} sub={vazifa ? `ochiq · ${vazifa.late} kechikkan · ${vazifa.done} yopildi` : 'bot ulanmagan'} tone={vazifa?.late ? 'bad' : null} onClick={() => go('tasks')} />
        <Metric label="Da'vo / upakovka" value={`${claims ? claims.new : '—'} / ${packing ? packing.open : '—'}`} sub="yangi da'vo / qadoqlanmoqda" tone={claims?.new ? 'bad' : null} onClick={() => go('claims')} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Ball kunlar bo'yicha" hint="Jarima va bonuslar — qaysi botdan kelgani bilan">
          <BallChart data={fillDays(data.daily_ball, data.range.from, data.range.to, { trello: 0, checklist: 0, vazifa: 0 })} />
        </Card>
        <Card title="Yakunlangan bosqichlar" hint="Trello'da xodim almashgan har bir bosqich: muddatida yoki kech">
          <StagesChart data={fillDays(data.daily_stages, data.range.from, data.range.to, { on_time: 0, late: 0, unscored: 0 })} />
        </Card>
      </div>

      <Card title="Bo'limlar" hint="Davrdagi bosqichlar va hozirgi yuklama" pad={false} actions={<button className="text-[13px] font-medium text-brand" onClick={() => go('departments')}>Batafsil</button>}>
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="bg-sunken/60 text-left text-soft">
                {["Bo'lim", 'Xodim', 'Bosqich', "O'z vaqtida", "O'rtacha ish vaqti", 'Hozir ochiq', 'Ball'].map((h, i) => (
                  <th key={h} className={cx('whitespace-nowrap border-b border-line px-4 py-2.5 font-medium', i > 0 && 'text-right')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.departments.map((d) => (
                <tr key={d.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5 font-medium text-ink">{d.name}</td>
                  <td className="num px-4 py-2.5 text-right">{d.staff}</td>
                  <td className="num px-4 py-2.5 text-right">{d.stages}</td>
                  <td className="px-4 py-2.5"><div className="flex justify-end"><PctBar pct={d.on_time_pct} tone={d.on_time_pct !== null && d.on_time_pct < 50 ? 'bad' : 'good'} /></div></td>
                  <td className="num px-4 py-2.5 text-right">{d.stages ? fmtHours(d.avg_work_h) : '—'}</td>
                  <td className={cx('num px-4 py-2.5 text-right', d.late_now && 'font-medium text-bad')}>{d.open_now}{d.late_now ? ` (${d.late_now} kech)` : ''}</td>
                  <td className={cx('num px-4 py-2.5 text-right font-medium', ballTone(d.ball))}>{fmtBall(d.ball)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <PeopleList
          title="Eng ko'p ball yo'qotganlar"
          hint="Davrdagi jami ball (Trello + Checklist + Vazifa)"
          rows={data.worst}
          empty="Bu davrda jarima olgan xodim yo'q."
          value={(e) => <span className={cx('num text-[14px] font-semibold', ballTone(e.total))}>{fmtBall(e.total)}</span>}
        />
        <PeopleList
          title="Muddatida eng ko'p bajarganlar"
          hint="O'z vaqtida yakunlangan Trello bosqichlari soni"
          rows={data.best}
          empty="Bu davrda muddatli bosqichni o'z vaqtida yopgan xodim yo'q."
          value={(e) => <span className="num text-[14px] font-semibold text-good">{e.on_time} ta</span>}
        />
      </div>
      <p className="flex items-center gap-1.5 text-[12.5px] text-faint">
        <AlertTriangle size={13} aria-hidden /> Muddatsiz yoki 10 daqiqadan qisqa bosqichlar baholanmaydi — bot ham ularga ball yozmaydi.
      </p>
    </div>
  );
}
