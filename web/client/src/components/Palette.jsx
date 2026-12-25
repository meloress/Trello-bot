import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import Icon from './Icon';
import { api, can, go, qs, roleName } from '../lib';
import { searchHits } from '../gantt';
import { STAGE } from './Orders';
import { cx } from './ui';

/**
 * Tezkor qidiruv (Ctrl+K yoki tepadagi «Qidirish»): sahifa, zakaz, xodim. Ro'yxatlar shu loginga ochiq sahifalarning
 * o'z API'sidan olinadi — yangi ruxsat yo'q. onOrder(v) — zakaz oynasini App ochadi.
 */
export default function Palette({ pages, period, onClose, onOrder }) {
  const ref = useRef(null);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [data, setData] = useState({ orders: [], people: [], wait: true, failed: false });
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    let alive = true;
    Promise.allSettled([
      can('orders') ? api(`/api/a/orders?${qs(period)}`) : null,
      can('employees') ? api(`/api/a/employees?${qs(period)}`) : null,
    ]).then(([o, p]) => alive && setData({
      orders: o.value?.orders ? [...o.value.orders.list, ...o.value.orders.delivered.list] : [],
      people: p.value?.rows || [], wait: false, failed: o.status === 'rejected' || p.status === 'rejected',
    }));
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => [
    ...pages.map((n) => ({ id: `p-${n.id}`, text: n.label, sub: 'sahifa', icon: n.icon, run: () => go(n.id) })),
    ...data.orders.map((v) => ({ id: `o-${v.number}`, text: v.title.replace(/\s+/g, ' ').trim(), sub: v.finished ? 'topshirilgan' : STAGE[v.current] || 'zakaz', icon: 'korpus', run: () => onOrder(v) })),
    ...data.people.map((e) => ({ id: `e-${e.id}`, text: e.full_name, sub: e.department || roleName(e), icon: 'me', run: () => go(`employees/${e.id}`) })),
  ], [pages, data, onOrder]);
  const hits = q.trim() ? searchHits(items, q, 9) : items.slice(0, pages.length);
  const cur = Math.min(at, hits.length - 1);
  const run = (h) => { ref.current.close(); h.run(); };
  const keys = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (hits.length) setAt((cur + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && hits[cur]) { e.preventDefault(); run(hits[cur]); }
  };
  useEffect(() => { document.getElementById(`cp-${cur}`)?.scrollIntoView({ block: 'nearest' }); }, [cur]);

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-label="Qidirish" className="cp">
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search size={18} className="shrink-0 text-faint" aria-hidden />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={keys} placeholder="Zakaz raqami, mijoz, xodim yoki sahifa"
          role="combobox" aria-expanded="true" aria-controls="cp-list" aria-activedescendant={hits.length ? `cp-${cur}` : undefined} aria-label="Qidirish"
          className="w-full bg-transparent py-4 text-[16px] text-ink placeholder:text-faint focus:outline-none focus-visible:outline-none" />
        <button type="button" onClick={() => ref.current.close()} className="shrink-0 rounded-md px-2 py-1 text-[12.5px] text-soft hover:bg-sunken">Yopish</button>
      </div>
      <ul id="cp-list" role="listbox" aria-label="Natijalar" className="max-h-[min(420px,60dvh)] overflow-y-auto p-2">
        {hits.map((h, i) => (
          <li key={h.id} id={`cp-${i}`} role="option" aria-selected={i === cur} onClick={() => run(h)} onPointerMove={() => i !== cur && setAt(i)}
            className={cx('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-[14px]', i === cur ? 'bg-brand/10 text-ink' : 'text-ink')}>
            <Icon name={h.icon} size={18} className={cx('shrink-0', i === cur ? 'text-brand' : 'text-faint')} />
            <span className="min-w-0 flex-1 truncate">{h.text}</span>
            <span className="shrink-0 text-[12.5px] text-soft">{h.sub}</span>
            <CornerDownLeft size={14} className={cx('hidden shrink-0 text-brand sm:block', i !== cur && 'invisible')} aria-hidden />
          </li>
        ))}
        {!hits.length && <li className="px-3 py-6 text-center text-[13.5px] text-soft">{data.wait ? 'Zakaz va xodimlar yuklanmoqda…' : `«${q.trim()}» topilmadi. Raqam yoki ismning bir qismini yozib ko'ring.`}</li>}
      </ul>
      {data.failed && <p className="border-t border-line px-4 py-2 text-[12.5px] text-bad">Ro'yxatning bir qismi yuklanmadi. Oynani yopib, qayta oching.</p>}
    </dialog>
  );
}
