import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, Check, Clock, Flag, PauseCircle, Truck, X } from 'lucide-react';
import { fmtDt, fmtNum, fmtPct } from '../lib';
import { Card, Face, Status, cx, useCountUp } from './ui';
import Obj from './Obj';
import lineFilm from '../assets/line.mp4';
import lineStill from '../assets/line.webp';

/* Zakazlar — botning zakaz tahlilidan (order_topics.view): Umumiy holatning asosiy qismi. */

export const STAGE = { KONTROL: 'Kontrol', KROY: 'Kroy', RASPIL: 'Raspil', SEH: 'Seh', UST: 'Ustanovka' };
const STAGE_OBJ = { KONTROL: 'kontrol', KROY: 'kroy', RASPIL: 'raspil', SEH: 'seh', UST: 'ust' };
const STATES = [
  { key: 'late', label: 'Kechikmoqda', color: 'var(--st-bad)', hint: "topshirish muddati o'tgan yoki bosqich rejadan chiqqan" },
  { key: 'stopped', label: 'Stopda', color: 'var(--st-warn)', hint: "Trello'da stop listida" },
  { key: 'kontrol', label: 'Kontrolda', color: 'var(--st-info)', hint: 'kroy hali boshlanmagan' },
  { key: 'ontime', label: 'Vaqtida', color: 'var(--st-good)', hint: 'reja bo\'yicha ketyapti' },
];
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
const days = (n) => `${n} kun`;

/** Taxtadagi filtrlar: holat tugmalari va o'ngdagi sonlar. */
const FOCUS = {
  late: { title: 'Kechikmoqda', test: (v) => v.state === 'late' },
  stopped: { title: 'Stopda', test: (v) => v.stopped },
  kontrol: { title: 'Kontrolda', test: (v) => v.current === 'KONTROL' },
  ontime: { title: 'Vaqtida', test: (v) => v.state === 'ontime' },
  overdue: { title: "Topshirish muddati o'tgan", test: (v) => v.left !== null && v.left < 0 },
  due: { title: '7 kun ichida topshiriladi', test: (v) => v.left !== null && v.left >= 0 && v.left <= 7 },
};
const lateBy = (v) => Math.max(v.left !== null ? -v.left : 0, v.stage_late || 0, 0);
const worstFirst = (a, b) => lateBy(b) - lateBy(a) || (a.left ?? 9999) - (b.left ?? 9999);
/** "2669 Mahmud aka Tuzel kuxnya (+FASAD)" -> raqamsiz va qavssiz nom (raqam birkada alohida turadi). */
const shortName = (v) => clean(v.title).replace(/^\d+\s*/, '').replace(/\s*\([^)]*\)?\s*$/, '') || clean(v.title);

/**
 * Zakaz oynasini ochish: bosilgan birka/qator o'sib oynaga aylanadi (View Transitions; yo'q brauzerda — oddiy ochiladi).
 * Qaytaradi [order, open(v, element), close].
 */
export function useOrderDialog() {
  const [order, setOrder] = useState(null);
  const open = (v, el) => {
    if (!el || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return setOrder(v);
    const root = document.documentElement;
    el.style.viewTransitionName = 'order';
    root.classList.add('vt-order');
    const t = document.startViewTransition(() => { el.style.viewTransitionName = ''; flushSync(() => setOrder(v)); });
    t.finished.finally(() => { el.style.viewTransitionName = ''; root.classList.remove('vt-order'); });
    return undefined;
  };
  return [order, open, () => setOrder(null)];
}

/** Holat ikki-uch so'zda (birka va kalendar): [matn, rang klassi]. To'liq yozuvi — OrderState. */
export function shortState(v) {
  if (v.finished) return v.late_days > 0 ? [`${days(v.late_days)} kech topshirildi`, 'bd-late'] : v.late_days === null ? ['topshirildi', 'text-soft'] : ["o'z vaqtida topshirildi", 'text-good'];
  if (v.left !== null && v.left < 0) return [`muddat ${days(-v.left)} o'tdi`, 'bd-late'];
  if (v.stage_late > 0) return [`${days(v.stage_late)} kech`, 'bd-late'];
  if (v.stopped) return ['stopda', 'text-warn'];
  if (v.left === null) return ['muddatsiz', 'text-soft'];
  return [v.left ? `${days(v.left)} qoldi` : 'bugun topshiriladi', v.left <= 2 ? 'text-warn' : 'text-soft'];
}

function Tile({ v, onOpen, i }) {
  const late = lateBy(v);
  const [text, tone] = shortState(v);
  return (
    <button onClick={(e) => onOpen(v, e.currentTarget)} title={clean(v.title)} className={cx('bd-tile', late > 0 && 'is-late')}
      style={{ '--heat': `${Math.round(6 + Math.min(late, 24) * 0.8)}%`, animationDelay: `${Math.min(i, 9) * 28}ms` }}>
      <span className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="num font-display text-[13.5px] font-semibold text-ink">{v.number}</span>
        <span className={cx('num whitespace-nowrap text-[12px] font-medium', tone)}>{text}</span>
      </span>
      <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-soft">{shortName(v)}</span>
    </button>
  );
}

/** "6 tasi kech" / "rejada" / filtrda "10 tadan" */
const stationNote = (p, shown) => (shown !== undefined ? `${p.now} tadan` : p.now_late > 0 ? `${p.now_late} tasi kech` : p.now ? 'rejada' : "bo'sh");

/**
 * Jonli sex (film/line.py): konveyerda shkaf besh bekatdan o'tib yig'iladi. Kadr teng beshga bo'linadi va ustunlar ustiga tushadi.
 * Bekat chirog'i zakazlardan: kech qolgani bor — qizil, bo'sh — o'chgan. Ekranda ko'rinmasa film to'xtaydi.
 */
function Line({ pipeline, shown, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) return undefined; // rasm turadi
    v.muted = true;
    v.src = lineFilm;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); });
    io.observe(v);
    return () => { io.disconnect(); v.pause(); v.removeAttribute('src'); v.load(); };
  }, []);
  return (
    <div className="ln">
      <div className="ln-in">
        <video ref={ref} poster={lineStill} loop muted playsInline disablePictureInPicture disableRemotePlayback preload="none" tabIndex={-1} aria-hidden />
        <ol>
          {pipeline.map((p) => {
            const n = shown?.[p.key];
            const late = n === undefined && p.now_late > 0;
            return (
              <li key={p.key} className={cx(late ? 'is-late' : !(n ?? p.now) && 'is-empty')}>
                <span className="ln-lamp" aria-hidden />
                <button onClick={() => onPick(p.key)} className="ln-sign">
                  <b className="num font-display">{n ?? p.now}</b>
                  <span>{STAGE[p.key]}<small>{stationNote(p, n)}</small></span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/** Bosqich boshi: 3D buyumi, burchagida soni; keyingi bosqichga nuqtalar oqadi. `dup` — katta ekranda sex bekati ustida bor. */
function LaneHead({ p, last, shown, dup }) {
  const filtered = shown !== undefined; // filtrda bekat — topilganlar soni, izohi "9 tadan"
  const late = !filtered && p.now_late > 0;
  return (
    <div className={cx('bd-head obj-host', dup && 'is-dup')}>
      <span className="bd-obj"><Obj name={STAGE_OBJ[p.key]} size={52} /><b className={cx('num', late && 'is-late')}>{shown ?? p.now}</b></span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold leading-tight text-ink">{STAGE[p.key]}</span>
        <span className={cx('block whitespace-nowrap text-[12px]', late ? 'font-medium text-bad' : 'text-soft')}>
          {stationNote(p, shown)}
        </span>
      </span>
      {!last && <span className={cx('ui-flow bd-flow', !p.now && 'is-idle')} aria-hidden />}
    </div>
  );
}

const LANE_MAX = 10; // undan ko'pi «yana N ta» ostida — taxta bir ekranga sig'sin

/**
 * Sex taxtasi: ishlab chiqarishdagi har zakaz hozir turgan bosqichi ustunida, eng kechikkani tepada (to'qroq qizil).
 * Tepadagi holat va sonlar — filtr: bosilsa taxtada faqat o'shalar qoladi.
 */
export function Board({ o, onOpen }) {
  const [focus, setFocus] = useState(null);
  const [more, setMore] = useState({});
  const total = o.open || 0;
  const shownTotal = useCountUp(total);
  const pick = (k) => setFocus((f) => (f === k ? null : k));
  const list = o.list.filter(focus ? FOCUS[focus].test : () => true).sort(worstFirst);
  const lost = list.filter((v) => !STAGE[v.current]);
  const lanes = useRef({});
  const toLane = (k) => lanes.current[k]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const facts = [
    { k: 'overdue', n: o.overdue.length, label: "muddati o'tgan", bad: o.overdue.length > 0 },
    { k: 'due', n: o.due_soon.length, label: '7 kunda topshiriladi' },
  ];
  return (
    <section className="bd-wrap rounded-card border border-line bg-panel shadow-card" aria-label="Ishlab chiqarishdagi zakazlar">
      <div className="bd-night night">
      <div className="bd-top">
        <p className="flex items-baseline gap-2.5">
          <span className="num font-display text-[46px] font-semibold leading-none tracking-tight text-ink">{shownTotal}</span>
          <span className="text-[13.5px] leading-snug text-soft"><b className="block text-[15px] font-semibold text-ink">zakaz ishda</b>
            {o.avg_age_days !== null ? `o'rtacha ${fmtNum(o.avg_age_days)} kundan beri` : ''}</span>
        </p>
        <div className="min-w-0">
          <div className="ui-reveal flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-sunken" role="img"
            aria-label={STATES.map((s) => `${s.label}: ${o.states[s.key]}`).join(', ')}>
            {STATES.filter((s) => o.states[s.key]).map((s) => (
              <span key={s.key} className="bd-share" style={{ flexGrow: o.states[s.key], background: s.color, opacity: focus && focus !== s.key ? 0.25 : 1 }} />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {STATES.map((s) => {
              const n = o.list.filter(FOCUS[s.key].test).length; // stopdagi zakaz kechikkan bo'lsa ham stopda sanaladi (chiziqda — bir marta)
              return (
                <button key={s.key} onClick={() => pick(s.key)} aria-pressed={focus === s.key} title={s.hint} disabled={!n} className="bd-pick">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label} <b className="num">{n}</b>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex gap-1.5">
          {facts.map((x) => (
            <button key={x.k} onClick={() => pick(x.k)} aria-pressed={focus === x.k} disabled={!x.n} className="bd-pick bd-fact">
              <b className={cx('num font-display text-[21px] font-semibold leading-none', x.bad ? 'text-bad' : 'text-ink')}>{x.n}</b>
              <span>{x.label}</span>
            </button>
          ))}
          <a href="#/orders" className="bd-pick bd-fact">
            <b className={cx('num font-display text-[21px] font-semibold leading-none', o.delivered.late ? 'text-bad' : 'text-ink')}>{o.delivered.count}</b>
            <span>davrda topshirildi</span>
          </a>
        </div>
      </div>
      <Line pipeline={o.pipeline} onPick={toLane} shown={focus ? Object.fromEntries(o.pipeline.map((p) => [p.key, list.filter((v) => v.current === p.key).length])) : undefined} />
      </div>
      {focus && (
        <p className="flex flex-wrap items-center gap-x-3 border-b border-line bg-brand/[0.06] px-5 py-2 text-[13px] text-ink" role="status">
          {FOCUS[focus].title}: {list.length} ta zakaz ko'rsatilyapti
          <button onClick={() => setFocus(null)} className="font-medium text-brand underline-offset-2 hover:underline">Hammasini ko'rsatish</button>
        </p>
      )}
      <ol className="bd">
        {o.pipeline.map((p, i) => {
          const rows = list.filter((v) => v.current === p.key);
          const cut = more[p.key] ? rows : rows.slice(0, LANE_MAX);
          return (
            <li key={p.key} className="bd-lane" ref={(el) => { lanes.current[p.key] = el; }}>
              <LaneHead dup p={p} last={i === o.pipeline.length - 1} shown={focus ? rows.length : undefined} />
              <div className="bd-tiles">
                {cut.map((v, k) => <Tile key={v.number} v={v} onOpen={onOpen} i={k} />)}
                {rows.length > LANE_MAX && (
                  <button onClick={() => setMore({ ...more, [p.key]: !more[p.key] })} className="rounded-lg py-1.5 text-[12.5px] font-medium text-brand hover:bg-sunken">
                    {more[p.key] ? "Kamroq ko'rsatish" : `Yana ${rows.length - LANE_MAX} ta`}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {(lost.length > 0 || o.no_deadline > 0) && (
        <p className="border-t border-line px-5 py-2.5 text-[12.5px] text-soft">
          {o.no_deadline > 0 && <>{o.no_deadline} ta zakaz kartasida topshirish sanasi yozilmagan. </>}
          {lost.length > 0 && <>Bosqichi aniqlanmagan: {lost.map((v) => (
            <button key={v.number} onClick={(e) => onOpen(v, e.currentTarget)} className="mr-2 font-medium text-brand">{v.number}</button>))}</>}
        </p>
      )}
    </section>
  );
}

/** Bosqichlar: hozir nechta zakaz, davrda o'rtacha necha kun ketdi (reja bilan yonma-yon, umumiy o'lchovda) va kim ishladi. */
export function Pipeline({ o }) {
  const max = Math.max(1, ...o.pipeline.flatMap((p) => [p.avg_days || 0, p.avg_plan_days || 0]));
  return (
    <Card title="Bosqichlar: reja va amalda" hint="Davrda shu bosqichni tugatgan zakazlarga o'rtacha necha kun ketdi. Eng uzun chiziq zakazni eng ko'p ushlagan bosqich" pad={false} className="bd-wrap">
      <ol className="bd">
        {o.pipeline.map((p, i) => (
          <li key={p.key} className="bd-lane">
            <LaneHead p={p} last={i === o.pipeline.length - 1} />
            <div className="text-[12.5px] text-soft">
              {p.done ? (
                <>
                  {p.avg_days !== null && (
                    <dl className="bd-dur">
                      <dt>amalda</dt><dd><span className={cx('ui-grow', p.avg_plan_days !== null && p.avg_days > p.avg_plan_days ? 'bg-bad' : 'bg-good')} style={{ width: `${(p.avg_days / max) * 100}%` }} /></dd>
                      <dd className="num font-semibold text-ink">{days(fmtNum(p.avg_days))}</dd>
                      {p.avg_plan_days !== null && (<>
                        <dt>reja</dt><dd><span className="ui-grow bg-faint/60" style={{ width: `${(p.avg_plan_days / max) * 100}%` }} /></dd>
                        <dd className="num">{days(fmtNum(p.avg_plan_days))}</dd>
                      </>)}
                    </dl>
                  )}
                  <p className="mt-2 leading-snug">
                    {p.done} ta tugadi{p.on_time_pct !== null && <>, <span className={cx('font-medium', p.on_time_pct < 60 ? 'text-bad' : 'text-ink')}>{fmtPct(p.on_time_pct)} vaqtida</span></>}
                    {p.avg_late_days !== null && <span className="block">kechikkani o'rtacha {days(fmtNum(p.avg_late_days))}ga</span>}
                  </p>
                </>
              ) : <p className="text-faint">Davrda bu bosqichni tugatgan zakaz yo'q</p>}
              {p.people?.length > 0 && (
                <ul className="mt-2.5 space-y-1.5 border-t border-line pt-2.5">
                  {p.people.map((w) => (
                    <li key={w.name} title={`${w.done} tugatgan (${w.late} kech), ${w.now} hozir qo'lida`}>
                      <span className="block truncate text-ink">{w.name}</span>
                      <span className="num block">
                        {w.done ? <>{w.done} tugatgan{w.late ? <span className="text-bad"> ({w.late} kech)</span> : ''}</> : ''}
                        {w.now ? <span className="text-faint">{w.done ? ', ' : ''}{w.now} hozir</span> : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function OrderState({ v }) {
  if (v.finished) return v.late_days > 0 ? <Status tone="bad">Topshirildi · {days(v.late_days)} kech</Status> : v.late_days === null ? <Status>Topshirildi · muddatsiz</Status> : <Status tone="good">O'z vaqtida topshirildi</Status>;
  if (v.left !== null && v.left < 0) return <Status tone="bad">Topshirish {days(-v.left)} o'tdi</Status>;
  if (v.stage_late > 0) return <Status tone="bad">{STAGE[v.current]} rejadan {days(v.stage_late)} kech</Status>;
  if (v.stopped) return <Status tone="warn"><PauseCircle size={13} aria-hidden /> Stopda</Status>;
  if (v.left !== null) return <Status tone={v.left <= 2 ? 'warn' : null}><Clock size={13} aria-hidden /> {v.left ? `${days(v.left)} qoldi` : 'Bugun topshiriladi'}</Status>;
  return <Status>Muddat yozilmagan</Status>;
}

const stageKind = (s, order) => (s.late_days > 0 ? 'late' : s.key === order.current ? 'cur' : s.real_e ? 'done' : s.done && !(s.real_s || s.real_e) ? 'skip' : 'todo');

/**
 * Zakaz yo'li xaritasi: bekatlar Kontrol → … → Ustanovka, yo'l hozirgi bekatgacha chizilib boradi, mashina shu yerga yetib keladi.
 * Har bekat ustida kim ishlagani (bosh harflar), ostida rejaga nisbatan: «+N kun» kech / «vaqtida» / «hozir».
 */
function RouteMap({ order }) {
  const st = order.stages;
  const at = order.current ? Math.max(0, st.findIndex((s) => s.key === order.current)) : st.length - 1;
  const pos = (k) => (k / (st.length - 1)) * 100;
  const lateAny = st.some((s) => s.late_days > 0);
  return (
    <div className="rm" role="img" aria-label={st.map((s) => `${STAGE[s.key]}: ${s.late_days > 0 ? `${s.late_days} kun kech` : stageKind(s, order) === 'cur' ? 'hozir shu yerda' : s.real_e ? "o'z vaqtida" : 'hali emas'}`).join('; ')}>
      <div className="rm-road">
        <span className={cx('rm-fill', lateAny && 'is-late')} style={{ '--to': `${pos(at)}%` }} />
        <span className={cx('rm-car', !order.current && 'is-done')} style={{ '--at': pos(at) }}>
          {order.current ? <Truck size={14} strokeWidth={2.4} /> : <Flag size={13} strokeWidth={2.6} />}
        </span>
      </div>
      <ol>
        {st.map((s, k) => {
          const kind = stageKind(s, order);
          const who = (s.who || '').split(/\s*·\s*/).filter(Boolean).slice(0, 2);
          return (
            <li key={s.key} className={cx('rm-stop', `is-${kind}`)} style={{ left: `${pos(k)}%`, animationDelay: `${200 + k * 110}ms` }}>
              <span className="rm-who">
                {who.map((n) => <span key={n} title={n}><Face name={n} /></span>)}
              </span>
              <span className="rm-node">{kind === 'done' ? <Check size={11} strokeWidth={3.4} /> : kind === 'late' ? '!' : null}</span>
              <span className="rm-name">{STAGE[s.key]}</span>
              <span className="rm-note num">
                {s.late_days > 0 ? `+${fmtNum(s.late_days)} kun` : kind === 'cur' ? 'hozir' : s.late_days !== null ? (s.late_days < 0 ? `${fmtNum(-s.late_days)} kun erta` : 'vaqtida') : kind === 'skip' ? "o'tdi" : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Bitta zakaz: bosqichlar bo'yicha reja va haqiqiy sanalar (ertalabki rasm bilan bir xil). */
export function OrderDialog({ order, onClose }) {
  const ref = useRef(null);
  useLayoutEffect(() => { // layout: morf suratga olinishidan oldin oyna ochiq bo'lsin
    if (order) ref.current?.showModal();
  }, [order]);
  if (!order) return null;
  const span = (a, b) => (a ? `${fmtDt(a, { time: false })} – ${b ? fmtDt(b, { time: false }) : 'davom etmoqda'}` : '—');
  return (
    <dialog ref={ref} onClose={onClose} className="od m-auto w-[min(640px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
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
      <RouteMap order={order} />
      <ol className="px-5 py-4">
        {order.stages.map((s, i) => {
          const cur = s.key === order.current;
          const late = s.late_days > 0;
          const real = s.real_s || s.real_e;
          const kind = stageKind(s, order);
          return (
            <li key={s.key} className={cx('ui-tl relative grid grid-cols-[28px_1fr] gap-x-3 pb-5 last:pb-0', `is-${kind}`)} style={{ animationDelay: `${120 + i * 70}ms` }}>
              {i < order.stages.length - 1 && <span className="ui-tl-line absolute bottom-0 left-[13px] top-[30px] w-0.5 rounded-full" aria-hidden />}
              <span className="ui-tl-node mt-0.5" aria-hidden>
                {kind === 'done' ? <Check size={14} strokeWidth={3} /> : kind === 'late' ? <AlertTriangle size={13} strokeWidth={2.6} /> : null}
              </span>
              <div className={cx('obj-host relative min-w-0 rounded-xl py-2.5 pl-3.5 pr-[78px]', cur ? 'bg-brand/[0.07] ring-1 ring-brand/25' : 'bg-sunken/60')}>
                <Obj name={STAGE_OBJ[s.key]} size={64} className={cx('tl-obj', kind === 'todo' && 'is-dim')} />
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-[14px] font-semibold text-ink">
                    {STAGE[s.key]}{cur && <span className="ml-1.5 text-[12px] font-medium text-brand">hozir shu yerda</span>}
                  </span>
                  {s.late_days === null ? null : late ? <Status tone="bad">+{days(s.late_days)} kech</Status> : <Status tone="good">o'z vaqtida</Status>}
                </p>
                <dl className="mt-1.5 grid gap-x-4 gap-y-0.5 text-[12.5px] sm:grid-cols-[auto_1fr]">
                  <dt className="text-faint">Reja</dt>
                  <dd className="num text-soft">{s.plan_e ? span(s.plan_s, s.plan_e) : '—'}</dd>
                  <dt className="text-faint">Haqiqiy</dt>
                  <dd className="num text-ink">{real ? span(real, s.real_e) : s.done ? "o'tkazib yuborilgan" : 'hali boshlanmagan'}</dd>
                  {s.who && <><dt className="text-faint">Kim</dt><dd className="text-soft">{s.who}</dd></>}
                </dl>
              </div>
            </li>
          );
        })}
      </ol>
      {order.where && <p className="border-t border-line px-5 py-3 text-[13px] text-soft">{order.where}</p>}
      {order.stop_hours > 0 && <p className="px-5 pb-3 text-[13px] text-soft">Stopda jami: {fmtNum(order.stop_hours)} soat</p>}
    </dialog>
  );
}
