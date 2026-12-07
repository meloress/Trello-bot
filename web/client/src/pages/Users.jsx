import { useEffect, useRef, useState } from 'react';
import { Check, Copy, KeyRound, Power, UserPlus, X } from 'lucide-react';
import { ROLE, api, fmtDt, getMe, useApi } from '../lib';
import { Button, ErrorBox, Loading, PageHeader, Status, cx } from '../components/ui';
import DataTable from '../components/DataTable';
import { Field, Note } from './Employees';

const FULL_ROLES = ['admin', 'supervisor']; // server: access.js — admin va rahbarga hamma narsa ochiq
const inputCls = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');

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

function rightsText(u) {
  if (u.full) return 'Hammasi (admin/rahbar)';
  const p = `${u.pages.length} ta sahifa`;
  return u.actions.length ? `${p}, ${u.actions.length} ta amal` : `${p}, faqat ko'radi`;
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

function UserDialog({ catalog, user, onClose, onSaved }) {
  const ref = useRef(null);
  const editing = Boolean(user);
  const [f, setF] = useState(() => (user
    ? { pages: user.pages, actions: user.actions }
    : { employee_id: '', full_name: '', login: '', password: makePassword(), pages: [], actions: [] }));
  const [error, setError] = useState(null); // { message, field }
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { login, password, text }
  const [reset, setReset] = useState(null); // tiklanayotgan parol
  useEffect(() => { ref.current?.showModal(); }, []);

  const emp = !editing && f.employee_id ? catalog.employees.find((e) => String(e.id) === String(f.employee_id)) : null;
  const full = editing ? user.full : FULL_ROLES.includes(emp?.role);
  const set = (patch) => { setF({ ...f, ...patch }); setError(null); };
  const err = (k) => (error?.field === k ? error.message : null);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (x) { setError({ message: x.message, field: x.field }); } finally { setBusy(false); }
  };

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
      onSaved();
      ref.current.close();
    });
  };
  const toggleActive = () => run(async () => {
    await api(`/api/users/${user.id}`, { method: 'POST', body: JSON.stringify({ is_active: !user.is_active }) });
    onSaved();
    ref.current.close();
  });
  const resetPassword = () => run(async () => {
    await api(`/api/users/${user.id}/password`, { method: 'POST', body: JSON.stringify({ password: reset }) });
    setDone({ login: user.login, password: reset, text: `${user.full_name} uchun yangi parol` });
    onSaved();
  });

  const pick = (id) => {
    const e = catalog.employees.find((x) => String(x.id) === id);
    set({ employee_id: id, login: f.login || (e ? suggestLogin(e.full_name) : '') });
  };
  const free = catalog.employees.filter((e) => !e.has_login);

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="user-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(640px,calc(100vw-32px))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-panel px-5 py-4">
        <div>
          <h2 id="user-title" className="font-display text-[16px] font-semibold">{editing ? user.full_name : 'Yangi login'}</h2>
          <p className="mt-0.5 text-[12.5px] text-soft">{editing ? `Login: ${user.login}${user.employee_name ? ` · xodim: ${user.employee_name}` : ''}` : 'Kim panelga kiradi va nimalarni ko\'radi'}</p>
        </div>
        <button type="button" onClick={() => ref.current.close()} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>

      {done ? (
        <div className="space-y-4 px-5 py-5">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Check size={18} className="text-good" aria-hidden /> {done.text}</p>
          <Credentials login={done.login} password={done.password} />
          <div className="flex justify-end"><Button variant="primary" onClick={() => ref.current.close()}>Tayyor</Button></div>
        </div>
      ) : (
        <form onSubmit={editing ? saveRights : create} noValidate>
          {!editing && (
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
          </div>

          {editing && (
            <div className="space-y-3 border-t border-line px-5 py-4">
              {reset === null ? (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => setReset(makePassword())}><KeyRound size={14} aria-hidden /> Parolni tiklash</Button>
                  <Button type="button" variant={user.is_active ? 'danger' : 'primary'} onClick={toggleActive} disabled={busy}>
                    <Power size={14} aria-hidden /> {user.is_active ? 'Loginni o\'chirish' : 'Loginni yoqish'}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Yangi vaqtinchalik parol" error={err('password')}>
                    <input value={reset} spellCheck={false} onChange={(e) => setReset(e.target.value)} className={inputCls(err('password'))} />
                  </Field>
                  <Button type="button" onClick={() => setReset(null)} disabled={busy}>Bekor</Button>
                  <Button type="button" variant="primary" onClick={resetPassword} disabled={busy || reset.length < 8}>Tiklash</Button>
                </div>
              )}
              <p className="text-[12px] text-faint">
                {user.is_active ? "O'chirilgan login bilan kirib bo'lmaydi; ochiq sessiyalari ham darhol yopiladi. Keyin qayta yoqish mumkin." : 'Bu login hozir o\'chirilgan.'}
              </p>
            </div>
          )}

          {error && !error.field && <p className="px-5 pb-2 text-[13px] text-bad" role="alert">{error.message}</p>}
          <footer className="sticky bottom-0 flex justify-end gap-2 border-t border-line bg-panel px-5 py-3">
            <Button type="button" onClick={() => ref.current.close()}>Bekor qilish</Button>
            {(!editing || !full) && <Button variant="primary" disabled={busy}>{busy ? 'Saqlanmoqda…' : editing ? 'Saqlash' : 'Login ochish'}</Button>}
          </footer>
        </form>
      )}
    </dialog>
  );
}

export default function Users() {
  const { data, error, loading, reload } = useApi('/api/users');
  const [open, setOpen] = useState(null); // null | 'new' | user
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const columns = [
    { key: 'full_name', label: 'Kim', render: (u) => (
      <span><span className="font-medium text-ink">{u.full_name}</span><span className="block text-[12.5px] text-faint">{u.login}</span></span>
    ), csv: (u) => `${u.full_name} (${u.login})` },
    { key: 'employee_name', label: 'Xodim', render: (u) => (u.employee_name ? `${u.employee_name} · ${ROLE[u.employee_role] || u.employee_role}` : <span className="text-faint">bog'lanmagan</span>) },
    { key: 'rights', label: 'Nimalarni ko\'radi', render: rightsText, csv: rightsText, sort: (u) => (u.full ? 100 : u.pages.length + u.actions.length) },
    { key: 'is_active', label: 'Holat', render: (u) => (!u.is_active || u.employee_active === false
      ? <Status tone="bad">{u.employee_active === false ? 'Xodim bo\'shagan' : "O'chirilgan"}</Status>
      : u.must_change_password ? <Status tone="warn">Hali kirmagan</Status> : <Status tone="good">Ishlayapti</Status>),
    csv: (u) => (u.is_active ? 'faol' : "o'chirilgan") },
    { key: 'last_login_at', label: 'Oxirgi kirish', render: (u) => (u.last_login_at ? fmtDt(u.last_login_at) : '—'), sort: (u) => u.last_login_at || '' },
  ];

  return (
    <div>
      <PageHeader
        title="Panelga kirish"
        sub="Kim panelga kira oladi, nimalarni ko'radi va nima qila oladi"
        actions={<Button variant="primary" onClick={() => setOpen('new')}><UserPlus size={15} aria-hidden /> Login ochish</Button>}
      />
      <DataTable
        columns={columns}
        rows={data.users}
        exportName="panel-loginlar"
        onRowClick={(u) => setOpen(u)}
        empty="Hali hech kimga login ochilmagan. «Login ochish» tugmasini bosing."
      />
      {open && <UserDialog catalog={data} user={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={reload} />}
    </div>
  );
}
