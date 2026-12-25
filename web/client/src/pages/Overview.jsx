import { AlertTriangle, CheckCircle2, Info, PauseCircle } from 'lucide-react';
import { ROLE, ballTone, fmtBall, fmtDt, fmtHours, fmtNum, fmtPct, go, qs, runningPct, runningSum, useApi } from '../lib';
import { Bar as PctBar, Card, Empty, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import { BallChart, StagesChart, fillDays } from '../components/charts';
import { Board, OrderDialog, useOrderDialog } from '../components/Orders';

const KIND = { trello: 'Trello', vazifa: 'Vazifa bot', claim: "Da'vo" };
const f = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const periodText = (r) => (r.from === r.to ? f(r.from) : `${f(r.from)} — ${f(r.to)}`);

/** Xodimlar darajasidagi kechikayotgan ishlar (Trello bosqichi, Vazifa bot, da'vo). */
function WorkAttention({ rows }) {
  const now = Date.now();
  if (!rows.length) {
    return (
      <p className="flex items-center gap-2 rounded-card border border-good/30 bg-good/5 px-5 py-3 text-[14px] text-ink">
        <CheckCircle2 size={18} className="shrink-0 text-good" aria-hidden />
        Xodimlarda muddati o'tgan ish yo'q — Trello bosqichlari, Vazifa bot topshiriqlari va da'volar joyida.
      </p>
    );
  }
  return (
    <Card title={`Xodimlarda kechikayotgan ishlar: ${rows.length}`} hint="Muddati o'tgan yoki to'xtatilgan — eng eskisi tepada" pad={false}>
      <ul className="max-h-[340px] divide-y divide-line overflow-y-auto">
        {rows.map((r) => {
          const lateH = r.deadline ? (now - new Date(r.deadline).getTime()) / 3600e3 : null;
          return (
            <li key={`${r.kind}-${r.id}`} className="grid gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-ink" title={r.title}>{r.title}</p>
                <p className="text-[12.5px] text-soft">{KIND[r.kind]} · {r.department} · {r.who || "ijrochi yo'q"}</p>
              </div>
              {r.status === 'stopped' ? <Status tone="warn"><PauseCircle size={13} aria-hidden /> To'xtatilgan</Status>
                : r.kind === 'claim' ? <Status tone="bad">Ko'rib chiqilmagan · {fmtDt(r.deadline)}</Status>
                : <Status tone="bad">{fmtHours(lateH)} kechikdi</Status>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function PeopleList({ title, hint, rows, value, empty, emptyTone }) {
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
        <Empty tone={emptyTone} compact>{empty}</Empty>
      )}
    </Card>
  );
}

function SectionTitle({ children, sub }) {
  return (
    <div className="pt-2">
      <h2 className="font-display text-[17px] font-semibold tracking-tight text-ink">{children}</h2>
      {sub && <p className="mt-0.5 text-[13px] text-soft">{sub}</p>}
    </div>
  );
}

export default function Overview({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/overview?${qs(period)}`, { live: true });
  const [order, openOrder, closeOrder] = useOrderDialog();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const { stages, open, ball, vazifa, checklist, claims, packing, prev, orders, people } = data;
  const dBall = fillDays(data.daily_ball, data.range.from, data.range.to, { trello: 0, checklist: 0, vazifa: 0, manual: 0 });
  const dStages = fillDays(data.daily_stages, data.range.from, data.range.to, { on_time: 0, late: 0, unscored: 0 });
  return (
    <div className={cx('space-y-5 transition-opacity', loading && 'opacity-60')}>
      <PageHeader
        title="Umumiy holat"
        sub={orders?.updated_at ? `Zakazlar Trello bilan birga yangilanadi, oxirgisi ${fmtDt(orders.updated_at)}` : null}
      />

      {/* 1. Zakazlar — ishxonaning asosiy ishi */}
      {orders ? (
        <Board o={orders} onOpen={openOrder} />
      ) : (
        <p className="flex items-start gap-2 rounded-card border border-line bg-panel px-5 py-4 text-[14px] text-soft">
          <Info size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden />
          Zakazlar tahlili hali yig'ilmagan. Birinchi zakaz tushganda paydo bo'ladi.
        </p>
      )}

      {/* 2. Odamlar va intizom — davr natijasi, oldingi davr bilan */}
      <SectionTitle sub={`Oldingi davr (${periodText(prev.range)}) bilan taqqoslangan`}>Odamlar va intizom</SectionTitle>
      <div className="ledger">
        <Metric
          obj="ontime" label="Bosqichlar o'z vaqtida"
          value={fmtPct(stages.on_time_pct)}
          sub={`${stages.on_time} / ${stages.scored} muddatli bosqich · jami ${stages.stages}`}
          tone={stages.on_time_pct === null ? null : stages.on_time_pct >= 80 ? 'good' : stages.on_time_pct < 50 ? 'bad' : null}
          delta={{ cur: stages.on_time_pct, prev: prev.stages.on_time_pct, better: 'up', unit: 'pp', fmt: fmtNum }}
          spark={{ values: runningPct(dStages, (d) => d.on_time, (d) => d.on_time + d.late), label: "Davr boshidan har kuni: o'z vaqtida ulushi" }}
          onClick={() => go('orders')}
        />
        <Metric
          obj="late" label="O'rtacha kechikish"
          value={stages.avg_late_h ? fmtHours(stages.avg_late_h) : '—'}
          sub="kechikkan bosqichlarda, muddatdan keyin"
          delta={stages.avg_late_h && prev.stages.avg_late_h ? { cur: Math.round(stages.avg_late_h), prev: Math.round(prev.stages.avg_late_h), better: 'down', fmt: (v) => `${v} soat` } : null}
        />
        <Metric
          obj="ball" label="Jami ball"
          value={fmtBall(ball.total)}
          sub={`${ball.penalties} ta jarima · ${ball.penalized} xodimda`}
          tone={ball.total < 0 ? 'bad' : ball.total > 0 ? 'good' : null}
          delta={{ cur: ball.total, prev: prev.ball.penalties || prev.ball.total ? prev.ball.total : null, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }}
          spark={{ values: ball.total ? runningSum(dBall, (d) => d.trello + d.checklist + d.vazifa + d.manual) : null, label: "Davr boshidan har kuni: jami ball" }}
          onClick={() => go('employees')}
        />
        <Metric
          obj="checklist" label="Checklist javobi"
          value={checklist ? fmtPct(checklist.pct) : '—'}
          sub={checklist ? `${checklist.answered} / ${checklist.asked} savol` : 'Checklist boti ulanmagan'}
          tone={checklist?.pct !== null && checklist?.pct < 70 ? 'bad' : null}
          delta={checklist ? { cur: checklist.pct, prev: prev.checklist?.pct ?? null, better: 'up', unit: 'pp', fmt: fmtNum } : null}
          onClick={() => go('checklist')}
        />
        <Metric obj="employees" label="Faol xodimlar" value={people.active} sub={`${people.field} ishchi va brigadir · ${people.clean} tasi jarimasiz`} onClick={() => go('employees')} />
        <Metric obj="trello" label="Trello: hozir ochiq bosqich" value={open.open} sub={`${open.late} kechikkan · ${open.stopped} stopda`} tone={open.late ? 'bad' : null} onClick={() => go('orders')} />
        <Metric
          obj="tasks" label="Vazifa bot"
          value={vazifa ? vazifa.open : '—'}
          sub={vazifa ? `ochiq · ${vazifa.late} kechikkan · davrda ${vazifa.created} berildi, ${vazifa.done} yopildi` : 'Vazifa boti ulanmagan'}
          tone={vazifa?.late ? 'bad' : null}
          onClick={() => go('tasks')}
        />
        <Metric
          obj="claims" label="Da'vo / upakovka"
          value={`${claims ? claims.new : '—'} / ${packing ? packing.open : '—'}`}
          sub="ko'rilmagan da'vo / qadoqlanayotgan zakaz"
          tone={claims?.new ? 'bad' : null}
          onClick={() => go('claims')}
        />
      </div>

      <WorkAttention rows={data.attention} />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Ball kunlar bo'yicha" hint="Jarima va bonuslar — qaysi botdan kelgani bilan">
          <BallChart data={dBall} />
        </Card>
        <Card title="Xodimlar yakunlagan bosqichlar" hint="Trello'da xodim almashgan har bir bosqich: muddatida yoki kech">
          <StagesChart data={dStages} />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PeopleList
          title="Eng ko'p ball yo'qotganlar"
          hint="Davrdagi jami ball (Trello, Checklist, Vazifa va qo'lda)"
          rows={data.worst}
          empty="Bu davrda jarima olgan xodim yo'q."
          emptyTone="good"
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

      <Card title="Bo'limlar" hint="Davrda ishi, ochiq zakazi yoki bali bor bo'limlar" pad={false} actions={<button className="text-[13px] font-medium text-brand" onClick={() => go('departments')}>Batafsil</button>}>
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
              {data.departments.filter((d) => d.stages || d.open_now || d.ball).map((d) => (
                <tr key={d.id} className="border-b border-line last:border-0">
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-ink">{d.name}</td>
                  <td className="num px-4 py-2.5 text-right">{d.staff}</td>
                  <td className="num px-4 py-2.5 text-right">{d.stages}</td>
                  <td className="px-4 py-2.5"><div className="flex justify-end"><PctBar pct={d.on_time_pct} tone={d.on_time_pct !== null && d.on_time_pct < 50 ? 'bad' : 'good'} /></div></td>
                  <td className="num whitespace-nowrap px-4 py-2.5 text-right">{d.stages ? fmtHours(d.avg_work_h) : '—'}</td>
                  <td className={cx('num whitespace-nowrap px-4 py-2.5 text-right', d.late_now && 'font-medium text-bad')}>{d.open_now}{d.late_now ? ` (${d.late_now} kech)` : ''}</td>
                  <td className={cx('num px-4 py-2.5 text-right font-medium', ballTone(d.ball))}>{fmtBall(d.ball)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="flex items-start gap-1.5 text-[12.5px] leading-relaxed text-faint">
        <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
        Zakazlar bo'limi Trello'dan, bir daqiqacha ichida yangilanadi (zakaz rasmlari bilan bir xil hisob, "qolgan kun" hozirgi vaqtga qayta hisoblanadi).
        Xodim bosqichlari: muddatsiz yoki 10 daqiqadan qisqa bosqichlar baholanmaydi — bot ham ularga ball yozmaydi.
      </p>

      <OrderDialog order={order} onClose={closeOrder} />
    </div>
  );
}
