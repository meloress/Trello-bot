import { useEffect, useMemo, useRef } from 'react';
import { ganttScale, orderBars } from '../gantt';
import { MONTHS, fmtDt } from '../lib';
import { STAGE, shortState } from './Orders';
import { Empty, cx } from './ui';

const LEGEND = [
  ['is-ontime', 'Rejada'], ['is-over', 'Rejadan oshgan kunlar'], ['is-now', 'Hozirgi bosqich'], ['is-wait', 'Boshlanishini kutyapti'], ['is-none', "Rejasi yo'q"], ['gt-ahead', 'Topshirishgacha qolgan'],
];
const dayText = (t) => { const d = new Date(t + 5 * 3600e3); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`; };

/** Zakazlar kalendari: har qator — bitta zakaz yo'li; bo'lak reja tugagan kundan boshlab qizil. */
export default function Gantt({ rows, onOpen, empty }) {
  const now = useMemo(() => Date.now(), [rows]);
  const scale = useMemo(() => ganttScale(rows, now), [rows, now]);
  const box = useRef(null);
  // Telefonda kalendar enidan sig'maydi: bugungi kun ko'rinadigan joydan ochilsin (faqat ochilganda — jonli yangilanish surib yubormasin)
  useEffect(() => { const el = box.current; if (el) el.scrollLeft = (scale.at(now) / 100) * el.scrollWidth - el.clientWidth * 0.75; }, [rows.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows.length) return <Empty>{empty}</Empty>;
  const pos = (a, b) => ({ left: `${scale.at(a)}%`, width: `${scale.at(b) - scale.at(a)}%` });
  return (
    <>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 px-5 py-3 text-[12.5px] text-soft">
        {LEGEND.map(([c, t]) => <li key={c} className="flex items-center gap-1.5"><span className={cx('gt-key', c)} aria-hidden />{t}</li>)}
        <li className="flex items-center gap-1.5"><span className="gt-flag-key" aria-hidden />Topshirish kuni</li>
      </ul>
      <div ref={box} className="overflow-x-auto border-t border-line">
        <div className="gt">
          <div className="gt-axis" aria-hidden>
            <span className="gt-name" />
            <span className="relative">
              {scale.ticks.filter((t) => Math.abs(scale.at(t) - scale.at(now)) > 6).map((t) => <span key={t} className="gt-tick num" style={{ left: `${scale.at(t)}%` }}>{dayText(t)}</span>)}
              <span className="gt-tick is-today num" style={{ left: `${scale.at(now)}%` }}>bugun</span>
            </span>
          </div>
          {rows.map((v) => {
            const bars = orderBars(v, now);
            const tracks = Math.max(1, ...bars.map((b) => b.track + 1));
            const [state, tone] = shortState(v);
            const due = v.deadline ? Date.parse(v.deadline) : null;
            return (
              <button key={v.number} onClick={(e) => onOpen(v, e.currentTarget)} className="gt-row" title={v.title}>
                <span className="gt-name">
                  <span className="block truncate text-[13px] font-medium text-ink">{v.title.replace(/\s+/g, ' ')}</span>
                  <span className={cx('num block text-[12px]', tone)}>{v.stage_late > 0 && !(v.left < 0) ? `${STAGE[v.current]} ` : ''}{state}</span>
                </span>
                <span className="gt-track" style={{ '--tracks': tracks }}>
                  {scale.ticks.map((t) => <i key={t} className="gt-line" style={{ left: `${scale.at(t)}%` }} />)}
                  {!v.finished && due > now && <span className="gt-ahead" style={pos(now, due)} />}
                  {bars.map((b) => {
                    const span = b.e - b.s;
                    return (
                      <span key={b.key} className={cx('gt-bar', `is-${b.kind === 'late' ? 'ontime' : b.kind}`, b.e - b.cut > span * 0.7 && 'is-red')} style={{ ...pos(b.s, b.e), '--t': b.track }}
                        title={`${STAGE[b.key]}${b.kind === 'wait' ? ' (hali boshlanmagan)' : ''}: ${fmtDt(new Date(b.s).toISOString(), { time: false })} – ${b.e === now ? 'hozir' : fmtDt(new Date(b.e).toISOString(), { time: false })}`}>
                        {b.cut < b.e && <span className="gt-over" style={{ width: `${((b.e - b.cut) / span) * 100}%` }} />}
                        <span className={cx('gt-text', STAGE[b.key].length > 6 && 'is-long')}>{STAGE[b.key]}</span>
                      </span>
                    );
                  })}
                  {due !== null && <span className={cx('gt-flag', !v.finished && due < now && 'is-past')} style={{ left: `${scale.at(due)}%` }} />}
                  <span className="gt-today" style={{ left: `${scale.at(now)}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
