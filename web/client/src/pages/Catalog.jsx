import { useMemo, useRef, useState } from 'react';
import { Check, FileUp, Plus } from 'lucide-react';
import { api, can, fmtDt, useApi } from '../lib';
import { Button, Card, ErrorBox, Loading, PageHeader, Segmented, Status } from '../components/ui';
import DataTable from '../components/DataTable';
import { Dialog, inputCls } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * Narx katalogi (Ta'minot F1): furnitura, plita, kromka, xizmat narxlari — keyin smeta va xaridlar shundan hisoblanadi.
 * Server: web/src/routes/supply.js; yozish botning supply_service'i orqali (narx tarixi va audit o'sha yerda).
 */
const nf = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 });
const som = (v) => (v === null || v === undefined ? null : `${nf.format(Number(v)).replace('.', ',')} so'm`);
const priceNum = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : Number(String(v).replace(/[\s\u00a0]/g, '').replace(',', '.')));
const EMPTY = { kind: 'furnitura', name: '', unit: 'dona', price: '', supplier: '', note: '', is_active: true };

function PriceHistory({ id }) {
  const { data } = useApi(`/api/supply/catalog/${id}/history`);
  return (
    <div>
      <p className="text-[13px] font-medium">Narx tarixi</p>
      {data?.length ? (
        <ul className="mt-1.5 space-y-1 text-[13px] text-soft">
          {data.map((h, i) => (
            <li key={i}>{fmtDt(h.created_at)} · {som(h.old_price) || "narx yo'q"} → <b className="text-ink">{som(h.new_price) || "narx yo'q"}</b> · {h.actor_label}</li>
          ))}
        </ul>
      ) : <p className="mt-1 text-[13px] text-faint">{data ? "Narx hali o'zgarmagan" : 'Yuklanmoqda…'}</p>}
    </div>
  );
}

function ItemDialog({ item, kinds, units, onClose, onSaved }) {
  const [form, setForm] = useState(item ? { ...EMPTY, ...item, price: (item.price ?? '').replace(/\.00$/, ''), supplier: item.supplier ?? '', note: item.note ?? '' } : EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const editable = can('catalog.manage');
  const set = (k) => (e) => { setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); setError(null); };
  const save = async (close) => {
    if (!form.name.trim()) return setError('Nomini yozing');
    // faqat o'zgargan maydonlar — bot narx tarixini faqat narx o'zgarganda yozadi
    const same = (k, v) => (k === 'price' ? priceNum(v) === priceNum(item[k]) : String(v ?? '') === String(item[k] ?? ''));
    const body = item ? Object.fromEntries(Object.entries(form).filter(([k, v]) => k in EMPTY && !same(k, v))) : form;
    if (item && !Object.keys(body).length) return close();
    setBusy(true);
    try {
      await api(item ? `/api/supply/catalog/${item.id}` : '/api/supply/catalog', { method: 'POST', body: JSON.stringify(body) });
      onSaved();
      close();
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={item ? item.name : "Katalogga qo'shish"} sub={item ? kinds[item.kind] : "Narxi keyin smeta va xaridlarda ishlatiladi"}
      onClose={onClose} error={error}
      footer={(close) => <>
        <Button type="button" onClick={close}>{editable ? 'Bekor qilish' : 'Yopish'}</Button>
        {editable && <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>}
      </>}>
      <fieldset disabled={!editable} className="space-y-3.5">
        <Field label="Nomi">
          <input value={form.name} maxLength={255} onChange={set('name')} className={inputCls(false)} placeholder="masalan: Petlya Blum 110°" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Turi">
            <select value={form.kind} onChange={set('kind')} className={inputCls(false)}>
              {Object.entries(kinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </Field>
          <Field label="Birligi">
            <select value={form.unit} onChange={set('unit')} className={inputCls(false)}>
              {units.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Narxi (so'm)" hint="Bo'sh qoldirsa — narx hali yo'q">
          <input value={form.price} inputMode="decimal" onChange={set('price')} className={inputCls(false)} placeholder="masalan: 12 500" />
        </Field>
        <Field label="Kimdan olinadi">
          <input value={form.supplier} maxLength={120} onChange={set('supplier')} className={inputCls(false)} />
        </Field>
        <Field label="Izoh">
          <input value={form.note} onChange={set('note')} className={inputCls(false)} />
        </Field>
        {item && (
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" checked={form.is_active} onChange={set('is_active')} /> Ishlatiladi (o'chirilsa — yangi smetaga chiqmaydi)
          </label>
        )}
      </fieldset>
      {item && <PriceHistory id={item.id} />}
    </Dialog>
  );
}

function ImportResult({ result, onClose }) {
  return (
    <Card title="Fayldan yuklandi" actions={<Button onClick={onClose}>Yopish</Button>}>
      <p className="text-[14px]">{result.added} ta qo'shildi, {result.updated} ta narx yangilandi.</p>
      {result.errors.length > 0 && (
        <>
          <p className="mt-2 text-[13px] font-medium text-bad">{result.errors.length} ta qator olinmadi — faylda tuzatib, qayta yuklang:</p>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5 text-[13px] text-soft">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </>
      )}
    </Card>
  );
}

export default function Catalog() {
  const { data, error, reload } = useApi('/api/supply/catalog');
  const [kind, setKind] = useState('all');
  const [open, setOpen] = useState(null); // null | 'new' | item
  const [imported, setImported] = useState(null);
  const [importError, setImportError] = useState(null);
  const fileRef = useRef(null);
  const rows = useMemo(() => (data?.items || []).filter((i) => kind === 'all' || i.kind === kind), [data, kind]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <Note tone="warn">Katalog jadvali hali bazada yo'q — bot yangilanishini kuting.</Note>;

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      setImported(await api('/api/supply/catalog/import', { method: 'POST', body: JSON.stringify({ text }) }));
      reload();
    } catch (x) {
      setImportError(x.message);
    }
  };
  const noPrice = data.items.filter((i) => i.is_active && i.price === null).length;
  const columns = [
    { key: 'kind', label: 'Turi', render: (r) => data.kinds[r.kind] || r.kind, csv: (r) => r.kind },
    { key: 'name', label: 'Nomi', wrap: true },
    { key: 'unit', label: 'Birligi' },
    { key: 'price', label: 'Narxi', align: 'right', sort: (r) => (r.price === null ? null : Number(r.price)),
      render: (r) => som(r.price) || <Status tone="warn">narx yo'q</Status>, csv: (r) => r.price ?? '' },
    { key: 'supplier', label: 'Kimdan', render: (r) => r.supplier || '—' },
    { key: 'price_changed_at', label: "Narx o'zgargan", render: (r) => (r.price_changed_at ? fmtDt(r.price_changed_at, { time: false }) : '—') },
    { key: 'is_active', label: 'Holati', render: (r) => (r.is_active ? 'ishlatiladi' : <span className="text-faint">o'chirilgan</span>), csv: (r) => (r.is_active ? 'ha' : "yo'q") },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title="Katalog" sub="Furnitura, plita, kromka va xizmat narxlari. Smeta va xaridlar shu narxdan hisoblanadi"
        actions={can('catalog.manage') && <>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={onFile} />
          <Button onClick={() => fileRef.current.click()}><FileUp size={15} aria-hidden /> Fayldan yuklash</Button>
          <Button variant="primary" onClick={() => setOpen('new')}><Plus size={15} aria-hidden /> Qo'shish</Button>
        </>} />
      {importError && <Note tone="warn">{importError}</Note>}
      {imported && <ImportResult result={imported} onClose={() => setImported(null)} />}
      {noPrice > 0 && <Note tone="warn">{noPrice} ta narsaning narxi hali yozilmagan.</Note>}
      {can('catalog.manage') && (
        <p className="text-[12.5px] text-faint">Fayl: CSV, ustunlar «tur;nomi;birlik;narx». Bor narsaning narxi yangilanadi, yangisi qo'shiladi, bo'sh narx eskisini o'chirmaydi.</p>
      )}
      <Segmented label="Turi" value={kind} onChange={setKind}
        options={[{ id: 'all', label: `Hammasi · ${data.items.length}` }, ...Object.entries(data.kinds).map(([id, label]) => ({ id, label }))]} />
      <DataTable columns={columns} rows={rows} exportName="katalog" initialSort={{ key: 'name', dir: 1 }}
        onRowClick={(r) => setOpen(r)} empty="Katalog bo'sh" />
      {open && <ItemDialog item={open === 'new' ? null : open} kinds={data.kinds} units={data.units}
        onClose={() => setOpen(null)} onSaved={reload} />}
    </div>
  );
}

/** Sozlamalar → «Ta'minot rollari»: bitta odamda bir nechta rol. Sotuvchi — faqat o'z zakazini ko'radi. */
export function SupplyRolesTab() {
  const { data, error, reload } = useApi('/api/supply/roles');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!data.ready) return <Note tone="warn">Ta'minot jadvallari hali bazada yo'q — bot yangilanishini kuting.</Note>;
  const toggle = async (p, role) => {
    const roles = p.roles.includes(role) ? p.roles.filter((r) => r !== role) : [...p.roles, role];
    setBusy(p.id);
    setMsg(null);
    try {
      await api(`/api/supply/roles/${p.id}`, { method: 'POST', body: JSON.stringify({ roles }) });
      reload();
    } catch (x) {
      setMsg(x.message);
    } finally {
      setBusy(null);
    }
  };
  const needle = q.trim().toLowerCase();
  const people = data.people.filter((p) => !needle || `${p.full_name} ${p.department || ''}`.toLowerCase().includes(needle));
  return (
    <Card title="Ta'minot rollari" hint="Kim zakaz, xarid va omborda nima qiladi. Bitta odamga bir nechta rol berish mumkin">
      <Note>Admin va rahbar hamma zakazni ko'radi. Sotuvchi — faqat o'zi sotgan zakazni, boshqa rol egasi — hammasini.</Note>
      {msg && <p className="mt-3 text-[13px] text-bad" role="alert">{msg}</p>}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism yoki bo'lim bo'yicha qidirish" className={`${inputCls(false)} mt-3`} />
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line">
        {people.map((p) => (
          <li key={p.id} className="px-4 py-2.5">
            <p className="text-[14px] font-medium">{p.full_name} <span className="font-normal text-soft">· {p.department || "bo'limsiz"}</span></p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {Object.entries(data.roles).map(([role, label]) => {
                const base = role === 'seller' && p.role === 'seller'; // asosiy roli sotuvchi — rolsiz ham sotuvchi
                const on = base || p.roles.includes(role);
                return (
                  <button key={role} type="button" aria-pressed={on} disabled={base || busy === p.id} onClick={() => toggle(p, role)}
                    title={base ? 'Asosiy roli sotuvchi' : undefined}
                    className={`rounded-full border px-2.5 py-1 text-[12.5px] ${on ? 'border-brand bg-brand/10 font-medium text-ink' : 'border-line text-soft hover:border-brand/40'}`}>
                    {on && <Check size={12} className="-ml-0.5 mr-1 inline" aria-hidden />}{label}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
