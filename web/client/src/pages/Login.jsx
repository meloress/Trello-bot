import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, Eye, EyeOff, KeyRound } from 'lucide-react';
import { api, fmtWait } from '../lib';
import { cx } from '../components/ui';

/*
 * Kirish sahifasi (2026-12-12, user: "premium dizayn, maydonlarga qiziqarli animatsiya").
 * Melores belgisi — qulf g'ildiragi: har harf yozilganda bir pog'ona (120°, belgi o'z shakliga qaytadi) buriladi,
 * tekshirayotganda aylanadi, xato parolda silkinadi, kirganda qizil maydon butun ekranni yopadi.
 * Parol harflari nuqta emas, belgi shaklidagi kichik oltiburchaklar. Harakat — index.css `.lg-*`,
 * prefers-reduced-motion'da hammasi o'chadi.
 */
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Field({ id, label, children, aside, invalid }) {
  return (
    <div className={cx('lg-field relative', invalid && 'lg-invalid')}>
      {children}
      <label htmlFor={id} className="lg-label">{label}</label>
      <span className="lg-line" aria-hidden />
      {aside}
    </div>
  );
}

const inputCls = 'lg-input peer block w-full bg-transparent pb-2.5 pt-6 text-[16px] text-ink outline-none disabled:opacity-60';

export default function Login({ onDone, expired }) {
  const input = useRef(null);
  const [login, setLogin] = useState(() => { try { return localStorage.getItem('lastLogin') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [pwFocus, setPwFocus] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState(null); // { message, left }
  const [shake, setShake] = useState(0); // xato soni — silkinish har safar qayta o'ynasin
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState(0); // g'ildirak pog'onasi
  const [opening, setOpening] = useState(false); // kirdi: qizil maydon ekranni yopyapti

  const locked = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  useEffect(() => {
    if (!lockedUntil) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lockedUntil]);
  useEffect(() => {
    if (lockedUntil && !locked) { setLockedUntil(0); setError(null); input.current?.focus(); }
  }, [locked, lockedUntil]);

  const type = (set, old) => (e) => {
    const v = e.target.value;
    set(v);
    setTurns((t) => t + (v.length >= old.length ? 1 : -1)); // o'chirsa — orqaga bir pog'ona
    if (!locked) setError(null);
  };
  const keys = (e) => setCaps(Boolean(e.getModifierState?.('CapsLock')));

  const submit = async (e) => {
    e.preventDefault();
    if (!login.trim() || !password || locked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: login.trim(), password }) });
      try { localStorage.setItem('lastLogin', login.trim().toLowerCase()); } catch (e2) { /* bo'sh */ }
      if (reduced()) return onDone(res.user);
      setOpening(true);
      setTimeout(() => onDone(res.user), 720);
    } catch (err) {
      if (err.status === 429) {
        setLockedUntil(Date.now() + (err.data?.retry_after || 60) * 1000);
        setNow(Date.now());
      }
      setError({ message: err.message, left: err.data?.attempts_left });
      setShake((n) => n + 1);
      setPassword('');
      input.current?.focus();
      setBusy(false);
    }
  };
  const invalid = Boolean(error) && !locked;

  return (
    <div className={cx('lg-page grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]', opening && 'lg-opening')}>
      {/* Brend maydoni: telefonda tepada tasma, katta ekranda chap yarim */}
      <aside className="lg-brand relative flex flex-col items-center justify-center overflow-hidden px-6 pb-9 pt-10 text-white lg:min-h-screen lg:px-12 lg:py-16">
        <div key={shake} className={cx('lg-dial', busy && 'lg-busy', shake > 0 && 'lg-shake')} aria-hidden>
          <img src="/mark-white.png" alt="" className="lg-mark" style={{ '--turn': `${turns * 120}deg` }} draggable={false} />
        </div>
        <img src="/wordmark-white.png" alt="Melores — mebel va eshiklar" className="lg-wordmark mt-7 w-[220px] lg:mt-10 lg:w-[300px]" draggable={false} />
        <p className="lg-tagline mt-5 hidden max-w-[22rem] text-center text-[15px] leading-relaxed text-white/80 lg:block">
          Har bir zakaz, har bir bosqich, har bir xodim — bitta panelda.
        </p>
      </aside>

      {opening && <div className="lg-door" aria-hidden />}
      <main className="flex flex-col items-center justify-center px-5 py-10 lg:py-12">
        <div className="lg-form w-full max-w-[360px]">
          <h1 className="font-display text-[26px] font-semibold tracking-tight text-ink">Panelga kirish</h1>
          <p className="mt-1.5 text-[14.5px] text-soft">Sizga berilgan login va parolni yozing.</p>

          {expired && !error && (
            <p className="mt-5 flex gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[13px] text-soft" role="status">
              <Clock size={16} className="mt-px shrink-0 text-faint" aria-hidden />
              Sessiya muddati tugadi. Davom etish uchun qayta kiring — ochiq sahifangiz saqlanadi.
            </p>
          )}

          <form onSubmit={submit} className="mt-7 space-y-5" noValidate>
            <Field id="login" label="Login">
              <input
                id="login"
                placeholder=" "
                autoFocus={!login}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={login}
                disabled={Boolean(locked)}
                onChange={type(setLogin, login)}
                className={inputCls}
              />
            </Field>

            <div>
              <Field
                id="pw"
                label="Parol"
                invalid={invalid}
                aside={(
                  <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                    aria-pressed={show} disabled={Boolean(locked)}
                    className="absolute bottom-1 right-0 flex h-10 w-10 items-center justify-center rounded-lg text-faint hover:text-ink disabled:opacity-50">
                    <span key={show} className="lg-eye">{show ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}</span>
                  </button>
                )}
              >
                <input
                  ref={input}
                  id="pw"
                  type={show ? 'text' : 'password'}
                  placeholder=" "
                  autoFocus={Boolean(login)}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={password}
                  disabled={Boolean(locked)}
                  onChange={type(setPassword, password)}
                  onKeyDown={keys}
                  onKeyUp={keys}
                  onFocus={() => setPwFocus(true)}
                  onBlur={() => { setPwFocus(false); setCaps(false); }}
                  aria-invalid={invalid}
                  aria-describedby="pw-msg"
                  className={cx(inputCls, 'pr-11', !show && 'lg-hidden-text')}
                />
                {/* Yashirin parol: har harf — kichik oltiburchak (ko'rinish uchun; maydonning o'zi oddiy password) */}
                {!show && (
                  <span className="lg-hexes" aria-hidden>
                    {/* oxirgi 16 tasi — uzun parolda maydon kabi oxiri ko'rinadi */}
                    {[...password].map((_, i) => i).slice(-16).map((i) => <span key={i} className={cx('lg-hex', i === password.length - 1 && 'lg-hex-last')} />)}
                    {pwFocus && <span className="lg-caret" />}
                  </span>
                )}
              </Field>

              <div id="pw-msg" className="min-h-[22px] space-y-1 pt-2 text-[13px]" aria-live="polite">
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
            </div>

            <button
              disabled={busy || !login.trim() || !password || Boolean(locked)}
              className={cx('lg-submit relative w-full overflow-hidden rounded-xl py-3.5 text-[15.5px] font-semibold text-white', busy && 'lg-submit-busy')}
            >
              <span className="relative">{opening ? 'Xush kelibsiz' : busy ? 'Tekshirilmoqda…' : locked ? 'Biroz kuting' : 'Kirish'}</span>
            </button>
          </form>

          <button type="button" onClick={() => setForgot(!forgot)} aria-expanded={forgot} aria-controls="forgot"
            className="mt-5 text-[13px] text-soft underline decoration-line underline-offset-4 hover:text-ink">
            Parolni unutdingizmi?
          </button>
          {forgot && (
            <div id="forgot" className="lg-reveal mt-2 flex gap-2.5 rounded-lg bg-sunken px-3 py-2.5 text-[13px] leading-relaxed text-soft">
              <KeyRound size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
              <p>
                Adminga ayting — u «Panelga kirish» sahifasida parolingizni tiklab, yangi vaqtinchalik parol beradi.
                Shu parol bilan kirasiz va o'zingizga yangisini qo'yasiz.
              </p>
            </div>
          )}

          <p className="mt-8 text-[12.5px] leading-relaxed text-faint">
            Kirgandan keyin bu brauzerda 12 soat parol qayta so'ralmaydi. Begona kompyuter yoki telefonda ishlagach, menyudagi «Chiqish» tugmasini bosing.
          </p>
        </div>
      </main>
    </div>
  );
}
