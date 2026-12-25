import { useEffect, useRef, useState } from 'react';
import { BellOff, Clock, Link2Off, UserX, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { STAGE_STATUS, roleName, ballTone, fmtBall, fmtDt, fmtHours, fmtNum, fmtPct, go, qs, useApi } from '../lib';
import { Bar as PctBar, Card, Delta, ErrorBox, Loading, Metric, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { Pipeline } from '../components/Orders';
import { Avatar, Links } from './Employees';

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const r2 = (v) => Math.round(v * 100) / 100;
const ballDelta = (cur, prev) => ({ cur: r2(cur), prev: prev === null ? null : r2(prev), better: 'up', fmt: (v) => fmtBall(v).replace(/^[+−]/, ''), fmtPrev: fmtBall });

/** Bo'lim kartasi: kim ishlaydi, davrdagi natija, hozirgi yuklama va nima yetishmayapti. */
function DeptCard({ d, staff, onOpen }) {
  const noTrello = staff.filter((e) => !e.has_trello).length;
  const noTg = staff.filter((e) => !e.has_telegram).length;
  const work = d.stages ? `${fmtHours(d.avg_work_h)} o'rtacha` : null;
  return (
    <button onClick={onOpen}
      className={cx('flex h-full flex-col rounded-card border bg-panel text-left transition-colors hover:border-brand/50',
        d.late_now ? 'border-bad/40' : 'border-line')}>
      <div className="px-4 pt-4">
        <p className="flex items-start justify-between gap-3">
          <span className="text-[15px] font-semibold leading-snug text-ink">{d.name}</span>
          <span className="num shrink-0 text-[12.5px] text-soft">{d.default_sla_hours ? `reja ${fmtHours(d.default_sla_hours)}` : 'reja yo\'q'}</span>
        </p>
        {staff.length ? (
          <div className="mt-2.5 flex items-center gap-2">
            <span className="flex -space-x-1.5">
              {staff.slice(0, 4).map((e) => <span key={e.id} className="rounded-full ring-2 ring-panel"><Avatar name={e.full_name} size={26} /></span>)}
            </span>
            <span className="min-w-0 truncate text-[12.5px] text-soft">
              {staff.length === 1 ? staff[0].full_name : `${staff.length} xodim`}
            </span>
          </div>
        ) : (
          <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] font-medium text-warn"><UserX size={14} aria-hidden /> Xodim biriktirilmagan</p>
        )}
        {(noTrello > 0 || noTg > 0) && (
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-warn">
            {noTrello > 0 && <span className="inline-flex items-center gap-1"><Link2Off size={12} aria-hidden />{noTrello} Trello'siz</span>}
            {noTg > 0 && <span className="inline-flex items-center gap-1"><BellOff size={12} aria-hidden />{noTg} Telegram'siz</span>}
          </p>
        )}
      </div>
      <div className="mt-3 flex-1 border-t border-line px-4 py-3 text-[12.5px] text-soft">
        {d.stages ? (
          <>
            <p className="flex items-center justify-between gap-2"><span>{d.stages} bosqich yakunlandi</span><PctBar pct={d.on_time_pct} tone={d.on_time_pct !== null && d.on_time_pct < 60 ? 'bad' : 'good'} /></p>
            <p className="mt-1">{work}{d.avg_late_h ? <span className="text-bad"> · kechikkanda +{fmtHours(d.avg_late_h)}</span> : ''}</p>
          </>
        ) : (
          <p className="text-faint">Davrda Trello bosqichi yo'q</p>
        )}
      </div>
      <div className="grid grid-cols-2 divide-x divide-line border-t border-line text-[12.5px]">
        <p className="px-4 py-2.5">
          <span className="block text-soft">Hozir ochiq</span>
          <span className={cx('num font-semibold', d.late_now ? 'text-bad' : 'text-ink')}>{d.open_now}{d.late_now ? ` · ${d.late_now} kech` : ''}</span>
        </p>
        <p className="px-4 py-2.5">
          <span className="block text-soft">Ball{d.penalties ? ` · ${d.penalties} jarima` : ''}</span>
          <span className={cx('num font-semibold', ballTone(d.ball))}>{fmtBall(d.ball)}</span>
        </p>
      </div>
    </button>
  );
}

/** Bo'lim ichi: xodimlar va hozir ochiq ishlar. */
function DeptDialog({ d, staff, open, onClose }) {
  const ref = useRef(null);
  useEffect(() => { if (d) ref.current?.showModal(); }, [d]);
  if (!d) return null;
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(820px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">{d.name}</h2>
          <p className="mt-0.5 text-[13px] text-soft">
            Reja (SLA): {d.default_sla_hours ? fmtHours(d.default_sla_hours) : 'belgilanmagan'} · {staff.length} xodim
            {d.stages ? ` · davrda ${d.stages} bosqich, ${fmtPct(d.on_time_pct)} o'z vaqtida` : ''}
          </p>
          <div className="mt-1.5"><Delta {...ballDelta(d.ball, d.prev_ball)} /></div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div>
        <h3 className="px-5 pb-2 pt-4 text-[14px] font-semibold">Xodimlar</h3>
        {staff.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {staff.map((e) => (
              <li key={e.id}>
                <button onClick={() => go(`employees/${e.id}`)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-5 py-2.5 text-left hover:bg-sunken/70">
                  <Avatar name={e.full_name} size={30} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-[14px] font-medium text-ink">{e.full_name}<Links r={e} /></span>
                    <span className="block text-[12.5px] text-soft">
                      {roleName(e)} · checklist {fmtPct(e.checklist_pct)}
                      {e.order_stages && (e.order_stages.done || e.order_stages.now) ? ` · zakaz bosqichlari ${fmtPct(e.order_stages.on_time_pct)} rejada` : ''}
                      {e.open_now ? ` · ${e.open_now} ochiq ish` : ''}
                    </span>
                  </span>
                  <span className={cx('num text-[14px] font-semibold', ballTone(e.total))}>{fmtBall(e.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 pb-4 text-[13.5px] text-warn">Bu bo'limga xodim biriktirilmagan — Trello'da shu bosqichdagi ish hech kimning baliga tushmaydi.</p>
        )}
        <h3 className="px-5 pb-2 pt-5 text-[14px] font-semibold">Hozir ochiq ishlar ({open.length})</h3>
        {open.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {open.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] text-ink">{(o.title || '').replace(/\s+/g, ' ')}</span>
                  <span className="block text-[12.5px] text-soft">boshlandi {fmtDt(o.started_at)} · muddat {o.deadline ? fmtDt(o.deadline) : 'yo\'q'}</span>
                </span>
                {o.late ? <Status tone="bad">Kechikdi</Status> : <Status><Clock size={13} aria-hidden /> {STAGE_STATUS[o.status] || o.status}</Status>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 pb-5 text-[13.5px] text-faint">Hozir ochiq ish yo'q.</p>
        )}
      </div>
    </dialog>
  );
}

/** Bo'limlar bo'yicha o'rtacha ish vaqti vs SLA: qaysi bosqich zakazni ushlab qolyapti. */
function WorkVsSla({ rows }) {
  const data = rows.filter((d) => d.stages > 0).map((d) => ({ name: d.name, work: Math.round(d.avg_work_h * 10) / 10, sla: d.default_sla_hours }));
  if (!data.length) return <p className="py-8 text-center text-[13.5px] text-faint">Bu davrda yakunlangan bosqich yo'q.</p>;
  return (
    <>
      <ul className="mb-3 flex gap-4 text-[12.5px] text-soft">
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--s-trello)' }} aria-hidden />Haqiqiy (o'rtacha)</li>
        <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--st-none)' }} aria-hidden />Reja (SLA)</li>
      </ul>
      <ResponsiveContainer width="100%" height={Math.max(140, data.length * 64)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke="var(--grid)" />
          <XAxis type="number" stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `${v} soat`} />
          <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={window.innerWidth < 640 ? 118 : 140} />
          <Tooltip
            cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
                  <p className="mb-1 font-medium text-ink">{payload[0].payload.name}</p>
                  <p className="text-soft">O'rtacha ish vaqti: <span className="num font-medium text-ink">{fmtHours(payload[0].payload.work)}</span></p>
                  <p className="text-soft">Reja (SLA): <span className="num font-medium text-ink">{payload[0].payload.sla ? fmtHours(payload[0].payload.sla) : 'belgilanmagan'}</span></p>
                </div>
              ) : null
            }
          />
          <Bar dataKey="work" fill="var(--s-trello)" radius={[0, 4, 4, 0]} maxBarSize={18} />
          <Bar dataKey="sla" fill="var(--st-none)" radius={[0, 4, 4, 0]} maxBarSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </>
  );
}

export default function Departments({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/departments?${qs(period)}`, { live: true });
  const [picked, setPicked] = useState(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const rows = data.rows;
  const visible = rows.filter((d) => !d.is_hidden);
  const staffOf = (id) => data.staff.filter((e) => e.department_id === id);
  const openOf = (id) => data.open.filter((o) => o.department_id === id);
  const empty = visible.filter((d) => !staffOf(d.id).length);
  const sum = (k, xs = rows) => xs.reduce((t, d) => t + (d[k] || 0), 0);
  const onTime = pct(sum('on_time'), sum('scored'));
  const prevAny = rows.some((d) => d.prev_stages || d.prev_ball);
  const ball = sum('ball');
  const prevBall = rows.reduce((t, d) => t + (d.prev_ball || 0), 0);

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Bo'limlar" sub="Nazorat Trello bo'limlari: kim ishlaydi, davrdagi natija va hozirgi yuklama" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj="departments" label="Faol bo'limlar" value={visible.length}
          sub={empty.length ? `${empty.length} tasida xodim yo'q: ${empty.map((d) => d.name).join(', ')}` : 'hammasida xodim bor'}
          />
        <Metric obj="ontime" label="Trello bosqichlari o'z vaqtida" value={fmtPct(onTime)}
          sub={`${sum('stages')} bosqich yakunlandi · ${sum('scored') - sum('on_time')} tasi kech`}
          tone={onTime !== null && onTime < 60 ? 'bad' : null}
          delta={onTime !== null ? { cur: onTime, prev: pct(sum('prev_on_time'), sum('prev_scored')), better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric obj="trello" label="Hozir ochiq ishlar" value={sum('open_now')} sub={sum('late_now') ? `${sum('late_now')} tasi muddatidan o'tgan` : "muddatidan o'tgani yo'q"}
          tone={sum('late_now') ? 'bad' : null} />
        <Metric obj="ball" label="Bo'limlar balli" value={fmtBall(ball)} sub={`${sum('penalties')} ta jarima · xodimlar baliga qarab`}
          tone={ball < 0 ? 'bad' : ball > 0 ? 'good' : null} delta={ballDelta(ball, prevAny ? prevBall : null)} />
      </div>

      {data.pipeline ? (
        <Pipeline o={{ pipeline: data.pipeline }} />
      ) : (
        <Card title="Ishlab chiqarish oqimi"><p className="text-[13.5px] text-faint">Botning zakaz tahlili hali yig'ilmagan.</p></Card>
      )}

      <section>
        <h2 className="mb-3 text-[15px] font-semibold text-ink">Bo'limlar xaritasi <span className="font-normal text-soft">— bosing: xodimlar va ochiq ishlar</span></h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map((d) => <DeptCard key={d.id} d={d} staff={staffOf(d.id)} onOpen={() => setPicked(d)} />)}
        </div>
      </section>

      <Card title="Haqiqiy ish vaqti va reja" hint="Bitta bosqichga o'rtacha ketgan vaqt (to'xtatilgan vaqtsiz) bo'lim rejasi bilan, soatda">
        <WorkVsSla rows={rows} />
      </Card>

      <Card pad={false}>
        <DataTable
          rows={rows}
          exportName={`bolimlar_${period.from}_${period.to}`}
          onRowClick={(r) => setPicked(r)}
          rowTone={(r) => (r.late_now ? 'bad' : null)}
          columns={[
            { key: 'name', label: "Bo'lim", render: (r) => <span className="font-medium text-ink">{r.name}{r.is_hidden ? <span className="ml-1.5 text-[12px] font-normal text-faint">yashirin</span> : null}</span>, csv: (r) => r.name },
            { key: 'staff', label: 'Xodim', align: 'right', render: (r) => (r.staff ? r.staff : <span className="text-warn">0</span>) },
            { key: 'default_sla_hours', label: 'Reja (SLA)', align: 'right', render: (r) => (r.default_sla_hours ? fmtHours(r.default_sla_hours) : '—') },
            { key: 'stages', label: 'Bosqich', align: 'right', render: (r) => <span>{r.stages}{prevAny ? <span className="ml-1 text-[12px] text-faint">oldin {r.prev_stages}</span> : null}</span> },
            { key: 'on_time_pct', label: "O'z vaqtida", render: (r) => <PctBar pct={r.on_time_pct} tone={r.on_time_pct !== null && r.on_time_pct < 60 ? 'bad' : 'good'} />, csv: (r) => r.on_time_pct ?? '' },
            { key: 'avg_work_h', label: "O'rtacha ish vaqti", align: 'right', render: (r) => (r.stages ? fmtHours(r.avg_work_h) : '—'), csv: (r) => Math.round(r.avg_work_h * 10) / 10 },
            { key: 'avg_late_h', label: "O'rtacha kechikish", align: 'right', render: (r) => (r.avg_late_h ? fmtHours(r.avg_late_h) : '—'), csv: (r) => Math.round(r.avg_late_h * 10) / 10 },
            { key: 'open_now', label: 'Hozir ochiq', align: 'right', render: (r) => (r.late_now ? <span className="font-medium text-bad">{r.open_now} ({r.late_now} kech)</span> : r.open_now) },
            { key: 'penalties', label: 'Jarima', align: 'right' },
            {
              key: 'ball', label: 'Ball', align: 'right',
              render: (r) => <span><span className={cx('font-semibold', ballTone(r.ball))}>{fmtBall(r.ball)}</span>{r.prev_ball ? <span className="ml-1 text-[12px] text-faint">oldin {fmtBall(r.prev_ball)}</span> : null}</span>,
              csv: (r) => r.ball,
            },
          ]}
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        "Ishlab chiqarish oqimi" — botning zakaz tahlili (Trello bilan birga yangilanadi, zakaz rasmlari bilan bir xil). Bo'lim kartalari va jadval — Trello'da kartaga
        a'zo qilingan xodimlarning bosqichlari: o'z vaqtida foizi faqat muddati bor va 10 daqiqadan uzoq bosqichlardan hisoblanadi.
        Ball — bo'lim xodimlariga uchala botdan va qo'lda yozilgan jarima va bonuslar yig'indisi.
      </p>
      <DeptDialog d={picked} staff={picked ? staffOf(picked.id) : []} open={picked ? openOf(picked.id) : []} onClose={() => setPicked(null)} />
    </div>
  );
}
