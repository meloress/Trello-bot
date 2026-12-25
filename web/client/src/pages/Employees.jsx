import { cloneElement, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BellOff, Check, Crown, Flag, Info, Link2Off, Pause, Play, Plus, RotateCcw, Trophy, UserMinus, UserPlus, X } from 'lucide-react';
import { Bar as RBar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MONTHS, ROLE, api, roleName, ballTone, can, fmtBall, fmtPct, getMe, go, podium, qs, raceAt, raceFrames, useApi } from '../lib';
import { Bar as PctBar, Button, Card, ErrorBox, Face, Loading, Metric, PageHeader, Segmented, cx, Empty, useCountUp } from '../components/ui';
import DataTable from '../components/DataTable';
import { DeptDialog } from './Settings';
import { TitleDialog } from './Titles';

const select = 'rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none';
const FIELD = ['worker', 'brigadier'];
const GROUPS = [
  { id: 'field', label: 'Ishchi va brigadirlar', test: (r) => FIELD.includes(r.role) },
  { id: 'sales', label: 'Sotuvchilar', test: (r) => r.role === 'seller' },
  { id: 'lead', label: 'Rahbariyat', test: (r) => ['admin', 'supervisor', 'observer'].includes(r.role) },
  { id: 'all', label: 'Hammasi', test: () => true },
];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const nameWidth = () => (window.innerWidth < 640 ? 112 : 170); // telefonda grafikka joy qolsin

export function Avatar({ name, size = 34, className }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', className || 'bg-brand/10 text-brand')}
      style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden>
      <Face name={name} />
    </span>
  );
}

/** Ulanish belgisi: Trello (ish ballga tushishi uchun) va Telegram (bot xabarlari uchun). */
export function Links({ r }) {
  return (
    <>
      {!r.has_trello && (
        <span title="Trello akkaunti bog'lanmagan — Trello'dagi ishi hisoblanmaydi" className="inline-flex items-center text-warn">
          <Link2Off size={13} aria-hidden /><span className="sr-only">Trello bog'lanmagan</span>
        </span>
      )}
      {!r.has_telegram && (
        <span title="Telegram ulanmagan — bot xabarlari yetib bormaydi" className="inline-flex items-center text-warn">
          <BellOff size={13} aria-hidden /><span className="sr-only">Telegram ulanmagan</span>
        </span>
      )}
    </>
  );
}

const COLUMNS = [
  {
    key: 'full_name', label: 'Xodim', sort: (r) => r.full_name, csv: (r) => `${r.full_name} (${roleName(r)})`,
    render: (r) => (
      <div className="flex min-w-[190px] items-center gap-2.5">
        <Avatar name={r.full_name} />
        <div>
          <p className="flex items-center gap-1.5 font-medium text-ink">{r.full_name}<Links r={r} /></p>
          <p className="text-[12.5px] text-soft">{roleName(r)}</p>
        </div>
      </div>
    ),
  },
  { key: 'department', label: "Bo'lim", render: (r) => r.department || <span className="text-faint">—</span> },
  {
    key: 'op', label: "Zakaz bosqichlari rejada", sort: (r) => r.order_stages?.on_time_pct ?? null,
    csv: (r) => (r.order_stages?.done ? `${r.order_stages.on_time_pct}% (${r.order_stages.done} bosqich, ${r.order_stages.late} kech)` : ''),
    render: (r) => (r.order_stages?.done ? (
      <div>
        <PctBar pct={r.order_stages.on_time_pct} tone={r.order_stages.on_time_pct < 60 ? 'bad' : 'good'} />
        <p className="text-[12px] text-faint">{r.order_stages.done} bosqich{r.order_stages.late ? <span className="text-bad"> · {r.order_stages.late} kech</span> : ''}</p>
      </div>
    ) : <span className="text-faint">—</span>),
  },
  {
    key: 'on', label: "Hozir qo'lida", align: 'right', sort: (r) => r.order_stages?.now ?? null,
    csv: (r) => (r.order_stages ? `${r.order_stages.now} (${r.order_stages.now_late} kech)` : ''),
    render: (r) => (r.order_stages?.now ? (
      <span className={r.order_stages.now_late ? 'font-medium text-bad' : ''}>{r.order_stages.now}{r.order_stages.now_late ? ` (${r.order_stages.now_late} kech)` : ''}</span>
    ) : <span className="text-faint">—</span>),
  },
  {
    key: 'checklist_pct', label: 'Checklist', csv: (r) => r.checklist_pct ?? '',
    render: (r) => <PctBar pct={r.checklist_pct} tone={r.checklist_pct !== null && r.checklist_pct < 70 ? 'bad' : 'good'} />,
  },
  {
    key: 'src', label: 'Ball manbalari', sort: (r) => r.trello + r.checklist + r.vazifa + (r.manual || 0),
    csv: (r) => `Trello ${r.trello}; Checklist ${r.checklist}; Vazifa ${r.vazifa}; Qo'lda ${r.manual || 0}`,
    render: (r) => {
      const parts = [['Trello', r.trello], ['Checklist', r.checklist], ['Vazifa', r.vazifa], ["Qo'lda", r.manual]].filter(([, v]) => v);
      return parts.length ? (
        <span className="text-[12.5px] text-soft">{parts.map(([k, v], i) => (
          <span key={k}>{i ? ' · ' : ''}{k} <span className={cx('num font-medium', ballTone(v))}>{fmtBall(v)}</span></span>
        ))}</span>
      ) : <span className="text-faint">—</span>;
    },
  },
  {
    key: 'total', label: 'Jami ball', align: 'right', csv: (r) => r.total,
    render: (r) => (
      <div>
        <p className={cx('font-semibold', ballTone(r.total))}>{fmtBall(r.total)}</p>
        <p className="text-[11.5px] font-normal text-faint">oldin {fmtBall(r.prev_total ?? 0)}</p>
      </div>
    ),
  },
];

const MEDAL = ['', 'ui-medal-1', 'ui-medal-2', 'ui-medal-3'];
const PLINTH = [0, 76, 50, 30];

/** Shohsupaning bitta o'rni: halqali avatar + medal tangasi, ball (sanaydi), sabab chiplari, ostida yaltiroq poydevor. */
function Seat({ r, place }) {
  const ball = useCountUp(fmtBall(r.total));
  const st = r.order_stages;
  const plan = st ? st.done - st.late : 0;
  const chips = [
    plan ? [`${plan} bosqich rejada`, 'good'] : st?.done ? [`${st.done} bosqich tugatdi`, ''] : null,
    r.checklist_asked ? [`checklist ${fmtPct(r.checklist_pct)}`, r.checklist_pct >= 90 ? 'good' : ''] : null,
  ].filter(Boolean);
  return (
    <li className={cx('ui-seat', MEDAL[place])} style={{ '--d': `${(3 - place) * 150}ms` }} aria-label={`${place}-o'rin: ${r.full_name}`}>
      {place === 1 && (
        <>
          <span className="ui-rays" aria-hidden />
          {[0, 1, 2, 3].map((i) => <span key={i} className="ui-star" aria-hidden />)}
        </>
      )}
      <div className="ui-seat-body">
        {place === 1 && <Crown className="ui-crown" size={26} strokeWidth={1.8} aria-hidden />}
        <button onClick={() => go(`employees/${r.id}`)} className="ui-seat-card ui-tilt group" data-tilt="8">
          <span className="ui-seat-ring" style={{ '--s': `${place === 1 ? 68 : 54}px` }}>
            <span className="ui-seat-av"><Face name={r.full_name} /></span>
            <span className="ui-coin num font-display" aria-hidden>{place}</span>
          </span>
          <span className="mt-2.5 line-clamp-2 w-full break-normal text-[12px] font-semibold leading-tight text-ink group-hover:text-brand sm:text-[14px]">{r.full_name}</span>
          <span className="w-full truncate text-[11.5px] text-faint">{r.department || roleName(r)}</span>
          <span className="mt-2 flex items-baseline gap-1">
            <span className={cx('num font-display font-bold leading-none', place === 1 ? 'text-[26px] sm:text-[30px]' : 'text-[21px] sm:text-[24px]', r.total ? ballTone(r.total) : 'text-ink')}>{ball}</span>
            <span className="text-[11px] font-medium text-faint">ball</span>
          </span>
          {chips.length > 0 && (
            <span className="mt-2 flex flex-wrap justify-center gap-1">
              {chips.map(([t, tone]) => <span key={t} className={cx('ui-chip', tone && `is-${tone}`)}>{t}</span>)}
            </span>
          )}
        </button>
      </div>
      <span className="ui-plinth" style={{ height: PLINTH[place] }} aria-hidden><span className="font-display">{place}</span></span>
    </li>
  );
}

const RACE_ROW = 44;
const dayName = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/**
 * Oy poygasi: davr boshidan har kun oxiridagi jami ball. Kunlar orasida ball uzluksiz oqadi (requestAnimationFrame, raceAt),
 * kim kimni o'tganda qator o'rnini CSS transform bilan almashtiradi; chiziqlar ham faqat transform — sahifa qayta o'lchanmaydi.
 * Ekranga kelganda bir marta o'zi yuradi; surgich bosilsa shu kunga silliq o'tadi. Teng ballda — alifbo bo'yicha.
 */
function Race({ people, daily, period }) {
  const sorted = useMemo(() => [...people].sort((a, b) => a.full_name.localeCompare(b.full_name, 'uz')), [people]);
  const order = useMemo(() => sorted.map((p) => p.id), [sorted]);
  const { days, frames } = useMemo(() => raceFrames(sorted, daily, period.from, period.to), [sorted, daily, period.from, period.to]);
  const last = days.length - 1;
  const stepMs = Math.max(220, Math.min(650, 9000 / Math.max(1, days.length)));
  const [t, setT] = useState(last);
  const [anim, setAnim] = useState(null); // null | 'play' | 'seek'
  const tRef = useRef(last), goal = useRef(last), box = useRef(null);
  const put = (v) => { tRef.current = v; setT(v); };
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => { goal.current = last; put(last); setAnim(null); }, [last]);
  useEffect(() => { // ko'ringanda bir marta boshidan yuradi
    if (still || !box.current || typeof IntersectionObserver !== 'function') return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); put(0); setAnim('play'); } }, { threshold: 0.35 });
    io.observe(box.current);
    return () => io.disconnect();
  }, [still, last]);
  useEffect(() => {
    if (!anim) return undefined;
    let raf, prev = performance.now();
    const step = (now) => {
      const dt = Math.min(64, now - prev); prev = now; // fon tabdan qaytganda sakramasin
      let v = tRef.current;
      if (anim === 'play') v = Math.min(last, v + dt / stepMs);
      else v += (goal.current - v) * (1 - Math.exp(-dt / 110));
      const done = anim === 'play' ? v >= last : Math.abs(goal.current - v) < 0.002;
      if (done) { put(anim === 'play' ? last : goal.current); setAnim(null); return; }
      put(v); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [anim, last, stepMs]);
  const range = useMemo(() => { const all = frames.flat().map((f) => f.v); return [Math.min(0, ...all), Math.max(0, ...all)]; }, [frames]);
  if (!sorted.length || days.length < 2 || !daily) return null;

  const [lo, hi] = range, span = hi - lo || 1;
  const zero = (-lo / span) * 100;
  const now = raceAt(frames, order, t);
  const rank = new Map(now.map((f, k) => [f.id, k]));
  const val = new Map(now.map((f) => [f.id, f.v]));
  const playing = anim === 'play';
  const day = Math.min(last, Math.ceil(t - 1e-6));
  const toggle = () => {
    if (playing) return setAnim(null);
    if (tRef.current >= last - 1e-6) put(0);
    return setAnim('play');
  };
  const seek = (v) => { goal.current = v; if (still) { put(v); setAnim(null); } else setAnim('seek'); };
  return (
    <Card title="Oy poygasi" hint="Davr boshidan har kun oxiridagi jami ball: kim kimni quvib o'tdi. Teng ballda — alifbo bo'yicha"
      actions={(
        <>
          <span className="race-day num" aria-live={playing ? 'off' : 'polite'}>{dayName(days[day])}</span>
          <Button onClick={toggle} aria-label={playing ? "To'xtatish" : 'Boshlash'}>
            {playing ? <Pause size={15} aria-hidden /> : t >= last ? <RotateCcw size={15} aria-hidden /> : <Play size={15} aria-hidden />}
            {playing ? "To'xtatish" : t >= last ? 'Qaytadan' : 'Davom'}
          </Button>
        </>
      )}>
      <div ref={box} className="race relative" style={{ height: sorted.length * RACE_ROW }}>
        <span className="race-zero" style={{ left: `calc(var(--race-name) + (100% - var(--race-name) - var(--race-val) - 12px) * ${zero / 100})` }} aria-hidden />
        {sorted.map((p) => {
          const k = rank.get(p.id), v = val.get(p.id);
          const neg = v < 0 && lo < 0 ? v / lo : 0, pos = v > 0 && hi > 0 ? v / hi : 0;
          return (
            <button key={p.id} onClick={() => go(`employees/${p.id}`)} title={`${p.full_name}: ${fmtBall(v)}`}
              className={cx('race-row', k < 3 && `ui-medal-${k + 1}`, k === 0 && 'is-lead')} style={{ transform: `translate3d(0, ${k * RACE_ROW}px, 0)`, zIndex: sorted.length - k }}>
              <span className="race-rank num">{k + 1}</span>
              <span className="flex min-w-0 items-center gap-2">
                <Avatar name={p.full_name} size={26} />
                <span className="truncate text-[13px] font-medium text-ink">{p.full_name}</span>
              </span>
              <span className="race-lane">
                <span className="race-side" style={{ left: 0, width: `${zero}%` }}>
                  <span className="race-bar is-bad" style={{ transform: `translate3d(${(1 - neg) * 100}%, 0, 0)` }} />
                </span>
                <span className="race-side" style={{ left: `${zero}%`, width: `${100 - zero}%` }}>
                  <span className="race-bar is-good" style={{ transform: `translate3d(${(pos - 1) * 100}%, 0, 0)` }} />
                </span>
              </span>
              <span className={cx('num text-right text-[13px] font-semibold', v < 0 ? 'text-bad' : v > 0 ? 'text-good' : 'text-soft')}>
                {k === 0 && <Flag size={12} className="mr-1 inline text-brand" aria-hidden />}{fmtBall(v)}
              </span>
            </button>
          );
        })}
      </div>
      <input type="range" min={0} max={last} step={1} value={day} aria-label="Kun"
        onChange={(e) => seek(Number(e.target.value))} className="race-slider mt-4 w-full" />
      <div className="mt-1 flex justify-between text-[11.5px] text-faint"><span>{dayName(days[0])}</span><span>{dayName(days[last])}</span></div>
    </Card>
  );
}

/** Shohsupa: davrning eng yaxshi uchtasi (lib.js podium). O'rtada 1-o'rin, chapda 2, o'ngda 3; bo'sh o'rin ham ko'rinadi. */
function Podium({ rows }) {
  const top = podium(rows);
  if (!top.length) return null;
  return (
    <section className="ui-stage min-w-0 rounded-card border border-line bg-panel shadow-card">
      <header className="relative flex items-start gap-3 px-5 pt-4">
        <span className="ui-trophy" aria-hidden><Trophy size={18} strokeWidth={2} /></span>
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-ink">Davrning eng yaxshilari</h2>
          <p className="mt-0.5 text-[13px] text-soft">Jarimasizlar orasidan: ball, keyin rejada tugatgan bosqichlari va checklist bo'yicha</p>
        </div>
      </header>
      <ol className="relative mx-auto grid max-w-[700px] grid-cols-3 items-end gap-2 px-3 pt-12 sm:gap-5 sm:px-6">
        {[[top[1], 2], [top[0], 1], [top[2], 3]].map(([r, place]) => (r ? <Seat key={place} r={r} place={place} /> : (
          <li key={place} className={cx('ui-seat is-empty', MEDAL[place])} style={{ '--d': `${(3 - place) * 150}ms` }}>
            <div className="ui-seat-body">
              <div className="ui-seat-card">
                <span className="ui-seat-ring" style={{ '--s': '54px' }}><span className="ui-seat-av"><UserPlus size={20} aria-hidden /></span></span>
                <span className="mt-2.5 text-[13px] font-semibold text-soft">{place}-o'rin bo'sh</span>
                <span className="mt-0.5 text-[11.5px] leading-snug text-faint">keyingi jarimasiz xodim uchun</span>
              </div>
            </div>
            <span className="ui-plinth" style={{ height: PLINTH[place] }} aria-hidden><span className="font-display">{place}</span></span>
          </li>
        )))}
      </ol>
      <div className="ui-floor" aria-hidden />
    </section>
  );
}

/** Ball reytingi: faqat balli bor xodimlar, eng ko'p yo'qotgan tepada. Rang + yozuv (ishora bilan). */
function BallRanking({ rows }) {
  const data = rows.filter((r) => r.total).sort((a, b) => a.total - b.total).map((r) => ({ id: r.id, name: r.full_name, total: r.total }));
  if (!data.length) return <Empty>Bu davrda ball yozilmagan.</Empty>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(140, data.length * 38 + 30)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke="var(--grid)" />
        <XAxis type="number" stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => fmtBall(v)}
          tickCount={5} domain={[(min) => Math.min(0, Math.floor((min * 1.45) / 5) * 5), (max) => Math.max(0, Math.ceil((max * 1.3) / 5) * 5)]} />
        <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={nameWidth()} />
        <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
          content={({ active, payload }) => active && payload?.length ? (
            <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
              <p className="font-medium text-ink">{payload[0].payload.name}</p>
              <p className="text-soft">Jami ball: <span className="num font-medium text-ink">{fmtBall(payload[0].payload.total)}</span></p>
            </div>
          ) : null} />
        <RBar dataKey="total" radius={4} maxBarSize={20} onClick={(d) => go(`employees/${d.id}`)} cursor="pointer">
          {data.map((d) => <Cell key={d.id} fill={d.total < 0 ? 'var(--st-bad)' : 'var(--st-good)'} />)}
          <LabelList dataKey="total" content={({ x, y, width, height, value }) => (
            <text x={value < 0 ? Math.min(x, x + width) - 6 : Math.max(x, x + width) + 6} y={y + height / 2} dy={4} textAnchor={value < 0 ? 'end' : 'start'}
              fontSize={12} fill="var(--axis)">{fmtBall(value)}</text>
          )} />
        </RBar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Zakaz bosqichlari: kim nechta bosqich tugatgan, nechtasi rejada / kech, hozir qo'lida nechta. */
function StageLoad({ rows }) {
  const data = rows.filter((r) => r.order_stages && (r.order_stages.done || r.order_stages.now))
    .sort((a, b) => (b.order_stages.done + b.order_stages.now) - (a.order_stages.done + a.order_stages.now))
    .map((r) => ({ id: r.id, name: r.full_name, ontime: r.order_stages.done - r.order_stages.late, late: r.order_stages.late, now: r.order_stages.now }));
  if (!data.length) return <Empty>Bu davrda bot tahlilida xodimga bog'langan bosqich yo'q.</Empty>;
  const series = [
    { key: 'ontime', label: 'Rejada tugatgan', color: 'var(--st-good)' },
    { key: 'late', label: 'Kech tugatgan', color: 'var(--st-bad)' },
    { key: 'now', label: "Hozir qo'lida", color: 'var(--st-info)' },
  ];
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-soft">
        {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</li>)}
      </ul>
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 42 + 30)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" allowDecimals={false} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={nameWidth()} />
          <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                <p className="mb-1 font-medium text-ink">{payload[0].payload.name}</p>
                {series.map((s) => <p key={s.key} className="flex justify-between gap-4 text-soft"><span>{s.label}</span><span className="num font-medium text-ink">{payload[0].payload[s.key]}</span></p>)}
              </div>
            ) : null} />
          {series.map((s) => <RBar key={s.key} dataKey={s.key} stackId="a" fill={s.color} stroke="rgb(var(--panel))" strokeWidth={1} maxBarSize={22} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function Readiness({ rows }) {
  const noTrello = rows.filter((r) => !r.has_trello && r.needs_trello);
  const noTg = rows.filter((r) => !r.has_telegram);
  if (!noTrello.length && !noTg.length) return null;
  const chip = (r) => (
    <button key={r.id} onClick={() => go(`employees/${r.id}`)} className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-[12.5px] text-ink hover:border-brand/50">
      {r.full_name}
    </button>
  );
  return (
    <section className="rounded-card border border-warn/40 bg-warn/[0.06] px-5 py-4">
      <h2 className="text-[15px] font-semibold text-ink">Ma'lumot to'liq emas — statistika shu xodimlarda kam ko'rsatadi</h2>
      {noTrello.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><Link2Off size={14} className="shrink-0 text-warn" aria-hidden />
            Trello akkaunti bog'lanmagan ({noTrello.length}): kartaga qo'shilsa ham bot ularni tanimaydi, ishi ballga tushmaydi</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{noTrello.map(chip)}</div>
        </div>
      )}
      {noTg.length > 0 && (
        <div className="mt-3">
          <p className="flex items-center gap-1.5 text-[13px] text-soft"><BellOff size={14} className="shrink-0 text-warn" aria-hidden />
            Telegram ulanmagan ({noTg.length}): botda ro'yxatdan o'tmagan, xabarlar yetib bormaydi</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{noTg.map(chip)}</div>
        </div>
      )}
    </section>
  );
}

export default function Employees({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/employees?${qs(period)}`);
  const [group, setGroup] = useState('field');
  const [dept, setDept] = useState('');
  const [adding, setAdding] = useState(false);

  const all = data?.rows || [];
  const rows = useMemo(() => {
    const g = GROUPS.find((x) => x.id === group);
    return all.filter((r) => g.test(r) && (!dept || String(r.department_id ?? 'none') === dept));
  }, [all, group, dept]);
  const depts = useMemo(() => {
    const m = new Map();
    for (const r of all) m.set(String(r.department_id ?? 'none'), r.department || "Bo'limsiz");
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'uz'));
  }, [all]);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const field = all.filter((r) => FIELD.includes(r.role));
  const os = rows.map((r) => r.order_stages).filter(Boolean);
  const done = os.reduce((t, o) => t + o.done, 0);
  const late = os.reduce((t, o) => t + o.late, 0);
  const scored = os.reduce((t, o) => t + o.scored, 0);
  const total = rows.reduce((t, r) => t + r.total, 0);
  const prevTotal = rows.reduce((t, r) => t + (r.prev_total || 0), 0);
  const prevAny = rows.some((r) => r.prev_penalties || r.prev_total);
  const cl = rows.filter((r) => r.checklist_asked);
  const clPct = pct(cl.reduce((t, r) => t + r.checklist_answered, 0), cl.reduce((t, r) => t + r.checklist_asked, 0));
  const roleCount = (roles) => all.filter((r) => roles.includes(r.role)).length;
  const onPlan = pct(scored - late, scored);

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader
        title="Xodimlar"
        sub="Har bir xodim: zakaz bosqichlari (bot tahlili), checklist intizomi va ball (uchala botdan va qo'lda yozilgani)"
        actions={can('employee.add') && <Button variant="primary" onClick={() => setAdding(true)}><UserPlus size={15} aria-hidden /> Xodim qo'shish</Button>}
      />

      <Readiness rows={all} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj="employees" label="Faol xodimlar" value={all.length}
          sub={`${roleCount(FIELD)} ishchi va brigadir · ${roleCount(['seller'])} sotuvchi · ${roleCount(['admin', 'supervisor', 'observer'])} rahbariyat`} />
        <Metric obj="good" label="Jarimasiz ishlaganlar" value={`${field.filter((r) => r.total >= 0).length} / ${field.length}`}
          sub="ishchi va brigadirlardan, tanlangan davrda" tone={field.some((r) => r.total < 0) ? null : 'good'} />
        <Metric obj="orders" label="Zakaz bosqichlari rejada" value={fmtPct(onPlan)}
          sub={data.orders_ready ? `${done} bosqich tugatildi · ${late} tasi kech` : "bot tahlili hali yig'ilmagan"}
          tone={onPlan !== null && onPlan < 60 ? 'bad' : null} />
        <Metric obj="ball" label="Jami ball" value={fmtBall(total)} sub={`${rows.filter((r) => r.total < 0).length} xodimda jarima · checklist ${fmtPct(clPct)}`}
          tone={total < 0 ? 'bad' : total > 0 ? 'good' : null}
          delta={{ cur: Math.round(total * 100) / 100, prev: prevAny ? Math.round(prevTotal * 100) / 100 : null, better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall }} />
      </div>

      <Podium rows={rows.filter((r) => FIELD.includes(r.role))} />

      <Race people={rows.filter((r) => FIELD.includes(r.role))} daily={data.race} period={period} />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Zakaz bosqichlari: kim qanday ishlayapti" hint="Davrda tugatgan bosqichlari rejaga nisbatan va hozir qo'lidagilari (bot tahlili)">
          <StageLoad rows={rows} />
        </Card>
        <Card title="Ball reytingi" hint="Davrdagi jami ball — eng ko'p yo'qotgan tepada. Bosing — xodim sahifasi">
          <BallRanking rows={rows} />
        </Card>
      </div>

      <Card pad={false}>
        <DataTable
          columns={COLUMNS}
          rows={rows}
          initialSort={{ key: 'total', dir: 1 }}
          exportName={`xodimlar_${period.from}_${period.to}`}
          onRowClick={(r) => go(`employees/${r.id}`)}
          rowTone={(r) => (r.order_stages?.now_late || r.late_now ? 'bad' : null)}
          toolbar={
            <>
              <Segmented label="Guruh" value={group} onChange={setGroup} options={GROUPS.map((g) => ({ id: g.id, label: `${g.label} (${all.filter(g.test).length})` }))} />
              <select className={select} value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Bo'lim">
                <option value="">Barcha bo'limlar</option>
                {depts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </>
          }
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        "Zakaz bosqichlari" — botning zakaz tahlilida shu xodim "Kim" deb yozilgan bosqichlar (zakaz rasmlaridagi bilan bir xil).
        "Rejada" — tugatgan bosqichlarining rejadagi sanagacha yopilgan ulushi. Ball — Trello, Checklist va Vazifa botlari hamda panelda qo'lda yozilgan jarima va bonuslar.
      </p>
      {adding && <EmployeeForm onClose={() => setAdding(false)} onSaved={reload} />}
    </div>
  );
}

/* ---------- Xodim qo'shish ---------- */

export const ROLE_HINT = {
  worker: "Trello kartasiga qo'shilganda ish vaqti va ball hisoblanadi",
  brigadier: "Bo'lim brigadasini boshqaradi, ishchilari unga ulanadi",
  seller: "Kartaga sotuvchi sifatida qo'shilsa xabar oladi",
  observer: "Hammasini ko'radi, o'zgartira olmaydi",
  supervisor: "Bo'lim nazoratchisi: kechikish va to'xtashlar haqida xabar oladi",
  admin: "Botdagi barcha sozlamalarga ruxsat",
};
export const ROLE_ORDER = ['worker', 'brigadier', 'seller', 'observer', 'supervisor', 'admin'];
const EMPTY = { full_name: '', phone_number: '', role: 'worker', department_id: '', brigade_id: '', trello_username: '', title_id: '' };
const words = (s) => (s || '').toLowerCase().split(/[^a-zа-яёʻ'’]+/i).filter((w) => w.length >= 4);

export function Field({ label, error, hint, children }) {
  const id = useId();
  const plain = isValidElement(children) && ['input', 'select', 'textarea'].includes(children.type);
  return ( // yorliq maydonga bog'langan: bosilsa maydon ochiladi, ekran o'quvchi nomini aytadi
    <div role={plain ? undefined : 'group'} aria-labelledby={plain ? undefined : id}>
      {plain ? <label htmlFor={id} className="block text-[13px] font-medium text-soft">{label}</label>
        : <span id={id} className="block text-[13px] font-medium text-soft">{label}</span>}
      {plain ? cloneElement(children, { id, 'aria-invalid': error ? true : undefined }) : children}
      {error ? <p className="mt-1 text-[12.5px] text-bad" role="alert">{error}</p>
        : hint && <p className="mt-1 text-[12px] text-faint">{hint}</p>}
    </div>
  );
}

export function Note({ tone = 'info', children }) {
  const Icon = tone === 'warn' ? AlertTriangle : Info;
  return (
    <p className={cx('flex gap-2 rounded-lg px-3 py-2 text-[12.5px] leading-snug',
      tone === 'warn' ? 'bg-warn/10 text-ink' : 'bg-sunken text-soft')}>
      <Icon size={15} className={cx('mt-px shrink-0', tone === 'warn' ? 'text-warn' : 'text-faint')} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** Yangi xodim yoki (editId berilsa) mavjud xodimni tahrirlash/bo'shatish — tahrir Trello bot orqali saqlanadi. */
export function EmployeeForm({ editId, onClose, onSaved }) {
  const ref = useRef(null);
  const [cur, setCur] = useState(null); // tahrirda: hozirgi qiymatlar
  const [confirmFire, setConfirmFire] = useState(false);
  const [deps, setDeps] = useState(null);
  const [trello, setTrello] = useState(null); // { members: [...] | null, reason }
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null); // { message, field }
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const [newDept, setNewDept] = useState(false);
  const [newTitle, setNewTitle] = useState(false);
  const [titles, setTitles] = useState([]);
  const loadTitles = () => api('/api/employees/titles').then(setTitles).catch(() => setTitles([]));

  useEffect(() => {
    ref.current?.showModal();
    if (editId) {
      api(`/api/manage/employees/${editId}`).then((c) => {
        setCur(c);
        setForm({ full_name: c.full_name, phone_number: c.phone_number || '', role: c.role, department_id: c.department_id ? String(c.department_id) : '',
          brigade_id: c.brigade_id ? String(c.brigade_id) : '', trello_username: c.trello_username || '', title_id: c.title_id ? String(c.title_id) : '' });
      }).catch((e) => setError({ message: e.message }));
    }
    api('/api/employees/departments').then(setDeps).catch((e) => setError({ message: e.message }));
    api('/api/employees/trello-members').then(setTrello).catch(() => setTrello({ members: null, reason: "Trello ro'yxati olinmadi — username'ni qo'lda yozing" }));
    loadTitles();
  }, []);

  // yashirin bo'limdagi xodim: o'z bo'limi ro'yxatda qolsin
  const deps2 = cur?.department_id && deps && !deps.some((d) => d.id === cur.department_id)
    ? [...deps, { id: cur.department_id, name: cur.department, staff: '—', brigades: [] }] : deps;
  const dep = deps2?.find((d) => String(d.id) === String(form.department_id)) || null;
  const field = FIELD.includes(form.role);
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v, ...(k === 'department_id' || k === 'role' ? { brigade_id: '' } : {}), ...(k === 'role' ? { title_id: '' } : {}) }));
    if (error?.field === k) setError(null);
  };
  const on = (k) => (e) => set(k, e.target.value);
  const err = (k) => (error?.field === k ? error.message : null);

  const own = (m) => cur?.trello_username && m.username.toLowerCase() === cur.trello_username.toLowerCase();
  const free = trello?.members?.filter((m) => !m.linked_to || own(m)) || [];
  const taken = trello?.members?.filter((m) => m.linked_to && !own(m)) || [];
  // tahrirda brigada izohlari faqat rol yoki bo'lim o'zgarganda (aks holda "yaratiladi" yolg'on bo'ladi)
  const moved = !editId || (cur && (form.role !== cur.role || form.department_id !== (cur.department_id ? String(cur.department_id) : '')));
  const picked = trello?.members?.find((m) => m.username === form.trello_username);
  const nameWords = words(form.full_name);
  const suggest = !form.trello_username && nameWords.length
    ? free.filter((m) => words(m.full_name).some((w) => nameWords.includes(w))).slice(0, 3) : [];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editId) {
        await api(`/api/manage/employees/${editId}`, { method: 'POST', body: JSON.stringify(form) });
        onSaved();
        ref.current.close();
        return;
      }
      const res = await api('/api/employees', { method: 'POST', body: JSON.stringify(form) });
      setSaved({ ...res, phone: form.phone_number, role: form.role, trello: form.trello_username, title: titles.find((t) => String(t.id) === form.title_id)?.name });
      onSaved();
    } catch (x) {
      setError({ message: x.message, field: x.field });
      if (x.field) ref.current?.querySelector(`[name="${x.field}"]`)?.focus();
    } finally {
      setBusy(false);
    }
  };
  const fire = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/manage/employees/${editId}/active`, { method: 'POST', body: JSON.stringify({ active: false }) });
      onSaved();
      ref.current.close();
    } catch (x) {
      setError({ message: x.message });
    } finally {
      setBusy(false);
    }
  };
  const again = () => {
    setForm(EMPTY);
    setSaved(null);
    loadTitles();
    api('/api/employees/departments').then(setDeps).catch(() => {});
    api('/api/employees/trello-members').then(setTrello).catch(() => {});
  };

  const input = (k) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:border-brand focus:outline-none',
    err(k) ? 'border-bad' : 'border-line');
  const section = 'space-y-3.5 px-5 py-4';
  const heading = 'text-[13.5px] font-semibold text-ink';

  return (
    <dialog ref={ref} onClose={(e) => { if (e.target === e.currentTarget) onClose(); }} aria-labelledby="add-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(600px,calc(100vw-32px))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-panel px-5 py-4">
        <div className="min-w-0">
          <h2 id="add-title" className="font-display text-[16px] font-semibold">{editId ? 'Xodimni tahrirlash' : 'Yangi xodim'}</h2>
          <p className="mt-0.5 text-[12.5px] text-soft">{editId
            ? "O'zgarishlar Trello bot orqali saqlanadi — brigada bog'lanishlarini bot o'z qoidasi bilan qayta hisoblaydi."
            : "Bot xodimni telefon raqami orqali taniydi, Trello'dagi ishini esa Trello akkaunti orqali."}</p>
        </div>
        <button type="button" onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>

      {editId && !cur ? ( // ma'lumot kelguncha forma ochilmaydi: yozilgani ustidan yozilib ketardi
        error ? <p className="px-5 py-6 text-[13.5px] text-bad" role="alert">{error.message}</p> : <div className="px-5 py-5"><Loading compact /></div>
      ) : saved ? (
        <div className="space-y-4 px-5 py-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-good/15 text-good"><Check size={20} aria-hidden /></span>
            <div>
              <p className="text-[15px] font-semibold">{saved.full_name} qo'shildi</p>
              <p className="text-[13px] text-soft">
                {roleName(saved, true)}
                {saved.brigade && <> · {saved.brigade_created ? 'yangi brigada' : 'brigada'}: {saved.brigade}</>}
                {saved.workers_linked > 0 && <> · {saved.workers_linked} ta ishchi brigadaga ulandi</>}
              </p>
            </div>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className={heading}>Endi xodim o'zi qiladi</p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] text-soft">
              <li>Telegram'da Melores botini ochib <b className="text-ink">/start</b> bosadi.</li>
              <li>"Kontaktni ulashish" tugmasini bosadi — bot uni <b className="text-ink">{saved.phone}</b> raqami orqali taniydi.</li>
              <li>Shundan keyin bot xabarlari va Mini App ochiladi.</li>
            </ol>
          </div>
          {field && !saved.trello && (
            <Note tone="warn">Trello akkaunti bog'lanmadi. Kartalardagi ishi ballga tushishi uchun keyinroq Mini App'da Trello username qo'shing.</Note>
          )}
        </div>
      ) : (
        <form id="add-employee" onSubmit={submit} noValidate>
          <div className={section}>
            <p className={heading}>Shaxs</p>
            <div className="grid gap-3.5 sm:grid-cols-[1.4fr_1fr]">
              <Field label="Ism-familiya" error={err('full_name')}>
                <input name="full_name" autoFocus={!editId} autoComplete="off" value={form.full_name} onChange={on('full_name')} placeholder="Karimov Aziz" className={input('full_name')} />
              </Field>
              <Field label="Telefon" error={err('phone_number')} hint="Telegram akkaunti ulangan raqam">
                <input name="phone_number" type="tel" inputMode="tel" autoComplete="off" value={form.phone_number} onChange={on('phone_number')} placeholder="+998 90 123 45 67" className={input('phone_number')} />
              </Field>
            </div>
          </div>

          <div className={cx(section, 'border-t border-line')}>
            <p className={heading}>Ish joyi</p>
            <Field label="Rol" error={err('role')}>
              <div role="radiogroup" aria-label="Rol" className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {ROLE_ORDER.filter((r) => getMe().rights.full || !['admin', 'supervisor'].includes(r)).map((r) => (
                  <button key={r} type="button" role="radio" aria-checked={form.role === r && !form.title_id} name={r === form.role ? 'role' : undefined}
                    onClick={() => set('role', r)}
                    className={cx('flex flex-col justify-start rounded-lg border px-3 py-2 text-left transition-colors',
                      form.role === r && !form.title_id ? 'border-brand bg-brand/5' : 'border-line hover:border-brand/40')}>
                    <span className="block text-[13.5px] font-medium">{ROLE[r]}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-faint">{ROLE_HINT[r]}</span>
                  </button>
                ))}
                {titles.map((t) => {
                  const on = form.title_id === String(t.id);
                  return (
                    <button key={`t${t.id}`} type="button" role="radio" aria-checked={on}
                      onClick={() => { setForm((f) => ({ ...f, role: t.role, title_id: String(t.id), ...(f.role !== t.role ? { brigade_id: '' } : {}) })); if (error?.field === 'role') setError(null); }}
                      className={cx('flex flex-col justify-start rounded-lg border px-3 py-2 text-left transition-colors',
                        on ? 'border-brand bg-brand/5' : 'border-line hover:border-brand/40')}>
                      <span className="block text-[13.5px] font-medium">{t.name}</span>
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-faint">{ROLE[t.role]} kabi ishlaydi</span>
                    </button>
                  );
                })}
                {can('settings.manage') && (
                  <button type="button" onClick={() => setNewTitle(true)}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-line px-3 py-2 text-[13px] font-medium text-soft hover:border-brand/50 hover:text-ink">
                    <Plus size={14} aria-hidden /> Lavozim qo'shish
                  </button>
                )}
              </div>
            </Field>
            <Field label={form.role === 'brigadier' ? "Bo'lim" : "Bo'lim (ixtiyoriy)"} error={err('department_id')}
              hint={form.role === 'worker' && !form.department_id ? "Bo'limsiz ishchi — Trello ishi hisoblanmaydi, Checklist va Vazifada ishlaydi" : undefined}>
              <div className="flex items-start gap-2">
                <select name="department_id" value={form.department_id} onChange={on('department_id')} className={input('department_id')} disabled={!deps}>
                  <option value="">{deps ? (form.role === 'brigadier' ? "Bo'limni tanlang" : "Bo'limsiz") : 'Yuklanmoqda…'}</option>
                  {deps2?.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.staff} xodim</option>)}
                </select>
                {can('settings.manage') && (
                  <Button type="button" onClick={() => setNewDept(true)} className="mt-1.5 shrink-0 whitespace-nowrap py-2"><Plus size={14} aria-hidden /> Yangi bo'lim</Button>
                )}
              </div>
            </Field>
            {dep && form.role === 'worker' && dep.brigades.length > 1 && (
              <Field label="Brigada" hint="Bo'limda bir nechta brigada bor — qaysi biriga qo'shilishini tanlang">
                <select name="brigade_id" value={form.brigade_id} onChange={on('brigade_id')} className={input('brigade_id')}>
                  {!(editId && cur?.brigade_id && !moved) && <option value="">Tanlanmagan</option>}
                  {dep.brigades.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
            )}
            {moved && dep && form.role === 'worker' && dep.brigades.length === 1 && (
              <Note>«{dep.brigades[0].name}» brigadasiga avtomatik qo'shiladi.</Note>
            )}
            {moved && dep && form.role === 'brigadier' && (() => {
              const orphan = dep.brigades.find((b) => !b.brigadier_id);
              const leaders = dep.brigades.filter((b) => b.brigadier).map((b) => b.brigadier);
              return (
                <Note>
                  {orphan ? <>Brigadirsiz qolgan «{orphan.name}» brigadasi unga beriladi.</>
                    : <>«{dep.name} — {form.full_name.trim() || 'Ism'}» brigadasi yaratiladi.</>}
                  {' '}Bo'limdagi brigadasiz ishchilar unga ulanadi.
                  {leaders.length > 0 && <> Bo'limda brigadir bor: {leaders.join(', ')}.</>}
                </Note>
              );
            })()}
            {dep?.trello_label && field && <Note>Bu bo'lim Trello yorlig'i («{dep.trello_label}») bilan ishlaydi — xodimga Trello akkaunt shart emas.</Note>}
            {dep?.trello_start_list && field && <Note>Bu bo'lim QR skaner bilan ishlaydi — ish vaqti skanerlashdan hisoblanadi.</Note>}
          </div>

          <div className={cx(section, 'border-t border-line')}>
            <p className={heading}>Trello</p>
            {trello?.members ? (
              <Field label="Trello akkaunti" error={err('trello_username')}
                hint={picked ? `@${picked.username}` : `Nazorat Trello doskasining a'zolari: ${free.length} tasi hali hech kimga bog'lanmagan`}>
                <select name="trello_username" value={form.trello_username} onChange={on('trello_username')} className={input('trello_username')}>
                  <option value="">Trello'siz</option>
                  {/* doskadan chiqib ketgan akkaunt ham ko'rinsin — uzib qo'yish mumkin bo'lsin */}
                  {cur?.trello_username && !free.some(own) && <option value={cur.trello_username}>@{cur.trello_username} — doskada yo'q</option>}
                  {free.length > 0 && (
                    <optgroup label="Bog'lanmagan">
                      {free.map((m) => <option key={m.id} value={m.username}>{m.full_name} (@{m.username})</option>)}
                    </optgroup>
                  )}
                  {taken.length > 0 && (
                    <optgroup label="Boshqa xodimga bog'langan">
                      {taken.map((m) => <option key={m.id} value={m.username} disabled>{m.full_name} → {m.linked_to}</option>)}
                    </optgroup>
                  )}
                </select>
              </Field>
            ) : (
              <Field label="Trello username" error={err('trello_username')} hint={trello ? trello.reason : 'Yuklanmoqda…'}>
                <input name="trello_username" autoComplete="off" value={form.trello_username} onChange={on('trello_username')} placeholder="masalan: abdulloh77" className={input('trello_username')} />
              </Field>
            )}
            {suggest.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-soft">
                Ismga o'xshash:
                {suggest.map((m) => (
                  <button key={m.id} type="button" onClick={() => set('trello_username', m.username)}
                    className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-ink hover:border-brand/50">
                    {m.full_name}
                  </button>
                ))}
              </div>
            )}
            {field && !form.trello_username && !dep?.trello_label && !dep?.trello_start_list && (
              <Note tone="warn">Trello'siz ishchi kartaga qo'shilganda bot uni tanimaydi — ishi ballga tushmaydi.</Note>
            )}
          </div>

          {editId && cur?.is_active && (
            <div className={cx(section, 'border-t border-line')}>
              <p className={heading}>Ishdan bo'shatish</p>
              <p className="text-[12.5px] leading-snug text-soft">
                Bot unga xabar yubormaydi, Mini App yopiladi, Trello kartasiga qo'shilsa ish ochilmaydi. Ball tarixi saqlanadi,
                qo'lidagi ochiq ishlar odatdagidek yopiladi. Keyin xodim sahifasidan qayta faollashtirish mumkin.
              </p>
              {confirmFire ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-bad">{cur.full_name}ni ishdan bo'shatasizmi?</span>
                  <Button type="button" onClick={() => setConfirmFire(false)}>Yo'q</Button>
                  <Button type="button" variant="danger" onClick={fire} disabled={busy}><UserMinus size={15} aria-hidden /> Ha, bo'shatish</Button>
                </div>
              ) : (
                <Button type="button" onClick={() => setConfirmFire(true)}><UserMinus size={15} aria-hidden /> Ishdan bo'shatish</Button>
              )}
            </div>
          )}
          {error && !error.field && <p className="px-5 pb-3 text-[13px] text-bad" role="alert">{error.message}</p>}
        </form>
      )}

      <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-panel px-5 py-3">
        {saved ? (
          <>
            <Button type="button" onClick={again}><UserPlus size={15} aria-hidden /> Yana qo'shish</Button>
            <Button type="button" variant="primary" onClick={() => go(`employees/${saved.id}`)}>Xodim sahifasi</Button>
          </>
        ) : (
          <>
            <Button type="button" onClick={() => ref.current.close()}>Bekor qilish</Button>
            <Button variant="primary" form="add-employee" disabled={busy || !deps || (editId && !cur)}>{busy ? 'Saqlanmoqda…' : editId ? 'Saqlash' : 'Xodimni qo\'shish'}</Button>
          </>
        )}
      </footer>
      {newTitle && (
        <TitleDialog onClose={() => setNewTitle(false)} onSaved={(t) => {
          loadTitles();
          setForm((f) => ({ ...f, role: t.role, title_id: String(t.id), ...(f.role !== t.role ? { brigade_id: '' } : {}) }));
        }} />
      )}
      {newDept && (
        <DeptDialog dept={null} onClose={() => setNewDept(false)} onSaved={(d) => {
          api('/api/employees/departments').then((list) => { setDeps(list); if (d?.id && !d.is_hidden) set('department_id', String(d.id)); }).catch(() => {});
        }} />
      )}
    </dialog>
  );
}
