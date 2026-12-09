import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Repeat, ShieldCheck, X } from 'lucide-react';
import { Bar as RBar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { VAZIFA_STATUS, api, fmtDt, fmtHours, fmtNum, fmtPct, qs, useApi } from '../lib';
import { Card, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { STAGE } from '../components/Orders';
import { Avatar } from './Employees';

const KIND = { miss: "Detal yo'q", broken: 'Singan / shikastlangan', wrong: "Noto'g'ri (o'lcham, rang)", other: 'Boshqa' };
const one = (s) => (s || '').replace(/\s+/g, ' ').trim();
const FILTERS = [
  { id: 'all', label: 'Hammasi', test: (c) => c.in_period || c.status === 'new' },
  { id: 'new', label: "Ko'rib chiqilmagan", test: (c) => c.status === 'new' },
  { id: 'assigned', label: 'Aybdor topildi', test: (c) => c.status === 'assigned' && c.in_period },
  { id: 'rejected', label: 'Asossiz', test: (c) => c.status === 'rejected' && c.in_period },
];

function ClaimState({ c }) {
  if (c.status === 'new') return <Status tone="bad">Qaror kutmoqda · {fmtHours(c.wait_h)}</Status>;
  if (c.status === 'assigned') return <Status tone="good">Aybdor: {c.culprit || '—'}</Status>;
  return <Status>Asossiz</Status>;
}

function Late({ c }) {
  if (c.late) return <Status tone="warn">3 soatdan kech</Status>;
  if (c.late === null || c.late === undefined) return <span className="text-[12.5px] text-faint">dostavka vaqti noma'lum</span>;
  return <span className="text-[12.5px] text-soft">o'z vaqtida</span>;
}

function RatingState({ r }) {
  if (r.answer === 'ok') return <Status tone="good">100% zo'r</Status>;
  if (r.answer === 'defect') return <Status tone="bad">Kamchilik bor</Status>;
  if (!r.asked_at) return <Status>Savol bormadi</Status>;
  return <Status tone="warn">Javob yo'q</Status>;
}

/** Ustanovka brigadirining bahosi (Vazifa bot, 2026-12-09): brigada ro'yxatidan chiqqan zakaz bo'yicha savol. */
function Ratings({ r }) {
  const t = r.totals;
  return (
    <Card pad={false} title="Brigadir bahosi"
      hint={t.orders ? `Ustanovka tugagan ${t.orders} ta zakaz: ${t.ok} tasi 100% zo'r, ${t.defect} tasida kamchilik, ${t.waiting} tasiga javob yo'q`
        + (t.ok_pct !== null ? ` · javob berganlarning ${fmtPct(t.ok_pct)} zo'r` : '') : undefined}>
      <DataTable
        rows={r.list}
        search={false}
        exportName="brigadir_bahosi"
        empty="Bu davrda ustanovkasi tugagan zakaz yo'q. Savol brigada ro'yxatidan (masalan «Mirodilla ustanovka») chiqqan zakazga, ismi shu ro'yxat nomida bo'lgan Ustanovka brigadiriga boradi."
        rowTone={(x) => (x.answer === 'defect' ? 'bad' : null)}
        columns={[
          { key: 'order_number', label: 'Zakaz', wrap: true, render: (x) => <span><span className="font-medium text-ink">Zakaz {x.order_number}</span>
            {x.card_name && <span className="block text-[12px] text-faint">{one(x.card_name).slice(0, 90)}</span>}</span> },
          { key: 'brigadier', label: 'Brigadir' },
          { key: 'finished_at', label: 'Ustanovka tugadi', render: (x) => fmtDt(x.finished_at), sort: (x) => x.finished_at },
          { key: 'answer', label: 'Baho', render: (x) => <RatingState r={x} />,
            csv: (x) => (x.answer === 'ok' ? "100% zo'r" : x.answer === 'defect' ? 'kamchilik bor' : x.asked_at ? "javob yo'q" : 'savol bormadi') },
          { key: 'answered_at', label: 'Javob berdi', render: (x) => (x.answered_at ? fmtDt(x.answered_at) : '—'), sort: (x) => x.answered_at || '' },
        ]}
      />
      <p className="border-t border-line px-5 py-3 text-[12.5px] text-faint">
        Hozircha faqat baho yig'iladi. «100% zo'r» uchun kvadratiga +500 so'm tariflar qismida ulanadi.
      </p>
    </Card>
  );
}

/** Bir o'lchovli taqsimot: turlar yoki aybdorlar (uzun yorliqli gorizontal ustunlar). */
function Bars({ rows, color, empty, nameW = 170 }) {
  if (!rows.length || !rows.some((r) => r.value)) return <p className="py-10 text-center text-[13.5px] text-faint">{empty}</p>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, rows.length * 40 + 30)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke="var(--grid)" />
        <XAxis type="number" allowDecimals={false} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="name" stroke="var(--axis)" fontSize={12.5} tickLine={false} axisLine={false} width={window.innerWidth < 640 ? 112 : nameW} />
        <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
          content={({ active, payload }) => active && payload?.length ? (
            <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
              <p className="font-medium text-ink">{payload[0].payload.name}</p>
              <p className="text-soft">Da'vo: <span className="num font-medium text-ink">{payload[0].payload.value}</span></p>
              {payload[0].payload.sub && <p className="text-soft">{payload[0].payload.sub}</p>}
            </div>
          ) : null} />
        <RBar dataKey="value" radius={4} maxBarSize={20}>{rows.map((r) => <Cell key={r.name} fill={color} />)}</RBar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Bitta da'vo: matni, dostavka, qaror va zakazning o'zi (bosqichlarda kim ishlagan, kim qadoqlagan). */
function ClaimDialog({ claim, onClose }) {
  const ref = useRef(null);
  const [ctx, setCtx] = useState(null);
  useEffect(() => {
    if (!claim) return;
    ref.current?.showModal();
    setCtx(null);
    api(`/api/a/claims/order/${encodeURIComponent(claim.order_number)}`).then(setCtx).catch(() => setCtx({ order: null, packing: [] }));
  }, [claim]);
  if (!claim) return null;
  const o = ctx?.order;
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(780px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold">Da'vo #{claim.id} · zakaz {claim.order_number} — {KIND[claim.kind] || claim.kind}</h2>
          <p className="mt-0.5 text-[13px] text-soft">{claim.installer} yubordi {fmtDt(claim.created_at)}{claim.delivered_at ? ` · dostavka ${fmtDt(claim.delivered_at)}` : ''}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><ClaimState c={claim} /><Late c={claim} /></div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-4 text-[13.5px]">
        <section>
          {claim.text ? <p className="whitespace-pre-line text-ink">{claim.text}</p> : <p className="text-faint">Matn yozilmagan.</p>}
          {claim.media > 0 && <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-soft"><Image size={13} aria-hidden />{claim.media} ta rasm/video — Vazifa botida ko'riladi</p>}
        </section>
        {claim.status !== 'new' && (
          <section className="rounded-lg border border-line px-4 py-3">
            <p className="font-medium">{claim.status === 'assigned' ? 'Aybdor topildi' : 'Asossiz deb yopildi'}{claim.reviewer ? ` — ${claim.reviewer}` : ''}, {fmtDt(claim.closed_at)} ({fmtHours(claim.review_h)}da)</p>
            {claim.status === 'assigned' ? (
              <p className="mt-1 text-soft">
                {claim.culprit}{claim.culprit_department ? ` (${claim.culprit_department})` : ''} — vazifa #{claim.task_id}: {one(claim.task_title)}
                {claim.task_status && <> · <span className="text-ink">{VAZIFA_STATUS[claim.task_status] || claim.task_status}</span></>}
              </p>
            ) : claim.reason && <p className="mt-1 text-soft">Sabab: «{one(claim.reason)}»</p>}
          </section>
        )}
        <section>
          <h3 className="mb-2 text-[14px] font-semibold">Zakaz bosqichlarida kim ishlagan</h3>
          {ctx === null ? <p className="text-faint">Yuklanmoqda…</p> : o ? (
            <>
              <p className="mb-2 text-soft">{one(o.title)}</p>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {o.stages.filter((s) => s.who || s.real_s).map((s) => (
                  <li key={s.key} className="flex justify-between gap-3 rounded-lg bg-sunken/60 px-3 py-1.5">
                    <span className="text-soft">{STAGE[s.key] || s.key}</span>
                    <span className="text-right text-ink">{s.who || '—'}{s.late_days > 0 ? <span className="text-bad"> · +{s.late_days} kun</span> : ''}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="text-faint">Bu raqamli zakaz botning zakaz tahlilida topilmadi.</p>}
        </section>
        <section>
          <h3 className="mb-2 text-[14px] font-semibold">Upakovka</h3>
          {ctx === null ? null : ctx.packing.length ? (
            <ul className="space-y-1">
              {ctx.packing.map((p) => (
                <li key={p.who} className="flex justify-between gap-3"><span>{p.who}</span>
                  <span className="text-soft">{p.pieces} detal{p.manual ? ` (${p.manual} qo'lda)` : ''}{p.packed_at ? ` · qadoqlandi ${fmtDt(p.packed_at)}` : ''}</span></li>
              ))}
            </ul>
          ) : <p className="text-faint">Bu zakaz QR bilan qadoqlanmagan — kim qadoqlagani noma'lum.</p>}
        </section>
      </div>
    </dialog>
  );
}

export default function Claims({ period }) {
  const { data, error, loading, reload } = useApi(`/api/a/claims?${qs(period)}`);
  const [filter, setFilter] = useState('all');
  const [picked, setPicked] = useState(null);
  const f = FILTERS.find((x) => x.id === filter);
  const rows = useMemo(() => (data?.claims || []).filter(f.test), [data, f]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <ErrorBox error="Da'volar jadvali hali yaratilmagan (Vazifa boti)" />;
  const { totals: t, now: n, prev } = data;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Montaj da'volari" sub="Montajchi obyektda topgan kamchiliklar: kim ko'p da'vo qilyapti, kim aybdor bo'lyapti, qaror qancha kutilyapti" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Ko'rib chiqilmagan" value={n.pending} tone={n.pending ? 'bad' : 'good'}
          sub={n.pending ? `eng eskisi ${fmtHours(n.oldest_h)}dan beri kutyapti` : "hammasiga qaror qilingan"} onClick={() => setFilter('new')} />
        <Metric label="Davrda da'vo" value={t.claims} sub={`${t.orders} ta zakaz bo'yicha · ${t.late} tasi dostavkadan 3 soatdan kech`}
          delta={{ cur: t.claims, prev: prev.claims || null, better: 'down', fmt: fmtNum }} />
        <Metric label="Aybdor topilgan" value={fmtPct(t.assigned_pct)} sub={`${t.assigned} aybdor topildi · ${t.rejected} asossiz`}
          delta={t.assigned_pct !== null ? { cur: t.assigned_pct, prev: prev.assigned_pct, better: 'up', unit: 'pp', fmt: fmtNum } : null} />
        <Metric label="Qarorgacha o'rtacha" value={t.avg_review_h !== null ? fmtHours(t.avg_review_h) : '—'}
          sub="da'vo yuborilgandan aybdor tanlangunicha yoki asossiz deb yopilgunicha" />
      </div>

      {data.pending.length > 0 && (
        <Card title={`Qaror kutilmoqda (${data.pending.length})`} hint="Kuzatuvchi Vazifa botida aybdorni tanlashi yoki asossiz deb yopishi kerak" pad={false}>
          <ul className="divide-y divide-line">
            {data.pending.map((c) => (
              <li key={c.id}>
                <button onClick={() => setPicked(c)} className="grid w-full gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-sunken/70 sm:grid-cols-[1fr_auto] sm:items-center">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-ink">#{c.id} · zakaz {c.order_number} — {KIND[c.kind] || c.kind}</span>
                    <span className="block truncate text-[12.5px] text-soft">{c.installer} · {fmtDt(c.created_at)}{c.text ? ` · «${one(c.text)}»` : ''}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">{c.late && <Status tone="warn">3 soatdan kech</Status>}<ClaimState c={c} /></span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Kim aybdor bo'lyapti" hint="Davrda aybdor deb topilgan xodimlar — qaysi bosqichda sifat yo'qolyapti">
          <Bars rows={data.culprits.map((c) => ({ name: c.name, value: c.claims, sub: [c.department, Object.entries(c.kinds).map(([k, v]) => `${KIND[k] || k}: ${v}`).join(', ')].filter(Boolean).join(' · ') }))}
            color="var(--st-bad)" empty="Bu davrda aybdor topilgan da'vo yo'q." />
        </Card>
        <Card title="Da'vo turlari" hint="Obyektda qanday kamchilik ko'p uchrayapti">
          <Bars rows={data.kinds.map((k) => ({ name: KIND[k.kind], value: k.claims }))} color="var(--s-trello)" empty="Bu davrda da'vo yo'q." nameW={190} />
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Montajchilar" hint="Kim qancha da'vo yubordi va nechtasi asossiz chiqdi" pad={false}>
          <DataTable
            rows={data.installers}
            search={false}
            empty="Bu davrda da'vo yo'q."
            columns={[
              { key: 'name', label: 'Montajchi', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Avatar name={r.name} size={26} />{r.name}</span>, csv: (r) => r.name },
              { key: 'claims', label: "Da'vo", align: 'right' },
              { key: 'assigned', label: 'Aybdor bor', align: 'right' },
              { key: 'rejected', label: 'Asossiz', align: 'right', render: (r) => (r.rejected ? <span className="text-warn">{r.rejected}</span> : '—') },
              { key: 'late', label: 'Kech', align: 'right', render: (r) => (r.late ? <span className="text-warn" title="dostavkadan 3 soatdan keyin yuborilgan">{r.late}</span> : '—') },
            ]}
          />
        </Card>
        <Card title="Takroriy da'volar" hint="Bitta zakaz bo'yicha bir nechta da'vo — sifat muammosi chuqurroq" pad={false}>
          {data.repeat_orders.length ? (
            <ul className="divide-y divide-line">
              {data.repeat_orders.map((o) => (
                <li key={o.order} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  <span className="flex items-center gap-2 text-[14px] font-medium text-ink"><Repeat size={14} className="text-warn" aria-hidden />Zakaz {o.order}</span>
                  <span className="text-[12.5px] text-soft">{o.claims} da'vo · {o.kinds.map((k) => KIND[k] || k).join(', ')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 px-5 py-6 text-[13.5px] text-faint"><ShieldCheck size={16} aria-hidden />Bu davrda bitta zakazga takroriy da'vo yo'q.</p>
          )}
        </Card>
      </div>

      {data.ratings && <Ratings r={data.ratings} />}

      <Card pad={false}>
        <DataTable
          rows={rows}
          exportName={`davolar_${period.from}_${period.to}`}
          empty={filter === 'new' ? "Qaror kutayotgan da'vo yo'q." : "Bu tanlovda da'vo yo'q."}
          onRowClick={setPicked}
          rowTone={(r) => (r.status === 'new' ? 'bad' : null)}
          toolbar={<Segmented label="Holat" value={filter} onChange={setFilter}
            options={FILTERS.map((x) => ({ id: x.id, label: `${x.label} (${data.claims.filter(x.test).length})` }))} />}
          columns={[
            {
              key: 'order_number', label: "Da'vo", wrap: true, sort: (r) => r.id,
              render: (r) => <span><span className="font-medium text-ink">Zakaz {r.order_number} — {KIND[r.kind] || r.kind}</span>
                <span className="block text-[12px] text-faint">#{r.id}{r.text ? ` · ${one(r.text).slice(0, 90)}` : ''}</span></span>,
              csv: (r) => `#${r.id} zakaz ${r.order_number} — ${KIND[r.kind] || r.kind}`,
            },
            { key: 'installer', label: 'Montajchi' },
            { key: 'created_at', label: 'Yuborildi', render: (r) => fmtDt(r.created_at), sort: (r) => r.created_at },
            { key: 'late', label: 'Kodeks (3 soat)', render: (r) => <Late c={r} />, csv: (r) => (r.late ? 'kech' : r.late === false ? "o'z vaqtida" : "noma'lum"), sort: (r) => (r.late ? 1 : 0) },
            { key: 'status', label: 'Qaror', render: (r) => <ClaimState c={r} />, csv: (r) => (r.status === 'new' ? 'kutmoqda' : r.status === 'assigned' ? `aybdor: ${r.culprit || ''}` : 'asossiz') },
            { key: 'reviewer', label: "Ko'rib chiqdi", render: (r) => r.reviewer || '—' },
          ]}
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        Da'vo Vazifa botida yuboriladi va ko'rib chiqiladi: kuzatuvchi aybdorni tanlasa, shu xodimga vazifa yaratiladi. Kodeks bo'yicha da'vo
        dostavkadan 3 soat ichida yuborilishi kerak — kech yuborilsa qabul qilinadi, lekin javobgarlik montajchida bo'lishi mumkin.
      </p>
      <ClaimDialog claim={picked} onClose={() => setPicked(null)} />
    </div>
  );
}
