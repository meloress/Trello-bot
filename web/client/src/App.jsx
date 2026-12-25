import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Building2, CircleUser, ClipboardCheck, Gauge, History, KeyRound, Lock, LogOut, Menu, Moon, Package, PackageCheck, RefreshCw, Search, ShieldAlert, SlidersHorizontal, Sun, UserRound, Users, Workflow, ListTodo, X,
} from 'lucide-react';
import { MONTHS, PRESETS, api, can, currentUser, loadFaces, onSudo, presetRange, qs, setMe, tashkentToday, useRoute, warmUp } from './lib';
import { askSudo } from './components/SudoDialog';
import Palette from './components/Palette';
import { OrderDialog } from './components/Orders';
import { Segmented, cx, installTilt } from './components/ui';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Employees from './pages/Employees';
import EmployeeDetail from './pages/EmployeeDetail';
import Departments from './pages/Departments';
import Orders from './pages/Orders';
import Tasks from './pages/Tasks';
import Checklist from './pages/Checklist';
import Claims from './pages/Claims';
import Packing from './pages/Packing';
import Profile from './pages/Profile';
import MyPage from './pages/MyPage';
import UsersPage from './pages/Users';
import Audit from './pages/Audit';
import Settings from './pages/Settings';
import ChangePassword from './pages/ChangePassword';
import { Avatar } from './pages/Employees';

// Guruhlar: zakaz oqimi va odamlar. `badge` — /api/a/badges kaliti va uning ma'nosi (menyuda son + izoh).
const GROUPS = [
  // Loginga bog'langan xodimning o'z sahifasi (ishchi logini faqat shuni ko'radi); bosh sahifa bo'lmaydi, agar boshqasi ochiq bo'lsa
  { label: 'Shaxsiy', items: [{ id: 'me', label: 'Mening sahifam', icon: UserRound, page: MyPage, self: true }] },
  {
    label: 'Ishlab chiqarish',
    items: [
      { id: 'overview', label: 'Umumiy holat', icon: Gauge, page: Overview, scoped: true },
      { id: 'orders', label: 'Zakaz bosqichlari', icon: Workflow, page: Orders, scoped: true, badge: ['orders', "ta zakaz kechikmoqda: topshirish muddati o'tgan yoki bosqich rejadan chiqqan"] },
      { id: 'departments', label: "Bo'limlar", icon: Building2, page: Departments, scoped: true },
      // TZ §1: ikki alohida bo'lim; ikkalasi bitta 'packing' huquqi bilan ochiladi (allowed: n.right || n.id)
      { id: 'packing', label: 'Fasad upakovka', icon: PackageCheck, page: Packing, props: { kind: 'fasad' }, scoped: true, badge: ['packing_fasad', 'ta fasad zakaz upakovkada kechikmoqda'] },
      { id: 'packing-korpus', right: 'packing', label: 'Korpus upakovka', icon: Package, page: Packing, props: { kind: 'korpus' }, scoped: true, badge: ['packing_korpus', 'ta korpus zakaz upakovkada kechikmoqda'] },
      { id: 'claims', label: "Montaj da'volari", icon: ShieldAlert, page: Claims, scoped: true, badge: ['claims', "ta da'vo qaror kutmoqda"] },
    ],
  },
  {
    label: 'Odamlar',
    items: [
      { id: 'employees', label: 'Xodimlar', icon: Users, page: Employees },
      { id: 'tasks', label: 'Vazifalar', icon: ListTodo, page: Tasks, badge: ['tasks', "ta vazifa e'tibor kutmoqda"] },
      { id: 'checklist', label: 'Checklist', icon: ClipboardCheck, page: Checklist },
    ],
  },
  {
    label: 'Boshqaruv',
    items: [
      { id: 'users', label: 'Panelga kirish', icon: KeyRound, page: UsersPage, right: 'users.manage', noPeriod: true },
      { id: 'settings', label: 'Sozlamalar', icon: SlidersHorizontal, page: Settings, right: 'settings.manage', noPeriod: true },
      { id: 'audit', label: 'Kim nima qildi', icon: History, page: Audit, right: 'users.manage' },
    ],
  },
];
const NAV = GROUPS.flatMap((g) => g.items);
// scoped: sotuvchi kirganda sukut bo'yicha faqat o'z zakazlari (server: src/seller.js), tepada «Hammasi»ga o'tadi
const SCOPES = [{ id: 'mine', label: 'Mening zakazlarim' }, { id: 'all', label: 'Hammasi' }];
const PROFILE = { id: 'profile', label: 'Profil', icon: CircleUser, page: Profile, noPeriod: true }; // noPeriod: davrga bog'liq emas — tanlagich ko'rinmaydi
// Telefon pastki menyusi: avval shular (ruxsati borlari), yetmasa — menyu tartibidagi keyingisi
const TABS = ['overview', 'orders', 'employees', 'tasks', 'packing'];
const TAB_LABEL = { overview: 'Holat', orders: 'Zakazlar', packing: 'Fasad', 'packing-korpus': 'Korpus', me: 'Sahifam', claims: "Da'volar", audit: 'Tarix', users: 'Loginlar' };
const tabRank = (n) => (TABS.includes(n.id) ? TABS.indexOf(n.id) : TABS.length);
const allowed = (n) => n === PROFILE || (n.self ? Boolean(currentUser()?.employee_id) : can(n.right || n.id)); // server ham tekshiradi — bu faqat menyu

/** Yopiq sahifa: qaysi sahifa, kimdan so'rash (users.manage borlar), hozir nimalar ochiq. */
function NoAccess({ page, open }) {
  const [admins, setAdmins] = useState(null);
  useEffect(() => { api('/api/me/admins').then((r) => setAdmins(r.admins)).catch(() => setAdmins([])); }, []);
  const who = admins?.length
    ? <>Ochib berishni so'rang: <b className="font-medium text-ink">{admins.join(', ')}</b>. {admins.length > 1 ? 'Ular' : 'U'} «Panelga kirish» sahifasida ruxsat beradi.</>
    : <>Kerak bo'lsa, adminga ayting — u «Panelga kirish» sahifasida ruxsat beradi.</>;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sunken">
        <Lock size={22} className="text-soft" aria-hidden />
      </span>
      <h1 className="mt-4 font-display text-[19px] font-semibold tracking-tight text-ink">«{page.label}» sahifasi sizga yopiq</h1>
      <p className="mt-2 min-h-[42px] text-[14px] leading-relaxed text-soft">{admins && who}</p>
      <div className="mt-6 w-full border-t border-line pt-5">
        {open.length ? (
          <>
            <p className="text-[13px] text-soft">Sizga ochiq sahifalar:</p>
            <div className="mt-2.5 flex flex-wrap justify-center gap-2">
              {open.map((n) => (
                <a key={n.id} href={`#/${n.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-[13.5px] text-ink hover:border-brand hover:text-brand">
                  <n.icon size={15} aria-hidden /> {n.label}
                </a>
              ))}
            </div>
          </>
        ) : (
          <p className="text-[13px] text-soft">Sizga hozircha birorta sahifa ochilmagan.</p>
        )}
        <a href="#/profile" className="mt-4 inline-block text-[13px] text-soft underline underline-offset-2 hover:text-ink">
          Menga nima ruxsat berilganini ko'rish
        </a>
      </div>
    </div>
  );
}

/** "1–7 dekabr 2026 · 7 kun" — tanlangan davr so'z bilan (tugmalar sanani aytmaydi). */
function rangeText({ from, to }) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3) + 1;
  const head = fy !== ty ? `${fd} ${MONTHS[fm - 1]} ${fy} – ` : fm !== tm ? `${fd} ${MONTHS[fm - 1]} – ` : from === to ? '' : `${fd}–`;
  return `${head}${td} ${MONTHS[tm - 1]} ${ty} · ${days} kun`;
}

function storedPeriod() {
  try {
    const p = JSON.parse(localStorage.getItem('period') || 'null');
    if (p?.preset && p.preset !== 'custom') return { preset: p.preset, ...presetRange(p.preset) };
    if (p?.from && p?.to) return p;
  } catch (e) { /* bo'sh */ }
  return { preset: 'month', ...presetRange('month') };
}

function ThemeToggle() {
  const [dark, setDark] = useState(() =>
    document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  // Yangi rang tugma turgan joydan doira bo'lib butun ekranga yoyiladi (View Transitions; yo'q brauzerda — darhol)
  const flip = (e) => {
    const next = dark ? 'light' : 'dark';
    const apply = () => {
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem('theme', next); } catch (err) { /* bo'sh */ }
      setDark(!dark);
    };
    const root = document.documentElement;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    root.style.setProperty('--vt-x', `${x}px`);
    root.style.setProperty('--vt-y', `${y}px`);
    root.style.setProperty('--vt-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    root.classList.add('vt-theme');
    document.startViewTransition(() => flushSync(apply)).finished.finally(() => root.classList.remove('vt-theme'));
  };
  return (
    <button onClick={flip} aria-label={dark ? 'Yorug\' rejim' : "Qorong'i rejim"} className="rounded-lg p-2 text-rail-soft hover:bg-white/5 hover:text-rail-ink">
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function PeriodPicker({ period, setPeriod }) {
  const [custom, setCustom] = useState(period.preset === 'custom');
  const today = tashkentToday();
  const pick = (id) => {
    if (id === 'custom') return setCustom(true);
    setCustom(false);
    setPeriod({ preset: id, ...presetRange(id) });
  };
  const date = (key) => (e) => e.target.value && setPeriod({ ...period, preset: 'custom', [key]: e.target.value });
  const options = [...PRESETS, { id: 'custom', label: 'Oraliq' }];
  const value = custom ? 'custom' : period.preset;
  const field = 'rounded-lg border border-line bg-panel px-2 py-1.5 text-[13px] text-ink focus:border-brand focus:outline-none';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="hidden md:block">
        <Segmented label="Davr" options={options} value={value} onChange={pick} />
      </div>
      <select aria-label="Davr" value={value} onChange={(e) => pick(e.target.value)} className={cx(field, 'md:hidden')}>
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      {custom && (
        <div className="flex items-center gap-1.5 text-[13px] text-soft">
          <input type="date" value={period.from} max={period.to} onChange={date('from')} aria-label="Boshlanish" className={field} />
          –
          <input type="date" value={period.to} min={period.from} max={today} onChange={date('to')} aria-label="Tugash" className={field} />
        </div>
      )}
    </div>
  );
}

/** "Xayrli tong" — Toshkent soati bo'yicha (UTC+5). */
function greeting() {
  const h = (new Date().getUTCHours() + 5) % 24;
  return h >= 5 && h < 11 ? 'Xayrli tong' : h >= 11 && h < 17 ? 'Xayrli kun' : h >= 17 && h < 22 ? 'Xayrli kech' : 'Salom';
}

function Badge({ n, text }) {
  if (!n) return null;
  return (
    <span title={`${n} ${text}`} className="ui-ping relative ml-auto min-w-[20px] rounded-full bg-bad px-1.5 py-px text-center text-[11.5px] font-semibold tabular-nums text-white">
      {n > 99 ? '99+' : n}
      <span className="sr-only"> {text}</span>
    </span>
  );
}

onSudo(askSudo);

/** Kirish animatsiyasi ketayotganda bosh sahifa ma'lumotini oldindan so'raydi — panel bo'sh kartalarsiz ochiladi. */
export function warm(user) {
  setMe(user);
  const page = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  if ((!page || page === 'overview') && !user.must_change_password && can('overview')) warmUp(`/api/a/overview?${qs(storedPeriod())}`);
}

/** `first` — kirgan foydalanuvchi (main.jsx sessiyani tekshirib bo'lgan). */
export default function App({ first }) {
  const [authed, setAuthedState] = useState(true); // true | false | 'expired'
  const [user, setUser] = useState(first);
  const setAuthed = (v, u) => { if (u !== undefined) { setMe(u); setUser(u); } setAuthedState(v); };
  // Shu oynada boshqa odam kirishi mumkin: oldingisining tanlovi, ochiq zakazi va menyu sonlari unga ko'rinmasin
  const entered = (u) => { setScope('mine'); setFound(null); setSearch(false); setBadges({}); setAuthed(true, u); };
  const [period, setPeriodState] = useState(storedPeriod);
  const [menu, setMenu] = useState(false);
  const [badges, setBadges] = useState({});
  const [tick, setTick] = useState(0); // "Yangilash": sahifani qayta yuklaydi
  const [scope, setScope] = useState('mine'); // sotuvchi uchun; har kirishda yana "meniki"dan boshlanadi
  const [search, setSearch] = useState(false); // Ctrl+K oynasi
  const [found, setFound] = useState(null); // qidiruvdan ochilgan zakaz
  const route = useRoute();
  const pagePeriod = useMemo(() => (user?.seller?.length ? { ...period, scope } : period), [period, scope, user]);

  useEffect(() => {
    const off = () => setAuthedState((a) => (a === true ? 'expired' : false)); // ishlab turganda 401 = sessiya tugadi
    window.addEventListener('unauthorized', off);
    return () => window.removeEventListener('unauthorized', off);
  }, []);
  useEffect(() => setMenu(false), [route.join('/')]);

  const loadBadges = useCallback(() => api(`/api/a/badges${scope === 'all' ? '?scope=all' : ''}`).then(setBadges).catch(() => {}), [scope]);
  useEffect(() => {
    if (authed !== true || !user || user.must_change_password) return undefined;
    loadBadges();
    const t = setInterval(() => document.hidden || loadBadges(), 5 * 60e3);
    return () => clearInterval(t);
  }, [authed, user, loadBadges]);

  useEffect(() => { if (authed === true && user && !user.must_change_password) loadFaces(); }, [authed, user?.id, user?.must_change_password]);

  // Panel kunlab ochiq turadi: yarim tundan keyin «Bu oy», «7 kun» yangi kunni ham olsin
  useEffect(() => {
    const roll = () => setPeriodState((p) => {
      if (p.preset === 'custom') return p;
      const r = presetRange(p.preset);
      return r.from === p.from && r.to === p.to ? p : { preset: p.preset, ...r };
    });
    const t = setInterval(roll, 60e3);
    document.addEventListener('visibilitychange', roll);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', roll); };
  }, []);

  // Ctrl+K / Cmd+K — qidiruv (e.code: kirill klaviaturada ham ishlaydi). Ochiq oyna ustiga chiqmaydi.
  useEffect(() => {
    if (authed !== true || !user || user.must_change_password) return undefined;
    const key = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyK') return;
      e.preventDefault();
      if (!document.querySelector('dialog[open]')) setSearch(true);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [authed, user]);

  // Telefon menyusi: Esc yopadi, orqadagi sahifa aylanmaydi.
  useEffect(() => {
    if (!menu) return undefined;
    const esc = (e) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [menu]);

  const visible = user ? NAV.filter(allowed) : [];
  const home = visible.find((n) => !n.self) || visible[0] || PROFILE; // birinchi ruxsatli sahifa; faqat o'zi bo'lsa — Mening sahifam; hech biri — Profil
  const [pageId = home.id, param] = route;
  const item = pageId === 'profile' ? PROFILE : NAV.find((n) => n.id === pageId) || home;
  const permitted = user && allowed(item);
  useEffect(() => {
    document.title = authed === true ? `${pageId === 'employees' && param ? 'Xodim' : item.label} · Melores` : 'Melores';
  }, [authed, item, pageId, param]);

  const setPeriod = (p) => {
    setPeriodState(p);
    try { localStorage.setItem('period', JSON.stringify(p)); } catch (e) { /* bo'sh */ }
  };

  if (authed !== true) return <Login expired={authed === 'expired'} preload={(u) => u && warm(u)} onDone={entered} />;
  const relogin = () => api('/api/session').then((r) => setAuthed(true, r.user)).catch(() => setAuthed(false));
  const refreshMe = () => api('/api/session').then((r) => setAuthed(true, r.user)).catch(() => {}); // profilda ism/rasm almashdi
  const signOut = async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    setAuthed(false, null);
  };
  if (user.must_change_password) return <ChangePassword user={user} onDone={relogin} onLogout={signOut} />;

  const Page = !permitted ? null : pageId === 'employees' && param ? EmployeeDetail : item.page;
  const noPeriod = item.noPeriod || !Page; // yopiq sahifada davr tanlash ma'nosiz
  const showScope = Boolean(Page && item.scoped && user.seller?.length);
  const tabs = [...visible].sort((a, b) => tabRank(a) - tabRank(b)).slice(0, 3);
  const refresh = () => { setTick((t) => t + 1); loadBadges(); };

  return (
    <div className="isolate min-h-screen pb-[calc(64px+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-[248px]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-panel focus:px-3 focus:py-2 focus:text-ink">
        Asosiy qismga o'tish
      </a>
      {/* Chap menyu (katta ekran) / tortma (telefon) */}
      <aside
        aria-label="Bo'limlar"
        className={cx(
          'app-rail fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-rail text-rail-ink transition-transform duration-300 ease-out lg:translate-x-0',
          menu ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center justify-between px-5 pb-4 pt-5">
          <a href={`#/${home.id}`} className="flex items-center gap-3">
            <img src="/mark-white.png" alt="" className="rail-mark h-9 w-auto" draggable={false} />
            <span>
              <span className="block font-display text-[17px] font-semibold leading-tight tracking-tight">Melores</span>
              <span className="block text-[12px] text-rail-soft">Ishlab chiqarish nazorati</span>
            </span>
          </a>
          <button className="rounded-lg p-2.5 text-rail-soft lg:hidden" onClick={() => setMenu(false)} aria-label="Menyuni yopish">
            <X size={18} />
          </button>
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          {GROUPS.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length).map((g) => (
            <div key={g.label}>
              <p className="px-3 pb-1.5 text-[12px] font-medium text-rail-soft/80">{g.label}</p>
              <div className="space-y-0.5">
                {g.items.map((n) => {
                  const active = n.id === item.id;
                  return (
                    <a
                      key={n.id}
                      href={`#/${n.id}`}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'group relative isolate flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition-colors',
                        active ? 'font-medium text-rail-ink' : 'text-rail-soft hover:bg-white/5 hover:text-rail-ink'
                      )}
                    >
                      {/* Tanlangan joy foni: sahifa almashganda yangi joyga sirpanib o'tadi (view-transition-name) */}
                      {active && <span aria-hidden className="nav-pill absolute inset-0 -z-10 rounded-lg" />}
                      <n.icon size={17} aria-hidden className={cx('transition-transform duration-200 group-hover:translate-x-0.5', active && 'rail-accent')} />
                      {n.label}
                      {n.badge && <Badge n={badges[n.badge[0]]} text={n.badge[1]} />}
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="rail-user mx-3 mb-3 rounded-xl p-1.5">
          <a href="#/profile" aria-current={pageId === 'profile' ? 'page' : undefined}
            className={cx('flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-white/5', pageId === 'profile' && 'bg-white/10')}>
            <Avatar name={user.full_name} size={34} className="rail-av" />
            <span className="min-w-0">
              <span className="block truncate text-[13.5px] font-medium text-rail-ink">{user.display_name || user.full_name}</span>
              <span className="block truncate text-[12px] text-rail-soft">Profil · {user.login}</span>
            </span>
          </a>
          <div className="mt-0.5 flex items-center justify-between border-t border-white/[.07] pt-0.5">
            <button onClick={signOut} className="flex items-center gap-2 rounded-lg px-3 py-2 text-[13.5px] text-rail-soft hover:bg-white/5 hover:text-rail-ink">
              <LogOut size={16} aria-hidden /> Chiqish
            </button>
            <ThemeToggle />
          </div>
        </div>
      </aside>
      {menu && <div className="ui-fade fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setMenu(false)} aria-hidden />}

      <header className="app-header sticky top-0 z-20 border-b border-line bg-canvas/85 backdrop-blur-md backdrop-saturate-150">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="flex items-center gap-2 truncate text-[14px] font-medium text-ink lg:hidden">
              <img src="/mark-red.png" alt="" className="h-5 w-auto shrink-0" draggable={false} />{item.label}
            </p>
            <p className="hidden truncate text-[14px] font-medium text-ink lg:block">{greeting()}, {user.display_name || user.full_name}</p>
            {!noPeriod && <p className="truncate text-[12.5px] text-soft">{rangeText(period)}</p>}
          </div>
          {/* Telefonda davr tanlash ikkinchi qatorga tushadi — sarlavha siqilmasin */}
          {!noPeriod && (
            <div className="order-last w-full md:order-none md:ml-auto md:w-auto">
              <div className="flex flex-wrap items-center gap-2">
                {showScope && <Segmented label="Qaysi zakazlar" options={SCOPES} value={scope} onChange={setScope} />}
                <PeriodPicker period={period} setPeriod={setPeriod} />
              </div>
            </div>
          )}
          <div className={cx('flex items-center gap-2', noPeriod && 'ml-auto')}>
            <button onClick={() => setSearch(true)} title="Qidirish (Ctrl K)" aria-label="Qidirish" className="hidden items-center gap-2 rounded-lg border border-line bg-panel py-1.5 pl-2.5 pr-2 text-[13px] text-soft hover:border-brand/50 hover:text-ink lg:flex">
              <Search size={15} aria-hidden /> <span className="hidden xl:inline">Qidirish</span> <kbd className="hidden rounded bg-sunken px-1.5 py-0.5 font-sans text-[11.5px] text-soft xl:inline">Ctrl K</kbd>
            </button>
            <button onClick={refresh} title="Ma'lumotni yangilash" aria-label="Ma'lumotni yangilash"
              className="rounded-lg border border-line bg-panel p-2.5 text-soft hover:text-ink lg:p-1.5">
              <RefreshCw size={16} />
            </button>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
          {Page ? <Page key={`${pageId}/${param}/${tick}`} {...item.props} period={pagePeriod} param={param} onLoggedOut={() => setAuthed(false, null)} onProfile={refreshMe} />
            : <NoAccess key={`${pageId}/${tick}`} page={item} open={visible} />}
      </main>

      {/* Telefon: asosiy sahifalar bosh barmoq ostida; qolgani «Menyu»da */}
      <nav aria-label="Tezkor menyu" className="tabbar lg:hidden">
        {tabs.map((n) => (
          <a key={n.id} href={`#/${n.id}`} aria-current={n.id === item.id ? 'page' : undefined}>
            <span className="relative"><n.icon size={21} aria-hidden />{n.badge && badges[n.badge[0]] > 0 && <i aria-hidden />}</span>{TAB_LABEL[n.id] || n.label}
          </a>
        ))}
        <button onClick={() => setSearch(true)}><Search size={21} aria-hidden />Qidirish</button>
        <button onClick={() => setMenu(true)} aria-expanded={menu}>
          <span className="relative"><Menu size={21} aria-hidden />{visible.some((n) => !tabs.includes(n) && n.badge && badges[n.badge[0]] > 0) && <i aria-hidden />}</span>Menyu
        </button>
      </nav>
      {search && <Palette pages={visible} period={pagePeriod} onClose={() => setSearch(false)} onOrder={setFound} />}
      <OrderDialog order={found} onClose={() => setFound(null)} />
    </div>
  );
}

installTilt();
