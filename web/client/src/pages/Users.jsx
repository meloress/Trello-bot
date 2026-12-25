import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Pencil, Power, ShieldCheck, UserPlus, X } from 'lucide-react';
import { ACTION_SHORT, ROLE, api, auditLines, can, fmtAgo, fmtDt, getMe, go, loginMessage, pagesMissing, useApi, useFace, withNeededPages } from '../lib';
import { Button, Card, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { Avatar, Field, Note } from './Employees';
import { ACTION } from './Audit';

const FULL_ROLES = ['admin', 'supervisor']; // server: access.js — admin va rahbarga hamma narsa ochiq
const inputCls = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');

// Menyudagi guruhlar (App.jsx GROUPS) — ruxsatlar ham shu tartibda ko'rsatiladi
export const PAGE_GROUPS = [
  { label: 'Ishlab chiqarish', ids: ['overview', 'orders', 'departments', 'packing', 'claims'] },
  { label: 'Odamlar', ids: ['employees', 'tasks', 'checklist'] },
];
const DAY = 86400e3;
const LOGIN_RE = /^[a-z0-9._-]{3,32}$/; // server: access.normLogin

/** Xabardagi "Ko'rasiz: ..." qatori; admin/rahbarga — yozilmaydi. */
function seesText(r, catalog) {
  if (r.full) return null;
  const list = catalog.pages.filter((p) => r.pages.includes(p.id)).map((p) => p.label);
  if (r.actions.includes('users.manage')) list.push('Panelga kirish', 'Kim nima qildi');
  if (r.actions.includes('settings.manage')) list.push('Sozlamalar');
  return list.join(', ') || null;
}

/** Login holati: off — kira olmaydi, waiting — hali o'z paroli bilan kirmagan, active — ishlayapti. */
export function userState(u) {
  if (!u.is_active) return { id: 'off', label: "O'chirilgan", tone: 'bad' };
  if (u.employee_active === false) return { id: 'off', label: "Xodim bo'shagan", tone: 'bad' };
  if (u.must_change_password) return { id: 'waiting', label: u.last_login_at ? 'Yangi parol qo\'ymagan' : 'Hali kirmagan', tone: 'warn' };
  return { id: 'active', label: 'Ishlayapti', tone: 'good' };
}
const FILTERS = [
  { id: 'all', label: 'Hammasi' },
  { id: 'active', label: 'Ishlayapti' },
  { id: 'waiting', label: 'Hali kirmagan' },
  { id: 'off', label: "O'chirilgan" },
];

/** Tasodifiy boshlang'ich parol (o'qishga oson: o/0, l/1 yo'q). Xodim birinchi kirishda o'zinikiga almashtiradi. */
function makePassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}
// "Karimov Aziz" -> "aziz.karimov"
function suggestLogin(name) {
  const lat = (name || '').toLowerCase().replace(/[ʻ'’`]/g, '').replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  return lat.length >= 2 ? `${lat[1]}.${lat[0]}`.slice(0, 32) : (lat[0] || '').slice(0, 32);
}

function Chip({ tone, children }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12px] leading-tight',
      tone === 'brand' ? 'bg-brand/10 font-medium text-brand' : 'bg-sunken text-soft')}>
      {children}
    </span>
  );
}

function PagesCell({ u, pages }) {
  if (u.full) return <Chip tone="brand"><ShieldCheck size={12} aria-hidden /> Hammasi ochiq</Chip>;
  if (!u.pages.length) return <span className="text-faint">hech qaysi</span>;
  if (u.pages.length === pages.length) return <Chip>Hamma sahifa</Chip>;
  return <div className="flex max-w-[380px] flex-wrap gap-1">{pages.filter((p) => u.pages.includes(p.id)).map((p) => <Chip key={p.id}>{p.label}</Chip>)}</div>;
}
function ActionsCell({ u }) {
  if (u.full) return <span className="text-soft">hammasi</span>;
  if (!u.actions.length) return <span className="text-faint">faqat ko'radi</span>;
  return <div className="flex max-w-[300px] flex-wrap gap-1">{u.actions.map((a) => <Chip key={a}>{ACTION_SHORT[a] || a}</Chip>)}</div>;
}
const pagesText = (u, pages) => (u.full ? 'Hammasi (admin/rahbar)' : pages.filter((p) => u.pages.includes(p.id)).map((p) => p.label).join(', ') || '—');
const actionsText = (u) => (u.full ? 'hammasi' : u.actions.map((a) => ACTION_SHORT[a] || a).join(', ') || "faqat ko'radi");

function RightRow({ yes, href, children }) {
  return (
    <li className="flex items-start gap-2 text-[13.5px]">
      {yes ? <Check size={16} className="mt-px shrink-0 text-good" aria-hidden /> : <X size={16} className="mt-px shrink-0 text-faint" aria-hidden />}
      <span className={yes ? 'text-ink' : 'text-faint'}>
        {yes && href ? <a href={href} className="underline decoration-line underline-offset-2 hover:decoration-brand">{children}</a> : children}
        <span className="sr-only">{yes ? ' — bor' : " — yo'q"}</span>
      </span>
    </li>
  );
}
// "Boshqaruv" sahifalari alohida sahifa ruxsati emas — amal bilan ochiladi (App.jsx GROUPS)
const MANAGE_GROUP = {
  label: 'Boshqaruv', ids: ['users', 'settings', 'audit'], names: { users: 'Panelga kirish', settings: 'Sozlamalar', audit: 'Kim nima qildi' },
  right: { users: 'users.manage', settings: 'settings.manage', audit: 'users.manage' },
};

/**
 * Ruxsatlar menyudagidek guruhlab: ochiq — belgi bilan, yopiq — xira.
 * self — o'z profili: "qila olaman", ochiq sahifa nomi havola, Boshqaruv guruhi ham (ochiq bo'lsa).
 */
export function RightsSummary({ rights, catalog, self }) {
  const opens = (id) => rights.full || rights.actions.includes(MANAGE_GROUP.right[id]);
  const manage = MANAGE_GROUP.ids.some(opens);
  const groups = self && manage ? [...PAGE_GROUPS, MANAGE_GROUP] : PAGE_GROUPS;
  const label = (g, id) => g.names?.[id] || catalog.pages.find((p) => p.id === id)?.label || id;
  const has = (g, id) => (g === MANAGE_GROUP ? opens(id) : rights.pages.includes(id));
  return (
    <div className={cx('grid gap-5', groups.length > 2 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3')}>
      {groups.map((g) => (
        <div key={g.label}>
          <p className="mb-2 text-[12.5px] font-medium text-soft">{g.label}</p>
          <ul className="space-y-1.5">
            {g.ids.map((id) => <RightRow key={id} yes={has(g, id)} href={self ? `#/${id}` : null}>{label(g, id)}</RightRow>)}
          </ul>
        </div>
      ))}
      <div>
        <p className="mb-2 text-[12.5px] font-medium text-soft">{self ? 'Nima qila olaman' : 'Nima qila oladi'}</p>
        <ul className="space-y-1.5">{catalog.actions.map((a) => <RightRow key={a.id} yes={rights.actions.includes(a.id)}>{ACTION_SHORT[a.id] || a.label}</RightRow>)}</ul>
        {!rights.actions.length && <p className="mt-2 text-[12px] text-faint">{self ? "Faqat ko'rasiz — hech narsani o'zgartira olmaysiz." : "Faqat ko'radi — hech narsani o'zgartira olmaydi."}</p>}
      </div>
    </div>
  );
}

function Template({ t, active, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx('rounded-lg border px-3 py-2 text-left transition-colors',
        active ? 'border-brand bg-brand/5' : 'border-line hover:border-brand/50')}>
      <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-ink">
        {active && <Check size={14} className="text-brand" aria-hidden />}{t.label}
      </span>
      <span className="mt-0.5 block text-[12px] leading-snug text-soft">{t.hint}</span>
    </button>
  );
}

/** Ruxsat tanlash: shablonlar, sahifalar menyudagidek guruhlab, ishlar — sahifasi avtomatik belgilanadi. */
function RightsPicker({ catalog, value, onChange }) {
  const me = getMe().rights;
  const has = (id) => me.full || me.pages.includes(id) || me.actions.includes(id); // o'zida yo'qni bera olmaydi
  const [notice, setNotice] = useState(null);
  const label = (id) => catalog.pages.find((p) => p.id === id)?.label || id;
  const same = (x, y) => x.length === y.length && x.every((i) => y.includes(i));

  const togglePage = (id) => {
    setNotice(null);
    onChange({ ...value, pages: value.pages.includes(id) ? value.pages.filter((x) => x !== id) : [...value.pages, id] });
  };
  const toggleAction = (a) => {
    if (value.actions.includes(a.id)) { setNotice(null); return onChange({ ...value, actions: value.actions.filter((x) => x !== a.id) }); }
    const r = withNeededPages({ ...value, actions: [...value.actions, a.id] }, a, has);
    setNotice(r.added ? `«${label(r.added)}» sahifasi ham belgilandi — bu tugma o'sha yerda.` : null);
    return onChange(r.value);
  };
  const toggleGroup = (ids, on) => {
    setNotice(null);
    const mine = ids.filter(has);
    onChange({ ...value, pages: on ? [...new Set([...value.pages, ...mine])] : value.pages.filter((x) => !mine.includes(x)) });
  };
  const template = (t) => { setNotice(null); onChange({ pages: t.pages.filter(has), actions: t.actions.filter(has) }); };

  const row = (item, checked, onToggle, warn) => (
    <label key={item.id} className={cx('flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sunken', !has(item.id) && 'cursor-not-allowed opacity-50')}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--brand))]" checked={checked}
        disabled={!has(item.id)} onChange={onToggle} />
      <span className="min-w-0">
        <span className="block text-[13.5px] text-ink">{item.label}</span>
        <span className="block text-[12px] leading-snug text-faint">{has(item.id) ? item.hint : "Sizda bu ruxsat yo'q — bera olmaysiz"}</span>
        {warn && <span className="mt-0.5 block text-[12px] text-warn">{warn}</span>}
      </span>
    </label>
  );

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-[13px] font-medium text-soft">Tez tanlash</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(catalog.templates).map(([k, t]) => (
            <Template key={k} t={t} onClick={() => template(t)}
              active={same(value.pages, t.pages.filter(has)) && same(value.actions, t.actions.filter(has))} />
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-faint">Shablonni bosgandan keyin pastda istalganini qo'shib-olib tashlash mumkin.</p>
      </div>

      <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
        {PAGE_GROUPS.map((g) => {
          const mine = g.ids.filter(has);
          const all = mine.length > 0 && mine.every((id) => value.pages.includes(id));
          return (
            <fieldset key={g.label}>
              <div className="mb-1 flex items-baseline justify-between gap-2 px-2">
                <legend className="text-[13px] font-medium text-soft">{g.label}</legend>
                {mine.length > 0 && (
                  <button type="button" onClick={() => toggleGroup(g.ids, !all)} className="text-[12px] font-medium text-brand hover:underline">
                    {all ? 'Hammasini olib tashlash' : 'Hammasini belgilash'}
                  </button>
                )}
              </div>
              {g.ids.map((id) => catalog.pages.find((p) => p.id === id)).filter(Boolean)
                .map((p) => row(p, value.pages.includes(p.id), () => togglePage(p.id)))}
            </fieldset>
          );
        })}
      </div>

      <fieldset>
        <legend className="mb-1 px-2 text-[13px] font-medium text-soft">Nima qila oladi</legend>
        <div className="grid gap-x-5 sm:grid-cols-2">
          {catalog.actions.map((a) => row(a, value.actions.includes(a.id), () => toggleAction(a),
            pagesMissing(value, a) ? `${a.needs.map(label).join(' yoki ')} sahifasi yopiq — bu tugma ko'rinmaydi` : null))}
        </div>
        <p className="mt-1 px-2 text-[12px] text-faint">Hech biri belgilanmasa — faqat ko'radi, hech narsani o'zgartirmaydi.</p>
      </fieldset>

      {notice && <p className="flex items-start gap-2 text-[12.5px] text-brand" role="status"><Check size={14} className="mt-px shrink-0" aria-hidden />{notice}</p>}
    </div>
  );
}

/** Tayyor xabar: o'qib tekshiriladi va bir bosishda nusxa olinadi (Telegramga yuborish uchun). */
function Credentials({ text }) {
  const [copied, setCopied] = useState(false);
  const pre = useRef(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch { // clipboard yo'q (eski brauzer) — matnni belgilab, eski usulda
      const r = document.createRange();
      r.selectNodeContents(pre.current);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      if (!document.execCommand('copy')) return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="rounded-lg border border-line">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <p className="text-[13.5px] font-semibold text-ink">Shu xabarni Telegramda yuboring</p>
        <Button type="button" variant={copied ? undefined : 'primary'} onClick={copy}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Nusxa olindi' : 'Nusxa olish'}
        </Button>
      </div>
      <pre ref={pre} className="whitespace-pre-wrap break-words bg-sunken px-4 py-3 font-sans text-[13.5px] leading-relaxed text-ink">{text}</pre>
      <p className="px-4 py-2.5 text-[12.5px] text-faint">
        Parol faqat hozir ko'rinadi — oyna yopilgach uni qayta ko'rib bo'lmaydi. Unutib qo'ysa, «Parolni tiklash» bilan yangisini berasiz.
      </p>
    </div>
  );
}

/** Jurnal qatorlari: nima + kimga, vaqti, tagida tafsilot (auditLines). Kirishda tafsilot (qurilma, IP) — sarlavhaning o'zi. */
export function HistoryList({ rows, ctx, extra }) {
  return (
    <ol className="divide-y divide-line rounded-lg border border-line">
      {rows.map((a) => {
        const lines = auditLines(a, ctx);
        const login = a.action === 'login';
        const more = extra?.(a);
        return (
          <li key={a.id} className="px-3 py-2 text-[13px]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <span className="min-w-0">
                <span className="text-ink">{login ? lines[0] || 'Panelga kirdi' : ACTION[a.action] || a.action}</span>
                {more && <span className="text-soft"> · {more}</span>}
              </span>
              <span className="shrink-0 text-[12px] text-faint" title={fmtDt(a.at)}>{fmtAgo(a.at)}</span>
            </div>
            {!login && lines.length > 0 && (
              <ul className="mt-0.5 space-y-0.5 text-[12.5px] text-soft">{lines.map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Login kartasidagi tarix: o'zi nima qildi, qachon kirdi, login bilan kim nima qildi. */
function History({ userId, tick }) {
  const [h, setH] = useState(null);
  const [tab, setTab] = useState('did');
  useEffect(() => {
    setH(null);
    api(`/api/users/${userId}/history`).then(setH).catch(() => setH({ did: [], logins: [], about: [], failed: true }));
  }, [userId, tick]);
  if (!h) return <p className="text-[13px] text-faint">Yuklanmoqda…</p>;

  const lists = {
    did: { rows: h.did, empty: "Hali panelda hech narsani o'zgartirmagan.", extra: (a) => a.target },
    logins: { rows: h.logins, empty: 'Hali kirmagan.' },
    about: { rows: h.about, empty: "Login ochilgandan beri o'zgarmagan.", extra: (a) => a.who },
  };
  const cur = lists[tab];
  return (
    <div>
      <Segmented label="Tarix" value={tab} onChange={setTab} options={[
        { id: 'did', label: `Qilgan ishlari (${h.did.length})` },
        { id: 'logins', label: `Kirishlari (${h.logins.length})` },
        { id: 'about', label: `Login tarixi (${h.about.length})` },
      ]} />
      {h.failed && <p className="mt-3 text-[13px] text-bad">Tarix olinmadi — keyinroq qayta oching.</p>}
      {cur.rows.length ? <div className="mt-3"><HistoryList rows={cur.rows} ctx={h} extra={cur.extra} /></div>
        : !h.failed && <p className="mt-3 text-[13px] text-faint">{cur.empty}</p>}
      {tab === 'logins' && h.logins.length === 10 && <p className="mt-2 text-[12px] text-faint">Oxirgi 10 ta kirish ko'rsatildi.</p>}
    </div>
  );
}

function Fact({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-soft">{label}</dt>
      <dd className="mt-0.5 text-[13.5px] text-ink">{children}</dd>
    </div>
  );
}

/**
 * Login oynasi. user berilsa — karta (ko'rish, ruxsat o'zgartirish, parol tiklash, o'chirish/yoqish);
 * aks holda yangi login ochish (preset — oldindan tanlangan xodim id'si).
 */
function UserDialog({ catalog, user, preset, onClose, onSaved }) {
  const ref = useRef(null);
  const editing = Boolean(user);
  const [mode, setMode] = useState(editing ? 'view' : 'create'); // view | edit | create
  const [f, setF] = useState(() => (user
    ? { pages: user.pages, actions: user.actions }
    : { employee_id: preset ? String(preset) : '', full_name: '', login: '', password: makePassword(), pages: [], actions: [] }));
  const [error, setError] = useState(null); // { message, field }
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { title, message }
  const [showPw, setShowPw] = useState(true);
  const [ownLogin, setOwnLogin] = useState(false); // login qo'lda yozilgan — ismdan taklif qilinmaydi
  const [reset, setReset] = useState(null); // tiklanayotgan parol
  const [confirmOff, setConfirmOff] = useState(false);
  const [tick, setTick] = useState(0); // tarixni qayta yuklash
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => { // preset bilan ochilganda login taklifi
    if (!preset) return;
    const e = catalog.employees.find((x) => String(x.id) === String(preset));
    if (e) setF((v) => ({ ...v, login: v.login || suggestLogin(e.full_name) }));
  }, [preset, catalog.employees]);

  const me = getMe();
  const emp = !editing && f.employee_id ? catalog.employees.find((e) => String(e.id) === String(f.employee_id)) : null;
  const full = editing ? user.full : FULL_ROLES.includes(emp?.role);
  const set = (patch) => { setF({ ...f, ...patch }); setError(null); };
  const err = (k) => (error?.field === k ? error.message : null);
  const close = () => ref.current.close();
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (x) { setError({ message: x.message, field: x.field }); } finally { setBusy(false); }
  };
  const saved = () => { onSaved(); setTick((t) => t + 1); };

  const origin = window.location.origin;
  // xodimga bog'langan login sahifasiz ham ochiladi — «Mening sahifam»ni ko'radi (ishchi uchun)
  const empty = (v) => !full && !v.pages.length && !v.actions.includes('users.manage') && !(v.employee_id || user?.employee_id);
  // Serverga bormasdan ko'rinadigan xatolar — maydon yonida chiqadi
  const check = () => {
    if (!f.employee_id && f.full_name.trim().length < 2) return { message: 'Ismni yozing', field: 'full_name' };
    const login = f.login.trim().toLowerCase();
    if (!LOGIN_RE.test(login) || login === 'admin') return { message: "Login 3–32 ta lotin harfi yoki raqam bo'lsin (. _ - ham mumkin), \"admin\" bo'lmasin", field: 'login' };
    if (f.password.length < 10) return { message: "Parol kamida 10 ta belgi bo'lsin", field: 'password' };
    if (empty(f)) return { message: "Kamida bitta sahifa belgilang yoki loginni xodimga bog'lang (u faqat o'z sahifasini ko'radi)" };
    return null;
  };
  const create = (e) => {
    e.preventDefault();
    const bad = check();
    if (bad) return setError(bad);
    return run(async () => {
      await api('/api/users', { method: 'POST', body: JSON.stringify({ ...f, employee_id: f.employee_id || null }) });
      const name = emp?.full_name || f.full_name.trim();
      setDone({
        title: `${name} uchun login ochildi`,
        message: loginMessage({ name, login: f.login.trim().toLowerCase(), password: f.password, origin, pages: seesText({ full, ...f }, catalog) }),
      });
      onSaved();
    });
  };
  const saveRights = (e) => {
    e.preventDefault();
    if (empty(f)) return setError({ message: "Hech narsa belgilanmagan. Kirmasin desangiz — «Loginni o'chirish»ni bosing." });
    return run(async () => {
      await api(`/api/users/${user.id}`, { method: 'POST', body: JSON.stringify({ pages: f.pages, actions: f.actions }) });
      saved();
      setMode('view');
    });
  };
  const toggleActive = () => run(async () => {
    await api(`/api/users/${user.id}`, { method: 'POST', body: JSON.stringify({ is_active: !user.is_active }) });
    setConfirmOff(false);
    saved();
  });
  const resetPassword = () => run(async () => {
    await api(`/api/users/${user.id}/password`, { method: 'POST', body: JSON.stringify({ password: reset }) });
    setDone({ title: `${user.full_name} uchun yangi parol`, message: loginMessage({ name: user.full_name, login: user.login, password: reset, origin, reset: true }) });
    setReset(null);
    saved();
  });

  const pick = (id) => {
    const e = catalog.employees.find((x) => String(x.id) === id);
    set({ employee_id: id, login: ownLogin ? f.login : suggestLogin(e?.full_name || f.full_name) });
  };
  const free = catalog.employees.filter((e) => !e.has_login);
  // Kartada tugmalar: o'zinikini va (o'zi admin bo'lmasa) admin/rahbarnikini bu yerda o'zgartirib bo'lmaydi
  const locked = !editing ? null
    : user.id === me.id ? "Bu sizning loginingiz — parolni Profil sahifasida almashtirasiz."
      : user.full && !me.rights.full ? "Admin yoki rahbarning loginini faqat admin yoki rahbar o'zgartira oladi."
        : [...user.pages, ...user.actions].some((r) => !can(r)) ? "Bu loginda sizda yo'q ruxsat bor — uni faqat admin yoki rahbar o'zgartira oladi." : null;
  const st = editing ? userState(user) : null;

  const nick = useFace(user?.full_name)?.nick;
  const header = editing ? (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={user.full_name} size={42} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="user-title" className="font-display text-[16px] font-semibold">{user.full_name}</h2>
          <Status tone={st.tone}>{st.label}</Status>
        </div>
        <p className="mt-0.5 truncate text-[12.5px] text-soft">
          {user.login}{user.employee_role ? ` · ${ROLE[user.employee_role] || user.employee_role}` : " · xodimga bog'lanmagan"}{nick ? ` · o'ziga qo'ygan ismi: ${nick}` : ''}
        </p>
      </div>
    </div>
  ) : (
    <div>
      <h2 id="user-title" className="font-display text-[16px] font-semibold">Yangi login</h2>
      <p className="mt-0.5 text-[12.5px] text-soft">Kim panelga kiradi va nimalarni ko'radi</p>
    </div>
  );

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="user-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(720px,calc(100vw-32px))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-panel px-5 py-4">
        {header}
        <button type="button" onClick={close} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>

      {done ? (
        <div className="space-y-4 px-5 py-5">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Check size={18} className="text-good" aria-hidden /> {done.title}</p>
          <Credentials text={done.message} />
          <div className="flex justify-end gap-2">
            {editing && <Button onClick={() => setDone(null)}>Kartaga qaytish</Button>}
            <Button variant="primary" onClick={close}>Tayyor</Button>
          </div>
        </div>
      ) : mode === 'view' ? (
        <>
          <div className="space-y-5 px-5 py-5">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Fact label="Oxirgi kirish">
                {user.last_login_at ? <span title={fmtDt(user.last_login_at)}>{fmtAgo(user.last_login_at)}</span> : <span className="text-faint">hali kirmagan</span>}
              </Fact>
              <Fact label="Login ochilgan">
                {fmtDt(user.created_at, { time: false })}
                <span className="block text-[12px] text-faint">{user.created_by_name}</span>
              </Fact>
              <Fact label="Xodim">
                {user.employee_id ? (can('employees')
                  ? <a href={`#/employees/${user.employee_id}`} className="font-medium text-brand hover:underline">{user.employee_name}</a>
                  : user.employee_name)
                  : <span className="text-faint">bog'lanmagan</span>}
              </Fact>
            </dl>

            <section>
              <h3 className="mb-3 text-[14px] font-semibold">Nimalarni ko'radi va nima qila oladi</h3>
              {user.full
                ? <Note>{ROLE[user.employee_role] || 'Admin'} — panelda hamma narsa avtomatik ochiq, alohida belgilash shart emas.</Note>
                : <RightsSummary rights={user} catalog={catalog} />}
            </section>

            <section>
              <h3 className="mb-3 text-[14px] font-semibold">Tarix</h3>
              <History userId={user.id} tick={tick} />
            </section>
          </div>

          <footer className="sticky bottom-0 space-y-2 border-t border-line bg-panel px-5 py-3">
            {error && <p className="text-[13px] text-bad" role="alert">{error.message}</p>}
            {locked ? <Note>{locked}</Note> : reset !== null ? (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[200px] flex-1">
                  <Field label="Yangi vaqtinchalik parol" error={err('password')} hint="Kirganda o'zi almashtiradi. Ochiq sessiyalari darhol yopiladi.">
                    <input value={reset} spellCheck={false} onChange={(e) => { setReset(e.target.value); setError(null); }} className={inputCls(err('password'))} />
                  </Field>
                </div>
                <Button type="button" onClick={() => { setReset(null); setError(null); }} disabled={busy}>Bekor</Button>
                <Button type="button" variant="primary" onClick={resetPassword} disabled={busy || reset.length < 10}>{busy ? 'Saqlanmoqda…' : 'Parolni tiklash'}</Button>
              </div>
            ) : confirmOff ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-[13px] font-medium text-bad">
                  {user.full_name} panelga kira olmay qoladi, ochiq sessiyasi ham darhol yopiladi. O'chiramizmi?
                </span>
                <Button type="button" onClick={() => setConfirmOff(false)} disabled={busy}>Yo'q</Button>
                <Button type="button" variant="danger" onClick={toggleActive} disabled={busy}>Ha, o'chirish</Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!user.full && <Button type="button" onClick={() => { setF({ pages: user.pages, actions: user.actions }); setMode('edit'); }}><Pencil size={14} aria-hidden /> Ruxsatlarni o'zgartirish</Button>}
                {(me.rights.full || !user.employee_id) && <Button type="button" onClick={() => setReset(makePassword())}><KeyRound size={14} aria-hidden /> Parolni tiklash</Button>}
                <span className="flex-1" />
                {user.is_active
                  ? <Button type="button" variant="danger" onClick={() => setConfirmOff(true)}><Power size={14} aria-hidden /> Loginni o'chirish</Button>
                  : <Button type="button" variant="primary" onClick={toggleActive} disabled={busy}><Power size={14} aria-hidden /> Loginni yoqish</Button>}
              </div>
            )}
          </footer>
        </>
      ) : (
        <form onSubmit={mode === 'edit' ? saveRights : create} noValidate>
          {mode === 'create' && (
            <div className="space-y-3.5 border-b border-line px-5 py-4">
              {/* xodimga bog'lashni faqat admin/rahbar qiladi (server: users/create) */}
              {me.rights.full && <Field label="Xodim" error={err('employee_id')} hint="Ro'yxatda bo'lmagan odam (masalan buxgalter) uchun bo'sh qoldiring va ismini yozing">
                <select value={f.employee_id} onChange={(e) => pick(e.target.value)} className={inputCls(err('employee_id'))}>
                  <option value="">Xodimga bog'lamaslik</option>
                  {free.map((e) => <option key={e.id} value={e.id}>{e.full_name} — {ROLE[e.role] || e.role}</option>)}
                </select>
              </Field>}
              {!f.employee_id && (
                <Field label="Ism" error={err('full_name')}>
                  <input value={f.full_name} className={inputCls(err('full_name'))}
                    onChange={(e) => set({ full_name: e.target.value, login: ownLogin ? f.login : suggestLogin(e.target.value) })} />
                </Field>
              )}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field label="Login" error={err('login')} hint="Lotin harflari, raqam, nuqta. Masalan: aziz.karimov">
                  <input value={f.login} autoCapitalize="none" spellCheck={false} onChange={(e) => { setOwnLogin(e.target.value !== ''); set({ login: e.target.value }); }} className={inputCls(err('login'))} />
                </Field>
                <Field label="Boshlang'ich parol" error={err('password')} hint="Birinchi kirishda o'zi almashtiradi">
                  <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <input type={showPw ? 'text' : 'password'} value={f.password} spellCheck={false} autoComplete="off"
                        onChange={(e) => set({ password: e.target.value })} className={cx(inputCls(err('password')), 'pr-10 font-medium tracking-wide')} />
                      <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                        className="absolute right-1.5 top-[calc(50%+3px)] -translate-y-1/2 rounded-md p-1.5 text-soft hover:bg-panel hover:text-ink">
                        {showPw ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />}
                      </button>
                    </div>
                    <Button type="button" className="mt-1.5 shrink-0" onClick={() => set({ password: makePassword() })} title="Boshqa parol yaratish">
                      <KeyRound size={14} aria-hidden /><span className="sr-only">Boshqa parol yaratish</span>
                    </Button>
                  </div>
                </Field>
              </div>
            </div>
          )}

          <div className="px-5 py-4">
            {full ? (
              <Note>Admin va rahbarga hamma narsa avtomatik ochiq — belgilash shart emas.</Note>
            ) : (
              <RightsPicker catalog={catalog} value={f} onChange={(v) => set(v)} />
            )}
            {mode === 'edit' && <p className="mt-3 text-[12px] text-faint">O'zgarish darhol kuchga kiradi — u sahifani yangilashi bilan ko'radi.</p>}
          </div>

          {error && !error.field && <p className="px-5 pb-2 text-[13px] text-bad" role="alert">{error.message}</p>}
          <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-panel px-5 py-3">
            {mode === 'edit'
              ? <Button type="button" onClick={() => { setMode('view'); setError(null); }}>Orqaga</Button>
              : <Button type="button" onClick={close}>Bekor qilish</Button>}
            {(!full || mode === 'create') && <Button variant="primary" disabled={busy}>{busy ? 'Saqlanmoqda…' : mode === 'edit' ? 'Saqlash' : 'Login ochish'}</Button>}
          </footer>
        </form>
      )}
    </dialog>
  );
}

/** Shaxsiy logini yo'q admin/rahbarlar — har biriga bir bosishda login ochish. */
function MissingLogins({ employees, onOpen }) {
  const list = employees.filter((e) => FULL_ROLES.includes(e.role) && !e.has_login);
  if (!list.length) return null;
  return (
    <Card title="Bu admin va rahbarlarda shaxsiy login yo'q"
      hint="Logini ochilmaguncha panelga kira olmaydi. Har biriga o'z loginini oching.">
      <ul className="flex flex-wrap gap-2">
        {list.map((e) => (
          <li key={e.id} className="w-full sm:w-auto">
            <button onClick={() => onOpen(e.id)}
              className="flex w-full items-center gap-2 rounded-lg border border-line bg-panel py-1.5 pl-1.5 pr-3 text-left text-[13px] transition-colors hover:border-brand/50">
              <Avatar name={e.full_name} size={24} />
              <span className="min-w-0 flex-1 truncate"><span className="font-medium text-ink">{e.full_name}</span> <span className="text-faint">{ROLE[e.role]}</span></span>
              <span className="ml-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-brand"><UserPlus size={13} aria-hidden /> Login ochish</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Xodim sahifasidagi blok: logini bormi, holati, nimalarni ko'radi; yo'q bo'lsa — "Login ochish". Faqat users.manage'ga. */
export function PanelAccess({ employee }) {
  const { data, error } = useApi('/api/users');
  if (error || !data) return null; // asosiy sahifaga xalal bermasin
  const u = data.users.find((x) => x.employee_id === employee.id);
  const st = u && userState(u);
  const blocked = !u && !getMe().rights.full;
  return (
    <section className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-line bg-panel px-5 py-4">
      <h2 className="flex items-center gap-2 text-[14px] font-semibold text-ink"><KeyRound size={15} className="text-soft" aria-hidden />Panelga kirishi</h2>
      {u ? (
        <>
          <Status tone={st.tone}>{st.label}</Status>
          <span className="text-[13px] text-soft">Login: <b className="font-medium text-ink">{u.login}</b></span>
          <span className="text-[13px] text-soft">
            Oxirgi kirish: {u.last_login_at ? <span className="text-ink" title={fmtDt(u.last_login_at)}>{fmtAgo(u.last_login_at)}</span> : 'hali kirmagan'}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-soft">Ko'radi: <PagesCell u={u} pages={data.pages} /></span>
          <a href={`#/users/${u.id}`} className="ml-auto text-[13.5px] font-medium text-brand hover:underline">Login kartasi</a>
        </>
      ) : (
        <>
          <span className="text-[13px] text-soft">Logini yo'q — panelga kira olmaydi.</span>
          {blocked
            ? <span className="text-[12.5px] text-faint">Xodimga loginni faqat admin yoki rahbar ochadi.</span>
            : <a href={`#/users/new-${employee.id}`} className="ml-auto inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand hover:underline"><UserPlus size={14} aria-hidden /> Login ochish</a>}
        </>
      )}
    </section>
  );
}

export default function Users({ param }) {
  const { data, error, loading, reload } = useApi('/api/users');
  // #/users/12 — "Kim nima qildi"dagi havola shu loginning kartasini ochadi; #/users/new-34 — Xodim sahifasidan, shu xodimga yangi login
  const preset = /^new-(\d+)$/.exec(param || '')?.[1];
  const [open, setOpenState] = useState(Number(param) > 0 ? { id: Number(param) } : preset && getMe().rights.full ? { preset: Number(preset) } : null); // null | { id } | { preset } (yangi)
  const setOpen = (v) => { setOpenState(v); if (!v && param) go('users'); };
  const [filter, setFilter] = useState('all');

  const users = data?.users || [];
  const counts = useMemo(() => {
    const c = { all: users.length, active: 0, waiting: 0, off: 0 };
    for (const u of users) c[userState(u).id] += 1;
    return c;
  }, [users]);
  const rows = filter === 'all' ? users : users.filter((u) => userState(u).id === filter);

  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const recent = users.filter((u) => u.is_active && u.last_login_at && Date.now() - Date.parse(u.last_login_at) < 7 * DAY).length;
  const linked = users.filter((u) => u.employee_id).length;
  const openUser = open?.id ? users.find((u) => u.id === open.id) : null;

  const columns = [
    { key: 'full_name', label: 'Kim', render: (u) => (
      <span className="flex items-center gap-2.5">
        <Avatar name={u.full_name} size={30} />
        <span className="min-w-0">
          <span className="block font-medium text-ink">{u.full_name}</span>
          <span className="block text-[12.5px] text-faint">{u.login} · {u.employee_role ? ROLE[u.employee_role] || u.employee_role : "xodimga bog'lanmagan"}</span>
        </span>
      </span>
    ), csv: (u) => `${u.full_name} (${u.login})` },
    { key: 'employee_name', label: 'Xodim', hidden: true, csv: (u) => (u.employee_name ? `${u.employee_name} · ${ROLE[u.employee_role] || u.employee_role}` : "bog'lanmagan") },
    { key: 'pages', label: "Ko'radi", render: (u) => <PagesCell u={u} pages={data.pages} />, csv: (u) => pagesText(u, data.pages),
      sort: (u) => (u.full ? 100 : u.pages.length) },
    { key: 'actions', label: 'Qila oladi', render: (u) => <ActionsCell u={u} />, csv: actionsText, sort: (u) => (u.full ? 100 : u.actions.length) },
    { key: 'is_active', label: 'Holat', render: (u) => { const s = userState(u); return <Status tone={s.tone}>{s.label}</Status>; },
      csv: (u) => userState(u).label, sort: (u) => ['active', 'waiting', 'off'].indexOf(userState(u).id) },
    { key: 'last_login_at', label: 'Oxirgi kirish', render: (u) => (u.last_login_at ? <span title={fmtDt(u.last_login_at)}>{fmtAgo(u.last_login_at)}</span> : <span className="text-faint">—</span>),
      csv: (u) => (u.last_login_at ? fmtDt(u.last_login_at) : ''), sort: (u) => u.last_login_at || null },
  ];

  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader
        title="Panelga kirish"
        sub="Kim panelga kira oladi, nimalarni ko'radi va nima qila oladi. Qatorni bossangiz — o'sha odamning kartasi."
        actions={<Button variant="primary" onClick={() => setOpen({ preset: null })}><UserPlus size={15} aria-hidden /> Login ochish</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric obj="users" label="Jami loginlar" value={counts.all} sub={`${linked} tasi xodimga bog'langan`} onClick={() => setFilter('all')} />
        <Metric obj="good" label="Ishlayapti" value={counts.active} sub={`oxirgi 7 kunda ${recent} kishi kirgan`} onClick={() => setFilter('active')} />
        <Metric obj="late" label="Hali kirmagan" value={counts.waiting} sub="o'z parolini hali qo'ymagan" onClick={() => setFilter('waiting')} />
        <Metric obj="lock" label="O'chirilgan" value={counts.off} sub="bu loginlar bilan kirib bo'lmaydi" onClick={() => setFilter('off')} />
      </div>

      {getMe().rights.full && <MissingLogins employees={data.employees} onOpen={(id) => setOpen({ preset: id })} />}

      <Card pad={false}>
        <DataTable
          columns={columns}
          rows={rows}
          exportName="panel-loginlar"
          onRowClick={(u) => setOpen({ id: u.id })}
          empty={filter === 'all' ? "Hali hech kimga login ochilmagan. «Login ochish» tugmasini bosing." : "Bu holatda login yo'q."}
          toolbar={<Segmented label="Holat" value={filter} onChange={setFilter} options={FILTERS.map((x) => ({ id: x.id, label: `${x.label} (${counts[x.id]})` }))} />}
        />
      </Card>
      <p className="text-[12.5px] leading-relaxed text-faint">
        Admin va rahbar lavozimidagi xodimga hamma narsa avtomatik ochiq. Boshqalarga faqat belgilangan sahifalar ko'rinadi —
        server ham shuni tekshiradi, ya'ni yopiq sahifani manzilini yozib ham ochib bo'lmaydi.
      </p>

      {open && (open.id ? openUser : true) && (
        <UserDialog key={open.id || `new-${open.preset}`} catalog={data} user={openUser} preset={open.preset}
          onClose={() => setOpen(null)} onSaved={reload} />
      )}
    </div>
  );
}
