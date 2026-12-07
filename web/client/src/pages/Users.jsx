import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, KeyRound, Pencil, Power, ShieldCheck, UserPlus, X } from 'lucide-react';
import { ROLE, api, can, fmtAgo, fmtDt, getMe, useApi } from '../lib';
import { Button, Card, ErrorBox, Loading, Metric, PageHeader, Segmented, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { Avatar, Field, Note } from './Employees';
import { ACTION } from './Audit';

const FULL_ROLES = ['admin', 'supervisor']; // server: access.js — admin va rahbarga hamma narsa ochiq
const inputCls = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');

// Menyudagi guruhlar (main.jsx GROUPS) — ruxsatlar ham shu tartibda ko'rsatiladi
export const PAGE_GROUPS = [
  { label: 'Ishlab chiqarish', ids: ['overview', 'orders', 'departments', 'packing', 'claims'] },
  { label: 'Odamlar', ids: ['employees', 'tasks', 'checklist'] },
];
const ACTION_SHORT = {
  'employee.add': "Xodim qo'shadi",
  'employee.edit': "Xodimni o'zgartiradi",
  'penalty.cancel': 'Jarimani bekor qiladi',
  'users.manage': 'Login ochadi',
};
const DAY = 86400e3;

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

function RightRow({ yes, children }) {
  return (
    <li className="flex items-start gap-2 text-[13.5px]">
      {yes ? <Check size={16} className="mt-px shrink-0 text-good" aria-hidden /> : <X size={16} className="mt-px shrink-0 text-faint" aria-hidden />}
      <span className={yes ? 'text-ink' : 'text-faint'}>{children}<span className="sr-only">{yes ? ' — bor' : " — yo'q"}</span></span>
    </li>
  );
}

/** Ruxsatlar menyudagidek guruhlab: ochiq — belgi bilan, yopiq — xira. */
export function RightsSummary({ rights, catalog }) {
  const label = (id) => catalog.pages.find((p) => p.id === id)?.label || id;
  return (
    <div className="grid gap-5 sm:grid-cols-3">
      {PAGE_GROUPS.map((g) => (
        <div key={g.label}>
          <p className="mb-2 text-[12.5px] font-medium text-soft">{g.label}</p>
          <ul className="space-y-1.5">{g.ids.map((id) => <RightRow key={id} yes={rights.pages.includes(id)}>{label(id)}</RightRow>)}</ul>
        </div>
      ))}
      <div>
        <p className="mb-2 text-[12.5px] font-medium text-soft">Nima qila oladi</p>
        <ul className="space-y-1.5">{catalog.actions.map((a) => <RightRow key={a.id} yes={rights.actions.includes(a.id)}>{ACTION_SHORT[a.id] || a.label}</RightRow>)}</ul>
        {!rights.actions.length && <p className="mt-2 text-[12px] text-faint">Faqat ko'radi — hech narsani o'zgartira olmaydi.</p>}
      </div>
    </div>
  );
}

function RightsPicker({ catalog, value, onChange }) {
  const me = getMe().rights;
  const has = (id) => me.full || me.pages.includes(id) || me.actions.includes(id); // o'zida yo'qni bera olmaydi
  const toggle = (kind, id) => onChange({ ...value, [kind]: value[kind].includes(id) ? value[kind].filter((x) => x !== id) : [...value[kind], id] });
  const template = (t) => onChange({ pages: t.pages.filter(has), actions: t.actions.filter(has) });
  const box = (kind, item) => (
    <label key={item.id} className={cx('flex items-start gap-2 text-[13.5px]', !has(item.id) && 'opacity-50')}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]" checked={value[kind].includes(item.id)}
        disabled={!has(item.id)} onChange={() => toggle(kind, item.id)} />
      <span>{item.label}{!has(item.id) && <span className="block text-[12px] text-faint">sizda yo'q — bera olmaysiz</span>}</span>
    </label>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-soft">Tez tanlash:</span>
        {Object.entries(catalog.templates).map(([k, t]) => (
          <Button key={k} type="button" className="px-2.5 py-1 text-[12.5px]" onClick={() => template(t)}>{t.label}</Button>
        ))}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-soft">Qaysi sahifalarni ko'radi</legend>
          <div className="space-y-2">{catalog.pages.map((p) => box('pages', p))}</div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-soft">Nima qila oladi</legend>
          <div className="space-y-2">{catalog.actions.map((a) => box('actions', a))}</div>
          {!value.actions.length && <p className="mt-2 text-[12px] text-faint">Hech biri belgilanmasa — faqat ko'radi, hech narsani o'zgartirmaydi.</p>}
        </fieldset>
      </div>
    </div>
  );
}

function Credentials({ login, password }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(`Panel: ${window.location.origin}\nLogin: ${login}\nParol: ${password}`).then(() => setCopied(true)).catch(() => {});
  };
  return (
    <div className="rounded-lg border border-line p-4">
      <p className="text-[13.5px] font-semibold text-ink">Shu ikkisini xodimga bering</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
        <dt className="text-soft">Login</dt><dd className="font-medium text-ink">{login}</dd>
        <dt className="text-soft">Parol</dt><dd className="font-medium text-ink">{password}</dd>
      </dl>
      <p className="mt-2 text-[12.5px] text-faint">Birinchi kirishda u parolni o'zinikiga almashtiradi — bu parol keyin ishlamaydi.</p>
      <Button type="button" className="mt-3" onClick={copy}>{copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'Nusxa olindi' : 'Nusxa olish'}</Button>
    </div>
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
    did: { rows: h.did, empty: 'Hali panelda hech narsani o\'zgartirmagan.', line: (a) => [ACTION[a.action] || a.action, a.target] },
    logins: { rows: h.logins, empty: 'Hali kirmagan.', line: () => ['Panelga kirdi'] },
    about: { rows: h.about, empty: 'Login ochilgandan beri o\'zgarmagan.', line: (a) => [ACTION[a.action] || a.action, a.who] },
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
      {cur.rows.length ? (
        <ol className="mt-3 divide-y divide-line rounded-lg border border-line">
          {cur.rows.map((a) => {
            const [what, extra] = cur.line(a);
            return (
              <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2 text-[13px]">
                <span className="min-w-0">
                  <span className="text-ink">{what}</span>
                  {extra && <span className="text-soft"> · {extra}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-faint" title={fmtDt(a.at)}>{fmtAgo(a.at)}</span>
              </li>
            );
          })}
        </ol>
      ) : !h.failed && <p className="mt-3 text-[13px] text-faint">{cur.empty}</p>}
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
  const [done, setDone] = useState(null); // { login, password, text }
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

  const create = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/api/users', { method: 'POST', body: JSON.stringify({ ...f, employee_id: f.employee_id || null }) });
      setDone({ login: f.login.trim().toLowerCase(), password: f.password, text: `${emp?.full_name || f.full_name} uchun login ochildi` });
      onSaved();
    });
  };
  const saveRights = (e) => {
    e.preventDefault();
    run(async () => {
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
    setDone({ login: user.login, password: reset, text: `${user.full_name} uchun yangi parol` });
    setReset(null);
    saved();
  });

  const pick = (id) => {
    const e = catalog.employees.find((x) => String(x.id) === id);
    set({ employee_id: id, login: f.login || (e ? suggestLogin(e.full_name) : '') });
  };
  // Admin/rahbarga login faqat to'liq huquqli ochadi (server: canManage)
  const free = catalog.employees.filter((e) => !e.has_login && (me.rights.full || !FULL_ROLES.includes(e.role)));
  // Kartada tugmalar: o'zinikini va (o'zi admin bo'lmasa) admin/rahbarnikini bu yerda o'zgartirib bo'lmaydi
  const locked = !editing ? null
    : user.id === me.id ? "Bu sizning loginingiz — parolni Profil sahifasida almashtirasiz."
      : user.full && !me.rights.full ? "Admin yoki rahbarning loginini faqat admin yoki rahbar o'zgartira oladi." : null;
  const st = editing ? userState(user) : null;

  const header = editing ? (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={user.full_name} size={42} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="user-title" className="font-display text-[16px] font-semibold">{user.full_name}</h2>
          <Status tone={st.tone}>{st.label}</Status>
        </div>
        <p className="mt-0.5 truncate text-[12.5px] text-soft">
          {user.login}{user.employee_role ? ` · ${ROLE[user.employee_role] || user.employee_role}` : " · xodimga bog'lanmagan"}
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
        <button type="button" onClick={close} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>

      {done ? (
        <div className="space-y-4 px-5 py-5">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Check size={18} className="text-good" aria-hidden /> {done.text}</p>
          <Credentials login={done.login} password={done.password} />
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
                <Button type="button" variant="primary" onClick={resetPassword} disabled={busy || reset.length < 8}>{busy ? 'Saqlanmoqda…' : 'Parolni tiklash'}</Button>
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
                <Button type="button" onClick={() => setReset(makePassword())}><KeyRound size={14} aria-hidden /> Parolni tiklash</Button>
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
              <Field label="Xodim" error={err('employee_id')} hint="Ro'yxatda bo'lmagan odam (masalan buxgalter) uchun bo'sh qoldiring va ismini yozing">
                <select value={f.employee_id} onChange={(e) => pick(e.target.value)} className={inputCls(err('employee_id'))}>
                  <option value="">Xodimga bog'lamaslik</option>
                  {free.map((e) => <option key={e.id} value={e.id}>{e.full_name} — {ROLE[e.role] || e.role}</option>)}
                </select>
              </Field>
              {!f.employee_id && (
                <Field label="Ism" error={err('full_name')}>
                  <input value={f.full_name} onChange={(e) => set({ full_name: e.target.value, login: f.login || '' })}
                    onBlur={() => !f.login && set({ login: suggestLogin(f.full_name) })} className={inputCls(err('full_name'))} />
                </Field>
              )}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field label="Login" error={err('login')} hint="Lotin harflari, raqam, nuqta. Masalan: aziz.karimov">
                  <input value={f.login} autoCapitalize="none" spellCheck={false} onChange={(e) => set({ login: e.target.value })} className={inputCls(err('login'))} />
                </Field>
                <Field label="Boshlang'ich parol" error={err('password')} hint="Birinchi kirishda o'zi almashtiradi">
                  <div className="flex gap-2">
                    <input value={f.password} spellCheck={false} onChange={(e) => set({ password: e.target.value })} className={inputCls(err('password'))} />
                    <Button type="button" className="mt-1.5 shrink-0" onClick={() => set({ password: makePassword() })} title="Boshqa parol">
                      <KeyRound size={14} aria-hidden /><span className="sr-only">Boshqa parol</span>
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
      hint="Panelga kirsa, umumiy zaxira parol bilan kiradi — jurnalda kim nima qilgani alohida ko'rinmaydi. Har biriga o'z loginini oching.">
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

export default function Users() {
  const { data, error, loading, reload } = useApi('/api/users');
  const [open, setOpen] = useState(null); // null | { id } (mavjud login) | { preset } (yangi)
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
        <Metric label="Jami loginlar" value={counts.all} sub={`${linked} tasi xodimga bog'langan`} onClick={() => setFilter('all')} />
        <Metric label="Ishlayapti" value={counts.active} sub={`oxirgi 7 kunda ${recent} kishi kirgan`} onClick={() => setFilter('active')} />
        <Metric label="Hali kirmagan" value={counts.waiting} sub="o'z parolini hali qo'ymagan" onClick={() => setFilter('waiting')} />
        <Metric label="O'chirilgan" value={counts.off} sub="bu loginlar bilan kirib bo'lmaydi" onClick={() => setFilter('off')} />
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
