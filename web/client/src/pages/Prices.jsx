import { useMemo, useState } from 'react';
import { Check, Plus, RotateCcw } from 'lucide-react';
import { api, can, fmtDt, fmtUsd, useApi, useDetail } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { DeleteButton, Dialog, inputCls } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * Narxlar (2026-12-26): alohida narx bazasini paneldan boshqarish — server: web/src/routes/prices.js.
 * Ko'rish — `prices`, o'zgartirish — `prices.manage`. Narx dollarda; bo'sh = hali noma'lum.
 */
const UNIT = { list: 'List', m2: 'Kvadrat metr (m²)', m: 'Metr', profil: 'Butun profil', dona: 'Dona' };
const TABS = [
  { id: 'items', label: 'Narxlar' },
  { id: 'links', label: "Bazis nomlarini bog'lash" },
  { id: 'materials', label: 'Kvadrat materiallar' },
  { id: 'history', label: "Narx o'zgarishlari" },
  { id: 'off', label: 'Ishlatilmaydi' },
];
const comma = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
const Usd = ({ v }) => (v === null ? <Status tone="warn">Narxi yo'q</Status> : <span className="font-semibold">{fmtUsd(v)}</span>);
const Move = ({ from, to }) => <span className="num whitespace-nowrap">{from === null ? '' : <span className="text-faint">{fmtUsd(from)} → </span>}<b className="font-semibold">{to === null ? "narxi yo'q" : fmtUsd(to)}</b></span>;

/** Saqlash/o'chirish: xato maydonining ostida, bo'lmasa oynaning pastida; muvaffaqiyatda oyna yopilib, jadval yangilanadi. */
function useSave(onSaved, fields) {
  const [error, setError] = useState(null); // { msg, field }
  const [busy, setBusy] = useState(false);
  const send = async (path, method, body, close) => {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method, ...(body && { body: JSON.stringify(body) }) });
      onSaved();
      close();
      return true;
    } catch (x) {
      setError({ msg: x.message, field: x.field });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const at = (f) => (error?.field === f ? error.msg : null);
  return { send, busy, at, clear: () => setError(null), rest: error && !fields.includes(error.field) ? error.msg : null };
}

// Enter — saqlash: ketma-ket ko'p narx kiritganda sichqonchaga qo'l cho'zilmasin
const onEnter = (save) => (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const dialog = e.currentTarget.closest('dialog');
  save(() => dialog.close());
};

function ItemHistory({ id }) {
  const { data, error } = useDetail(`/api/prices/history?item=${id}`);
  if (error) return <p className="text-[13px] text-bad">Tarix yuklanmadi: {error}</p>;
  if (!data) return <Loading compact />;
  return (
    <div>
      <h3 className="text-[13px] font-medium text-soft">Narx tarixi</h3>
      {data.rows.length ? (
        <ul className="mt-1.5 max-h-[220px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {data.rows.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13px]">
              <Move from={h.eski} to={h.yangi} />
              <span className="text-[12.5px] text-faint">{fmtDt(h.vaqt)} · {h.kim}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-[13px] text-faint">Narxi hali kiritilmagan.</p>}
    </div>
  );
}

function ItemDialog({ row, bolimlar, bolim, onClose, onSaved }) {
  const edit = can('prices.manage');
  const [f, setF] = useState({ nom: row?.nom || '', bolim: row?.bolim || bolim || '', narx: comma(row?.narx) });
  const { send, busy, at, clear, rest } = useSave(onSaved, ['nom', 'bolim', 'narx']);
  const set = (k) => (e) => { setF({ ...f, [k]: k === 'narx' ? e.target.value.replace(/[^\d.,]/g, '') : e.target.value }); clear(); };
  const save = (close) => busy || send(row ? `/api/prices/items/${row.id}` : '/api/prices/items', row ? 'PUT' : 'POST', { ...f, ozgardi: row?.ozgardi }, close);

  if (!edit) {
    return (
      <Dialog title={row.nom} sub={row.bolim} onClose={onClose} footer={(close) => <Button type="button" onClick={close}>Yopish</Button>}>
        <p className="text-[15px]"><Usd v={row.narx} /></p>
        <ItemHistory id={row.id} />
      </Dialog>
    );
  }
  return (
    <Dialog title={row ? "Detalni o'zgartirish" : 'Yangi detal'} sub={row?.nom} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Detal" disabled={busy} onDelete={() => send(`/api/prices/items/${row.id}`, 'DELETE', null, close)} />}
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Narxi, dollarda" error={at('narx')} hint="Hali ma'lum bo'lmasa, bo'sh qoldiring">
        <input value={f.narx} inputMode="decimal" maxLength={11} autoFocus={Boolean(row)} onChange={set('narx')} onKeyDown={onEnter(save)} placeholder="masalan 4,5" className={inputCls(at('narx'))} />
      </Field>
      <Field label="Nomi" error={at('nom')} hint="1C dagi nomi bilan harfma-harf bir xil bo'lsin">
        <input value={f.nom} maxLength={200} autoFocus={!row} onChange={set('nom')} onKeyDown={onEnter(save)} className={inputCls(at('nom'))} />
      </Field>
      <Field label="Bo'limi" error={at('bolim')}>
        <select value={f.bolim} onChange={set('bolim')} className={inputCls(at('bolim'))}>
          <option value="" disabled>Tanlang</option>
          {bolimlar.map((b) => <option key={b}>{b}</option>)}
        </select>
      </Field>
      {row?.boglangan > 0 && <Note>Bazisdagi {row.boglangan} ta nom shu detalga bog'langan. O'chirish uchun avval ularni boshqasiga bog'lang.</Note>}
      {row && <ItemHistory id={row.id} />}
    </Dialog>
  );
}

function MaterialDialog({ row, onClose, onSaved }) {
  const [nom, setNom] = useState(row?.nom || '');
  const { send, busy, at, clear, rest } = useSave(onSaved, ['nom']);
  const save = (close) => busy || send('/api/prices/materials', row ? 'PUT' : 'POST', { nom, was: row?.nom }, close);
  return (
    <Dialog title={row ? "Materialni o'zgartirish" : 'Yangi material'} sub={row?.nom} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Material" disabled={busy} onDelete={() => send(`/api/prices/materials?nom=${encodeURIComponent(row.nom)}`, 'DELETE', null, close)} />}
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Nomi" error={at('nom')} hint="1C dagi nomi bilan harfma-harf bir xil bo'lsin">
        <input value={nom} maxLength={200} autoFocus onChange={(e) => { setNom(e.target.value); clear(); }} onKeyDown={onEnter(save)} className={inputCls(at('nom'))} />
      </Field>
      {row?.boglangan > 0 && <Note>Bazisdagi {row.boglangan} ta nom shu materialga bog'langan. Nomini almashtirsangiz, ularda ham almashadi.</Note>}
    </Dialog>
  );
}

function LinkDialog({ row, items, materials, onClose, onSaved }) {
  const [f, setF] = useState({
    bazis: row?.bazis || '', plan: row?.plan || '', plan_kerakmas: row?.plan_kerakmas || false, birlik: row?.birlik || '',
    list_m2: comma(row?.list_m2), kvadrat: row?.kvadrat || '', izoh: row?.izoh || '',
  });
  const { send, busy, at, clear, rest } = useSave(onSaved, ['bazis', 'plan', 'birlik', 'list_m2', 'kvadrat', 'izoh']);
  const put = (k, v) => { setF({ ...f, [k]: v }); clear(); };
  const set = (k) => (e) => put(k, e.target.value);
  const save = (close) => busy || send(row ? `/api/prices/links/${row.id}` : '/api/prices/links', row ? 'PUT' : 'POST', f, close);
  return (
    <Dialog title={row ? "Bog'lashni o'zgartirish" : "Yangi bog'lash"} sub="Bazis faylidagi nom 1C dagi qaysi detal ekanini ko'rsatadi" onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Bog'lash" disabled={busy} onDelete={() => send(`/api/prices/links/${row.id}`, 'DELETE', null, close)} />}
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Bazisdagi nomi" error={at('bazis')} hint="Bazis faylida qanday yozilgan bo'lsa, shunday">
        <input value={f.bazis} maxLength={200} autoFocus={!row} onChange={set('bazis')} className={inputCls(at('bazis'))} />
      </Field>
      <label className="flex min-h-[38px] items-center gap-2.5 text-[13.5px]">
        <input type="checkbox" checked={f.plan_kerakmas} onChange={(e) => put('plan_kerakmas', e.target.checked)} className="h-4 w-4 accent-[rgb(var(--brand))]" />
        Narx hisobiga kirmaydi
      </label>
      {!f.plan_kerakmas && (
        <Field label="1C dagi detal" error={at('plan')} hint="Yozishni boshlang va ro'yxatdan tanlang. Hali noma'lum bo'lsa, bo'sh qoldiring">
          <input list="narx-detallar" value={f.plan} onChange={set('plan')} className={inputCls(at('plan'))} />
        </Field>
      )}
      <datalist id="narx-detallar">{items.map((i) => <option key={i.id} value={i.nom}>{i.narx === null ? "narxi yo'q" : fmtUsd(i.narx)}</option>)}</datalist>
      {!f.plan_kerakmas && f.plan.trim() && (
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Nima bilan o'lchanadi" error={at('birlik')}>
            <select value={f.birlik} onChange={set('birlik')} className={inputCls(at('birlik'))}>
              <option value="" disabled>Tanlang</option>
              {Object.entries(UNIT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {f.birlik === 'list' && (
            <Field label="Bitta list necha m²" error={at('list_m2')}>
              <input value={f.list_m2} inputMode="decimal" onChange={(e) => put('list_m2', e.target.value.replace(/[^\d.,]/g, ''))} placeholder="masalan 5,796" className={inputCls(at('list_m2'))} />
            </Field>
          )}
        </div>
      )}
      <Field label="Kvadrat material" error={at('kvadrat')}>
        <select value={f.kvadrat} onChange={set('kvadrat')} className={inputCls(at('kvadrat'))}>
          <option value="">Kvadratlarga kirmaydi</option>
          {materials.map((m) => <option key={m.nom}>{m.nom}</option>)}
        </select>
      </Field>
      <Field label="Izoh" error={at('izoh')}>
        <input value={f.izoh} maxLength={500} onChange={set('izoh')} className={inputCls(at('izoh'))} />
      </Field>
    </Dialog>
  );
}

const ITEM_COLS = [
  { key: 'nom', label: 'Nomi', wrap: true, render: (r) => <span className="font-medium">{r.nom}</span> },
  { key: 'bolim', label: "Bo'limi" },
  { key: 'narx', label: 'Narxi', align: 'right', render: (r) => <Usd v={r.narx} />, csv: (r) => comma(r.narx) },
  { key: 'oldingi', label: 'Oldingi narxi', align: 'right', render: (r) => (r.oldingi === null ? <span className="text-faint">—</span> : fmtUsd(r.oldingi)), csv: (r) => comma(r.oldingi) },
  { key: 'narx_vaqti', label: "Narx qo'yilgan", render: (r) => (r.narx_vaqti ? fmtDt(r.narx_vaqti, { time: false }) : '—') },
];
const LINK_COLS = [
  { key: 'bazis', label: 'Bazisdagi nomi', wrap: true, render: (r) => <span className="font-medium">{r.bazis}</span> },
  { key: 'plan', label: '1C dagi detal', wrap: true, csv: (r) => (r.plan_kerakmas ? 'Hisobga kirmaydi' : r.plan),
    render: (r) => r.plan || (r.plan_kerakmas ? <span className="text-soft">Hisobga kirmaydi</span> : <Status tone="warn">Bog'lanmagan</Status>) },
  { key: 'birlik', label: "O'lchovi", csv: (r) => UNIT[r.birlik] || '', render: (r) => (r.birlik ? <>{UNIT[r.birlik]}{r.list_m2 !== null && <span className="text-faint"> · {comma(r.list_m2)} m²</span>}</> : '—') },
  { key: 'kvadrat', label: 'Kvadrat material' },
  { key: 'izoh', label: 'Izoh', wrap: true },
];
const HISTORY_COLS = [
  { key: 'vaqt', label: 'Qachon', render: (r) => fmtDt(r.vaqt) },
  { key: 'nom', label: 'Detal', wrap: true },
  { key: 'eski', label: 'Eski narxi', align: 'right', render: (r) => (r.eski === null ? '—' : fmtUsd(r.eski)), csv: (r) => comma(r.eski) },
  { key: 'yangi', label: 'Yangi narxi', align: 'right', render: (r) => (r.yangi === null ? "narxi yo'q" : fmtUsd(r.yangi)), csv: (r) => comma(r.yangi) },
  { key: 'kim', label: 'Kim', wrap: true },
];

function HistoryTab() {
  const { data, error, reload } = useApi('/api/prices/history');
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <Card pad={false} title="Narx o'zgarishlari" hint={data.rows.length === 1000 ? "Oxirgi 1000 ta o'zgarish" : 'Har bir narx kim tomonidan va qachon yozilgani'}>
      <DataTable columns={HISTORY_COLS} rows={data.rows} exportName="narx-ozgarishlari" empty="Narx hali o'zgarmagan" />
    </Card>
  );
}

function OffTab({ rows, reload }) {
  const [error, setError] = useState(null);
  const restore = async (r) => {
    setError(null);
    try { await api(`/api/prices/items/${r.id}/restore`, { method: 'POST' }); reload(); } catch (x) { setError(x.message); }
  };
  const columns = [...ITEM_COLS.slice(0, 3), ...(can('prices.manage') ? [{ key: 'act', label: '', csv: false,
    render: (r) => <Button onClick={() => restore(r)} aria-label={`${r.nom}: qaytarish`}><RotateCcw size={14} aria-hidden /> Qaytarish</Button> }] : [])];
  return (
    <Card pad={false} title="Ishlatilmaydi" hint="O'chirilgan detallar. Narxi va tarixi saqlanadi, kerak bo'lsa qaytarasiz">
      {error && <p className="px-5 pt-3 text-[13px] text-bad" role="alert">{error}</p>}
      {rows.length ? <DataTable columns={columns} rows={rows} exportName="ishlatilmaydigan-detallar" /> : <Empty>O'chirilgan detal yo'q.</Empty>}
    </Card>
  );
}

export default function Prices() {
  const { data, error, loading, reload } = useApi('/api/prices');
  const [tab, setTab] = useState('items');
  const [bolim, setBolim] = useState('');
  const [missing, setMissing] = useState(false); // faqat narxi yo'q / bog'lanmaganlar
  const [open, setOpen] = useState(null); // { kind: 'item'|'material'|'link', row: null = yangi }
  const active = useMemo(() => (data?.items || []).filter((i) => i.faol), [data]);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const edit = can('prices.manage');
  const off = data.items.filter((i) => !i.faol);
  const noPrice = active.filter((i) => i.narx === null);
  const loose = data.links.filter((l) => !l.plan && !l.plan_kerakmas);
  const last = active.reduce((a, b) => (b.narx_vaqti && (!a || b.narx_vaqti > a.narx_vaqti) ? b : a), null);
  const pick = (id, only = false) => { setTab(id); setMissing(only); setBolim(''); };
  const add = (kind, label) => edit && <Button variant="primary" onClick={() => setOpen({ kind, row: null })}><Plus size={15} aria-hidden /> {label}</Button>;
  const onlyBtn = (n, label) => n > 0 && <Button aria-pressed={missing} onClick={() => setMissing(!missing)} className={cx(missing && '!border-brand !text-brand')}>{label} ({n})</Button>;
  const close = () => setOpen(null);

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Narxlar" sub="Detallar narxi, 1C dagi nomlari va Bazis nomlarini bog'lash. Narxlar dollarda." />
      <div className="ledger">
        <Metric label="Detallar" value={active.length} sub={off.length ? `${off.length} tasi ishlatilmaydi` : 'hammasi ishlatiladi'} onClick={() => pick('items')} />
        <Metric label="Narxi yo'q" value={noPrice.length} sub="narxini yozish kerak" onClick={() => pick('items', noPrice.length > 0)} />
        <Metric label="Bog'lanmagan Bazis nomi" value={loose.length} sub={`jami ${data.links.length} ta nom`} onClick={() => pick('links', loose.length > 0)} />
        <Metric label="Oxirgi narx" value={last ? fmtDt(last.narx_vaqti, { time: false }) : '—'} sub={last?.nom} onClick={() => pick('history')} />
      </div>
      <Segmented label="Bo'lim" value={tab} onChange={pick} options={TABS.map((t) => (t.id === 'off' && off.length ? { ...t, label: `${t.label} (${off.length})` } : t))} />

      {tab === 'items' && (
        <Card pad={false} title="Detallar narxi" hint={edit ? "Narxni o'zgartirish uchun qatorni bosing" : 'Tarixini ko\'rish uchun qatorni bosing'} actions={add('item', "Detal qo'shish")}>
          <DataTable columns={ITEM_COLS} exportName="narxlar" empty="Bunday detal yo'q" onRowClick={(row) => setOpen({ kind: 'item', row })}
            rows={(missing ? noPrice : active).filter((i) => !bolim || i.bolim === bolim)}
            toolbar={<>
              <select aria-label="Bo'limi" value={bolim} onChange={(e) => setBolim(e.target.value)} className="rounded-lg border border-line bg-sunken px-3 py-1.5 text-[13px] text-ink">
                <option value="">Hamma bo'limlar</option>
                {data.bolimlar.map((b) => <option key={b} value={b}>{b} ({active.filter((i) => i.bolim === b).length})</option>)}
              </select>
              {onlyBtn(noPrice.length, "Narxi yo'q")}
            </>} />
        </Card>
      )}
      {tab === 'links' && (
        <Card pad={false} title="Bazis nomlarini bog'lash" hint="Bazis faylidagi material 1C dagi qaysi detal narxida hisoblanadi" actions={add('link', "Bog'lash qo'shish")}>
          <DataTable columns={LINK_COLS} exportName="bazis-boglash" empty="Bog'lash yo'q" rows={missing ? loose : data.links}
            onRowClick={edit ? (row) => setOpen({ kind: 'link', row }) : undefined} toolbar={onlyBtn(loose.length, "Bog'lanmagan")} />
        </Card>
      )}
      {tab === 'materials' && (
        <Card pad={false} title="Kvadrat materiallar" hint="1C dagi «Квадратлар» hujjatining materiallari" actions={add('material', "Material qo'shish")}>
          <DataTable columns={[ITEM_COLS[0], { key: 'boglangan', label: "Bog'langan Bazis nomlari", align: 'right' }]} rows={data.materials} exportName="kvadrat-materiallar"
            empty="Material yo'q" onRowClick={edit ? (row) => setOpen({ kind: 'material', row }) : undefined} />
        </Card>
      )}
      {tab === 'history' && <HistoryTab />}
      {tab === 'off' && <OffTab rows={off} reload={reload} />}

      {open?.kind === 'item' && <ItemDialog row={open.row} bolimlar={data.bolimlar} bolim={bolim} onClose={close} onSaved={reload} />}
      {open?.kind === 'material' && <MaterialDialog row={open.row} onClose={close} onSaved={reload} />}
      {open?.kind === 'link' && <LinkDialog row={open.row} items={active} materials={data.materials} onClose={close} onSaved={reload} />}
    </div>
  );
}
