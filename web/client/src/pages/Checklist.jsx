import { useEffect, useRef, useState } from 'react';
import { BellOff, Link2Off, X } from 'lucide-react';
import { ROLE, api, fmtBall, fmtDay, fmtDt, fmtNum, fmtPct, go, qs, useApi } from '../lib';
import { Bar as PctBar, Card, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import CancelPenalty from '../components/CancelPenalty';
import { PctLine, fillDays } from '../components/charts';
import { Avatar } from './Employees';

const one = (s) => (s || '').replace(/\s+/g, ' ').trim();
const WEEKDAY = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const weekday = (day) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()];

// Katak holati: rang yolg'iz emas — legenda + sichqoncha ustida matn.
export const CELL = {
  full: { label: "Hammasiga javob berdi", cls: 'bg-good' },
  partial: { label: 'Qisman javob berdi', cls: 'bg-warn' },
  none: { label: 'Umuman javob bermadi', cls: 'bg-bad' },
  blocked: { label: 'Botni bloklagan (jarima yoziladi)', cls: 'bg-bad/40 ring-1 ring-inset ring-bad' },
  undelivered: { label: "Savol yetib bormagan (botni ochmagan) — hisobga kirmaydi", cls: 'bg-[repeating-linear-gradient(45deg,rgb(var(--line))_0_2px,transparent_2px_5px)]' },
  open: { label: 'Hali yopilmagan (21:00 gacha)', cls: 'bg-sunken ring-1 ring-inset ring-line' },
};

/** Xodim × kun: kim qaysi kuni javob bergan — intizomni bir qarashda ko'rsatadi. */
function Heatmap({ people, days, onOpen }) {
  if (!days.length) return <p className="py-8 text-center text-[13.5px] text-faint">Bu davrda checklist yuborilmagan.</p>;
  const nameW = window.innerWidth < 640 ? 110 : 190;
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-soft">
        {Object.entries(CELL).map(([k, c]) => (
          <li key={k} className="flex items-center gap-1.5"><span className={cx('h-3 w-3 rounded-[3px]', c.cls)} aria-hidden />{c.label}</li>
        ))}
      </ul>
      <div className="overflow-x-auto pb-1">
        <table className="border-separate border-spacing-[3px]" role="grid" aria-label="Checklist kunlik intizom xaritasi">
          <thead>
            <tr>
              <th style={{ minWidth: nameW }} />
              {days.map((d) => (
                <th key={d} scope="col" className="h-10 w-[22px] align-bottom">
                  <span className="num block origin-bottom-left translate-x-[13px] -rotate-90 whitespace-nowrap text-left text-[11px] font-normal text-faint">{fmtDay(d)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="pr-2 text-left">
                  <button onClick={() => onOpen(p)} className="block max-w-full truncate text-[13px] font-medium text-ink hover:text-brand" style={{ maxWidth: nameW }} title={p.name}>{p.name}</button>
                </th>
                {days.map((d) => {
                  const c = p.cells[d];
                  return (
                    <td key={d} className="p-0">
                      <span className={cx('block h-[22px] w-[22px] rounded-[4px]', c ? CELL[c.state].cls : 'bg-sunken/40')}
                        title={c ? `${p.name} · ${fmtDay(d)} (${weekday(d)}): ${CELL[c.state].label} — ${c.answered} / ${c.asked} savol` : `${fmtDay(d)}: savol berilmagan`} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Oxirgi yopilgan checklist kuni: kim to'liq, kim yo'q. */
function LastDay({ last, onOpen }) {
  if (!last) return null;
  const full = last.rows.filter((r) => r.state === 'full').length;
  return (
    <Card title={`Oxirgi checklist — ${fmtDt(`${last.day}T12:00:00+05:00`, { time: false })}, ${weekday(last.day)}`}
      hint={`${full} / ${last.rows.length} xodim hamma savolga javob berdi`} pad={false}>
      <ul className="divide-y divide-line">
        {last.rows.map((r) => (
          <li key={r.id}>
            <button onClick={() => onOpen(r)} className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-sunken/70">
              <Avatar name={r.name} size={28} />
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">{r.name}</span>
              {r.state === 'full' ? <Status tone="good">{r.answered} / {r.asked}</Status>
                : r.state === 'blocked' ? <Status tone="bad">Botni bloklagan</Status>
                  : <Status tone="bad">{r.answered} / {r.asked}{r.penalty ? ` · ${fmtBall(-r.penalty)}` : ''}</Status>}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Readiness({ notStarted, notLinked }) {
  if (!notStarted.length && !notLinked.length) return null;
  const chips = (xs) => <div className="mt-2 flex flex-wrap gap-1.5">{xs.map((x) => <span key={x.id} className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-[12.5px] text-ink">{x.name}</span>)}</div>;
  return (
    <section className="rounded-card border border-warn/40 bg-warn/[0.06] px-5 py-4">
      <h2 className="text-[15px] font-semibold text-ink">Savoli bor, lekin natija to'liq hisoblanmayapti</h2>
      {notStarted.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><BellOff size={14} className="shrink-0 text-warn" aria-hidden />
            Checklist botini ochmagan ({notStarted.length}): savol yetib bormaydi, jarima ham yozilmaydi</p>
          {chips(notStarted)}
        </div>
      )}
      {notLinked.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><Link2Off size={14} className="shrink-0 text-warn" aria-hidden />
            Asosiy bazadagi xodimga bog'lanmagan ({notLinked.length}): jarimasi faqat checklistda qoladi, umumiy ballga tushmaydi</p>
          {chips(notLinked)}
        </div>
      )}
    </section>
  );
}

/** Bitta xodimning javoblari kunlar bo'yicha (matni bilan). */
export function AnswersDialog({ person, period, onClose, onChanged }) {
  const ref = useRef(null);
  const [answers, setAnswers] = useState(null);
  useEffect(() => {
    if (!person) return;
    ref.current?.showModal();
    setAnswers(null);
    api(`/api/a/checklist/${person.id}?${qs(period)}`).then((d) => setAnswers(d.answers)).catch(() => setAnswers([]));
  }, [person, period]);
  if (!person) return null;
  const byDay = new Map();
  for (const a of answers || []) byDay.set(a.day, [...(byDay.get(a.day) || []), a]);
  const days = Object.keys(person.cells || {}).sort().reverse();
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(760px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <Avatar name={person.name} size={40} />
          <div>
            <h2 className="text-[16px] font-semibold">{person.name}</h2>
            <p className="text-[13px] text-soft">
              {person.pct !== undefined ? `javob ${fmtPct(person.pct)} · ${person.full_days} / ${person.days} kun to'liq` : 'javoblari'}
              {person.employee_id ? <> · <button className="underline hover:text-ink" onClick={() => { ref.current.close(); go(`employees/${person.employee_id}`); }}>xodim sahifasi</button></> : ''}
            </p>
          </div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
        {answers === null ? <p className="text-[13px] text-faint">Yuklanmoqda…</p> : (days.length ? days : [...byDay.keys()]).map((d) => {
          const c = person.cells?.[d];
          const list = byDay.get(d) || [];
          return (
            <section key={d} className="mb-4 last:mb-0">
              <h3 className="mb-1.5 flex flex-wrap items-center gap-2 text-[13.5px] font-semibold">
                {fmtDt(`${d}T12:00:00+05:00`, { time: false })}, {weekday(d)}
                {c && <Status tone={c.state === 'full' ? 'good' : c.state === 'partial' || c.state === 'none' || c.state === 'blocked' ? 'bad' : null}>{c.answered} / {c.asked} · {CELL[c.state].label.toLowerCase()}</Status>}
              </h3>
              {c?.penalty > 0 && (
                <p className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                  <span className={c.cancelled ? 'text-faint line-through' : 'font-medium text-bad'}>Jarima {fmtBall(-c.penalty)}</span>
                  {c.cancelled ? <span className="text-[12.5px] text-faint">bekor qilingan</span>
                    : <CancelPenalty url={`/api/manage/checklist/days/${c.day_id}/cancel`} what={`${fmtDay(d)} kungi jarima`} onDone={onChanged} />}
                </p>
              )}
              {list.length ? (
                <ul className="space-y-2 border-l border-line pl-3">
                  {list.map((a) => (
                    <li key={a.question_id}>
                      <p className="text-[12.5px] text-soft">{one(a.question_text)}</p>
                      <p className="whitespace-pre-line text-[13.5px] text-ink">{a.answer_text}</p>
                      <p className="text-[11.5px] text-faint">{fmtDt(a.answered_at)}
                        {c?.closed_at && Date.parse(a.answered_at) > Date.parse(c.closed_at) && <span className="ml-1.5 font-medium text-bad">kech — muddatdan keyin yozilgan</span>}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : <p className="border-l border-line pl-3 text-[13px] text-faint">Javob yozilmagan.</p>}
            </section>
          );
        })}
      </div>
    </dialog>
  );
}

export default function Checklist({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/checklist?${qs(period)}`);
  const [picked, setPicked] = useState(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <ErrorBox error="Checklist boti jadvallari topilmadi" />;
  const { totals: t, prev } = data;
  const prevAny = prev.days > 0;
  const rate = data.settings?.penalty_per_question;
  const open = (p) => setPicked(data.people.find((x) => x.id === p.id) || p);

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Checklist"
        sub={`Har kuni ${data.settings?.start_time || '19:00'}–${data.settings?.deadline_time || '21:00'} beriladigan savollar: kim javob beryapti, kim yo'q`} />

      <Readiness notStarted={data.not_started} notLinked={data.not_linked} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Javob foizi" value={fmtPct(t.pct)} sub={`${t.answered} / ${t.asked} savol · ${t.people} xodim`}
          tone={t.pct !== null && t.pct < 70 ? 'bad' : null}
          delta={t.pct !== null ? { cur: t.pct, prev: prev.pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric label="To'liq javob berilgan kunlar" value={fmtPct(t.full_pct)}
          sub={`${t.full_days} / ${t.days} kun · ${t.zero_days} kun umuman javobsiz`}
          delta={t.full_pct !== null ? { cur: t.full_pct, prev: prev.full_pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric label="Kech yozilgan javoblar" value={t.late_answers} sub={`${data.settings?.deadline_time || '21:00'} dan keyin — qabul qilinadi, lekin jarima qoladi`}
          tone={t.late_answers ? 'bad' : null} />
        <Metric label="Jarima" value={t.penalty ? fmtBall(-t.penalty) : '0'}
          sub={`${rate ? `odatda ${fmtNum(rate)} ball har javobsiz savolga` : ''}${t.cancelled ? ` · ${t.cancelled} kun jarimasi bekor qilingan` : ''}`}
          tone={t.penalty ? 'bad' : null}
          delta={{ cur: -t.penalty, prev: prevAny ? -prev.penalty : null, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.35fr]">
        <LastDay last={data.last} onOpen={open} />
        <Card title="Javob foizi kunlar bo'yicha" hint="Hisobga kiradigan kunlar: savol yetib borgan yoki botni bloklagan">
          <PctLine data={fillDays(data.daily, data.range.from, data.range.to, { pct: null })} height={200} />
        </Card>
      </div>

      <Card title="Kunlik intizom xaritasi" hint="Har katak — bitta xodimning bitta kuni. Ismni bosing — javoblari matni bilan">
        <Heatmap people={data.people} days={data.days} onOpen={open} />
      </Card>

      <Card pad={false}>
        <DataTable
          rows={data.people}
          exportName={`checklist_${period.from}_${period.to}`}
          onRowClick={open}
          rowTone={(r) => (r.pct !== null && r.pct < 70 ? 'bad' : null)}
          columns={[
            {
              key: 'name', label: 'Xodim', csv: (r) => r.name,
              render: (r) => (
                <span className="flex items-center gap-2.5">
                  <Avatar name={r.name} size={28} />
                  <span>
                    <span className="flex items-center gap-1.5 font-medium text-ink">{r.name}
                      {r.employee_id === null && <span title="Asosiy bazadagi xodimga bog'lanmagan — jarima umumiy ballga tushmaydi" className="text-warn"><Link2Off size={13} aria-hidden /></span>}
                    </span>
                    <span className="block text-[12px] text-faint">{ROLE[r.role] || r.role || ''}</span>
                  </span>
                </span>
              ),
            },
            { key: 'pct', label: 'Javob foizi', render: (r) => <PctBar pct={r.pct} tone={r.pct !== null && r.pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.pct ?? '' },
            { key: 'answered', label: 'Javob / savol', align: 'right', render: (r) => `${r.answered} / ${r.asked}`, sort: (r) => r.answered },
            { key: 'full_days', label: "To'liq kun", align: 'right', render: (r) => `${r.full_days} / ${r.days}`, sort: (r) => r.full_pct },
            { key: 'zero_days', label: 'Umuman javobsiz', align: 'right', render: (r) => (r.zero_days ? <span className="font-medium text-bad">{r.zero_days} kun</span> : '—'), csv: (r) => r.zero_days },
            { key: 'late_answers', label: 'Kech javob', align: 'right', render: (r) => r.late_answers || '—' },
            {
              key: 'penalty', label: 'Jarima', align: 'right',
              render: (r) => <span>{r.penalty ? <span className="font-medium text-bad">{fmtBall(-r.penalty)}</span> : '—'}{r.cancelled ? <span className="ml-1 text-[12px] text-faint">{r.cancelled} bekor</span> : null}</span>,
              csv: (r) => -r.penalty,
            },
          ]}
        />
      </Card>

      <Card title="Savollar" hint="Qaysi savolga javob kam yoziladi — eng kami tepada. Muhimlik = javobsiz qolsa jarima" pad={false}>
        <DataTable
          rows={data.questions}
          exportName={`checklist_savollar_${period.from}_${period.to}`}
          rowTone={(r) => (r.pct !== null && r.pct < 70 ? 'bad' : null)}
          columns={[
            { key: 'text', label: 'Savol', wrap: true, render: (r) => one(r.text), csv: (r) => one(r.text) },
            { key: 'name', label: 'Kimga' },
            { key: 'points', label: 'Muhimlik', align: 'right', render: (r) => fmtBall(-(r.points ?? rate ?? 0)), csv: (r) => r.points ?? rate },
            { key: 'sent', label: 'Yuborildi', align: 'right', render: (r) => `${r.sent} kun` },
            { key: 'pct', label: 'Javob', render: (r) => <PctBar pct={r.pct} tone={r.pct !== null && r.pct < 70 ? 'bad' : 'good'} />, csv: (r) => r.pct ?? '' },
            { key: 'active', label: 'Holat', render: (r) => (r.active ? <Status tone="good">Har kuni so'raladi</Status> : <Status>To'xtatilgan</Status>), csv: (r) => (r.active ? 'faol' : "to'xtatilgan") },
          ]}
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        Hisob Checklist botining o'zinikidek: faqat savol yetib borgan (yoki botni bloklagan) yopilgan kunlar sanaladi — botni hech ochmagan xodimga savol
        yetmaydi va bu uning aybi emas. Shanba checklisti yakshanba kechqurun keladi, lekin shanba sanasiga yoziladi. Jarima — bekor qilinmaganlari.
      </p>
      <AnswersDialog person={picked} period={period} onClose={() => setPicked(null)} onChanged={reload} />
    </div>
  );
}
