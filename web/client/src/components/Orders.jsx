import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Clock, PauseCircle, X } from 'lucide-react';
import { fmtDt, fmtNum, fmtPct } from '../lib';
import { Card, Status, cx, useCountUp } from './ui';

/* Zakazlar — botning ertalabki tahlilidan (order_topics.view): Umumiy holatning asosiy qismi. */

export const STAGE = { KONTROL: 'Kontrol', KROY: 'Kroy', RASPIL: 'Raspil', SEH: 'Seh', UST: 'Ustanovka' };
const STATES = [
  { key: 'late', label: 'Kechikmoqda', color: 'var(--st-bad)', hint: "topshirish muddati o'tgan yoki bosqich rejadan chiqqan" },
  { key: 'stopped', label: 'Stopda', color: 'var(--st-warn)', hint: "Trello'da stop listida" },
  { key: 'kontrol', label: 'Kontrolda', color: 'var(--st-info)', hint: 'kroy hali boshlanmagan' },
  { key: 'ontime', label: 'Vaqtida', color: 'var(--st-good)', hint: 'reja bo\'yicha ketyapti' },
];
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
const days = (n) => `${n} kun`;

/** Hozirgi holat: ishlab chiqarishdagi zakazlar va ularning taqsimoti. */
export function OrdersHero({ o, onPick }) {
  const total = o.open || 0;
  const shownTotal = useCountUp(total);
  return (
    <section data-tilt="2.5" className="ui-tilt grid overflow-hidden rounded-card border border-line bg-panel shadow-card lg:grid-cols-[1.35fr_1fr]">
      <div className="p-5 sm:p-6">
        <p className="text-[14px] font-medium text-soft">Ishlab chiqarishda</p>
        <p className="mt-1 flex items-baseline gap-2">
          <span className="num ui-grad font-display text-[52px] font-semibold leading-none tracking-tight">{shownTotal}</span>
          <span className="text-[18px] font-medium text-ink">ta zakaz</span>
        </p>
        <p className="mt-2 text-[13px] text-soft">
          {o.avg_age_days !== null ? `O'rtacha ${fmtNum(o.avg_age_days)} kundan beri ishda` : ''}
          {o.no_deadline ? ` · ${o.no_deadline} tasida topshirish sanasi yozilmagan` : ''}
        </p>
        {/* ulush chizig'i: har holat o'z rangida, 2px oraliq bilan; rang yolg'iz emas — pastda nom + son */}
        <div className="ui-reveal mt-5 flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-sunken" role="img"
          aria-label={STATES.map((s) => `${s.label}: ${o.states[s.key]}`).join(', ')}>
          {STATES.filter((s) => o.states[s.key]).map((s) => (
            <div key={s.key} style={{ width: `${(o.states[s.key] / total) * 100}%`, background: s.color }} title={`${s.label}: ${o.states[s.key]}`} />
          ))}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
          {STATES.map((s) => (
            <li key={s.key}>
              <button onClick={() => onPick(s.key)} className="group text-left" title={s.hint}>
                <span className="flex items-center gap-1.5 text-[13px] text-soft group-hover:text-ink">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
                <span className="num block font-display text-[22px] font-semibold text-ink">{o.states[s.key]}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-3 divide-x divide-line border-t border-line lg:grid-cols-1 lg:divide-x-0 lg:divide-y lg:border-l lg:border-t-0">
        <HeroFact label="Topshirish muddati o'tgan" value={o.overdue.length} tone={o.overdue.length ? 'bad' : 'good'}
          sub={o.overdue.length ? `eng ko'pi ${days(-o.overdue[0].left)} kech` : "hammasi muddatida"} onClick={() => onPick('overdue')} />
        <HeroFact label="7 kun ichida topshiriladi" value={o.due_soon.length}
          sub={o.due_soon.length ? `eng yaqini ${o.due_soon[0].left ? `${o.due_soon[0].left} kundan keyin` : 'bugun'}` : "yaqin kunlarda yo'q"} onClick={() => onPick('due')} />
        <HeroFact label="Davrda topshirildi" value={o.delivered.count}
          tone={o.delivered.late ? 'bad' : null}
          sub={o.delivered.count ? `${fmtPct(o.delivered.on_time_pct)} o'z vaqtida · o'rtacha ${days(fmtNum(o.delivered.avg_lead_days))}da` : 'bu davrda yopilgan zakaz yo\'q'} />
      </div>
    </section>
  );
}

function HeroFact({ label, value, sub, tone, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cx('flex flex-col justify-center gap-0.5 px-4 py-4 text-left sm:px-5', onClick && 'hover:bg-sunken/60')}>
      <span className="text-[12.5px] text-soft sm:text-[13px]">{label}</span>
      <span className={cx('num font-display text-[26px] font-semibold leading-tight', tone === 'bad' ? 'text-bad' : tone === 'good' ? 'text-good' : 'text-ink')}>{value}</span>
      <span className="text-[12px] text-faint">{sub}</span>
    </Tag>
  );
}

/** Ishlab chiqarish oqimi: zakaz qaysi bosqichda turibdi va bosqichlar rejaga qanchalik amal qilyapti. */
export function Pipeline({ o }) {
  return (
    <Card title="Ishlab chiqarish oqimi" hint="Hozir har bosqichda nechta zakaz turibdi va davrda bosqichlar rejaga qanchalik amal qildi">
      <ol className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {o.pipeline.map((p, i) => (
          <li key={p.key} className="relative">
            <div className={cx('h-full rounded-xl border px-4 py-3.5', p.now_late ? 'border-bad/40 bg-bad/[0.04]' : 'border-line bg-sunken/50')}>
              <p className="flex items-center justify-between text-[13px] font-medium text-soft">
                <span><span className="text-faint">{i + 1}.</span> {STAGE[p.key]}</span>
              </p>
              <p className="mt-1 flex items-baseline gap-1.5">
                <span className="num font-display text-[30px] font-semibold leading-none text-ink">{p.now}</span>
                <span className="text-[12.5px] text-soft">zakaz hozir</span>
              </p>
              <p className={cx('mt-1 text-[12.5px]', p.now_late ? 'font-medium text-bad' : 'text-faint')}>
                {p.now_late ? `${p.now_late} tasi rejadan kech` : 'rejadan kechikkan yo\'q'}
              </p>
              <div className="mt-3 border-t border-line pt-2.5 text-[12.5px] text-soft">
                {p.done ? (
                  <>
                    <p className="flex justify-between gap-2"><span>Davrda tugatildi</span><span className="num whitespace-nowrap font-medium text-ink">{p.done}</span></p>
                    <p className="flex justify-between gap-2"><span>O'z vaqtida</span>
                      <span className={cx('num whitespace-nowrap font-medium', p.on_time_pct !== null && p.on_time_pct < 60 ? 'text-bad' : 'text-ink')}>{fmtPct(p.on_time_pct)}</span></p>
                    <p className="flex justify-between gap-2"><span>O'rtacha davomiylik</span><span className="num whitespace-nowrap font-medium text-ink">{p.avg_days !== null ? days(fmtNum(p.avg_days)) : '—'}</span></p>
                    {p.avg_late_days !== null && (
                      <p className="flex justify-between gap-2"><span>Kechikkanda o'rtacha</span><span className="num whitespace-nowrap font-medium text-bad">+{days(fmtNum(p.avg_late_days))}</span></p>
                    )}
                  </>
                ) : (
                  <p className="text-faint">Davrda bu bosqichni tugatgan zakaz yo'q</p>
                )}
              </div>
              {p.people?.length > 0 && (
                <ul className="mt-2.5 space-y-1.5 border-t border-line pt-2.5 text-[12.5px]">
                  {p.people.map((w) => (
                    <li key={w.name} title={`${w.done} tugatgan (${w.late} kech) · ${w.now} hozir qo'lida`}>
                      <span className="block truncate text-ink">{w.name}</span>
                      <span className="num block text-soft">
                        {w.done ? <>{w.done} tugatgan{w.late ? <span className="text-bad"> ({w.late} kech)</span> : ''}</> : ''}
                        {w.now ? <span className="text-faint">{w.done ? ' · ' : ''}{w.now} hozir</span> : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {i < o.pipeline.length - 1 && (
              <ChevronRight size={16} className="absolute -right-[13px] top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-panel text-faint xl:block" aria-hidden />
            )}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function OrderState({ v }) {
  if (v.finished) return v.late_days > 0 ? <Status tone="bad">Topshirildi · {days(v.late_days)} kech</Status> : <Status tone="good">O'z vaqtida topshirildi</Status>;
  if (v.left !== null && v.left < 0) return <Status tone="bad">Topshirish {days(-v.left)} o'tdi</Status>;
  if (v.stage_late > 0) return <Status tone="bad">{STAGE[v.current]} rejadan {days(v.stage_late)} kech</Status>;
  if (v.stopped) return <Status tone="warn"><PauseCircle size={13} aria-hidden /> Stopda</Status>;
  if (v.left !== null) return <Status tone={v.left <= 2 ? 'warn' : null}><Clock size={13} aria-hidden /> {v.left ? `${days(v.left)} qoldi` : 'Bugun topshiriladi'}</Status>;
  return <Status>Muddat yozilmagan</Status>;
}

/** Zakazlar ro'yxati (bosilsa — bosqichlar bo'yicha reja va haqiqiy sanalar). */
export function OrderList({ title, hint, rows, empty, onOpen }) {
  return (
    <Card title={title} hint={hint} pad={false}>
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((v) => (
            <li key={v.number}>
              <button onClick={() => onOpen(v)} className="grid w-full gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-sunken/70 sm:grid-cols-[1fr_auto] sm:items-center">
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-ink" title={clean(v.title)}>{clean(v.title)}</span>
                  <span className="block truncate text-[12.5px] text-soft">
                    {v.current ? `${STAGE[v.current]} bosqichida` : 'Yakunlangan'}
                    {v.seller ? ` · sotuvchi ${v.seller}` : ''}{v.age_days !== null ? ` · ${v.age_days}-kun` : ''}
                  </span>
                </span>
                <OrderState v={v} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-[13.5px] text-faint">{empty}</p>
      )}
    </Card>
  );
}

/** Bitta zakaz: bosqichlar bo'yicha reja va haqiqiy sanalar (ertalabki rasm bilan bir xil). */
export function OrderDialog({ order, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (order) ref.current?.showModal();
  }, [order]);
  if (!order) return null;
  const span = (a, b) => (a ? `${fmtDt(a, { time: false })} – ${b ? fmtDt(b, { time: false }) : 'davom etmoqda'}` : '—');
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(760px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold">{clean(order.title)}</h2>
          <p className="mt-0.5 text-[13px] text-soft">
            Zakaz {fmtDt(order.start, { time: false })} · topshirish {order.deadline ? fmtDt(order.deadline, { time: false }) : 'yozilmagan'}
            {order.seller ? ` · sotuvchi ${order.seller}` : ''}{order.routes?.length ? ` · ${order.routes.join(', ').toLowerCase()}` : ''}
          </p>
          <div className="mt-2"><OrderState v={order} /></div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="bg-sunken/60 text-left text-soft">
              {['Bosqich', 'Reja', 'Haqiqiy', 'Farq', 'Kim'].map((h) => <th key={h} className="whitespace-nowrap border-b border-line px-4 py-2.5 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {order.stages.map((s) => (
              <tr key={s.key} className={cx('border-b border-line last:border-0', s.key === order.current && 'bg-brand/[0.06]')}>
                <td className="whitespace-nowrap px-4 py-2.5 font-medium">{STAGE[s.key]}{s.key === order.current ? <span className="ml-1.5 text-[12px] font-normal text-brand">hozir</span> : null}</td>
                <td className="num whitespace-nowrap px-4 py-2.5 text-soft">{s.plan_e ? span(s.plan_s, s.plan_e) : '—'}</td>
                <td className="num whitespace-nowrap px-4 py-2.5">{s.real_s || s.real_e ? span(s.real_s || s.real_e, s.real_e) : s.done ? "o'tkazib yuborilgan" : '—'}</td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  {s.late_days === null ? '—' : s.late_days > 0 ? <Status tone="bad">+{days(s.late_days)}</Status> : <Status tone="good">o'z vaqtida</Status>}
                </td>
                <td className="min-w-[160px] px-4 py-2.5 text-soft">{s.who || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {order.where && <p className="border-t border-line px-5 py-3 text-[13px] text-soft">{order.where}</p>}
      {order.stop_hours > 0 && <p className="px-5 pb-3 text-[13px] text-soft">Stopda jami: {fmtNum(order.stop_hours)} soat</p>}
    </dialog>
  );
}
