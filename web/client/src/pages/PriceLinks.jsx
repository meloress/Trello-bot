import { useEffect, useRef, useState } from 'react';
import { Download, Plus, X } from 'lucide-react';
import { downloadCsv, fmtUsd } from '../lib';
import { UNITS, comma, example, search, sectionLabel, sheetSize, similar, unitText } from '../prices';
import { Button, Card, Empty, SearchBox, Segmented, cx } from '../components/ui';
import { DeleteButton, Dialog, inputCls, useSave } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * «Narxlar» sahifasi, «Bazis nomlari»: har bir Bazis nomi — bitta yozuv { bazis, ids, holat, detallar, kvadrat, izoh }
 * (server: web/src/prices.js groups). Birlik ma'nosi — Bazis bot qoidasi (filtr.py): bir detal hamma nomda bir xil birlikda bo'lishi kerak.
 */
const PARTS = [
  { id: 'nomalum', label: 'Detal tanlanmagan' },
  { id: 'bor', label: "Detalga bog'langan" },
  { id: 'kerakmas', label: 'Narx hisobiga kirmaydi' },
];
const CSV = [
  { key: 'bazis', label: 'Bazisdagi nomi' }, { key: 'plan', label: '1C dagi detal' }, { key: 'birlik', label: 'Nima bilan hisoblanadi', csv: (r) => unitText({ birlik: r.birlik }) },
  { key: 'list_m2', label: 'Bitta list, m²', csv: (r) => comma(r.list_m2) }, { key: 'narx', label: 'Narxi, $', csv: (r) => comma(r.narx) },
  { key: 'kvadrat', label: 'Kvadrat material' }, { key: 'izoh', label: 'Izoh' },
];
const priceText = (narx) => (narx === null || narx === undefined ? <span className="text-warn">narxi yo'q</span> : fmtUsd(narx));

export function LinksTab({ links, materials, items, edit, onOpen }) {
  const [q, setQ] = useState('');
  const price = new Map(items.map((i) => [i.nom, i.narx]));
  const shown = search(links, q, (l) => [l.bazis, ...l.detallar.map((d) => d.plan)].join(' '));
  const Tag = edit ? 'button' : 'div'; // ko'ruvchiga bosiladigan narsa yo'q
  const csv = () => shown.flatMap((l) => (l.detallar.length ? l.detallar : [{ plan: l.holat === 'kerakmas' ? 'Hisobga kirmaydi' : null }]).map((d) => ({ ...l, ...d, narx: price.get(d.plan) })));
  return (
    <div className="space-y-5">
      <section aria-label="Bazis nomlari" className="rounded-card border border-line bg-panel shadow-card">
        <div className="nx-tools">
          <SearchBox value={q} onChange={setQ} label="Bazis yoki 1C dagi nomi" className="nx-find" />
          <Button className="ml-auto max-sm:hidden" onClick={() => downloadCsv('bazis-nomlari.csv', CSV, csv())} title="Ekrandagi ro'yxatni Excel uchun yuklab olish"><Download size={14} aria-hidden /> Excel</Button>
        </div>
        {shown.length > 0 && <div className="nx-link nx-cols"><span>Bazis faylidagi nomi</span><span className="flex justify-between gap-3"><span>1C dagi detal</span><span>Narxi</span></span></div>}
        {PARTS.map((p) => ({ ...p, rows: shown.filter((l) => l.holat === p.id) })).filter((p) => p.rows.length).map((p) => (
          <div key={p.id}>
            <h2 className="nx-head"><span className={cx(p.id === 'nomalum' && 'text-warn')}>{p.label}</span><span className="num font-normal text-soft">{p.rows.length} ta</span></h2>
            <ul>
              {p.rows.map((l) => (
                <li key={l.bazis}>
                  <Tag className="nx-link" {...(edit && { type: 'button', onClick: () => onOpen('link', l) })}>
                    <span className="min-w-0"><span className="block whitespace-pre-wrap font-medium">{l.bazis}</span>{l.izoh && <span className="block text-[12.5px] text-soft">{l.izoh}</span>}</span>
                    <span className="min-w-0 space-y-1">
                      {l.detallar.map((d) => (
                        <span key={d.plan} className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0"><span className="text-soft sm:hidden">1C da: </span>{d.plan} <span className="inline-block text-[13px] text-soft">{unitText(d)}</span></span>
                          <span className="num shrink-0 font-semibold">{priceText(price.get(d.plan))}</span>
                        </span>
                      ))}
                      {l.holat === 'nomalum' && edit && <span className="block font-medium text-brand">Detal tanlash</span>}
                      {l.kvadrat && <span className="block text-[13px] text-soft">Kvadratlarda: {l.kvadrat}</span>}
                    </span>
                  </Tag>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!shown.length && <Empty>{q.trim() ? `«${q.trim()}» topilmadi. Nomining bir qismini yozib ko'ring.` : "Bazis nomi hali qo'shilmagan."}</Empty>}
      </section>

      <Card title="Kvadrat materiallar" hint="1C dagi «Квадратлар» hujjatining materiallari. Bazis nomi shulardan biriga qo'shiladi"
        actions={edit && <Button onClick={() => onOpen('material', null)}><Plus size={14} aria-hidden /> Material qo'shish</Button>}>
        <ul className="flex flex-wrap gap-2">
          {materials.map((m) => (
            <li key={m.nom}>
              <Tag className="nx-chip" title={m.boglangan ? `${m.boglangan} ta Bazis nomi shunga qo'shiladi` : undefined} {...(edit && { type: 'button', onClick: () => onOpen('material', m) })}>
                {m.nom}{m.boglangan > 0 && <span className="num text-soft">{m.boglangan}</span>}
              </Tag>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Detal tanlash: yozib qidiriladi (lotincha ham), yozilmasa — Bazis nomiga o'xshashlari tepada. */
function Picker({ bazis, items, focus, onPick, onCancel }) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const input = useRef(null);
  const list = useRef(null);
  const near = q.trim() ? [] : similar(bazis, items);
  const hits = q.trim() ? search(items, q, (i) => i.nom, (i) => sectionLabel(i.bolim)) : [...near, ...items.filter((i) => !near.includes(i))];
  const cur = Math.min(at, hits.length - 1);
  useEffect(() => { if (focus) input.current.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const to = Math.max(0, Math.min(hits.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      setAt(to);
      list.current.querySelectorAll('[role=option]')[to]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hits[cur]) onPick(hits[cur].nom);
    } else if (e.key === 'Escape' && onCancel) { e.preventDefault(); onCancel(); }
  };
  const head = (text) => <li role="presentation" className="px-3 pb-1 pt-2 text-[12.5px] font-medium text-soft">{text}</li>;
  return (
    <div>
      <div className="flex gap-2">
        <SearchBox ref={input} value={q} onChange={(v) => { setQ(v); setAt(0); }} label="Detal nomini yozing" onKeyDown={keys} className="min-w-0 flex-1"
          role="combobox" aria-expanded="true" aria-controls="nx-pick" aria-activedescendant={hits.length ? `nx-pick-${cur}` : undefined} />
        {onCancel && <Button type="button" onClick={onCancel}>Bekor</Button>}
      </div>
      <ul ref={list} id="nx-pick" role="listbox" aria-label="Detallar" className="mt-2 max-h-[212px] overflow-y-auto rounded-lg border border-line py-1">
        {near.length > 0 && head("Nomi o'xshashlari")}
        {hits.map((i, k) => [
          near.length > 0 && k === near.length && <li key="rest" role="presentation" className="mt-1 border-t border-line px-3 pb-1 pt-2 text-[12.5px] font-medium text-soft">Hamma detallar</li>,
          <li key={i.id} id={`nx-pick-${k}`} role="option" aria-selected={k === cur} onClick={() => onPick(i.nom)} onPointerMove={() => k !== cur && setAt(k)}
            className={cx('flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 text-[13.5px] sm:py-1.5', k === cur && 'bg-brand/10')}>
            <span className="min-w-0">{i.nom}</span><span className="num shrink-0 text-soft">{priceText(i.narx)}</span>
          </li>,
        ])}
        {!hits.length && <li role="presentation" className="px-3 py-4 text-center text-[13px] text-soft">«{q.trim()}» topilmadi. U avval «Narxlar» ro'yxatida bo'lishi kerak.</li>}
      </ul>
    </div>
  );
}

/** Nomga bog'langan bitta detal: qaysi detal, nima bilan hisoblanadi, misol. */
function Detail({ d, i, bazis, items, others, taken, at, onChange, onRemove }) {
  const [picking, setPicking] = useState(!d.plan);
  const item = items.find((x) => x.nom === d.plan);
  const unit = UNITS.find((u) => u.id === d.birlik);
  const other = others.find((x) => x.plan === d.plan); // shu detal boshqa Bazis nomida qanday hisoblangan
  const sample = example(d, item?.narx);
  const choose = (plan) => {
    const known = others.find((x) => x.plan === plan);
    onChange({ plan, birlik: known?.birlik || d.birlik, list_m2: comma(known?.list_m2) || sheetSize(plan) || d.list_m2 });
    setPicking(false);
  };
  return (
    <div className="space-y-3 rounded-lg border border-line p-3">
      {picking ? <Picker bazis={bazis} items={items.filter((x) => x.nom === d.plan || !taken.includes(x.nom))} focus={Boolean(d.plan) || d.focus} onPick={choose} onCancel={d.plan ? () => setPicking(false) : onRemove} /> : (
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-[14px] font-medium">{d.plan}<span className="num block text-[13px] font-normal text-soft">{item && sectionLabel(item.bolim)}, {priceText(item?.narx)}</span></p>
          <Button type="button" onClick={() => setPicking(true)}>Almashtirish</Button>
          {onRemove && <button type="button" onClick={onRemove} aria-label={`${d.plan}: olib tashlash`} title="Olib tashlash" className="rounded-lg p-2 text-soft hover:bg-sunken hover:text-ink"><X size={16} aria-hidden /></button>}
        </div>
      )}
      {at(`plan.${i}`) && <p className="text-[12.5px] text-bad" role="alert">{at(`plan.${i}`)}</p>}
      {d.plan && !picking && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-3">
            <Field label="Nima bilan hisoblanadi" error={at(`birlik.${i}`)}>
              <div className="mt-1.5"><Segmented label="Nima bilan hisoblanadi" options={UNITS} value={d.birlik} onChange={(birlik) => onChange({ birlik, list_m2: d.list_m2 || sheetSize(d.plan) })} /></div>
            </Field>
            {d.birlik === 'list' && (
              <div className="min-w-[130px] flex-1">
                <Field label="Bitta list necha m²" error={at(`list_m2.${i}`)}>
                  <input value={d.list_m2} inputMode="decimal" maxLength={9} onChange={(e) => onChange({ list_m2: e.target.value.replace(/[^\d.,]/g, '') })} placeholder="5,796" className={cx(inputCls(at(`list_m2.${i}`)), 'max-w-[130px]')} />
                </Field>
              </div>
            )}
          </div>
          {unit && <p className="num text-[12.5px] text-soft">{unit.hint}.{sample && <span className="block">Masalan: {sample}</span>}</p>}
          {other && d.birlik && other.birlik !== d.birlik && <Note tone="warn">Bu detal «{other.bazis}» nomida boshqacha, {unitText(other)} bog'langan. Ikkalasi bir xil bo'lishi kerak.</Note>}
        </>
      )}
    </div>
  );
}

let slots = 0;
const slot = (d, focus) => ({ key: ++slots, plan: d?.plan || '', birlik: d?.birlik || '', list_m2: comma(d?.list_m2), focus });
const COUNTED = [{ id: 'ha', label: "Detalga bog'lanadi" }, { id: 'yoq', label: 'Narx hisobiga kirmaydi' }];

export function LinkDialog({ row, links, items, materials, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState(() => ({
    bazis: row?.bazis || '', kirmaydi: row?.holat === 'kerakmas', kvadrat: row?.kvadrat || '', izoh: row?.izoh || '',
    detallar: row?.detallar.length ? row.detallar.map((d) => slot(d)) : [slot(null, Boolean(row))],
  }));
  const { send, busy, at, clear, rest } = useSave(['bazis', 'plan', 'birlik', 'list_m2', 'kvadrat', 'izoh']);
  const set = (more) => { setF((x) => ({ ...x, ...(typeof more === 'function' ? more(x) : more) })); clear(); };
  const others = links.filter((l) => l.bazis !== row?.bazis).flatMap((l) => l.detallar.map((d) => ({ ...d, bazis: l.bazis })));
  const taken = f.detallar.map((d) => d.plan);
  const save = async (close) => {
    if (busy) return;
    const detallar = f.detallar.filter((d) => d.plan);
    if (detallar.length) set({ detallar }); // tanlanmay qolgan joy olinadi: server xatosi shu ro'yxatdagi o'rni bilan keladi
    const body = { was: row?.bazis, ids: row?.ids, bazis: f.bazis, kvadrat: f.kvadrat, izoh: f.izoh, detallar, holat: f.kirmaydi ? 'kerakmas' : detallar.length ? 'bor' : 'nomalum' };
    const r = await send('/api/prices/links', row ? 'PUT' : 'POST', body);
    onSaved(); // xatoda ham: boshqa odam o'zgartirgan bo'lsa, ro'yxatda yangisi ko'rinsin
    if (r) close();
  };
  const remove = async (close) => {
    const r = await send(`/api/prices/links?bazis=${encodeURIComponent(row.bazis)}`, 'DELETE');
    if (r) { close(); onDeleted(row); }
    return Boolean(r);
  };
  return (
    <Dialog title={row ? 'Bazis nomi' : 'Yangi Bazis nomi'} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Nom" disabled={busy} onDelete={() => remove(close)} />}
        <Button type="button" onClick={close} className="max-sm:hidden">Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}>{row ? 'Saqlash' : "Qo'shish"}</Button>
      </>}>
      <Field label="Bazisdagi nomi" error={at('bazis')} hint="Bazis faylida qanday yozilgan bo'lsa, xuddi shunday">
        <input value={f.bazis} maxLength={200} autoFocus={!row} onChange={(e) => set({ bazis: e.target.value })} className={inputCls(at('bazis'))} />
      </Field>
      <Field label="1C da bu qaysi detal" hint={f.kirmaydi ? 'Bu nom faylda chiqsa ham, narx hisoblanmaydi' : !taken.some(Boolean) ? "Hali bilmasangiz, tanlamasdan saqlang: u «Detal tanlanmagan»da turadi" : undefined}>
        <div className="mt-1.5 space-y-2">
          <Segmented label="Hisobga kiradimi" options={COUNTED} value={f.kirmaydi ? 'yoq' : 'ha'} onChange={(v) => set({ kirmaydi: v === 'yoq' })} />
          {!f.kirmaydi && f.detallar.map((d, i) => (
            <Detail key={d.key} d={d} i={i} bazis={f.bazis} items={items} others={others} taken={taken} at={at}
              onChange={(more) => set((x) => ({ detallar: x.detallar.map((o) => (o.key === d.key ? { ...o, ...more } : o)) }))}
              onRemove={f.detallar.length > 1 ? () => set((x) => ({ detallar: x.detallar.filter((o) => o.key !== d.key) })) : undefined} />
          ))}
          {!f.kirmaydi && taken.every(Boolean) && <Button type="button" onClick={() => set((x) => ({ detallar: [...x.detallar, slot(null, true)] }))}><Plus size={14} aria-hidden /> Yana detal qo'shish, masalan kesish</Button>}
        </div>
      </Field>
      <Field label="Kvadrat material" error={at('kvadrat')} hint="1C dagi «Квадратлар» hujjatida kvadrati qaysi materialga qo'shilishi">
        <select value={f.kvadrat} onChange={(e) => set({ kvadrat: e.target.value })} className={inputCls(at('kvadrat'))}>
          <option value="">Kvadratlarga kirmaydi</option>
          {materials.map((m) => <option key={m.nom}>{m.nom}</option>)}
        </select>
      </Field>
      <Field label="Izoh" error={at('izoh')}>
        <input value={f.izoh} maxLength={500} onChange={(e) => set({ izoh: e.target.value })} placeholder="masalan, qaysi zakazda uchragan" className={inputCls(at('izoh'))} />
      </Field>
    </Dialog>
  );
}

export function MaterialDialog({ row, onClose, onSaved, onDeleted }) {
  const [nom, setNom] = useState(row?.nom || '');
  const { send, busy, at, clear, rest } = useSave(['nom']);
  const save = async (close) => { if (!busy && await send('/api/prices/materials', row ? 'PUT' : 'POST', { nom, was: row?.nom })) { onSaved(); close(); } };
  const remove = async (close) => {
    const r = await send(`/api/prices/materials?nom=${encodeURIComponent(row.nom)}`, 'DELETE');
    if (r) { close(); onDeleted(row); }
    return Boolean(r);
  };
  const used = row?.boglangan > 0;
  return (
    <Dialog title={row ? 'Kvadrat material' : 'Yangi kvadrat material'} onClose={onClose} error={rest}
      footer={(close) => <>
        {row && <DeleteButton what="Material" disabled={busy || used} onDelete={() => remove(close)} />}
        <Button type="button" onClick={close} className="max-sm:hidden">Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}>{row ? 'Saqlash' : "Qo'shish"}</Button>
      </>}>
      <Field label="Nomi" error={at('nom')} hint="1C dagi nomi bilan harfma-harf bir xil bo'lsin">
        <input value={nom} maxLength={200} autoFocus onChange={(e) => { setNom(e.target.value); clear(); }} className={inputCls(at('nom'))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const dialog = e.currentTarget.closest('dialog'); save(() => dialog.close()); } }} />
      </Field>
      {used && <Note>{row.boglangan} ta Bazis nomi shu materialga qo'shiladi. Nomini almashtirsangiz, u yerda ham almashadi. O'chirishdan oldin ularda boshqa materialni tanlang.</Note>}
    </Dialog>
  );
}
