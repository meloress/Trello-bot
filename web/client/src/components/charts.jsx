import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { fmtBall, fmtDay, fmtPct } from '../lib';

/* Ranglar index.css'da (--s-*, --st-*) — light/dark alohida, dataviz validatoridan o'tgan. */
export const SOURCES = [
  { key: 'trello', label: 'Trello', color: 'var(--s-trello)' },
  { key: 'checklist', label: 'Checklist', color: 'var(--s-checklist)' },
  { key: 'vazifa', label: 'Vazifa bot', color: 'var(--s-vazifa)' },
  { key: 'manual', label: "Qo'lda", color: 'var(--s-manual)' }, // admin/rahbar paneldan yozgan
];

const axis = { stroke: 'var(--axis)', fontSize: 12, tickLine: false, axisLine: false };

/** Davrdagi har bir kunni to'ldiradi (bo'sh kun ham o'qda ko'rinsin). */
export function fillDays(rows, from, to, empty) {
  const byDay = new Map((rows || []).map((r) => [r.day, r]));
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    out.push(byDay.get(day) || { day, ...empty });
  }
  return out;
}

function Legend({ items }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-soft">
      {items.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function TipBox({ title, rows }) {
  return (
    <div className="min-w-[160px] rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
      <p className="mb-1 font-medium text-ink">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4 text-soft">
          <span className="flex items-center gap-1.5">
            {r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} aria-hidden />}
            {r.label}
          </span>
          <span className="num font-medium text-ink">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

/** Kunlik ball, manbalar bo'yicha (stack). Ball asosan manfiy — ustunlar pastga o'sadi. */
export function BallChart({ data, height = 240 }) {
  return (
    <div>
      <Legend items={SOURCES} />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="day" tickFormatter={fmtDay} {...axis} minTickGap={16} />
          <YAxis {...axis} tickFormatter={(v) => String(v).replace('.', ',').replace('-', '−')} width={52} />
          <ReferenceLine y={0} stroke="var(--axis)" />
          <Tooltip
            cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={fmtDay(label)}
                  rows={[
                    ...SOURCES.map((s) => ({ label: s.label, color: s.color, value: fmtBall(payload[0].payload[s.key]) })),
                    { label: 'Jami', value: fmtBall(SOURCES.reduce((t, s) => t + (payload[0].payload[s.key] || 0), 0)) },
                  ]}
                />
              ) : null
            }
          />
          {SOURCES.map((s) => (
            <Bar key={s.key} dataKey={s.key} stackId="b" fill={s.color} stroke="rgb(var(--panel))" strokeWidth={1} maxBarSize={28} animationDuration={650} animationEasing="ease-out" />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const STAGE_SERIES = [
  { key: 'on_time', label: "O'z vaqtida", color: 'var(--st-good)' },
  { key: 'late', label: 'Kechikkan', color: 'var(--st-bad)' },
  { key: 'unscored', label: 'Muddatsiz (baholanmaydi)', color: 'var(--st-none)' },
];

/** Kunlik yakunlangan bosqichlar: o'z vaqtida / kechikkan / muddatsiz. */
export function StagesChart({ data, height = 240 }) {
  return (
    <div>
      <Legend items={STAGE_SERIES} />
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="day" tickFormatter={fmtDay} {...axis} minTickGap={16} />
          <YAxis {...axis} allowDecimals={false} width={40} />
          <Tooltip
            cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox
                  title={fmtDay(label)}
                  rows={STAGE_SERIES.map((s) => ({ label: s.label, color: s.color, value: payload[0].payload[s.key] || 0 }))}
                />
              ) : null
            }
          />
          {STAGE_SERIES.map((s) => (
            <Bar key={s.key} dataKey={s.key} stackId="s" fill={s.color} stroke="rgb(var(--panel))" strokeWidth={1} maxBarSize={28} animationDuration={650} animationEasing="ease-out" />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Checklist javob foizi kunlar bo'yicha (bitta seriya — legend kerak emas, sarlavha nomlaydi). */
export function PctLine({ data, height = 220, color = 'var(--s-checklist)', label = 'Javob' }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="day" tickFormatter={fmtDay} {...axis} minTickGap={16} />
        <YAxis {...axis} domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} width={48} />
        <Tooltip
          cursor={{ stroke: 'var(--axis)', strokeDasharray: '3 3' }}
          content={({ active, payload, label: day }) =>
            active && payload?.length ? (
              <TipBox
                title={fmtDay(day)}
                rows={[
                  { label, color, value: fmtPct(payload[0].payload.pct) },
                  { label: 'Javob / savol', value: `${payload[0].payload.answered ?? 0} / ${payload[0].payload.asked ?? 0}` },
                ]}
              />
            ) : null
          }
        />
        <Line type="linear" dataKey="pct" stroke={color} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: color }} activeDot={{ r: 5, stroke: 'rgb(var(--panel))', strokeWidth: 2 }} connectNulls animationDuration={700} animationEasing="ease-out" />
      </LineChart>
    </ResponsiveContainer>
  );
}
