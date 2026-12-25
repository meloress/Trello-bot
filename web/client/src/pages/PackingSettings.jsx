import { useEffect, useState } from 'react';
import { Check, Plus, Trash2, UserRound } from 'lucide-react';
import { api, can, useApi } from '../lib';
import { Button, Card, ErrorBox, Loading, cx } from '../components/ui';
import { Field, Note } from './Employees';
import { inputCls } from '../components/Dialog';

/**
 * Upakovka sozlamalari (Upakovka_modul_TZ.md §9): narx, muddat bonusi/jarimasi, brigadir bahosi summasi, sifat nazorati,
 * Trello listlari — `packing_settings` (server: web/src/routes/packing.js). Upakovkachilar — alohida, packing.manage huquqi.
 */
const KINDS = [{ id: 'fasad', label: 'Fasad upakovka' }, { id: 'korpus', label: 'Korpus upakovka' }];
const UNITS = [{ id: 'm2', label: 'kv.m (m²)' }, { id: 'order', label: 'zakaz' }, { id: 'piece', label: 'dona' }];
const PRICES = {
  fasad: [{ k: 'base_price', label: 'Narx', hint: 'Bir birlik uchun' }],
  korpus: [
    { k: 'price_sized', label: 'Razmerli', hint: "Detallar o'lchami bo'yicha qadoqlanadi" },
    { k: 'price_block_qr', label: 'Blokli · QR', hint: "Blok bo'yicha, QR skanerlab" },
    { k: 'price_block_check', label: 'Blokli · ptichka', hint: "Blok bo'yicha, ro'yxatda belgilab" },
  ],
};
const TIME = [
  { k: 'fast_hours', label: 'Bonus muddati', unit: 'soat', hint: 'Listga kelgandan shu soatgacha tugatsa — bonus' },
  { k: 'fast_bonus', label: 'Bonus', unit: "so'm / birlik", hint: "Narxga qo'shiladi" },
  { k: 'slow_hours', label: 'Jarima muddati', unit: 'soat', hint: 'Shu soatdan keyin tugatsa — jarima' },
  { k: 'slow_penalty', label: 'Jarima', unit: "so'm / birlik", hint: 'Narxdan ayiriladi' },
  { k: 'rating_bonus', label: 'Brigadir «Bonus» desa', unit: "so'm / zakaz", hint: 'Baho qo\'yilgan oyga yoziladi' },
  { k: 'rating_bad', label: 'Brigadir «Sifatsiz» desa', unit: "so'm / zakaz", hint: 'Ayiriladi, baho qo\'yilgan oyga' },
];
const NUMS = [...PRICES.fasad, ...PRICES.korpus, ...TIME].map((x) => x.k);

function KindForm({ kind, s, dept, reload }) {
  const initial = () => ({
    ...Object.fromEntries(NUMS.map((k) => [k, String(s[k] ?? 0)])),
    unit: s.unit, done_list: s.done_list || '', start_list: dept?.trello_start_list || '', checklist: [...(s.checklist || [])],
  });
  const [f, setF] = useState(initial);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(initial()), [JSON.stringify(initial())]); // eslint-disable-line react-hooks/exhaustive-deps -- faqat qiymat o'zgarsa: upakovkachi saqlansa yozilayotgan narx o'chmasin
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setStatus(null); };
  const shown = [...PRICES[kind], ...TIME];
  const bad = shown.filter((x) => !/^\d+$/.test(String(f[x.k]).trim())).map((x) => x.k);
  const lines = f.checklist.map((l) => l.trim()).filter(Boolean);
  const dirty = JSON.stringify({ ...f, checklist: lines }) !== JSON.stringify({ ...initial(), checklist: s.checklist || [] });

  const save = async () => {
    if (bad.length) return;
    setBusy(true);
    setStatus(null);
    const body = { ...Object.fromEntries(shown.map((x) => [x.k, Number(f[x.k])])), unit: f.unit, done_list: f.done_list, checklist: lines };
    if (dept && f.start_list.trim() !== (dept.trello_start_list || '')) body.start_list = f.start_list;
    try {
      await api(`/api/packing/settings/${kind}`, { method: 'POST', body: JSON.stringify(body) });
      setStatus({ ok: true, msg: 'Saqlandi — bot keyingi zakazdan shu bilan hisoblaydi' });
      reload();
    } catch (x) {
      setStatus({ ok: false, msg: x.message });
    } finally {
      setBusy(false);
    }
  };
  const unit = UNITS.find((u) => u.id === f.unit)?.label || 'birlik';
  return (
    <Card title={KINDS.find((k) => k.id === kind).label}>
      <div className="space-y-5">
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          <Field label="Pul nimaga qarab" hint="Narx, bonus va jarima shu birlik soniga ko'paytiriladi">
            <select value={f.unit} onChange={(e) => set('unit', e.target.value)} className={cx(inputCls(false), 'max-w-[12rem]')}>
              {UNITS.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </Field>
          {shown.map((x) => (
            <Field key={x.k} label={x.label} hint={x.hint} error={bad.includes(x.k) ? '0 yoki musbat butun son' : null}>
              <span className="flex items-center gap-2">
                <input value={f[x.k]} inputMode="numeric" onChange={(e) => set(x.k, e.target.value)} className={cx(inputCls(bad.includes(x.k)), 'max-w-[9rem]')} />
                <span className="mt-1.5 text-[13px] text-soft">{x.unit || `so'm / ${unit}`}</span>
              </span>
            </Field>
          ))}
        </div>
        {kind === 'korpus' && Number(f.price_sized) === 0 && <Note tone="warn">Korpus narxlari hali kiritilmagan — qadoqlaganlarga 0 so'm yoziladi (bonus/jarima esa ishlaydi).</Note>}
        <div className="grid gap-x-6 gap-y-4 border-t border-line pt-4 md:grid-cols-2">
          <Field label="Trello: upakovka listi" hint={dept ? "Karta shu so'z bor listga o'tganda zakaz navbatga tushadi. Bir nechta bo'lsa — vergul bilan" : "Bu tur uchun bo'lim yo'q — Sozlamalar → Bo'limlarda yarating"}>
            <input value={f.start_list} disabled={!dept} onChange={(e) => set('start_list', e.target.value)} className={inputCls(false)} />
          </Field>
          <Field label="Trello: tayyor bo'lgach" hint="«Tayyor» bosilganda bot kartani nomida shu so'z bor listga o'tkazadi. Bo'sh — o'tkazmaydi">
            <input value={f.done_list} onChange={(e) => set('done_list', e.target.value)} className={inputCls(false)} />
          </Field>
        </div>
        <div className="border-t border-line pt-4">
          <p className="text-[13px] font-medium text-soft">Sifat nazorati</p>
          <p className="text-[12px] text-faint">Upakovkachi zakazni ochganda ko'radi</p>
          <ul className="mt-2 space-y-2">
            {f.checklist.map((l, i) => (
              <li key={i} className="flex items-center gap-2">
                <input value={l} aria-label={`${i + 1}-qator`} onChange={(e) => set('checklist', f.checklist.map((x, j) => (j === i ? e.target.value : x)))} className={inputCls(false)} />
                <button type="button" aria-label="O'chirish" onClick={() => set('checklist', f.checklist.filter((_, j) => j !== i))} className="rounded-lg p-2 text-soft hover:bg-sunken hover:text-bad"><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
          {f.checklist.length < 20 && <Button className="mt-2" onClick={() => set('checklist', [...f.checklist, ''])}><Plus size={15} aria-hidden /> Qator qo'shish</Button>}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button variant="primary" onClick={save} disabled={busy || !dirty || bad.length > 0}><Check size={15} aria-hidden /> Saqlash</Button>
        {dirty && <Button onClick={() => { setF(initial()); setStatus(null); }}>Qaytarish</Button>}
        {status && <span role="status" className={cx('text-[13px]', status.ok ? 'text-good' : 'text-bad')}>{status.msg}</span>}
      </div>
    </Card>
  );
}

/** Kim shu turning upakovkachisi — bo'limidan qat'i nazar (TZ §7). Bo'lim xodimlari baribir ko'radi. */
export function Packers({ kind, data, reload }) {
  const [edit, setEdit] = useState(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const current = data[kind].packers;
  const staff = data[kind].department?.name;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/packing/packers/${kind}`, { method: 'POST', body: JSON.stringify({ employee_ids: edit }) });
      setEdit(null);
      reload();
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  const q = query.trim().toLowerCase();
  const shown = data.people.filter((p) => !q || `${p.name} ${p.department || ''}`.toLowerCase().includes(q));
  return (
    <div className="rounded-card border border-line bg-panel px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-[13.5px]">
          <UserRound size={15} className="shrink-0 text-soft" aria-hidden />
          <span>
            <span className="font-medium text-ink">Upakovkachilar: </span>
            {current.length ? current.map((p) => p.name).join(', ') : <span className="text-soft">alohida belgilanmagan</span>}
            {staff && <span className="block text-[12px] text-faint">«{staff}» bo'limi xodimlari ham ko'radi</span>}
          </span>
        </p>
        {can('packing.manage') && edit === null && <Button onClick={() => { setEdit(current.map((p) => p.id)); setQuery(''); setError(null); }}>O'zgartirish</Button>}
      </div>
      {edit !== null && (
        <div className="mt-3">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ism yoki bo'lim bo'yicha qidirish" aria-label="Xodim qidirish"
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13px] outline-none focus:border-brand" />
          <div className="mt-2 max-h-[260px] overflow-y-auto rounded-lg border border-line">
            {shown.length ? shown.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-[13px] hover:bg-sunken">
                <input type="checkbox" checked={edit.includes(p.id)} className="h-4 w-4 accent-[rgb(var(--brand))]"
                  onChange={() => setEdit((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))} />
                <span className="grow">{p.name}<span className="text-faint"> · {p.department || "bo'limsiz"}{p.role === 'brigadier' ? ', brigadir' : ''}</span></span>
                {!p.has_telegram && <span className="text-[12px] text-warn">botga ulanmagan</span>}
              </label>
            )) : <p className="px-3 py-3 text-[13px] text-faint">Hech kim topilmadi</p>}
          </div>
          {error && <p className="mt-2 text-[13px] text-bad">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda…' : `Saqlash (${edit.length} kishi)`}</Button>
            <Button disabled={busy} onClick={() => setEdit(null)}>Bekor</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PackingSettingsTab() {
  const { data, error, reload } = useApi('/api/packing/settings');
  const [kind, setKind] = useState('fasad');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (data.ready === false) return <ErrorBox error="Upakovka sozlamalari jadvali hali yaratilmagan" />;
  const s = data[kind].settings;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {KINDS.map((k) => <Button key={k.id} variant={kind === k.id ? 'primary' : 'ghost'} onClick={() => setKind(k.id)}>{k.label}</Button>)}
      </div>
      {s ? <KindForm key={kind} kind={kind} s={s} dept={data[kind].department} reload={reload} /> : <ErrorBox error="Bu tur uchun sozlama yo'q" />}
      <Packers kind={kind} data={data} reload={reload} />
    </div>
  );
}
