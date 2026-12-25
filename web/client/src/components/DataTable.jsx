import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Search } from 'lucide-react';
import { cellText, downloadCsv } from '../lib';
import { Button, Empty, cx } from './ui';

/**
 * Saralanadigan, qidiriladigan, CSV'ga eksport qilinadigan jadval.
 * columns: [{ key, label, render?(row), sort?(row) -> number|string, csv?(row), align?: 'right', wrap?: true (uzun matn),
 *             hidden?: true (ekranda yo'q, faqat qidiruv va Excel uchun), csv: false (tugma ustuni — Excel'ga chiqmaydi) }]
 */
export default function DataTable({ columns, rows, initialSort, search = true, exportName, onRowClick, empty, rowTone, toolbar }) {
  const [sort, setSort] = useState(initialSort || null); // { key, dir: 1|-1 }
  // Qatorlar faqat birinchi ochilishda ketma-ket chiqadi: saralashda React qatorni ko'chiradi va animatsiya qayta boshlanardi.
  const [fresh, setFresh] = useState(true);
  useEffect(() => { const t = setTimeout(() => setFresh(false), 800); return () => clearTimeout(t); }, []);
  const [q, setQ] = useState('');

  const shown = useMemo(() => {
    let out = rows || [];
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      out = out.filter((r) =>
        columns.some((c) => c.csv !== false && String(cellText(c, r)).toLowerCase().includes(needle))
      );
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      const val = (r) => (col?.sort ? col.sort(r) : r[sort.key]);
      out = [...out].sort((a, b) => {
        const x = val(a);
        const y = val(b);
        if (x === y) return 0;
        if (x === null || x === undefined) return 1; // bo'shlar har doim pastda
        if (y === null || y === undefined) return -1;
        return (typeof x === 'string' ? x.localeCompare(y, 'uz') : x - y) * sort.dir;
      });
    }
    return out;
  }, [rows, q, sort, columns]);

  const visible = columns.filter((c) => !c.hidden);
  const toggle = (key) =>
    setSort((s) => (s?.key === key ? (s.dir === -1 ? { key, dir: 1 } : null) : { key, dir: -1 }));

  return (
    <div>
      {(search || exportName || toolbar) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          {search && (
            <label className="relative flex min-w-[180px] flex-1 items-center sm:max-w-xs">
              <Search size={15} className="pointer-events-none absolute left-2.5 text-faint" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Qidirish"
                aria-label="Jadvaldan qidirish"
                className="w-full rounded-full border border-line bg-sunken py-1.5 pl-8 pr-3 text-[13px] text-ink transition-shadow placeholder:text-faint focus:border-brand focus:bg-panel focus:outline-none focus:ring-4 focus:ring-brand/10"
              />
            </label>
          )}
          {toolbar}
          {/* Telefonda ustun sarlavhalari yo'q (qatorlar kartochka) — saralash shu yerdan */}
          {shown.length > 1 && (
            <select aria-label="Saralash" value={sort ? `${sort.key}:${sort.dir}` : ''}
              onChange={(e) => { const [key, dir] = e.target.value.split(':'); setSort(key ? { key, dir: Number(dir) } : null); }}
              className="rounded-full border border-line bg-sunken px-3 py-1.5 text-[13px] text-ink sm:hidden">
              <option value="">Saralash</option>
              {visible.filter((c) => c.label).flatMap((c) => [
                <option key={`${c.key}:-1`} value={`${c.key}:-1`}>{c.label} ↓</option>,
                <option key={`${c.key}:1`} value={`${c.key}:1`}>{c.label} ↑</option>,
              ])}
            </select>
          )}
          <span className="dt-count ml-auto">{shown.length} ta</span>
          {exportName && (
            <Button onClick={() => downloadCsv(`${exportName}.csv`, columns, shown)} title="Excel uchun CSV">
              <Download size={14} aria-hidden /> Excel
            </Button>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <Empty>{empty || "Ma'lumot yo'q"}</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="dt w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="bg-sunken/60">
                {visible.map((c) => {
                  const active = sort?.key === c.key;
                  return (
                    <th
                      key={c.key}
                      scope="col"
                      aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                      className={cx('whitespace-nowrap border-b border-line px-4 py-2.5 text-[12.5px] font-medium text-soft', c.align === 'right' ? 'text-right' : 'text-left')}
                    >
                      <button
                        onClick={() => toggle(c.key)}
                        className={cx('-my-2.5 inline-flex items-center gap-1 py-2.5 hover:text-ink', active && 'text-brand')}
                      >
                        {c.label}
                        {active && (sort.dir === 1 ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr
                  key={r.id ?? i}
                  onClick={onRowClick ? (e) => onRowClick(r, e.currentTarget) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick ? (e) => { if (e.key !== 'Enter' || e.target !== e.currentTarget) return; e.preventDefault(); /* aks holda shu Enter ochilgan oynaning «Yopish»ini bosadi */ onRowClick(r, e.currentTarget); } : undefined}
                  className={cx(
                    fresh && 'ui-row', 'border-b border-line transition-colors last:border-0',
                    onRowClick && 'dt-click cursor-pointer',
                    rowTone?.(r) === 'bad' && 'shadow-[inset_3px_0_0_rgb(var(--bad))]'
                  )}
                >
                  {visible.map((c, j) => (
                    <td
                      key={c.key}
                      data-label={c.label || undefined}
                      className={cx(
                        c.wrap && 'dt-wide',
                        'px-4 py-2.5 align-top',
                        c.wrap ? 'min-w-[220px] max-w-[460px] [overflow-wrap:anywhere]' : 'whitespace-nowrap',
                        // telefonda birinchi ustun (odatda ism) o'raladi — qolgan ustunlar ham ekranga sig'sin
                        j === 0 && !c.wrap && 'max-sm:min-w-[160px] max-sm:max-w-[200px] max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]',
                        c.align === 'right' && 'num text-right'
                      )}
                    >
                      {c.render ? c.render(r) : r[c.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
