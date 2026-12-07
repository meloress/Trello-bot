import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Building2, ClipboardCheck, Gauge, LogOut, Menu, Moon, PackageCheck, ShieldAlert, Sun, Users, Workflow, ListTodo, X,
} from 'lucide-react';
import './index.css';
import { PRESETS, api, presetRange, useRoute } from './lib';
import { Segmented, cx } from './components/ui';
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

const NAV = [
  { id: 'overview', label: 'Umumiy holat', icon: Gauge, page: Overview },
  { id: 'orders', label: 'Zakaz bosqichlari', icon: Workflow, page: Orders },
  { id: 'employees', label: 'Xodimlar', icon: Users, page: Employees },
  { id: 'departments', label: "Bo'limlar", icon: Building2, page: Departments },
  { id: 'tasks', label: 'Vazifalar', icon: ListTodo, page: Tasks },
  { id: 'checklist', label: 'Checklist', icon: ClipboardCheck, page: Checklist },
  { id: 'packing', label: 'Upakovka', icon: PackageCheck, page: Packing },
  { id: 'claims', label: "Montaj da'volari", icon: ShieldAlert, page: Claims },
];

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
  const flip = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* bo'sh */ }
    setDark(!dark);
  };
  return (
    <button onClick={flip} aria-label={dark ? 'Yorug\' rejim' : "Qorong'i rejim"} className="rounded-lg p-2 text-rail-soft hover:bg-white/5 hover:text-rail-ink">
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function PeriodPicker({ period, setPeriod }) {
  const [custom, setCustom] = useState(period.preset === 'custom');
  const pick = (id) => {
    if (id === 'custom') return setCustom(true);
    setCustom(false);
    setPeriod({ preset: id, ...presetRange(id) });
  };
  const date = (key) => (e) => e.target.value && setPeriod({ ...period, preset: 'custom', [key]: e.target.value });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented
        label="Davr"
        options={[...PRESETS, { id: 'custom', label: 'Oraliq' }]}
        value={custom ? 'custom' : period.preset}
        onChange={pick}
      />
      {custom && (
        <div className="flex items-center gap-1.5 text-[13px] text-soft">
          <input type="date" value={period.from} max={period.to} onChange={date('from')} aria-label="Boshlanish" className="rounded-lg border border-line bg-panel px-2 py-1 text-ink" />
          –
          <input type="date" value={period.to} min={period.from} onChange={date('to')} aria-label="Tugash" className="rounded-lg border border-line bg-panel px-2 py-1 text-ink" />
        </div>
      )}
    </div>
  );
}

function App() {
  const [authed, setAuthed] = useState(null);
  const [period, setPeriodState] = useState(storedPeriod);
  const [menu, setMenu] = useState(false);
  const route = useRoute();

  useEffect(() => {
    api('/api/session').then(() => setAuthed(true)).catch(() => setAuthed(false));
    const off = () => setAuthed((a) => (a === true ? 'expired' : false)); // ishlab turganda 401 = sessiya tugadi
    window.addEventListener('unauthorized', off);
    return () => window.removeEventListener('unauthorized', off);
  }, []);
  useEffect(() => setMenu(false), [route.join('/')]);

  const setPeriod = (p) => {
    setPeriodState(p);
    try { localStorage.setItem('period', JSON.stringify(p)); } catch (e) { /* bo'sh */ }
  };

  if (authed === null) return null;
  if (authed !== true) return <Login expired={authed === 'expired'} onDone={() => setAuthed(true)} />;

  const [pageId = 'overview', param] = route;
  const item = NAV.find((n) => n.id === pageId) || NAV[0];
  const Page = pageId === 'employees' && param ? EmployeeDetail : item.page;
  const logout = async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    setAuthed(false);
  };

  return (
    <div className="min-h-screen lg:pl-[248px]">
      {/* Chap menyu (katta ekran) / tortma (telefon) */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col bg-rail text-rail-ink transition-transform lg:translate-x-0',
          menu ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex items-center justify-between px-5 pb-4 pt-5">
          <div>
            <p className="font-display text-[17px] font-semibold tracking-tight">Melores</p>
            <p className="text-[12.5px] text-rail-soft">Ishlab chiqarish nazorati</p>
          </div>
          <button className="rounded-lg p-1.5 text-rail-soft lg:hidden" onClick={() => setMenu(false)} aria-label="Menyuni yopish">
            <X size={18} />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {NAV.map((n) => {
            const active = n.id === item.id;
            return (
              <a
                key={n.id}
                href={`#/${n.id}`}
                aria-current={active ? 'page' : undefined}
                className={cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition-colors',
                  active ? 'bg-white/10 font-medium text-rail-ink' : 'text-rail-soft hover:bg-white/5 hover:text-rail-ink'
                )}
              >
                <n.icon size={17} aria-hidden className={active ? 'text-brand' : ''} />
                {n.label}
              </a>
            );
          })}
        </nav>
        <div className="flex items-center justify-between border-t border-white/10 px-3 py-3">
          <button onClick={logout} className="flex items-center gap-2 rounded-lg px-3 py-2 text-[13.5px] text-rail-soft hover:bg-white/5 hover:text-rail-ink">
            <LogOut size={16} aria-hidden /> Chiqish
          </button>
          <ThemeToggle />
        </div>
      </aside>
      {menu && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setMenu(false)} aria-hidden />}

      <header className="sticky top-0 z-20 border-b border-line bg-canvas/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <button className="rounded-lg border border-line bg-panel p-1.5 lg:hidden" onClick={() => setMenu(true)} aria-label="Menyu">
            <Menu size={18} />
          </button>
          <span className="text-[14px] font-medium text-ink lg:hidden">{item.label}</span>
          <div className="w-full min-w-0 sm:ml-auto sm:w-auto">
            <PeriodPicker period={period} setPeriod={setPeriod} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        <Page period={period} param={param} />
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
