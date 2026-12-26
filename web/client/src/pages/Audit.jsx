import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { auditLines, can, dayKey, dayLabel, downloadCsv, fmtDt, qs, useApi } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, Segmented, cx } from '../components/ui';

// web_audit_log.action -> oddiy so'z bilan (server: auth.js, routes/users.js, employees.js, manage.js)
export const ACTION = {
  login: 'Panelga kirdi',
  'login.fail': "Noto'g'ri parol bilan kirmoqchi bo'ldi",
  'backup_codes.create': 'Zaxira kodlar yaratdi',
  'profile.edit': "Profilini o'zgartirdi",
  'password.change': 'Parolini almashtirdi',
  'password.fail': "Parol almashtirishda hozirgi parolni noto'g'ri yozdi",
  'stepup.fail': "Tasdiqlash kodini noto'g'ri yozdi",
  'logout.all': 'Hamma qurilmadan chiqdi',
  'security.lock': "Telegram'da «Bu men emasman» bosdi — login yopildi",
  'user.create': 'Login ochdi',
  'user.edit': "Login ruxsatlarini o'zgartirdi",
  'user.enable': 'Loginni yoqdi',
  'user.disable': "Loginni o'chirdi",
  'user.password_reset': 'Parolni tikladi',
  'employee.add': "Xodim qo'shdi",
  'employee.edit': "Xodim ma'lumotini o'zgartirdi",
  'employee.fire': "Ishdan bo'shatdi",
  'employee.return': 'Ishga qaytardi',
  'penalty.cancel': 'Jarimani bekor qildi',
  'ball.add': "Qo'lda ball yozdi",
  'ball.edit': "Ballni o'zgartirdi",
  'packing.assign': 'Upakovkani topshirdi',
  'packing.packers': 'Upakovkachilarni belgiladi',
  'packing.rate': 'Upakovka bahosini qo\'ydi',
  'packing.settings': 'Upakovka sozlamasini o\'zgartirdi',
  'price.add': "Narx bazasiga qo'shdi",
  'price.edit': "Narx bazasida o'zgartirdi",
  'price.delete': "Narx bazasidan o'chirdi",
  'price.restore': 'Narx bazasiga qaytardi',
  'settings.edit': "Sozlamani o'zgartirdi",
  'catalog.edit': "Katalogni o'zgartirdi",
  'catalog.import': "Katalogni fayldan yukladi",
  'supply.roles': "Ta'minot rolini o'zgartirdi",
  'vazifa.create': 'Vazifa berdi',
  'vazifa.control': 'Vazifani boshqardi',
  'checklist.question': 'Checklist savolini yozdi',
};
const KINDS = [
  { id: 'changes', label: "O'zgarishlar", test: (a) => !a.startsWith('login') && !a.endsWith('.fail') },
  { id: 'employees', label: 'Xodimlar', test: (a) => a.startsWith('employee.') },
  { id: 'penalty', label: 'Ball va jarimalar', test: (a) => a === 'penalty.cancel' || a.startsWith('ball.') },
  { id: 'vazifa', label: 'Vazifalar', test: (a) => a.startsWith('vazifa.') },
  { id: 'checklist', label: 'Checklist', test: (a) => a.startsWith('checklist.') },
  { id: 'settings', label: 'Sozlamalar', test: (a) => a.startsWith('settings.') || a === 'supply.roles' },
  { id: 'prices', label: 'Narxlar', test: (a) => a.startsWith('price.') },
  { id: 'catalog', label: 'Katalog', test: (a) => a.startsWith('catalog.') },
  { id: 'users', label: 'Loginlar', test: (a) => a.startsWith('user.') || a === 'password.change' || a === 'logout.all' || a === 'backup_codes.create' || a === 'security.lock' },
  { id: 'login', label: 'Kirishlar', test: (a) => a === 'login' },
  { id: 'fail', label: 'Xato kirishlar', test: (a) => a === 'login.fail' || a === 'password.fail' || a === 'stepup.fail' },
];
const personKey = (r) => (r.user_id ? `u${r.user_id}` : `l${r.login}`);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const hm = (iso) => fmtDt(iso).slice(-5);
const linkCls = 'font-medium text-ink underline decoration-line underline-offset-2 hover:decoration-brand';

function Target({ r }) {
  if (!r.target) return null;
  const href = r.employee_id && can('employees') ? `#/employees/${r.employee_id}` : r.target_user_id ? `#/users/${r.target_user_id}` : null;
  return <>: {href ? <a href={href} className={linkCls}>{r.target}</a> : <span className="text-ink">{r.target}</span>}</>;
}

export default function Audit({ period }) {
  const { data, error, loading, reload } = useApi(`/api/audit?${qs(period)}`);
  const [kind, setKind] = useState('changes');
  const [person, setPerson] = useState('');
  const [q, setQ] = useState('');

  const rows = useMemo(() => (data?.rows || []).map((r) => ({ ...r, lines: auditLines(r, data) })), [data]);
  const people = useMemo(() => {
    const m = new Map();
    for (const r of rows) m.set(personKey(r), { key: personKey(r), who: r.who, n: (m.get(personKey(r))?.n || 0) + 1 });
    return [...m.values()].sort((a, b) => a.who.localeCompare(b.who, 'uz'));
  }, [rows]);
  const mine = people.some((p) => p.key === person) ? rows.filter((r) => personKey(r) === person) : rows;
  const counts = Object.fromEntries(KINDS.map((k) => [k.id, mine.filter((r) => k.test(r.action)).length]));
  const needle = q.trim().toLowerCase();
  const shown = mine.filter((r) => KINDS.find((k) => k.id === kind).test(r.action)
    && (!needle || [r.who, ACTION[r.action], r.target, ...r.lines].join(' ').toLowerCase().includes(needle)));
  const days = []; // ro'yxat vaqt bo'yicha kamayib keladi (server ORDER BY at DESC) — ketma-ket kunlarga bo'lamiz
  for (const r of shown) {
    const key = dayKey(r.at);
    if (days.at(-1)?.key !== key) days.push({ key, label: dayLabel(r.at), rows: [] });
    days.at(-1).rows.push(r);
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const exportCsv = () => downloadCsv('kim-nima-qildi.csv', [
    { label: 'Qachon', csv: (r) => fmtDt(r.at) },
    { label: 'Kim', csv: (r) => r.who },
    { label: 'Nima qildi', csv: (r) => ACTION[r.action] || r.action },
    { label: 'Kimga / nimaga', csv: (r) => r.target },
    { label: 'Tafsilot', csv: (r) => r.lines.join('; ') },
  ], shown);

  return (
    <div className={cx('space-y-4', loading && 'opacity-60')}>
      <PageHeader title="Kim nima qildi" sub="Panelda kim, qachon, nimani o'zgartirdi. Faqat o'zgartirish va kirish yoziladi, sahifani ko'rish yozilmaydi." />

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Segmented label="Nima" value={kind} onChange={setKind} options={KINDS.map((k) => ({ id: k.id, label: `${k.label} (${counts[k.id]})` }))} />
          <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Kim"
            className="w-full min-w-0 rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none sm:w-auto sm:max-w-[260px]">
            <option value="">Hamma odamlar</option>
            {people.map((p) => <option key={p.key} value={p.key}>{p.who} ({p.n})</option>)}
          </select>
          <label className="relative flex min-w-[160px] flex-1 items-center sm:max-w-xs">
            <Search size={15} className="pointer-events-none absolute left-2.5 text-faint" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish" aria-label="Jurnaldan qidirish"
              className="w-full rounded-lg border border-line bg-sunken py-1.5 pl-8 pr-3 text-[13px] text-ink placeholder:text-faint focus:border-brand focus:outline-none" />
          </label>
          <span className="ml-auto text-[12.5px] text-faint">{shown.length} ta</span>
          <Button onClick={exportCsv} disabled={!shown.length}><Download size={15} aria-hidden /> Excel</Button>
        </div>

        {days.length ? days.map((d) => (
          <section key={d.key} aria-label={d.label}>
            <h2 className="flex items-baseline gap-2 border-b border-line bg-sunken/60 px-4 py-2 text-[13px] font-semibold text-ink">
              {d.label}<span className="text-[12px] font-normal text-faint">{d.rows.length} ta</span>
            </h2>
            <ol className="divide-y divide-line">
              {d.rows.map((r) => (
                <li key={r.id} className="grid grid-cols-[3rem_1fr] gap-x-3 px-4 py-2.5">
                  <time dateTime={r.at} title={fmtDt(r.at)} className="pt-px text-[12.5px] tabular-nums text-faint">{hm(r.at)}</time>
                  <div className="min-w-0 text-[13.5px] leading-snug">
                    <p className="text-soft">
                      {r.user_id ? <a href={`#/users/${r.user_id}`} className={linkCls}>{r.who}</a> : <span className="font-medium text-ink">{r.who}</span>}
                      {' '}{lower(ACTION[r.action] || r.action)}<Target r={r} />
                    </p>
                    {r.lines.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-[12.5px] text-soft">
                        {r.lines.map((l) => <li key={l} className="break-words">{l}</li>)}
                      </ul>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )) : (
          <Empty>{rows.length ? "Tanlangan bo'yicha hech narsa yo'q — filtrni o'zgartiring." : "Bu davrda panelda hech narsa o'zgartirilmagan."}</Empty>
        )}
      </Card>
      {rows.length === 1000 && <p className="text-[12.5px] text-faint">Oxirgi 1000 ta yozuv ko'rsatildi — eskilarini ko'rish uchun davrni qisqartiring.</p>}
    </div>
  );
}
