import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Check, Clock, Eye, EyeOff, KeyRound, Lock, LockOpen, ShieldCheck, User,
} from 'lucide-react';
import { api, fmtWait } from '../lib';
import { cx, useRevealGuard } from '../components/ui';

// Sahifa hammaga ochiq (www.meloreswork.uz, 2026-12-15, user): kirishdan oldin ichki tuzilish — botlar, bo'limlar,
// sahifa nomlari — yozilmaydi.
/*
 * Kirish formasi (2026-12-12, user: chap tomon eski holida, o'ng tomon animatsiyali premium).
 * Orqada sekin suzuvchi oltiburchak to'r va yorug'lik dog'lari, shisha karta (sichqoncha ortidan yorug'lik),
 * avatar: login yozilsa bosh harfi chiqadi, parol yozilgan sari halqasi to'ladi; tekshirayotganda aylanadi,
 * xatoda qizarib silkinadi, kirganda yashil belgi. Maydon fokusda — aylanuvchi rangli hoshiya.
 * Parol harflari — oltiburchaklar. Harakat — index.css `.lg-*`, prefers-reduced-motion'da o'chadi.
 */
/*
 * 3D shkaf (2026-12-15, user: "ko'rganda odam woow desin"): ochilganda bo'laklardan yig'iladi (Bazis'ning
 * ajratilgan ko'rinishi kabi) — orqa devor, yonlar, tom/tag, tokchalar, eshiklar; keyin o'lcham chiziqlari chiziladi.
 * Parol yozilgan sari eshiklar qiya ochiladi, kirilganda to'liq ochilib ichi yorishadi, xatoda yopilib silkinadi.
 * Faqat CSS 3D (index.css .cb-*), kutubxona yo'q; prefers-reduced-motion'da yig'ilgan holda turadi.
 */
const PANELS = ['back', 'side-l', 'side-r', 'top', 'bottom', 'shelf-a', 'shelf-b'];

function Cabinet({ open, glow, busy, shake, small }) {
  const rig = useRef(null);
  useEffect(() => {
    if (!shake || reduced() || !rig.current?.animate) return;
    rig.current.animate([0, -9, 8, -6, 4, 0].map((x) => ({ translate: `${x}px 0` })), { duration: 460, easing: 'ease-out' });
  }, [shake]);
  return (
    <div className={cx('cb', small && 'cb-small', busy && 'cb-busy')} style={{ '--door': `${open}deg`, '--o': open / 112, '--glow': glow }} aria-hidden>
      <div className="cb-floor" />
      <div ref={rig} className="cb-sway">
        <div className="cb-rig">
          {PANELS.map((p) => <div key={p} className={`cb-p cb-${p}`} />)}
          <div className="cb-p cb-door cb-door-l"><span className="cb-face" /><span className="cb-inner" /></div>
          <div className="cb-p cb-door cb-door-r"><span className="cb-face" /><span className="cb-inner" /></div>
          {!small && <>
            <div className="cb-dim cb-dim-w"><span>1200</span></div>
            <div className="cb-dim cb-dim-h"><span>2100</span></div>
          </>}
        </div>
      </div>
    </div>
  );
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const RING = 2 * Math.PI * 34; // avatar halqasi uzunligi (r = 34)

function Avatar({ login, progress, state }) {
  const initial = login.trim().charAt(0).toUpperCase();
  return (
    <div className={cx('lg-avatar', `lg-av-${state}`)} aria-hidden>
      <svg viewBox="0 0 80 80" className="lg-ring">
        <circle cx="40" cy="40" r="34" className="lg-ring-track" />
        <circle cx="40" cy="40" r="34" className="lg-ring-fill"
          style={{ strokeDasharray: RING, strokeDashoffset: RING * (1 - (state === 'busy' ? 0.28 : state === 'ok' ? 1 : progress)) }} />
      </svg>
      <span key={state === 'ok' ? 'ok' : initial || 'none'} className="lg-av-face">
        {state === 'ok' ? <Check size={28} strokeWidth={2.6} /> : initial || <User size={26} />}
      </span>
    </div>
  );
}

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
  const card = useRef(null);
  const [login, setLogin] = useState(() => { try { return localStorage.getItem('lastLogin') || ''; } catch (e) { return ''; } });
  const [password, setPassword] = useState('');
  const guard = useRevealGuard(password); // brauzer qo'ygan parolni ko'z tugmasi ochmaydi
  const input = guard.ref;
  const [show, setShow] = useState(false);
  const [pwFocus, setPwFocus] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState(null); // { message, left }
  const [shake, setShake] = useState(0); // xato soni — silkinish har safar qayta o'ynasin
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
  // kartadagi yorug'lik sichqoncha ortidan yuradi
  const spot = (e) => {
    const r = card.current.getBoundingClientRect();
    card.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.current.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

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
    setTimeout(() => onDone(user), 750);
  };
  const fail = (err) => {
    if (err.status === 429) {
      setLockedUntil(Date.now() + (err.data?.retry_after || 60) * 1000);
      setNow(Date.now());
    }
    setError({ message: err.message, left: err.data?.attempts_left });
    setShake((n) => n + 1);
    setPassword('');
    input.current?.focus();
    setBusy(false);
  };
  const invalid = Boolean(error) && !locked;
  const state = ok ? 'ok' : busy ? 'busy' : invalid || locked ? 'bad' : 'idle';
  const fill = Math.min(password.length / 8, 1);
  const door = ok ? 112 : invalid || locked ? 0 : busy ? Math.max(20, fill * 32) : fill * 32 + (pwFocus && !fill ? 4 : 0);
  const cabinet = { open: door, glow: ok ? 1 : state === 'bad' ? 0 : fill * 0.55, busy, shake };
  // shkaf sichqoncha tomonga ozgina buriladi (faqat katta ekran)
  const tilt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    e.currentTarget.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  };

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.1fr_1fr]">
      <aside onPointerMove={tilt} className="lg-aside hidden flex-col bg-rail p-12 text-rail-ink lg:flex">
        <div className="flex items-center gap-3">
          <img src="/mark-white.png" alt="" className="lg-logo-in h-9 w-auto" draggable={false} />
          <p className="lg-pop-in font-display text-[19px] font-semibold">Melores</p>
        </div>
        <div className="grid flex-1 place-items-center"><Cabinet {...cabinet} /></div>
        <h2 className="font-display text-[34px] font-semibold leading-[1.12] tracking-tight">
          <span className="lg-line"><span>Har bir zakaz,</span></span>
          <span className="lg-line"><span>har bir bosqich,</span></span>
          <span className="lg-line"><span>har bir xodim.</span></span>
        </h2>
      </aside>

      <main className="lg-stage relative flex flex-col items-center justify-center overflow-hidden px-4 py-10">
        <div className="lg-mesh" aria-hidden />
        <div className="lg-blob lg-blob-a" aria-hidden />
        <div className="lg-blob lg-blob-b" aria-hidden />

        <div className="relative z-10 w-full max-w-[400px]">
          <div className="mb-2 flex items-center gap-2.5 lg:hidden">
            <img src="/mark-red.png" alt="" className="lg-logo-in h-8 w-auto" draggable={false} />
            <p className="font-display text-[17px] font-semibold leading-tight text-ink">Melores</p>
          </div>
          <div className="mb-3 flex justify-center lg:hidden"><Cabinet {...cabinet} small /></div>

          <div ref={card} onPointerMove={spot} className={cx('lg-card', ok && 'lg-card-ok')}>
            <div key={shake} className={cx('flex justify-center', shake > 0 && 'lg-shake')}>
              <Avatar login={login} progress={Math.min(password.length / 8, 1)} state={state} />
            </div>
            <h1 className="mt-4 text-center font-display text-[24px] font-semibold tracking-tight text-ink">
              {ok ? 'Xush kelibsiz' : 'Panelga kirish'}
            </h1>
            <p className="mt-1 text-center text-[14px] text-soft">Sizga berilgan login va parolni yozing.</p>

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
            <form onSubmit={submit} className="mt-6 space-y-3.5" noValidate>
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

            <div className="mt-4 text-center">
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
          </div>

          <p className="mt-5 px-2 text-center text-[12.5px] leading-relaxed text-faint">
            Begona kompyuter yoki telefonda ishlagach, «Chiqish»ni bosing.
          </p>
        </div>
      </main>
    </div>
  );
}
