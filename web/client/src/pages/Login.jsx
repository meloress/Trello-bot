import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Clock, Eye, EyeOff, KeyRound, Lock, LockOpen, ShieldCheck, User,
} from 'lucide-react';
import { api, fmtWait } from '../lib';
import { cx, useRevealGuard } from '../components/ui';
import { playFilm } from '../components/film';
import wideFilm from '../assets/login-wide.film?url';
import phoneFilm from '../assets/login-phone.film?url';

// Sahifa hammaga ochiq (www.meloreswork.uz, 2026-12-15, user): kirishdan oldin ichki tuzilish — botlar, bo'limlar,
// sahifa nomlari — yozilmaydi.
/*
 * Kirish sahifasi (2026-12-22, user: "kirish qismini maksimal darajada chiroyli, kreativ qil") — butun ekran bitta
 * kechki xona: shkaf (oldindan chizilgan kadrlar, components/film.js) va devorda forma.
 * Yozilgan sari kech kirib, osma chiroq va shkaf ichi yonadi, xatoda eshik qaltiraydi, kirganda eshiklar va belgi (diafragmadek)
 * ochilib, kamera o'rtasidan yorug'likka o'tadi.
 * Sahna ikkala mavzuda bir xil (`.lg-night` — qorong'i ranglar). Kadrlar yuklanmasa forma o'zi ishlayveradi.
 * Parol harflari — belgidagi oltiburchaklar. Harakat prefers-reduced-motion'da o'chadi.
 */
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const WIDE = '(min-width: 1024px)';
const LYING = '(max-width: 1023px) and (max-height: 520px) and (orientation: landscape)'; // yotqizilgan telefon — faqat forma
const FULL_PASSWORD = 10; // shuncha belgida chiroq to'liq yonadi (eng qisqa parol uzunligi)

function Field({ id, label, icon: Icon, invalid, filled, children, aside }) {
  return (
    <div className={cx('lg-box', invalid && 'lg-box-bad', filled && 'lg-box-filled')}>
      <span className="lg-ico" aria-hidden><Icon size={18} /></span>
      <div className="relative min-w-0 flex-1">
        {children}
        <label htmlFor={id} className="lg-label">{label}</label>
      </div>
      {aside}
    </div>
  );
}

const inputCls = 'lg-input peer block w-full bg-transparent pb-2 pt-[22px] text-[16px] text-ink outline-none disabled:opacity-60';

/** 2-qadam (2026-12-13): parol to'g'ri — Telegram'ga kelgan 6 xonali kod yoki zaxira kod. */
function TwoFactor({ step, onDone, onBack }) {
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(!step.sent);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/login/verify', { method: 'POST', body: JSON.stringify({ challenge: step.challenge, code: code.trim() }) });
      onDone(res.user);
    } catch (err) {
      if (err.data?.expired || err.status === 429) return onBack(err.message);
      setError(err.message + (err.data?.attempts_left ? `. Yana ${err.data.attempts_left} ta urinish qoldi` : ''));
      setCode('');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-6 space-y-3.5" noValidate>
      <p className="flex gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[13.5px] leading-relaxed text-soft" role="status">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
        {backup
          ? (step.sent ? 'Zaxira kodlardan birini yozing (masalan abcde-fghjk). Har biri bir marta ishlaydi.'
            : "Kod Telegram'ga yuborilmadi. Zaxira kodlardan birini yozing (masalan abcde-fghjk).")
          : "Telegram'ga 6 xonali kod yuborildi. 5 daqiqa ichida shu yerga yozing."}
      </p>
      <p className="text-[12.5px] text-faint">
        Bu brauzer eslab qolinadi: «Chiqish» bosmaguningizcha kod qayta so'ralmaydi.
      </p>
      <Field id="code" label={backup ? 'Zaxira kod' : 'Telegram kodi'} icon={KeyRound} invalid={Boolean(error)} filled={Boolean(code)}>
        <input id="code" placeholder=" " autoFocus autoComplete="one-time-code" inputMode={backup ? 'text' : 'numeric'}
          autoCapitalize="none" spellCheck={false} maxLength={backup ? 20 : 6} value={code}
          onChange={(e) => { setCode(backup ? e.target.value : e.target.value.replace(/\D/g, '')); setError(null); }}
          aria-invalid={Boolean(error)} aria-describedby="code-msg" className={cx(inputCls, !backup && 'tracking-[0.4em] tabular-nums')} />
      </Field>
      <div id="code-msg" className="min-h-[20px] text-[13px]" aria-live="polite">
        {error && <p className="lg-pop-in text-bad" role="alert">{error}</p>}
      </div>
      <button disabled={busy || (backup ? code.trim().length < 10 : code.length !== 6)}
        className={cx('lg-submit relative w-full overflow-hidden rounded-xl py-3.5 text-[15.5px] font-semibold text-white', busy && 'lg-submit-busy')}>
        <span className="relative">{busy ? 'Tekshirilmoqda…' : 'Tasdiqlash'}</span>
      </button>
      <div className="flex flex-wrap justify-between gap-2 text-[13px]">
        <button type="button" onClick={() => onBack(null)} className="text-soft underline decoration-line underline-offset-4 hover:text-ink">Orqaga</button>
        {step.sent && step.backup_left !== null && (
          <button type="button" onClick={() => { setBackup(!backup); setCode(''); setError(null); }}
            className="text-soft underline decoration-line underline-offset-4 hover:text-ink">
            {backup ? 'Telegram kodi bilan' : "Telegram'ga kira olmayapman"}
          </button>
        )}
      </div>
    </form>
  );
}

export default function Login({ onDone, expired }) {
  const canvas = useRef(null);
  const scene = useRef(null);
  const [ready, setReady] = useState(false);
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  const [login, setLogin] = useState(() => { try { return localStorage.getItem('lastLogin') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const guard = useRevealGuard(password); // brauzer qo'ygan parolni ko'z tugmasi ochmaydi
  const input = guard.ref;
  const [show, setShow] = useState(false);
  const [pwFocus, setPwFocus] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState(null); // { message, left }
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [step, setStep] = useState(null); // 2FA: { challenge, sent, backup_left }

  const locked = Math.max(0, Math.ceil((lockedUntil - now) / 1000));
  useEffect(() => {
    if (!lockedUntil) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [lockedUntil]);
  useEffect(() => {
    if (lockedUntil && !locked) { setLockedUntil(0); setError(null); input.current?.focus(); }
  }, [locked, lockedUntil]);

  const change = (set) => (e) => { set(e.target.value); if (!locked) setError(null); };
  const keys = (e) => { setCaps(Boolean(e.getModifierState?.('CapsLock'))); if (e.type === 'keydown') guard.check(); };
  const visible = show && !guard.locked;
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    if (window.matchMedia(LYING).matches) return undefined;
    const film = playFilm(canvas.current, wide ? wideFilm : phoneFilm, {
      still: reduced(),
      onReady: () => { scene.current = film; setReady(true); },
      onFail: () => { scene.current = null; setReady(false); }, // forma sahnasiz ishlaydi
    });
    return () => { film.destroy(); scene.current = null; setReady(false); };
  }, [wide]);
  // kod so'ralayotganda parol allaqachon to'g'ri — chiroq yoniq turadi
  const glow = locked ? 0 : step ? 0.9 : (login.trim() ? 0.25 : 0) + 0.75 * Math.min(password.length / FULL_PASSWORD, 1);
  useEffect(() => { if (!ok) scene.current?.light(glow); }, [glow, ready, ok]);

  const submit = async (e) => {
    e.preventDefault();
    if (!login.trim() || !password || locked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: login.trim(), password }) });
      try { localStorage.setItem('lastLogin', login.trim().toLowerCase()); } catch (e2) { /* bo'sh */ }
      if (res.two_factor) { setStep(res); setPassword(''); setBusy(false); return; }
      finish(res.user);
    } catch (err) {
      fail(err);
    }
  };
  const finish = (user) => {
    if (reduced()) return onDone(user);
    setOk(true);
    scene.current?.open();
    setTimeout(() => onDone(user), scene.current ? 1750 : 300);
  };
  const fail = (err) => {
    if (err.status === 429) {
      setLockedUntil(Date.now() + (err.data?.retry_after || 60) * 1000);
      setNow(Date.now());
    }
    setError({ message: err.message, left: err.data?.attempts_left });
    scene.current?.knock();
    setPassword('');
    input.current?.focus();
    setBusy(false);
  };
  const invalid = Boolean(error) && !locked;

  return (
    <>
      <div className="lg-night relative min-h-[100svh] text-ink">
        <canvas ref={canvas} className={cx('lg-scene', ready && 'lg-scene-on', ok && 'lg-scene-open')} aria-hidden />
        <div className={cx('lg-floor', ok && 'lg-away')} aria-hidden />

        <div className={cx('absolute left-5 top-5 z-10 flex items-center gap-3 lg:left-12 lg:top-10', ok && 'lg-away')}>
          <img src="/mark-white.png" alt="" className="lg-logo-in h-8 w-auto lg:h-10" draggable={false} />
          <p className="lg-pop-in font-display text-[18px] font-semibold lg:text-[21px]">Melores</p>
        </div>

        <main className={cx('lg-form relative z-10 flex min-h-[100svh] flex-col justify-end px-5 pb-6 pt-[45svh] lg:ml-auto lg:justify-center lg:px-0 lg:py-12 lg:pr-[max(48px,7vw)]', ok && 'lg-away')}>
          <div className="mx-auto w-full max-w-[420px] lg:mx-0 lg:ml-auto">
            <h1 className="font-display text-[27px] font-semibold leading-[1.12] tracking-tight lg:text-[40px]">
              {ok ? 'Xush kelibsiz' : 'Panelga kirish'}
            </h1>
            <p className="mt-2 text-[15px] leading-relaxed text-soft lg:mt-3 lg:text-[17px]">
              {step ? "Parol to'g'ri. Eshik ochilishiga bir qadam qoldi." : 'Login va parolingizni yozing, eshik ochiladi.'}
            </p>

            {expired && !error && (
              <p className="mt-5 flex gap-2 rounded-lg bg-sunken px-3 py-2.5 text-[13px] text-soft" role="status">
                <Clock size={16} className="mt-px shrink-0 text-faint" aria-hidden />
                Sessiya muddati tugadi. Davom etish uchun qayta kiring — ochiq sahifangiz saqlanadi.
              </p>
            )}

            {step ? (
              <TwoFactor step={step} onDone={(user) => { setStep(null); finish(user); }}
                onBack={(message) => { setStep(null); if (message) setError({ message }); }} />
            ) : (
            <form onSubmit={submit} className="mt-5 space-y-3 lg:mt-8" noValidate>
              <Field id="login" label="Login" icon={User} filled={Boolean(login)}>
                <input
                  id="login"
                  placeholder=" "
                  autoFocus={!login}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={login}
                  disabled={Boolean(locked)}
                  onChange={change(setLogin)}
                  className={inputCls}
                />
              </Field>

              <div>
                <Field
                  id="pw"
                  label="Parol"
                  icon={ok ? LockOpen : Lock}
                  invalid={invalid}
                  filled={Boolean(password)}
                  aside={(
                    <button type="button" onClick={() => { guard.check(); setShow(!show); }}
                      aria-label={guard.locked ? "Brauzer saqlagan parolni ko'rsatib bo'lmaydi" : visible ? 'Parolni yashirish' : "Parolni ko'rsatish"}
                      title={guard.locked ? "Brauzer saqlagan parolni ko'rsatib bo'lmaydi" : undefined}
                      aria-pressed={visible} disabled={Boolean(locked) || guard.locked}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-faint hover:text-ink disabled:opacity-50">
                      <span key={visible} className="lg-pop-in inline-flex">{visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}</span>
                    </button>
                  )}
                >
                  <input
                    ref={input}
                    id="pw"
                    type={visible ? 'text' : 'password'}
                    placeholder=" "
                    autoFocus={Boolean(login)}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={password}
                    disabled={Boolean(locked)}
                    onChange={change(setPassword)}
                    onInput={guard.bind.onInput}
                    onPointerDown={guard.check}
                    onKeyDown={keys}
                    onKeyUp={keys}
                    onFocus={() => { setPwFocus(true); guard.check(); }}
                    onBlur={() => { setPwFocus(false); setCaps(false); }}
                    aria-invalid={invalid}
                    aria-describedby="pw-msg"
                    className={cx(inputCls, !visible && 'lg-hidden-text')}
                  />
                  {/* Yashirin parol: har harf — kichik oltiburchak (ko'rinish uchun; maydonning o'zi oddiy password) */}
                  {!visible && (
                    <span className="lg-hexes" aria-hidden>
                      {/* oxirgi 14 tasi — uzun parolda maydon kabi oxiri ko'rinadi */}
                      {[...password].map((_, i) => i).slice(-14).map((i) => (
                        <span key={i} className={cx('lg-hex', i === password.length - 1 && 'lg-hex-last')} />
                      ))}
                      {pwFocus && <span className="lg-caret" />}
                    </span>
                  )}
                </Field>

                <div id="pw-msg" className="min-h-[20px] space-y-1 pt-2 text-[13px]" aria-live="polite">
                  {locked ? (
                    <p className="lg-pop-in flex items-center gap-1.5 text-bad" role="alert">
                      <AlertTriangle size={14} className="shrink-0" aria-hidden />
                      {/* sanoq har soniya o'zgaradi — ekran o'quvchi uni har soniya o'qimasin */}
                      <span>
                        Juda ko'p noto'g'ri urinish. <span aria-hidden>Yana <b className="font-semibold tabular-nums">{fmtWait(locked)}</b> kuting.</span>
                        <span className="sr-only">Bir necha daqiqadan keyin qayta urinib ko'ring.</span>
                      </span>
                    </p>
                  ) : error ? (
                    <p className="lg-pop-in text-bad" role="alert">
                      {error.message}{error.left > 0 && error.left <= 3 && `. Yana ${error.left} ta urinish qoldi`}
                    </p>
                  ) : null}
                  {caps && !locked && (
                    <p className="lg-pop-in flex items-center gap-1.5 text-warn">
                      <AlertTriangle size={14} className="shrink-0" aria-hidden /> Caps Lock yoqilgan — harflar katta bo'lib yozilyapti
                    </p>
                  )}
                </div>
              </div>

              <button
                disabled={busy || ok || !login.trim() || !password || Boolean(locked)}
                className={cx('lg-submit relative w-full overflow-hidden rounded-xl py-3.5 text-[15.5px] font-semibold text-white',
                  busy && 'lg-submit-busy', ok && 'lg-submit-ok')}
              >
                <span className="relative">{ok ? 'Kirdingiz' : busy ? 'Tekshirilmoqda…' : locked ? 'Biroz kuting' : 'Kirish'}</span>
              </button>
            </form>
            )}

            {!step && (
              <>
                <div className="mt-4">
                  <button type="button" onClick={() => setForgot(!forgot)} aria-expanded={forgot} aria-controls="forgot"
                    className="text-[13px] text-soft underline decoration-line underline-offset-4 hover:text-ink">
                    Parolni unutdingizmi?
                  </button>
                </div>
                {forgot && (
                  <div id="forgot" className="lg-pop-in mt-3 flex gap-2.5 rounded-lg bg-sunken px-3 py-2.5 text-[13px] leading-relaxed text-soft">
                    <KeyRound size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                    <p>
                      Adminga ayting — u sizga yangi vaqtinchalik parol beradi. Shu bilan kirib, o'zingizga yangisini qo'yasiz.
                    </p>
                  </div>
                )}
                <p className="mt-4 text-[12.5px] leading-relaxed text-faint">
                  Begona kompyuter yoki telefonda ishlagach, «Chiqish»ni bosing.
                </p>
              </>
            )}
          </div>
        </main>
      </div>
      {ok && <div className="lg-veil" aria-hidden />}
    </>
  );
}
