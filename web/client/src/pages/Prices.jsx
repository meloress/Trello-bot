import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, History, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { api, can, dayKey, dayLabel, downloadCsv, fmtAgo, fmtDt, fmtUsd, useApi, useDetail } from '../lib';
import { PRICE_HELP, author, comma, counts, fold, isImport, parsePrice, pct, pick, priceDoubt, search } from '../prices';
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, SearchBox, Segmented, cx } from '../components/ui';
import { DeleteButton, Dialog, enterSaves, inputCls, useSave } from '../components/Dialog';
import { LinkDialog, LinksTab, MaterialDialog } from './PriceLinks';
import { Field, Note } from './Employees';

/**
 * Narxlar (2026-12-26): alohida narx bazasini paneldan boshqarish — server: web/src/routes/prices.js.
 * Ko'rish — `prices`, o'zgartirish — `prices.manage`. Narx dollarda; bo'sh = hali noma'lum. Bo'limlar ham bazadan: { id, label, hint }.
 * Asosiy ish — narxni varaqning o'zida yozish (useInline): Enter saqlaydi va keyingi qatorni ochadi.
 */
const NONE = [];
const SORTS = [['nom', "Nomi bo'yicha"], ['desc', 'Qimmatidan'], ['asc', 'Arzonidan']];
const cleanPrice = (s) => s.replace(/[^\d.,]/g, '');

/* ---------- Narxni joyida yozish ---------- */

/**
 * Qator holati (st[id]):
 *   { saving, value }  — so'rov ketdi, keyingi qator allaqachon ochiq
 *   { was, stamp }     — saqlandi; stamp shu saqlashdagi `ozgardi`: undan keyin hech kim tegmagan bo'lsa «Qaytarish» ishlaydi
 *   { ask, text }      — shubhali narx (priceDoubt), javob kutilmoqda
 *   { error, text }    — saqlanmadi; yozilgani yo'qolmaydi. again — aloqa uzilgan yoki server xatosi: o'zini qayta yuborsa bo'ladi
 *   { text }           — savol/xatodan keyin yana yozilyapti
 */
function useInline(items, reload) {
  const [open, setOpen] = useState(null);
  const [st, setSt] = useState({});
  const [patch, setPatch] = useState({}); // saqlangan qatorlar: butun ro'yxat qayta so'ralmaydi
  const last = useRef({}); // id -> oxirgi so'rov: bir qator ketma-ket ikki marta yozilsa, ikkinchisi birinchisidan keyin ketadi
  const order = useRef(NONE); // ekrandagi qatorlar ketma-ketligi
  const box = useRef(null); // qidiruv maydoni
  // qaysi biri yangi bo'lsa — o'sha (`ozgardi` — bir xil ko'rinishdagi vaqt matni)
  const rows = useMemo(() => items.map((i) => (patch[i.id]?.ozgardi > i.ozgardi ? patch[i.id] : i)), [items, patch]);

  const saving = (id) => Promise.resolve(last.current[id]).catch(() => null); // qatorning oxirgi so'rovi tugashi: saqlangan qator yoki null
  const put = (id, s) => setSt((m) => ({ ...m, [id]: s }));
  const forget = (id) => setSt((m) => { // faqat saqlanmagan yozuvni; «saqlandi, Qaytarish» turaveradi
    if (m[id]?.text === undefined) return m;
    const { [id]: gone, ...rest } = m;
    return rest;
  });
  const focusPrice = (id) => requestAnimationFrame(() => document.getElementById(`nx-${id}`)?.focus({ preventScroll: true }));

  /** move: 1 — keyingi qator, −1 — oldingisi; leaving — maydondan chiqildi; sure — savolga «ha» deyilgan */
  const commit = (row, text, { move = 0, leaving, sure, undone } = {}) => {
    const was = st[row.id]?.saving ? st[row.id].value : row.narx;
    const narx = parsePrice(text);
    const ask = narx !== undefined && !sure && priceDoubt(was, narx);
    if (narx === undefined || ask) {
      put(row.id, { text, ...(ask ? { ask } : { error: PRICE_HELP }) });
      if (leaving) setOpen((id) => (id === row.id ? null : id));
      return;
    }
    const next = move ? order.current[order.current.indexOf(row.id) + move] ?? null : null;
    setOpen((id) => (id === row.id ? next : id));
    if (!leaving && next === null) { // qidirib topilgan oxirgi qator yozildi — keyingi nomni yozish uchun qidiruvga qaytadi
      if (move && box.current?.value) { box.current.focus(); box.current.select(); } else focusPrice(row.id);
    }
    if (narx === was) { forget(row.id); return; }
    const mine = { saving: true, value: narx };
    put(row.id, mine);
    const done = (s) => setSt((m) => (m[row.id] === mine ? { ...m, [row.id]: s } : m));
    const sent = saving(row.id).then((prev) => {
      const r = prev?.ozgardi > row.ozgardi ? prev : row;
      return api(`/api/prices/items/${r.id}`, { method: 'PUT', body: JSON.stringify({ nom: r.nom, bolim: r.bolim, narx, ozgardi: r.ozgardi }) });
    }).then((x) => x.item);
    last.current[row.id] = sent;
    sent.then((item) => {
      setPatch((p) => ({ ...p, [item.id]: item }));
      done({ was: item.oldingi, stamp: item.ozgardi, undone });
    }, (x) => {
      done({ error: x.message, text, again: !(x.status < 500) });
      if (x.status === 409 || x.status === 404) reload(); // boshqa odam o'zgartirgan — yangi narxi ko'rinsin
    });
  };
  const act = useRef({}); // qatorlar memo: har harfda 200 qator qayta chizilmasin
  Object.assign(act.current, {
    commit,
    open: (id) => setOpen(id),
    fix: (row, text) => { put(row.id, { text }); setOpen(row.id); },
    cancel: (row) => { forget(row.id); setOpen((id) => (id === row.id ? null : id)); focusPrice(row.id); },
  });
  return { rows, st, open, act, order, box, saving };
}

const hold = (e) => e.preventDefault(); // tugma bosilganda maydondan chiqib ketmasin: aks holda «Bekor» ham saqlab yuborardi

/**
 * Sichqoncha (barmoq) qo'yib yuborilgach bir marta ishlaydi, bosilmagan bo'lsa — darrov. Maydondan chiqishda qator balandligi
 * o'zgaradi: kutilmasa, bosilgan tugma joyidan siljib, bosish yo'qolib qoladi. 600 ms — ochiladigan ro'yxat (select) qo'yib yuborishni bildirmaydi.
 */
function afterPress(fn) {
  let timer;
  const up = () => { clearTimeout(timer); timer = setTimeout(run); };
  function run() { document.removeEventListener('pointerup', up); fn(); }
  document.addEventListener('pointerup', up, { once: true });
  timer = setTimeout(run, document.querySelector(':active') ? 600 : 0);
}

/** Yozilgani saqlanmagan qator: savol yoki xato va javob tugmalari. */
function Pending({ row, st, act, editing, onFix }) {
  return (
    <div className="nx-msg" role="alert">
      <span className={st.ask ? 'text-ink' : 'text-bad'}>{st.ask || (editing ? st.error : `«${st.text}» saqlanmadi. ${st.error}`)}</span>
      {(st.ask || !editing) && (
        <span className="flex flex-wrap gap-2">
          {(st.ask || st.again) && <Button variant="primary" onMouseDown={hold} onClick={() => act.current.commit(row, st.text, { sure: true })}>{st.ask ? 'Ha, saqlash' : 'Qayta saqlash'}</Button>}
          {!st.again && <Button onMouseDown={hold} onClick={onFix}>{st.ask ? "Yo'q, tuzataman" : 'Qayta yozish'}</Button>}
          {!st.ask && <Button onMouseDown={hold} onClick={() => act.current.cancel(row)}>Kerak emas</Button>}
        </span>
      )}
    </div>
  );
}

function Editor({ row, now, st, act }) {
  const [text, setText] = useState(st?.text ?? comma(now));
  const ref = useRef(null);
  const grab = () => { ref.current.focus({ preventScroll: true }); ref.current.select(); };
  useEffect(() => { grab(); ref.current.scrollIntoView({ block: 'nearest' }); }, []);
  const said = st?.text === text ? st : null; // savol/xato aynan shu yozuv haqida; matn o'zgarsa yo'qoladi
  const keys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); act.current.cancel(row); return; }
    const move = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!move) return;
    e.preventDefault();
    if (!e.repeat) act.current.commit(row, text, { move, sure: Boolean(said?.ask) && e.key === 'Enter' }); // savoldan keyingi ikkinchi Enter — «ha»
  };
  const leave = (e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return; // o'zining tugmasiga o'tdi
    const input = ref.current;
    afterPress(() => { if (document.activeElement !== input) act.current.commit(row, text, { leaving: true }); }); // Alt+Tab yoki maydonga qaytildi — yozilayotgani turaversin
  };
  return (
    <div className="contents" onBlur={leave}>
      <label className={cx('nx-price is-edit', said?.error && 'is-bad')}>
        <input ref={ref} value={text} inputMode="decimal" enterKeyHint="next" maxLength={12} autoComplete="off" onChange={(e) => setText(cleanPrice(e.target.value))} onKeyDown={keys}
          aria-label={`${row.nom}: narxi, dollarda`} aria-invalid={said?.error ? true : undefined} />
        <span aria-hidden>$</span>
      </label>
      <div className="nx-note">
        {!said?.ask && <>
          <Button variant="primary" onMouseDown={hold} onClick={() => act.current.commit(row, text)}>Saqlash</Button>
          <Button onMouseDown={hold} onClick={() => act.current.cancel(row)}>Bekor</Button>
          <span className="num">{pct(now, parsePrice(text))}</span>
        </>}
      </div>
      {(said?.ask || said?.error) && <Pending row={row} st={said} act={act} editing onFix={() => { act.current.fix(row, text); grab(); }} />}
    </div>
  );
}

/** Narx yonidagi izoh: hozirgina saqlandi yoki qachon o'zgargan. 1C dan kelganicha turgan narxda izoh yo'q. */
function PriceNote({ row, st, act }) {
  if (st?.saving) return 'Saqlanmoqda…';
  if (st?.stamp === row.ozgardi) {
    if (st.undone) return 'Eski narxi qaytarildi';
    return (
      <>
        <span className="inline-flex items-center gap-1 text-ink"><Check size={14} className="shrink-0 text-good" aria-hidden /><span className="num">{st.was === null ? 'Narxi yozildi' : `${fmtUsd(st.was)} edi ${pct(st.was, row.narx)}`}</span></span>
        <button type="button" className="nx-undo" onClick={() => act.current.commit(row, comma(st.was), { sure: true, undone: true })}><RotateCcw size={13} aria-hidden /> Qaytarish</button>
      </>
    );
  }
  if (row.oldingi === null) return null;
  return <span className="num" title={author(row.kim)}>{fmtAgo(row.narx_vaqti)} o'zgargan, {fmtUsd(row.oldingi)} edi</span>;
}

const Row = memo(function Row({ row, st, editing, edit, act, fresh }) {
  const now = st?.saving ? st.value : row.narx;
  const stuck = !editing && (st?.ask || st?.error);
  const about = edit ? "nomi, bo'limi, tarixi" : 'narx tarixi';
  const More = edit ? Pencil : History;
  const value = now === null ? null : <>{comma(now)}<span aria-hidden>$</span></>;
  return (
    <li id={`nx-row-${row.id}`} className={cx('nx-row', editing && 'is-open', fresh && 'is-fresh')}>
      <button type="button" className="nx-name" onClick={() => act.current.details(row)}>{row.nom}</button>
      {editing ? <Editor row={row} now={now} st={st} act={act} /> : (
        <>
          {edit && row.faol ? (
            <button type="button" id={`nx-${row.id}`} onClick={() => act.current.open(row.id)} aria-label={`${row.nom}: ${now === null ? "narxi yo'q" : fmtUsd(now)}. Narxini yozish`}
              className={cx('nx-price', now === null && 'is-none', st?.saving && 'is-saving', st?.stamp === row.ozgardi && 'is-saved')}>{value || 'Narx yozing'}</button>
          ) : <span className="nx-price is-text">{value || <span className="text-warn">narxi yo'q</span>}</span>}
          <div className="nx-note" role={st ? 'status' : undefined}>
            {row.faol ? !stuck && <PriceNote row={row} st={st} act={act} />
              : edit && <button type="button" className="nx-undo" onClick={() => act.current.restore(row)}><RotateCcw size={13} aria-hidden /> Ro'yxatga qaytarish</button>}
          </div>
        </>
      )}
      <button type="button" className="nx-more" onClick={() => act.current.details(row)} title={about[0].toUpperCase() + about.slice(1)} aria-label={`${row.nom}: ${about}`}><More size={15} aria-hidden /></button>
      {stuck && <Pending row={row} st={st} act={act} onFix={() => act.current.fix(row, st.text)} />}
    </li>
  );
});

/* ---------- Varaq ---------- */

const CSV = [
  { key: 'nom', label: 'Nomi' }, { key: 'bolim_nomi', label: "Bo'limi" }, { key: 'narx', label: 'Narxi, $', csv: (r) => comma(r.narx) },
  { key: 'oldingi', label: 'Oldingi narxi, $', csv: (r) => comma(r.oldingi) }, { key: 'narx_vaqti', label: "Narx qo'yilgan" },
];

function Sheet({ items, sections, inline, view, setView, edit, fresh, onAdd, onSection }) {
  const { rows, st, open, act, order, box } = inline;
  const places = useMemo(() => [{ id: 'all', label: 'Hammasi' }, ...sections, { id: 'none', label: "Narxi yo'q" }, { id: 'off', label: 'Ishlatilmaydi' }], [sections]);
  const at = places.find((p) => p.id === view.section) || places[0]; // tanlangan bo'lim o'chirilgan yoki yangisi hali kelmagan — «Hammasi»
  const section = at.id;
  const { sort } = view;
  const q = view.q.trim();
  // Tartib faqat ro'yxat yoki filtr almashganda hisoblanadi: narxi yozilgan qator «Narxi yo'q»dan yoki joyidan sakrab ketmasin
  const ids = useMemo(() => pick(rows, { section, q, sort }).map((r) => r.id), [items, section, q, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => { const by = new Map(rows.map((r) => [r.id, r])); return ids.map((id) => by.get(id)); }, [rows, ids]);
  const n = useMemo(() => counts(rows, q, places), [rows, q, places]);
  const groups = sections.map((s) => ({ ...s, rows: shown.filter((r) => r.bolim === s.id) })).filter((g) => g.rows.length || g.id === section);
  order.current = groups.flatMap((g) => g.rows.map((r) => r.id));
  const stuck = rows.filter((r) => r.id !== open && (st[r.id]?.ask || st[r.id]?.error));
  const set = (more) => setView({ ...view, ...more });
  const elsewhere = q && section !== 'all' && section !== 'off' ? n.all : 0;
  const blank = !q && sections.includes(at) && !shown.length; // yangi bo'lim: ichi hali bo'sh

  return (
    <div className="nx">
      <nav aria-label="Bo'limlar" className="nx-rail">
        {places.map((p) => (
          <Fragment key={p.id}>
            {p.id === 'none' && edit && <button type="button" onClick={() => onSection(null)} className="nx-place is-add"><Plus size={14} className="self-center" aria-hidden /> Bo'lim qo'shish</button>}
            <button type="button" aria-pressed={section === p.id} onClick={() => set({ section: p.id })} className={cx('nx-place', p.id === 'none' && 'is-split')}>
              <span className="min-w-0 flex-1">{p.label}{p.hint && <span className="nx-hint">{p.hint}</span>}</span>
              <span className={cx('num', p.id === 'none' && n.none > 0 ? 'font-semibold text-warn' : 'text-faint')}>{n[p.id]}</span>
            </button>
          </Fragment>
        ))}
      </nav>
      <section aria-label="Detallar narxi" className="min-w-0 rounded-card border border-line bg-panel shadow-card">
        <div className="nx-tools has-filters">
          <SearchBox ref={box} value={view.q} onChange={(v) => set({ q: v })} label="Detal nomini qidiring" className="nx-find"
            onKeyDown={(e) => { if (e.key === 'Enter' && q && edit && section !== 'off' && order.current.length) { e.preventDefault(); act.current.open(order.current[0]); } }} />
          <select aria-label="Bo'lim" value={section} onChange={(e) => set({ section: e.target.value })} className="nx-select is-place xl:hidden">
            {places.map((p) => <option key={p.id} value={p.id}>{p.label}, {n[p.id]}</option>)}
          </select>
          <select aria-label="Tartib" value={sort} onChange={(e) => set({ sort: e.target.value })} className="nx-select">
            {SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          {stuck.length > 0 && <button type="button" className="nx-stuck" onClick={() => act.current.show(stuck[0].id)}>{stuck.length} ta narx saqlanmadi</button>}
          <Button className="ml-auto max-sm:hidden" onClick={() => downloadCsv('narxlar.csv', CSV, shown)} title="Ekrandagi ro'yxatni Excel uchun yuklab olish"><Download size={14} aria-hidden /> Excel</Button>
        </div>
        {groups.map((g) => (
          <div key={g.id}>
            <h2 className="nx-head">
              {edit ? <button type="button" className="nx-section" onClick={() => onSection(g)} title="Bo'limni o'zgartirish">{g.label}<Pencil size={13} aria-hidden /></button> : <span>{g.label}</span>}
              <span className="num font-normal text-soft">{g.rows.length} ta</span>
            </h2>
            <ul>{g.rows.map((r) => <Row key={r.id} row={r} st={st[r.id]} editing={open === r.id} edit={edit} act={act} fresh={fresh === r.id} />)}</ul>
          </div>
        ))}
        {!shown.length && (
          <div className="pb-6">
            <Empty tone={section === 'none' && !q ? 'good' : undefined}>
              {q ? <>«{q}» {section !== 'all' && `«${at.label}» ichida `}topilmadi.<br />{elsewhere ? `Boshqa bo'limda ${elsewhere} ta bor.` : "Nomining bir qismini yozib ko'ring."}</>
                : { none: 'Hamma detalning narxi bor.', off: "O'chirilgan detal yo'q. O'chirilgani narxi va tarixi bilan shu yerda turadi." }[section]
                  || (edit ? "Bu bo'limda hali detal yo'q. Yangisini qo'shing yoki bor detalni shu yerga o'tkazing: uning nomini bosib, bo'limini almashtiring." : "Bu bo'limda hali detal yo'q.")}
            </Empty>
            <div className="flex flex-wrap justify-center gap-2 px-4">
              {elsewhere > 0 && <Button onClick={() => set({ section: 'all' })}>Hammasidan ko'rsatish</Button>}
              {q && !elsewhere && edit && section !== 'off' && <Button onClick={() => onAdd(q)}><Plus size={14} aria-hidden /> «{q}» detalini qo'shish</Button>}
              {blank && edit && <Button onClick={() => onAdd()}><Plus size={14} aria-hidden /> Detal qo'shish</Button>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------- Bitta detal: nomi, bo'limi, narxi, tarixi ---------- */

const Move = ({ from, to }) => (
  <span className="num">{from !== null && <span className="text-soft">{fmtUsd(from)} → </span>}<b className="font-semibold">{to === null ? "narxi yo'q" : fmtUsd(to)}</b> <span className="text-soft">{pct(from, to)}</span></span>
);

function PriceHistory({ row }) {
  const { data, error } = useDetail(`/api/prices/history?item=${row.id}`);
  const lines = row.oldingi !== null ? 2 : row.narx === null ? 0 : 1; // yuklanguncha joyi band turadi: aks holda oyna cho'zilib, pastdagi tugmalar bosilayotgan joydan siljirdi
  return (
    <div>
      <h3 className="text-[13px] font-medium text-soft">Narx tarixi</h3>
      {error ? <p className="mt-1 text-[13px] text-bad">Tarix yuklanmadi: {error}</p> : !data ? <div role="status" aria-label="Yuklanmoqda" className="skel mt-1.5" style={{ height: lines ? lines * 37 + 1 : 20 }} /> : data.rows.length ? (
        <ul className="mt-1.5 max-h-[220px] divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {data.rows.map((h) => (
            <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13.5px]">
              <Move from={h.eski} to={h.yangi} />
              <span className="text-[12.5px] text-soft">{author(h.kim)}, {fmtDt(h.vaqt)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-[13px] text-soft">Narxi hali kiritilmagan.</p>}
    </div>
  );
}

function ItemDialog({ row, draft, items, sections, links, onClose, onSaved, onAdded, onDeleted }) {
  const edit = can('prices.manage') && row?.faol !== false;
  const [f, setF] = useState({ nom: row?.nom ?? draft.nom, bolim: row?.bolim ?? draft.bolim, narx: comma(row?.narx) });
  const [added, setAdded] = useState(''); // «yana yozish»da hozirgina qo'shilgani
  const [asked, setAsked] = useState(false); // shubhali narx ko'rsatildi: ikkinchi «Saqlash» — «ha»
  const name = useRef(null);
  const { send, busy, at, clear, rest } = useSave(['nom', 'bolim', 'narx'], onSaved);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setAsked(false); setAdded(''); clear(); };
  const narx = parsePrice(f.narx);
  const doubt = row && narx !== undefined ? priceDoubt(row.narx, narx) : null;
  const twin = !row && f.nom.trim() && items.find((i) => fold(i.nom) === fold(f.nom));
  const bound = row ? links.filter((l) => l.detallar.some((d) => d.plan === row.nom)).map((l) => `«${l.bazis}»`) : NONE;

  const save = async (close, again) => {
    if (busy) return;
    if (doubt && !asked) { setAsked(true); return; }
    const r = await send(row ? `/api/prices/items/${row.id}` : '/api/prices/items', row ? 'PUT' : 'POST', { ...f, ozgardi: row?.ozgardi });
    if (!r) return;
    if (row) onSaved(); else onAdded(r.id, f.bolim);
    if (!again) { close(); return; }
    setAdded(f.nom.trim());
    setF({ nom: '', bolim: f.bolim, narx: '' });
    name.current.focus();
  };
  const remove = async (close) => {
    const r = await send(`/api/prices/items/${row.id}`, 'DELETE');
    if (r) { close(); onDeleted(row, r.kept); }
    return Boolean(r);
  };
  const enter = enterSaves(save);

  if (!edit) {
    return (
      <Dialog title={row.nom} sub={`${row.bolim_nomi}${row.faol ? '' : ', ishlatilmaydi'}`} onClose={onClose} footer={(close) => <Button type="button" onClick={close}>Yopish</Button>}>
        <p className="num text-[22px] font-semibold">{row.narx === null ? <span className="text-warn">Narxi yo'q</span> : fmtUsd(row.narx)}</p>
        <PriceHistory row={row} />
      </Dialog>
    );
  }
  return (
    <Dialog title={row ? row.nom : 'Yangi detal'} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Detal" note="Narxi va tarixi saqlanadi, keyin qaytarsa bo'ladi" disabled={busy || bound.length > 0} onDelete={() => remove(close)} />}
        <Button type="button" onClick={close} className="max-sm:hidden">{added ? 'Yopish' : 'Bekor qilish'}</Button>
        {!row && <Button type="button" disabled={busy} onClick={() => save(close, true)}>Qo'shib, yana yozish</Button>}
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}>{row ? 'Saqlash' : "Qo'shish"}</Button>
      </>}>
      {added && <p role="status" className="flex items-center gap-1.5 text-[13.5px]"><Check size={15} className="shrink-0 text-good" aria-hidden /> «{added}» qo'shildi. Keyingisini yozing.</p>}
      <Field label="Nomi" error={at('nom')} hint="1C dagi nomi bilan harfma-harf bir xil bo'lsin">
        <input ref={name} value={f.nom} maxLength={200} autoFocus={!row} onChange={(e) => set('nom', e.target.value)} onKeyDown={enter} className={inputCls(at('nom'))} />
      </Field>
      {twin && <Note tone="warn">Shunday detal bor: «{twin.nom}»{twin.narx !== null && `, ${fmtUsd(twin.narx)}`}. {!twin.faol && "U «Ishlatilmaydi» ro'yxatida, o'shani qaytarsangiz bo'ladi."}</Note>}
      <Field label="Bo'limi" error={at('bolim')}>
        <div className="mt-1.5 [&_button]:whitespace-normal [&_button]:text-left"><Segmented label="Bo'limi" options={sections} value={f.bolim} onChange={(v) => set('bolim', v)} /></div>
      </Field>
      <Field label="Narxi, dollarda" error={at('narx')} hint="Hali ma'lum bo'lmasa, bo'sh qoldiring">
        <input value={f.narx} inputMode="decimal" maxLength={12} onChange={(e) => set('narx', cleanPrice(e.target.value))} onKeyDown={enter} placeholder="masalan 4,5" className={cx(inputCls(at('narx')), 'max-w-[180px]')} />
      </Field>
      {asked && doubt && <Note tone="warn">{doubt} Ha bo'lsa, yana bir marta «Saqlash»ni bosing.</Note>}
      {bound.length > 0 && <Note>Bazisdagi {bound.join(', ')} shu detalga bog'langan. Nomini almashtirsangiz, u yerda ham almashadi. O'chirishdan oldin ularni boshqa detalga bog'lang.</Note>}
      {row && <PriceHistory row={row} />}
    </Dialog>
  );
}

/* ---------- Bo'lim: nomi, ichida nimalar borligi ---------- */

function SectionDialog({ row, items, sections, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({ nom: row?.label || '', izoh: row?.hint || '' });
  const { send, busy, at, clear, rest } = useSave(['nom', 'izoh'], onSaved);
  const field = (k) => ({ value: f[k], onChange: (e) => { setF({ ...f, [k]: e.target.value }); clear(); }, onKeyDown: enterSaves(save), className: inputCls(at(k)) });
  const inside = items.filter((i) => i.bolim === row?.id);
  const used = inside.filter((i) => i.faol).length;
  const off = inside.length - used; // «Ishlatilmaydi»dagilari: bo'lim bilan birga o'chmaydi
  async function save(close) {
    if (busy) return;
    const r = await send('/api/prices/sections', row ? 'PUT' : 'POST', { ...f, id: row?.id });
    if (r) { close(); onSaved(r.id); }
  }
  const remove = async (close) => {
    const r = await send(`/api/prices/sections?id=${encodeURIComponent(row.id)}`, 'DELETE');
    if (r) { close(); onDeleted(row); }
    return Boolean(r);
  };
  return (
    <Dialog title={row ? "Bo'lim" : "Yangi bo'lim"} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Bo'lim" note={off > 0 && `Ishlatilmaydigan ${off} ta detali «${sections.find((s) => s.id !== row.id)?.label}» bo'limiga o'tadi`} disabled={busy || used > 0} onDelete={() => remove(close)} />}
        <Button type="button" onClick={close} className="max-sm:hidden">Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}>{row ? 'Saqlash' : "Qo'shish"}</Button>
      </>}>
      <Field label="Nomi" error={at('nom')} hint={row ? "Faqat shu sahifadagi nomi, 1C da o'zgarmaydi" : "Faqat shu sahifa uchun, 1C ga qo'shilmaydi"}>
        <input {...field('nom')} maxLength={30} autoFocus />
      </Field>
      <Field label="Ichida nimalar bor" error={at('izoh')} hint="Bo'lim nomining ostida turadi. Yozmasangiz ham bo'ladi">
        <input {...field('izoh')} maxLength={80} placeholder="masalan, oyna, ko'zgu, vitraj" />
      </Field>
      {used > 0 && <Note>Bu bo'limda {used} ta detal bor. O'chirishdan oldin ularni boshqa bo'limga o'tkazing.</Note>}
    </Dialog>
  );
}

/* ---------- Narx tarixi ---------- */

const HISTORY_CSV = [
  { key: 'vaqt', label: 'Qachon' }, { key: 'nom', label: 'Detal' }, { key: 'eski', label: 'Eski narxi, $', csv: (h) => comma(h.eski) },
  { key: 'yangi', label: 'Yangi narxi, $', csv: (h) => comma(h.yangi) }, { key: 'kim', label: 'Kim', csv: (h) => author(h.kim) },
];

function HistoryTab({ onDetails }) {
  const { data, error, reload } = useApi('/api/prices/history');
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false); // 1C dan ko'chirilgan boshlang'ich narxlar ham
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Card><Loading compact /></Card>;
  const changed = data.rows.filter((h) => !isImport(h));
  const first = data.rows.length - changed.length;
  const shown = search(all ? data.rows : changed, q, (h) => h.nom, (h) => author(h.kim));
  const days = [...new Set(shown.map((h) => dayKey(h.vaqt)))].map((d) => shown.filter((h) => dayKey(h.vaqt) === d));
  return (
    <section aria-label="Narx tarixi" className="rounded-card border border-line bg-panel shadow-card">
      <div className="nx-tools">
        <SearchBox value={q} onChange={setQ} label="Detal yoki odam ismi" className="nx-find" />
        <Button className="ml-auto max-sm:hidden" onClick={() => downloadCsv('narx-tarixi.csv', HISTORY_CSV, shown)} title="Ekrandagi ro'yxatni Excel uchun yuklab olish"><Download size={14} aria-hidden /> Excel</Button>
      </div>
      {days.map((d) => (
        <div key={d[0].id}>
          <h2 className="nx-head"><span>{dayLabel(d[0].vaqt)}</span><span className="num font-normal text-soft">{d.length} ta</span></h2>
          <ul>
            {d.map((h) => (
              <li key={h.id} className="nx-log">
                <button type="button" className="nx-name" onClick={() => onDetails(h.detal_id)}>{h.nom}</button>
                <Move from={h.eski} to={h.yangi} />
                <span className="text-[13px] text-soft">{author(h.kim)}, {fmtDt(h.vaqt).slice(-5)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!days.length && <Empty>{q.trim() ? `«${q.trim()}» bo'yicha o'zgarish topilmadi.` : "Narx hali o'zgartirilmagan. O'zgarsa, kim va qanchaga o'zgartirgani shu yerda chiqadi."}</Empty>}
      {first > 0 && (
        <p className="border-t border-line px-5 py-3 text-[13px] text-soft">
          1C dan olingan boshlang'ich narxlar: {first} ta. <button type="button" className="font-medium text-brand hover:underline" onClick={() => setAll(!all)}>{all ? 'Yashirish' : "Ko'rsatish"}</button>
        </p>
      )}
      {data.rows.length === 1000 && <p className="border-t border-line px-5 py-3 text-[13px] text-soft">Oxirgi 1000 ta o'zgarish ko'rsatilgan. Bitta detalning to'liq tarixi uning o'z oynasida.</p>}
    </section>
  );
}

/* ---------- Sahifa ---------- */

/** Pastdagi xabar: nima bo'ldi va «Qaytarish». O'zi yopiladi. */
function Toast({ note, onClose }) {
  const [state, setState] = useState(null); // 'busy' | xato matni
  useEffect(() => {
    if (state) return undefined;
    const t = setTimeout(onClose, 12e3);
    return () => clearTimeout(t);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const undo = async () => {
    setState('busy');
    try { await note.undo(); onClose(); } catch (x) { setState(x.message); }
  };
  return (
    <div className="nx-toast" role="status">
      <span className="min-w-0 flex-1">{note.text}{state && state !== 'busy' && <span className="block text-bad">{state}</span>}</span>
      {note.undo && <Button disabled={state === 'busy'} onClick={undo}><RotateCcw size={14} aria-hidden /> Qaytarish</Button>}
      <button type="button" onClick={onClose} aria-label="Xabarni yopish" className="-mr-1.5 rounded-lg p-1.5 text-soft hover:text-ink"><X size={16} aria-hidden /></button>
    </div>
  );
}

export default function Prices() {
  const { data, error, reload } = useApi('/api/prices');
  const [tab, setTab] = useState('items');
  const [view, setView] = useState({ section: 'all', q: '', sort: 'nom' });
  const [dialog, setDialog] = useState(null); // { kind: 'item' | 'section' | 'link' | 'material', row: null — yangi }
  const [toast, setToast] = useState(null);
  const [fresh, setFresh] = useState(null); // hozirgina qo'shilgan detal
  const jump = useRef(null); // ekranga keltirilishi kerak bo'lgan qator: chizilishi bilan bir marta
  const items = data?.items || NONE;
  const sections = data?.sections || NONE;
  const inline = useInline(items, reload);
  useEffect(() => {
    const el = jump.current && document.getElementById(`nx-row-${jump.current}`);
    if (el) { jump.current = null; el.scrollIntoView({ block: 'center' }); }
  });

  if (error) return <><PageHeader title="Narxlar" /><ErrorBox error={error} onRetry={reload} /></>;
  const edit = can('prices.manage');
  const { rows, act } = inline;
  const post = (path, body) => api(`/api/prices/${path}`, { method: 'POST', ...(body && { body: JSON.stringify(body) }) });
  const say = (text, undo) => setToast({ id: Date.now(), text, undo: undo && (async () => { await undo(); reload(); }) });
  Object.assign(act.current, {
    // narxi hozirgina yozilib, saqlanayotgan bo'lsa — kutiladi: oyna eski narx bilan ochilsa, uni saqlab bo'lmaydi (409)
    details: (row) => setTimeout(async () => { const saved = await inline.saving(row.id); setDialog({ kind: 'item', row: saved?.ozgardi > row.ozgardi ? saved : row }); }),
    show: (id) => { jump.current = id; setView((v) => ({ ...v, section: 'all', q: '' })); },
    restore: async (row) => {
      try { await post(`items/${row.id}/restore`); reload(); say(`«${row.nom}» ro'yxatga qaytdi.`); } catch (x) { say(x.message); }
    },
  });
  const addItem = (nom = '') => setDialog({ kind: 'item', row: null, draft: { nom, bolim: sections.some((s) => s.id === view.section) ? view.section : '' } });
  const openSection = (row) => setDialog({ kind: 'section', row });
  const loose = (data?.links || NONE).filter((l) => l.holat === 'nomalum').length;
  const TABS = [
    { id: 'items', label: 'Narxlar', add: ["Detal qo'shish", () => addItem()],
      sub: edit ? <>Har bir detalning dollardagi narxi. Narx ustiga bosib yangisini yozing. <span className="max-sm:hidden">Enter saqlaydi va keyingi qatorni ochadi, Esc bekor qiladi.</span><span className="sm:hidden">Nomini bossangiz, tarixi ochiladi.</span></>
        : "Har bir detalning dollardagi narxi. Tarixini ko'rish uchun nomini bosing." },
    { id: 'links', label: <>Bazis nomlari{loose > 0 && <span className="ml-1.5 font-semibold text-warn" title={`${loose} tasiga detal tanlanmagan`}>{loose}</span>}</>,
      add: ["Bazis nomini qo'shish", () => setDialog({ kind: 'link', row: null })],
      sub: "Bir narsa Bazis faylida boshqa, 1C da boshqa nomda yoziladi. Shu yerda qaysi biri qaysi detal ekani belgilanadi." },
    { id: 'history', label: 'Narx tarixi', sub: "Qaysi narxni kim, qachon va qanchaga o'zgartirgan." },
  ];
  const { sub, add } = TABS.find((t) => t.id === tab);
  const close = () => setDialog(null);

  return (
    <div>
      <PageHeader title="Narxlar" sub={sub} actions={edit && data && add && <>
        {tab === 'items' && <Button className="xl:hidden" onClick={() => openSection(null)}><Plus size={15} aria-hidden /> Bo'lim qo'shish</Button>}
        <Button variant="primary" onClick={add[1]}><Plus size={15} aria-hidden /> {add[0]}</Button>
      </>} />
      <div className="mb-4"><Segmented label="Nimani ko'rsatish" value={tab} onChange={(id) => { setTab(id); setToast(null); }} options={TABS} /></div>
      {!data ? <Card><Loading compact /></Card>
        : tab === 'items' ? <Sheet items={items} sections={sections} inline={inline} view={view} setView={setView} edit={edit} fresh={fresh} onAdd={addItem} onSection={openSection} />
          : tab === 'links' ? <LinksTab links={data.links} materials={data.materials} items={rows} edit={edit} onOpen={(kind, row) => setDialog({ kind, row })} />
            : <HistoryTab onDetails={(id) => act.current.details(rows.find((r) => r.id === id))} />}

      {dialog?.kind === 'item' && (
        <ItemDialog row={dialog.row} draft={dialog.draft} items={rows} sections={sections} links={data.links} onClose={close} onSaved={reload}
          onAdded={(id, bolim) => { jump.current = id; setFresh(id); setView((v) => ({ ...v, q: '', section: v.section === bolim ? bolim : 'all' })); reload(); }}
          onDeleted={(row, kept) => { reload(); say(kept ? `«${row.nom}» «Ishlatilmaydi» ro'yxatiga o'tdi.` : `«${row.nom}» o'chirildi.`, kept && (() => post(`items/${row.id}/restore`))); }} />
      )}
      {dialog?.kind === 'section' && (
        <SectionDialog row={dialog.row} items={rows} sections={sections} onClose={close}
          onSaved={(id) => { if (id && !dialog.row) setView((v) => ({ ...v, section: id, q: '' })); reload(); }}
          onDeleted={(row) => { reload(); say(`«${row.label}» bo'limi o'chirildi.`, () => post('sections', { nom: row.label, izoh: row.hint })); }} />
      )}
      {dialog?.kind === 'link' && (
        <LinkDialog row={dialog.row} links={data.links} items={rows.filter((i) => i.faol)} materials={data.materials} onClose={close} onSaved={reload}
          onDeleted={(row) => { reload(); say(`«${row.bazis}» ro'yxatdan o'chirildi.`, () => post('links', row)); }} />
      )}
      {dialog?.kind === 'material' && (
        <MaterialDialog row={dialog.row} onClose={close} onSaved={reload}
          onDeleted={(row) => { reload(); say(`«${row.nom}» o'chirildi.`, () => post('materials', { nom: row.nom })); }} />
      )}
      {toast && <Toast key={toast.id} note={toast} onClose={() => setToast(null)} />}
    </div>
  );
}
