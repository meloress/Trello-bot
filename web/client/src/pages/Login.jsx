import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ClipboardCheck, Clock, KeyRound, ListTodo, Loader2, Workflow } from 'lucide-react';
import { api, fmtWait } from '../lib';
import { PasswordInput, cx } from '../components/ui';

const SOURCES = [
  { icon: Workflow, name: 'Trello', text: "zakaz bosqichlari: kim qaysi bosqichda, rejadan qancha orqada" },
  { icon: ClipboardCheck, name: 'Checklist', text: "kunlik savollarga kim vaqtida javob beryapti" },
  { icon: ListTodo, name: 'Vazifa', text: "topshiriqlar, kechikishlar va montaj da'volari" },
];

export default function Login({ onDone, expired }) {
  const input = useRef(null);
  const [login, setLogin] = useState(() => { try { return localStorage.getItem('lastLogin') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState(null); // { message, left }
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  const locked = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  useEffect(() => {
    if (!lockedUntil) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lockedUntil]);
  useEffect(() => {
    if (lockedUntil && !locked) { setLockedUntil(0); setError(null); input.current?.focus(); }
  }, [locked, lockedUntil]);

  const submit = async (e) => {
    e.preventDefault();
    if (!login.trim() || !password || locked) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: login.trim(), password }) });
      try { localStorage.setItem('lastLogin', login.trim().toLowerCase()); } catch (e2) { /* bo'sh */ }
      onDone(res.user);
    } catch (err) {
      if (err.status === 429) {
        setLockedUntil(Date.now() + (err.data?.retry_after || 60) * 1000);
        setNow(Date.now());
      }
      setError({ message: err.message, left: err.data?.attempts_left });
      setPassword('');
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  };
  const invalid = Boolean(error) && !locked;

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col justify-between bg-rail p-12 text-rail-ink lg:flex">
        <div>
          <p className="font-display text-[19px] font-semibold">Melores</p>
          <p className="text-[13px] text-rail-soft">Ishlab chiqarish nazorati</p>
        </div>
        <div>
          <h2 className="font-display text-[40px] font-semibold leading-[1.1] tracking-tight">
            Har bir zakaz,<br />har bir bosqich,<br />har bir xodim.
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-rail-soft">
            Uchta bot yozgan ma'lumot bitta joyda — kim qayerda kechikyapti va nega.
          </p>
          <ul className="mt-8 max-w-md space-y-3.5">
            {SOURCES.map(({ icon: Icon, name, text }) => (
              <li key={name} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5">
                  <Icon size={16} aria-hidden />
                </span>
                <p className="text-[14px] leading-snug">
                  <span className="font-medium">{name}</span>
                  <span className="text-rail-soft"> — {text}</span>
                </p>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[12.5px] text-rail-soft">Faqat o'qish uchun: ma'lumotni botlar yozadi, panel ko'rsatadi.</p>
      </aside>

      <main className="flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <p className="font-display text-[19px] font-semibold text-ink">Melores</p>
            <p className="text-[13px] text-soft">Ishlab chiqarish nazorati</p>
          </div>

          <h1 className="font-display text-[24px] font-semibold tracking-tight text-ink">Panelga kirish</h1>
          <p className="mt-1 text-[14px] text-soft">Sizga berilgan login va parolni yozing.</p>

          {expired && !error && (
            <p className="mt-5 flex gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[13px] text-soft" role="status">
              <Clock size={16} className="mt-px shrink-0 text-faint" aria-hidden />
              Sessiya muddati tugadi. Davom etish uchun qayta kiring — ochiq sahifangiz saqlanadi.
            </p>
          )}

          <form onSubmit={submit} className="mt-6" noValidate>
            <label className="block text-[13px] font-medium text-soft" htmlFor="login">Login</label>
            <input
              id="login"
              autoFocus={!login}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={login}
              disabled={Boolean(locked)}
              onChange={(e) => { setLogin(e.target.value); if (!locked) setError(null); }}
              className="mt-1.5 w-full rounded-lg border border-line bg-panel px-3 py-2.5 text-[15px] text-ink focus:border-brand focus:outline-none disabled:opacity-60"
            />
            <div className="mt-4 flex items-baseline justify-between gap-3">
              <label className="block text-[13px] font-medium text-soft" htmlFor="pw">Parol</label>
              <button type="button" onClick={() => setForgot(!forgot)} aria-expanded={forgot} aria-controls="forgot"
                className="text-[12.5px] text-soft underline decoration-line underline-offset-2 hover:text-ink">
                Parolni unutdingizmi?
              </button>
            </div>
            {forgot && (
              <div id="forgot" className="mt-2 flex gap-2.5 rounded-lg bg-sunken px-3 py-2.5 text-[13px] leading-relaxed text-soft">
                <KeyRound size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                <p>
                  Adminga ayting — u «Panelga kirish» sahifasida parolingizni tiklab, yangi vaqtinchalik parol beradi.
                  Shu parol bilan kirasiz va o'zingizga yangisini qo'yasiz.
                </p>
              </div>
            )}
            <PasswordInput
              ref={input}
              id="pw"
              wrapClassName="mt-1.5"
              autoFocus={Boolean(login)}
              autoComplete="current-password"
              value={password}
              disabled={Boolean(locked)}
              onChange={(e) => { setPassword(e.target.value); if (!locked) setError(null); }}
              onCaps={setCaps}
              aria-invalid={invalid}
              aria-describedby="pw-msg"
              className={cx('w-full rounded-lg border bg-panel py-2.5 pl-3 text-[15px] text-ink focus:outline-none disabled:opacity-60',
                invalid ? 'border-bad focus:border-bad' : 'border-line focus:border-brand')}
            />

            <div id="pw-msg" className="min-h-[22px] space-y-1 pt-1.5 text-[13px]" aria-live="polite">
              {locked ? (
                <p className="flex items-center gap-1.5 text-bad" role="alert">
                  <AlertTriangle size={14} className="shrink-0" aria-hidden />
                  {/* sanoq har soniya o'zgaradi — ekran o'quvchi uni har soniya o'qimasin */}
                  <span>
                    Juda ko'p noto'g'ri urinish. <span aria-hidden>Yana <b className="font-semibold tabular-nums">{fmtWait(locked)}</b> kuting.</span>
                    <span className="sr-only">Bir necha daqiqadan keyin qayta urinib ko'ring.</span>
                  </span>
                </p>
              ) : error ? (
                <p className="text-bad" role="alert">
                  {error.message}{error.left > 0 && error.left <= 3 && `. Yana ${error.left} ta urinish qoldi`}
                </p>
              ) : null}
              {caps && !locked && (
                <p className="flex items-center gap-1.5 text-warn">
                  <AlertTriangle size={14} className="shrink-0" aria-hidden /> Caps Lock yoqilgan — harflar katta bo'lib yozilyapti
                </p>
              )}
            </div>

            <button
              disabled={busy || !login.trim() || !password || Boolean(locked)}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-brand py-2.5 text-[15px] font-medium text-brand-ink hover:bg-brand/90 disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {busy ? 'Tekshirilmoqda…' : locked ? 'Biroz kuting' : 'Kirish'}
            </button>
          </form>

          <p className="mt-6 text-[12.5px] leading-relaxed text-faint">
            Kirgandan keyin bu brauzerda 12 soat parol qayta so'ralmaydi. Begona kompyuter yoki telefonda ishlagach, menyudagi «Chiqish» tugmasini bosing.
          </p>
        </div>
      </main>
    </div>
  );
}
