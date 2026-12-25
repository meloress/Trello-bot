import { useEffect, useRef, useState } from 'react';
import { Clock, FileWarning, ListChecks, ScanLine, Settings2, UserRound, X } from 'lucide-react';
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, can, fmtDay, fmtDt, fmtHours, fmtNum, fmtPct, qs, runningSum, tashkentToday, useApi, useDetail } from '../lib';
import { Bar as PctBar, Button, Card, ErrorBox, Loading, Metric, PageHeader, Status, cx, Empty } from '../components/ui';
import DataTable from '../components/DataTable';
import { fillDays } from '../components/charts';
import { Avatar } from './Employees';
import { Packers } from './PackingSettings';

const one = (s) => (s || '').replace(/\s+/g, ' ').trim();
const title = (o) => {
  const t = one(o.card_name) || `Zakaz ${o.order_number}`;
  return o.kind === 'fasad' && !/fasad/i.test(t) ? `Fasad · ${t}` : t; // korpus va fasad bir raqamda — ajralib tursin
};
// block 0 — kodsiz ro'yxat detali (fasad): QR yo'q, tartib raqami (bot: packing_service.code_text)
const code = (p) => (p.block === 0 ? `№${p.position}` : `${String(p.block).padStart(2, '0')}-${String(p.position).padStart(2, '0')}`);
const dims = (p) => [p.length, p.width, p.thickness].filter((x) => x).map(fmtNum).join(' × ');

function Due({ o }) {
  if (o.overdue) return <Status tone="bad">Muddatdan {fmtHours(-o.left_h)} o'tdi</Status>; // ro'yxat yo'qligi qatorda ham, oynada ham alohida yozilgan
  if (!o.list_file_name) return <Status tone="warn"><FileWarning size={13} aria-hidden /> Detal ro'yxati kelmagan</Status>;
  if (o.stopped) return <Status>To'xtatilgan — muddat hisoblanmayapti</Status>;
  if (o.left_h !== null) return <Status tone={o.left_h <= 4 ? 'warn' : null}><Clock size={13} aria-hidden /> {fmtHours(o.left_h)} qoldi</Status>;
  return <Status>Muddat yo'q</Status>;
}

/** Bo'lim tayyormi: ishga tushishi uchun nima yetishmayapti (faktlar, qaror emas). */
function Setup({ dept, extra = 0 }) {
  if (!dept) return null;
  const gaps = [];
  if (!dept.trello_start_list) gaps.push("Trello listi ulanmagan: karta upakovka listiga o'tganda zakaz avtomatik boshlanmaydi (Sozlamalar → Upakovka)");
  if (!dept.staff.length && !extra) gaps.push(`«${dept.name}» bo'limida xodim yo'q va upakovkachi belgilanmagan: zakazni qadoqlaydigan odam kerak (Sozlamalar → Upakovka)`);
  const noTg = dept.staff.filter((e) => !e.has_telegram);
  if (noTg.length) gaps.push(`Telegram ulanmagan: ${noTg.map((e) => e.name).join(', ')} — Mini App'dagi skaner ochilmaydi`);
  if (!gaps.length) return null;
  return (
    <section className="rounded-card border border-warn/40 bg-warn/[0.06] px-5 py-4">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Settings2 size={16} className="text-warn" aria-hidden />Upakovka hali to'liq ishga tushmagan</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-soft">{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
      <p className="mt-2 text-[12.5px] text-faint">Bo'lim muddati: {dept.default_sla_hours ? `${dept.default_sla_hours} soat` : 'belgilanmagan'} — karta upakovka listiga kelgandan «Tayyor» bosilguncha.</p>
    </section>
  );
}

/** Kunlar bo'yicha: nechta detal belgilandi va nechta zakaz yakunlandi. */
function Flow({ daily, range }) {
  if (!daily.length) return <Empty>Bu davrda detal belgilanmagan.</Empty>;
  const data = fillDays(daily, range.from, range.to, { pieces: 0, packed: 0 });
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke="var(--grid)" />
        <XAxis dataKey="day" tickFormatter={fmtDay} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis allowDecimals={false} stroke="var(--axis)" fontSize={12} tickLine={false} axisLine={false} />
        <Tooltip cursor={{ fill: 'rgb(var(--ink) / 0.05)' }}
          content={({ active, payload }) => active && payload?.length ? (
            <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] shadow-lg">
              <p className="mb-1 font-medium text-ink">{fmtDay(payload[0].payload.day)}</p>
              <p className="flex justify-between gap-4 text-soft"><span>Belgilangan detal</span><span className="num font-medium text-ink">{payload[0].payload.pieces}</span></p>
              <p className="flex justify-between gap-4 text-soft"><span>Yakunlangan zakaz</span><span className="num font-medium text-ink">{payload[0].payload.packed}</span></p>
            </div>
          ) : null} />
        <RBar dataKey="pieces" fill="var(--s-trello)" radius={[4, 4, 0, 0]} maxBarSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

const names = (o) => (o.assignees || []).map((a) => a.name).join(', ');
const KIND = { fasad: 'Fasad upakovka', korpus: 'Korpus upakovka' };
const som = (v) => (v === null || v === undefined ? '—' : `${fmtNum(Math.round(v))} so'm`);
const somSigned = (v) => (v > 0 ? `+${som(v)}` : v < 0 ? `−${som(-v)}` : som(0));
// Narx oynasi (TZ §5): listga kirgandan <= fast soat — bonus, <= slow — standart, keyin — jarima (bot: packing_money.time_zone)
const ZONE = { bonus: ['good', 'Bonus narxda'], standard: [null, 'Standart narxda'], penalty: ['bad', 'Jarima narxda'] };
const RATING = { bonus: ['good', 'Bonus'], norm: [null, 'Norma'], bad: ['bad', 'Sifatsiz'] };
const MODE = { sized: "Razmerli", block_qr: 'Blokli · QR', block_check: 'Blokli · ptichka' };

function Zone({ o, s }) {
  if (!o.zone) return null;
  const [tone, label] = ZONE[o.zone];
  const unit = s?.unit === 'order' ? 'zakaz' : s?.unit === 'piece' ? 'dona' : 'm²';
  const next = o.zone === 'bonus' ? `yana ${fmtHours(o.zone_left_h)} bonus` : o.zone === 'standard' ? `${fmtHours(o.zone_left_h)}dan keyin jarima` : `har ${unit}dan −${fmtNum(s?.slow_penalty)}`;
  return <span className="flex flex-wrap items-center gap-1.5"><Status tone={tone}>{label}</Status><span className="text-[12px] text-faint">{next}</span></span>;
}

/** Sifat nazorati (TZ §2): Sozlamalar → Upakovka'da tahrirlanadi, Mini App'da zakaz ochilganda ham chiqadi. */
function Checklist({ lines }) {
  if (!lines?.length) return null;
  return (
    <section className="rounded-card border border-line bg-panel px-5 py-4">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink"><ListChecks size={16} className="text-brand" aria-hidden />Qadoqlashdan oldin tekshiriladi</h2>
      <ul className="mt-2 grid gap-x-6 gap-y-1 text-[13px] text-soft sm:grid-cols-2">{lines.map((l) => <li key={l} className="flex gap-2"><span aria-hidden className="text-good">✓</span>{l}</li>)}</ul>
    </section>
  );
}

/** Bitta qadoqlangan zakaz puli (packing_records) va brigadir bahosi; packing.manage bo'lsa — bahoni tuzatish. */
function Money({ order, d, onRated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const rate = async (rating) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/manage/packing/${order.id}/rating`, { method: 'POST', body: JSON.stringify({ rating }) });
      onRated();
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  if (!order.packed_at) return null;
  const total = d.money.reduce((t, r) => t + r.amount, 0);
  return (
    <div className="border-b border-line px-5 py-4">
      <h3 className="text-[14px] font-semibold">Pul: {som(total)}</h3>
      {d.money.length ? (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line text-[13px]">
          {d.money.map((r) => (
            <li key={r.employee_id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-3 py-2">
              <span className="font-medium text-ink">{r.name}<span className="ml-1.5 font-normal text-faint">{r.pieces} dona{r.area_m2 ? ` · ${fmtNum(r.area_m2)} m²` : ''}</span></span>
              <span className="text-soft">{som(r.base_amount)} {r.time_amount ? <span className={r.time_amount > 0 ? 'text-good' : 'text-bad'}>{somSigned(r.time_amount)}</span> : ''} = <b className="font-semibold text-ink">{som(r.amount)}</b></span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-[13px] text-faint">Pul yozilmagan — zakaz bu tizimdan oldin yopilgan yoki belgilagan ishchi yo'q.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
        <span className="text-soft">Ustanovka brigadiri bahosi:</span>
        {d.rating ? <><Status tone={RATING[d.rating.rating][0]}>{RATING[d.rating.rating][1]}</Status><span className="text-faint">{somSigned(d.rating.amount)} · {d.rating.rated_by || 'web panel'} · {fmtDt(d.rating.rated_at)}</span></>
          : <span className="text-faint">hali baholanmagan</span>}
      </div>
      {can('packing.manage') && d.money.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] text-faint">{d.rating ? 'Tuzatish:' : 'Baholash:'}</span>
          {Object.entries(RATING).map(([k, [, label]]) => (
            <Button key={k} disabled={busy || d.rating?.rating === k} onClick={() => rate(k)}>{label}</Button>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
    </div>
  );
}

function PackersBlock({ kind, onSaved }) {
  const { data, reload } = useApi('/api/packing/settings');
  if (!data || data.ready === false) return null;
  return <Packers kind={kind} data={data} reload={() => { reload(); onSaved(); }} />;
}

/** Oylik hisobot (TZ §8): kim qancha topdi — qadoqlash, muddat, baho. Baho puli baho qo'yilgan oyda. */
function Report({ kind }) {
  const [month, setMonth] = useState(() => tashkentToday().slice(0, 7));
  const { data, error } = useApi(`/api/a/packing/report?month=${month}&kind=${kind}`);
  return (
    <Card title="Oylik hisobot" hint="Shu oyda qadoqlangan zakazlar puli va shu oyda qo'yilgan baholar (baho qaysi zakazga ekani — pastda)" pad={false}
      actions={<input type="month" value={month} max={tashkentToday().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Oy"
        className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] outline-none focus:border-brand" />}>
      {error ? <p className="px-5 py-4 text-[13px] text-bad">{String(error.message || error)}</p> : !data ? <p className="px-5 py-4 text-[13px] text-faint">Yuklanmoqda…</p>
        : !data.ready ? <p className="px-5 py-4 text-[13px] text-faint">Hisobot jadvallari hali yaratilmagan.</p> : (
          <>
            <DataTable
              rows={data.people}
              search={false}
              exportName={`upakovka_${kind}_${month}`}
              empty="Bu oyda pul yozilmagan."
              columns={[
                { key: 'name', label: 'Xodim', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Avatar name={r.name} size={26} />{r.name}</span>, csv: (r) => r.name },
                { key: 'orders', label: 'Zakaz', align: 'right' },
                { key: 'packing', label: 'Qadoqlash', align: 'right', render: (r) => som(r.packing), csv: (r) => r.packing },
                { key: 'time', label: 'Muddat ±', align: 'right', render: (r) => (r.time ? <span className={r.time > 0 ? 'text-good' : 'text-bad'}>{somSigned(r.time)}</span> : '—'), csv: (r) => r.time },
                { key: 'bonus', label: 'Baho bonusi', align: 'right', render: (r) => (r.bonus ? <span className="text-good">{somSigned(r.bonus)}</span> : '—'), csv: (r) => r.bonus },
                { key: 'penalty', label: 'Baho jarimasi', align: 'right', render: (r) => (r.penalty ? <span className="text-bad">{somSigned(r.penalty)}</span> : '—'), csv: (r) => r.penalty },
                { key: 'total', label: 'Jami', align: 'right', render: (r) => <b className="font-semibold">{som(r.total)}</b>, csv: (r) => r.total },
              ]}
            />
            <p className="border-t border-line px-5 py-3 text-[13px] text-soft">Oy jami: <b className="font-semibold text-ink">{som(data.total)}</b></p>
            {data.ratings.length > 0 && (
              <ul className="divide-y divide-line border-t border-line">
                {data.ratings.map((r) => (
                  <li key={`${r.order_id}-${r.employee_id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-5 py-2 text-[13px]">
                    <span><Status tone={RATING[r.rating][0]}>{RATING[r.rating][1]}</Status> <span className="ml-1 font-medium text-ink">{r.name}</span> <span className="text-soft">· {title(r)}, qadoqlangan {fmtDt(r.packed_at, { time: false })}</span></span>
                    <span className={r.share_amount > 0 ? 'text-good' : r.share_amount < 0 ? 'text-bad' : 'text-soft'}>{somSigned(r.share_amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
    </Card>
  );
}

/**
 * Kim qadoqlaydi (2026-12-12): admin/rahbar zakazni tanlangan odam(lar)ga topshiradi — Mini App'da faqat ular ko'radi
 * va botdan xabar oladi. Hech kim tanlanmasa — bo'limning hammasi (avvalgidek). Ro'yxatda Fasad seh (Shpon/Shkurka/Kraska)
 * ishchilari ham bor; hali hech kimga topshirilmagan zakaz ochilganda ro'yxat darhol chiqadi (2026-12-13, foydalanuvchi).
 */
function Assign({ order, onSaved }) {
  const [people, setPeople] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = () => {
    setChosen((order.assignees || []).map((a) => a.id));
    setQuery('');
    setError(null);
    setPeople([]);
    api('/api/manage/packing/people').then(setPeople).catch((x) => setError(x.message));
  };
  const save = async (ids) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/manage/packing/${order.id}/assignees`, { method: 'POST', body: JSON.stringify({ employee_ids: ids }) });
      setPeople(null);
      onSaved();
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  const has = (order.assignees || []).length > 0;
  useEffect(() => { if (!has && can('packing.manage')) open(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (people === null) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <p className="flex min-w-0 items-center gap-2 text-[13px]">
          <UserRound size={15} className="shrink-0 text-soft" aria-hidden />
          {has ? <span>Qadoqlaydi: <span className="font-medium text-ink">{names(order)}</span> <span className="text-faint">— faqat shular ko'radi</span></span>
            : <span className="text-soft">Hech kimga alohida topshirilmagan — bo'limning hammasi ko'radi</span>}
        </p>
        {can('packing.manage') && <Button onClick={open}>{has ? "O'zgartirish" : 'Odamga topshirish'}</Button>}
      </div>
    );
  }
  const q = query.trim().toLowerCase();
  const shown = people.filter((p) => !q || `${p.name} ${p.department || ''}`.toLowerCase().includes(q));
  const groups = [];
  for (const p of shown) {
    const g = p.department || "Bo'limsiz";
    if (!groups.length || groups[groups.length - 1].name !== g) groups.push({ name: g, people: [] });
    groups[groups.length - 1].people.push(p);
  }
  const toggle = (pid) => setChosen((c) => (c.includes(pid) ? c.filter((x) => x !== pid) : [...c, pid]));
  return (
    <div className="border-b border-line bg-sunken/40 px-5 py-4">
      <p className="text-[14px] font-semibold">Kim qadoqlaydi?</p>
      <p className="mt-0.5 text-[12.5px] text-soft">Tanlanganlarga botdan xabar boradi, zakaz Mini App'ning «{KIND[order.kind]}» bo'limida faqat ularga chiqadi.</p>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ism yoki bo'lim bo'yicha qidirish" aria-label="Xodim qidirish"
        className="mt-3 w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] outline-none focus:border-brand" />
      <div className="mt-2 max-h-[260px] overflow-y-auto rounded-lg border border-line bg-panel">
        {!people.length && !error ? <p className="px-3 py-3 text-[13px] text-faint">Yuklanmoqda…</p>
          : !shown.length ? <p className="px-3 py-3 text-[13px] text-faint">Hech kim topilmadi</p>
          : groups.map((g) => (
            <div key={g.name}>
              <p className="sticky top-0 bg-panel px-3 pb-1 pt-2 text-[12px] font-medium text-faint">{g.name}</p>
              {g.people.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13px] hover:bg-sunken">
                  <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[rgb(var(--brand))]" />
                  <span className="grow">{p.name}{p.role === 'brigadier' ? <span className="text-faint"> · brigadir</span> : ''}</span>
                  {!p.has_telegram && <span className="text-[12px] text-warn">botga ulanmagan</span>}
                </label>
              ))}
            </div>
          ))}
      </div>
      {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || !chosen.length} onClick={() => save(chosen)}>
          {busy ? 'Saqlanmoqda…' : chosen.length ? `${chosen.length} kishiga topshirish` : 'Odamni tanlang'}
        </Button>
        {has && <Button disabled={busy} onClick={() => save([])}>Bo'limning hammasiga qaytarish</Button>}
        <Button disabled={busy} onClick={() => setPeople(null)}>Bekor</Button>
      </div>
    </div>
  );
}

/** Bitta zakaz: qaysi detallar hali belgilanmagan va kim qachon belgiladi. */
function OrderDialog({ order, onClose, onAssigned }) {
  const [tick, setTick] = useState(0);
  const ref = useRef(null);
  const { data: d, error } = useDetail(order && `/api/a/packing/${order.id}`, tick);
  useEffect(() => { if (order && !ref.current.open) ref.current.showModal(); }, [order]);
  if (!order) return null;
  const missing = d ? d.parts.filter((p) => p.scanned < p.quantity) : [];
  return (
    <dialog ref={ref} onClose={() => onClose(tick > 0)} className="m-auto w-[min(820px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold">{title(order)}</h2>
          <p className="mt-0.5 text-[13px] text-soft">
            {order.arrived_at ? `Upakovkaga keldi ${fmtDt(order.arrived_at)}` : 'Upakovka listiga hali kelmagan'} · muddat {order.due ? fmtDt(order.due) : 'yo\'q'}
            {order.corpus_mode ? ` · ${MODE[order.corpus_mode]}` : ''}
            {order.packed_at ? ` · qadoqlandi ${fmtDt(order.packed_at)} (${fmtHours(order.hours)}da)` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {order.packed_at ? (order.late === null ? <Status>Qadoqlandi · muddatsiz</Status> : order.late ? <Status tone="bad">Kech qadoqlandi</Status> : <Status tone="good">O'z vaqtida qadoqlandi</Status>) : <Due o={order} />}
            {order.total > 0 && <span className="text-[13px] text-soft">{order.done} / {order.total} detal belgilandi</span>}
          </div>
        </div>
        <button onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      {!order.packed_at && <Assign order={order} onSaved={onAssigned} />}
      {d && <Money order={order} d={d} onRated={() => setTick((t) => t + 1)} />}
      <div>
        {error ? <p className="px-5 py-4 text-[13px] text-bad" role="alert">Detallar yuklanmadi: {error}</p> : d === null ? <p className="px-5 py-4 text-[13px] text-faint">Yuklanmoqda…</p> : (
          <>
            <h3 className="px-5 pb-2 pt-4 text-[14px] font-semibold">{missing.length ? `Hali belgilanmagan detallar (${missing.reduce((t, p) => t + p.quantity - p.scanned, 0)} dona)` : 'Detallar'}</h3>
            {d.parts.length ? (
              <div className="overflow-x-auto border-y border-line">
                <table className="w-full text-[13px]">
                  <thead><tr className="bg-sunken/60 text-left text-soft">
                    {['Kod', 'Nomi', "O'lcham", 'Material', 'Belgilandi'].map((x) => <th key={x} className="whitespace-nowrap px-4 py-2 font-medium">{x}</th>)}
                  </tr></thead>
                  <tbody>
                    {d.parts.map((p) => (
                      <tr key={p.id} className={cx('border-t border-line', p.scanned < p.quantity && 'bg-warn/[0.06]')}>
                        <td className="num whitespace-nowrap px-4 py-2 font-medium">{code(p)}</td>
                        <td className="min-w-[140px] px-4 py-2">{p.name || '—'}</td>
                        <td className="num whitespace-nowrap px-4 py-2 text-soft">{dims(p) || '—'}</td>
                        <td className="min-w-[180px] px-4 py-2 text-soft">{p.material || '—'}</td>
                        <td className="num whitespace-nowrap px-4 py-2">{p.scanned >= p.quantity ? <Status tone="good">{p.scanned} / {p.quantity}</Status> : <Status tone="warn">{p.scanned} / {p.quantity}</Status>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-5 text-[13px] text-faint">Detal ro'yxati hali yuklanmagan — Bazis operatori Excel faylni «Melores Office» kanaliga yuborishi kerak.</p>}
            <h3 className="px-5 pb-2 pt-5 text-[14px] font-semibold">Belgilash tarixi</h3>
            {d.scans.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {d.scans.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-5 py-2 text-[13px]">
                    <span><span className="num font-medium">{code(s)}</span> {s.name}{s.manual ? <span className="ml-1.5 text-warn">qo'lda</span> : ''}</span>
                    <span className="text-soft">{s.who} · {fmtDt(s.scanned_at)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 pb-5 text-[13px] text-faint">Hali hech narsa belgilanmagan.</p>}
          </>
        )}
      </div>
    </dialog>
  );
}

export default function Packing({ period, kind = 'fasad' }) {
  const { data, error, loading, reload } = useApi(`/api/a/packing?${qs(period)}&kind=${kind}`);
  const [picked, setPicked] = useState(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <><Setup dept={data.dept} /><ErrorBox error="Upakovka jadvallari hali yaratilmagan" /></>;
  const { now: n, totals: t } = data;

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title={KIND[kind]} sub={kind === 'fasad'
        ? "Karta «Malyarka sklad o'ralgan fasad» listiga kelganda navbatga tushadi; «100% o'raldi» bosilganda bot kartani keyingi listga o'tkazadi"
        : "Karta «Korpus sehga keldi» listiga kelganda navbatga tushadi; «Tayyor» bosilganda bot kartani «korpus sklad»ga o'tkazadi"} />
      <Setup dept={data.dept} extra={data.settings?.packer_ids?.length || 0} />
      <Checklist lines={data.settings?.checklist} />
      {can('packing.manage') && <PackersBlock kind={kind} onSaved={reload} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj={kind === 'fasad' ? 'packing' : 'korpus'} label="Hozir qadoqlanmoqda" value={n.open} tone={n.overdue ? 'bad' : null}
          sub={n.open ? `${n.overdue} tasi muddatdan o'tgan · ${n.pieces_left} detal qoldi` : "navbatda zakaz yo'q"} />
        <Metric obj="empty" label="Detal ro'yxati kelmagan" value={n.no_list} tone={n.no_list ? 'bad' : null}
          sub="Bazis Excel'i kanalga yuborilmagan — skanerlab bo'lmaydi" />
        <Metric obj="good" label="Davrda qadoqlandi" value={t.packed}
          sub={t.packed ? `${fmtPct(t.on_time_pct)} o'z vaqtida · o'rtacha ${fmtHours(t.avg_hours)}da` : "bu davrda yakunlangan zakaz yo'q"}
          tone={t.on_time_pct !== null && t.on_time_pct < 70 ? 'bad' : null} />
        <Metric obj="checklist" label="Belgilangan detallar" value={fmtNum(t.pieces)}
          sub={t.pieces ? `${t.manual} tasi qo'lda (${fmtPct(t.manual_pct)}) — QR'siz, ro'yxatdan bosib` : 'davrda belgilanmagan'}
          spark={{ values: t.pieces && runningSum(fillDays(data.daily, data.range.from, data.range.to, { pieces: 0, packed: 0 }), (d) => d.pieces), label: 'Davr boshidan har kuni: belgilangan detallar' }} />
      </div>

      <Card title={`Navbat (${data.open.length})`} hint="Muddatdan o'tgani tepada. Bosing — qaysi detal hali belgilanmagani va kim belgilagani" pad={false}>
        {data.open.length ? (
          <ul className="divide-y divide-line">
            {data.open.map((o) => (
              <li key={o.id}>
                <button onClick={() => setPicked(o)} className="grid w-full gap-x-5 gap-y-1.5 px-5 py-3 text-left hover:bg-sunken/70 sm:grid-cols-[1fr_170px_220px] sm:items-center">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-medium text-ink">{title(o)}</span>
                    <span className="block text-[12.5px] text-soft">{o.arrived_at ? `upakovkaga keldi ${fmtDt(o.arrived_at)} · ${fmtHours(o.hours)}dan beri` : "upakovka listiga kelgan vaqti noma'lum"}{o.corpus_mode ? ` · ${MODE[o.corpus_mode]}` : ''}</span>
                    {o.zone && <span className="mt-1 flex flex-wrap items-center gap-2"><Zone o={o} s={data.settings} />{o.estimate !== null && <span className="text-[12px] text-soft">hozir tugatsa ≈ {som(o.estimate)}</span>}</span>}
                    {o.assignees?.length > 0 && <span className="mt-0.5 flex items-center gap-1 text-[12.5px] text-ink"><UserRound size={13} className="text-soft" aria-hidden />{names(o)}</span>}
                  </span>
                  <span className="block">{o.total ? <><PctBar pct={o.progress} tone={o.overdue ? 'bad' : 'good'} /><span className="block text-[12px] text-faint">{o.done} / {o.total} detal</span></> : <span className="text-[12.5px] text-faint">ro'yxat yo'q</span>}</span>
                  <span className="sm:justify-self-end"><Due o={o} /></span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Navbatda zakaz yo'q. Karta Trello'da upakovka listiga o'tganda shu yerda paydo bo'ladi.</Empty>
        )}
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Kim qancha belgiladi" hint="Davrda skanerlangan detallar — xodim bo'yicha" pad={false}>
          <DataTable
            rows={data.people}
            search={false}
            empty="Bu davrda detal belgilanmagan."
            columns={[
              { key: 'name', label: 'Xodim', render: (r) => <span className="flex items-center gap-2 font-medium text-ink"><Avatar name={r.name} size={26} />{r.name}</span>, csv: (r) => r.name },
              { key: 'pieces', label: 'Detal', align: 'right' },
              { key: 'orders', label: 'Zakaz', align: 'right' },
              { key: 'per_day', label: 'Kuniga', align: 'right', render: (r) => fmtNum(r.per_day) },
              { key: 'manual', label: "Qo'lda", align: 'right', render: (r) => (r.manual ? <span className="text-warn">{r.manual}</span> : '—') },
            ]}
          />
        </Card>
        <Card title="Kunlar bo'yicha" hint="Har kuni nechta detal belgilandi">
          <Flow daily={data.daily} range={data.range} />
        </Card>
      </div>

      <Card title="Davrda qadoqlangan zakazlar" pad={false}>
        <DataTable
          rows={data.packed}
          exportName={`upakovka_${period.from}_${period.to}`}
          empty="Bu davrda qadoqlangan zakaz yo'q."
          onRowClick={setPicked}
          rowTone={(r) => (r.late ? 'bad' : null)}
          columns={[
            { key: 'order_number', label: 'Zakaz', wrap: true, render: (r) => <span className="font-medium text-ink">{title(r)}</span>, csv: (r) => title(r) },
            { key: 'arrived_at', label: 'Upakovkaga keldi', render: (r) => fmtDt(r.arrived_at), sort: (r) => r.arrived_at },
            { key: 'packed_at', label: 'Qadoqlandi', render: (r) => fmtDt(r.packed_at), sort: (r) => r.packed_at },
            { key: 'hours', label: 'Ketgan vaqt', align: 'right', render: (r) => fmtHours(r.hours) },
            { key: 'total', label: 'Detal', align: 'right' },
            { key: 'late', label: 'Natija', render: (r) => (r.late === null ? '—' : r.late ? <Status tone="bad">Kech</Status> : <Status tone="good">O'z vaqtida</Status>), csv: (r) => (r.late === null ? 'muddatsiz' : r.late ? 'kech' : "o'z vaqtida") },
            { key: 'amount', label: 'Pul', align: 'right', render: (r) => (r.amount === null ? '—' : <span title={r.paid_zone ? ZONE[r.paid_zone][1] : ''}>{som(r.amount)}</span>), csv: (r) => r.amount ?? '' },
            { key: 'rating', label: 'Baho', render: (r) => (r.rating ? <Status tone={RATING[r.rating][0]}>{RATING[r.rating][1]}</Status> : <span className="text-faint">—</span>), csv: (r) => (r.rating ? RATING[r.rating][1] : '') },
          ]}
        />
      </Card>
      <p className="flex items-start gap-1.5 text-[12.5px] leading-relaxed text-faint">
        <ScanLine size={14} className="mt-0.5 shrink-0" aria-hidden />
        Vaqt karta upakovka listiga kelgandan hisoblanadi. {data.settings ? `${data.settings.fast_hours} soatgacha tugatsa — har birlikdan +${fmtNum(data.settings.fast_bonus)}, ${data.settings.slow_hours} soatdan keyin — −${fmtNum(data.settings.slow_penalty)} so'm. ` : ''}
        Pul detalni belgilaganlarga donasi bo'yicha bo'linadi. "Qo'lda" — QR'siz, ro'yxatdan bosib belgilangan detal; qo'lda belgilangan zakaz video bilan yopiladi.
      </p>
      <Report kind={kind} />
      <OrderDialog order={picked} onClose={(changed) => { setPicked(null); if (changed) reload(); }} onAssigned={() => { setPicked(null); reload(); }} />
    </div>
  );
}
