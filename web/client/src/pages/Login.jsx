import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Clock, Eye, EyeOff, KeyRound, Lock, LockOpen, ShieldCheck, User,
} from 'lucide-react';
import { api, fmtWait } from '../lib';
import { cx, useRevealGuard } from '../components/ui';
import { playFilm } from '../components/film';
import { throughMark } from '../components/light';
import wideFilm from '../assets/login-wide.film?url';
import phoneFilm from '../assets/login-phone.film?url';
import logo from '../assets/melores-logo.webp';

// Sahifa hammaga ochiq (www.meloreswork.uz, 2026-12-15, user): kirishdan oldin ichki tuzilish — botlar, bo'limlar,
// sahifa nomlari — yozilmaydi.
/*
 * Kirish sahifasi (2026-12-22, user: "kirish qismini maksimal darajada chiroyli, kreativ qil") — butun ekran bitta
 * kechki xona: shkaf (oldindan chizilgan kadrlar, components/film.js). Forma — shkafning o'z bo'limi: tepasidagi tokchada
 * qizil logo va «since 2010», login-parol yong'oq eshik ustida, «Kirish» — pastdagi qizil tortma. Telefonda film shkafning
 * yuqorisi, pastini (forma) shu yog'och rasmi bilan sahifaning o'zi davom ettiradi. O'lchamlar: index.css `.lg-form`.
 * Yozilgan sari kech kirib, osma chiroq va shkaf ichi yonadi; xatoda eshik yopilib uriladi, chiroq o'chib, javonlar qizil yonadi; kirganda eshiklar va belgi (diafragmadek)
 * ochilib, kamera o'rtasidan yorug'likka o'tadi.
 * Sahna ikkala mavzuda bir xil (`.lg-night` — qorong'i ranglar). Kadrlar yuklanmasa forma o'zi ishlayveradi.
 * Parol harflari — belgidagi oltiburchaklar. Harakat prefers-reduced-motion'da o'chadi.
 */
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const WIDE = '(min-width: 1180px) and (min-height: 560px)'; // index.css'dagi bilan bir xil
const LYING = '(min-width: 560px) and (max-height: 559px)'; // yotqizilgan telefon — faqat forma
/** Xato parolda eshik urilgan payt: sahna bir silkinadi, filmdan tashqaridagi qism (telefonda forma, devor) ham u bilan qorayib-yorishadi. */
const DARK = { duration: 1040, easing: 'linear' }; // scene.py DARK: 6-kadrdan 31-kadrgacha
const dim = (values, key = 'opacity') => ({ [key]: values, offset: [0, 0.12, 0.52, 1] });
function slam(stage) {
  stage.animate({ translate: ['0 0', '0 5px', '0 -3px', '0 1px', '0 0'] }, 280);
  stage.querySelector('.lg-view').animate(dim([1, 0.2, 0.2, 1]), { ...DARK, pseudoElement: '::before' });
  stage.querySelector('.lg-form').animate(dim([0, 0.66, 0.66, 0]), { ...DARK, pseudoElement: '::before' });
  stage.querySelector('.lg-dust')?.animate(dim([1, 0, 0, 1]), DARK);
  stage.querySelector('.lg-submit')?.animate(dim(['none', 'brightness(.4)', 'brightness(.4)', 'none'], 'filter'), DARK);
}
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
/**
 * Telefon: klaviatura shkafni yopib turadi — animatsiyadan oldin yopiladi (qaytgan promise — yopilib bo'lgach).
 * Kompyuterda va harakatsiz rejimda `undefined`: fokus maydonda qoladi.
 */
function hideKeyboard() {
  if (reduced() || !window.matchMedia('(pointer: coarse)').matches) return undefined;
  document.activeElement?.blur();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  return wait(350);
}
/** Past ekranda film tepasi (osma chiroq) kesilgan: xato parolda «kamera» ko'tarilib butun shkafni ko'rsatadi va qaytadi. */
async function lookUp(stage) {
  const cut = stage.querySelector('.lg-scene').offsetHeight - stage.querySelector('.lg-view').offsetHeight;
  if (window.matchMedia(WIDE).matches || cut < 8) return;
  const up = { transform: `translateY(${cut}px)` };
  stage.animate([
    { transform: 'none', easing: 'cubic-bezier(.3, 0, .2, 1)' }, { ...up, offset: 0.2 },
    { ...up, offset: 0.74, easing: 'cubic-bezier(.5, 0, .2, 1)' }, { transform: 'none' },
  ], 1800);
  await wait(200); // eshik kamera yetib kelganda yopilsin
}
// quyosh nurida suzuvchi chang: [chapdan %, tepadan %, radius px, davomiyligi s, boshlanishi s]
const DUST = [[8, 62, 3, 13, 0], [17, 30, 2, 16, 4], [24, 74, 2, 12, 7], [31, 46, 4, 17, 2], [38, 24, 2, 14, 9], [12, 44, 2, 15, 11], [28, 58, 3, 18, 6], [42, 66, 2, 13, 3], [21, 18, 3, 16, 10], [35, 80, 2, 15, 1]];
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
      await hideKeyboard();
      onDone(res.user);
    } catch (err) {
      if (err.data?.expired || err.status === 429) return onBack(err.message);
      setError(err.message + (err.data?.attempts_left ? `. Yana ${err.data.attempts_left} ta urinish qoldi` : ''));
      setCode('');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="lg-step" noValidate>
      <p className="lg-note" role="status">
        <ShieldCheck size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
        {backup
          ? (step.sent ? 'Zaxira kodlardan birini yozing (masalan abcde-fghjk). Har biri bir marta ishlaydi.'
            : "Kod Telegram'ga yuborilmadi. Zaxira kodlardan birini yozing (masalan abcde-fghjk).")
          : "Telegram'ga 6 xonali kod yuborildi. 5 daqiqa ichida shu yerga yozing."}
      </p>
      <p className="text-[12.5px] leading-snug text-faint">
        Bu brauzer eslab qolinadi: «Chiqish» bosmaguningizcha kod qayta so'ralmaydi.
      </p>
      <Field id="code" label={backup ? 'Zaxira kod' : 'Telegram kodi'} icon={KeyRound} invalid={Boolean(error)} filled={Boolean(code)}>
        <input id="code" placeholder=" " autoFocus autoComplete="one-time-code" inputMode={backup ? 'text' : 'numeric'}
          autoCapitalize="none" spellCheck={false} maxLength={backup ? 20 : 6} value={code}
          onChange={(e) => { setCode(backup ? e.target.value : e.target.value.replace(/\D/g, '')); setError(null); }}
          aria-invalid={Boolean(error)} aria-describedby="code-msg" className={cx(inputCls, !backup && 'tracking-[0.4em] tabular-nums')} />
      </Field>
      <div id="code-msg" className="lg-msg" aria-live="polite">
        {error && <p className="lg-pop-in lg-err" role="alert">{error}</p>}
      </div>
      <button disabled={busy || (backup ? code.trim().length < 10 : code.length !== 6)}
        className={cx('lg-submit', busy && 'lg-submit-busy')}>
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

/** preload — panel kodini fonda yuklash (main.jsx); sessiya tugab App ichidan ochilganda kerak emas. */
export default function Login({ onDone, expired, preload }) {
  const canvas = useRef(null);
  const scene = useRef(null);
  const stage = useRef(null);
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
    if (window.matchMedia(LYING).matches) { preload?.(); return undefined; }
    let timer;
    const film = playFilm(canvas.current, wide ? wideFilm : phoneFilm, {
      still: reduced(),
      onReady: () => { scene.current = film; setReady(true); },
      onLoaded: () => { timer = setTimeout(() => preload?.(), 2500); }, // shkaf yig'ilib bo'lgach
      onFail: () => { scene.current = null; setReady(false); preload?.(); }, // forma sahnasiz ishlaydi
    });
    return () => { clearTimeout(timer); film.destroy(); scene.current = null; setReady(false); };
  }, [wide]);
  // kod so'ralayotganda parol allaqachon to'g'ri — chiroq yoniq turadi
  const glow = locked ? 0 : step ? 0.9 : (login.trim() ? 0.25 : 0) + 0.75 * Math.min(password.length / FULL_PASSWORD, 1);
  useEffect(() => { if (!ok) scene.current?.light(glow); }, [glow, ready, ok]);

  const submit = async (e) => {
    e.preventDefault();
    if (!login.trim() || !password || locked || busy) return;
    setBusy(true);
    setError(null);
    preload?.();
    const hidden = scene.current && hideKeyboard();
    try {
      const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ login: login.trim(), password }) });
      try { localStorage.setItem('lastLogin', login.trim().toLowerCase()); } catch (e2) { /* bo'sh */ }
      if (res.two_factor) { setStep(res); setPassword(''); setBusy(false); return; }
      await hidden;
      finish(res.user);
    } catch (err) {
      await hidden;
      if (scene.current && !reduced()) await lookUp(stage.current);
      fail(err, !hidden);
    }
  };
  const finish = (user) => {
    if (reduced()) return onDone(user);
    setOk(true);
    preload?.(user);
    if (!scene.current) { setTimeout(() => onDone(user), 300); return; }
    const el = canvas.current, r = el.getBoundingClientRect();
    // kadr o'rtasi (belgi) ekran o'rtasiga kelib, butun ekranni qoplaydi
    stage.current.style.setProperty('--in', `translateY(${window.innerHeight / 2 - r.top - r.height / 2}px) scale(${Math.max(1, (1.04 * window.innerHeight) / r.height, (1.04 * window.innerWidth) / r.width)})`);
    Promise.race([scene.current.open(), wait(2500)]).then(() => throughMark(el, () => onDone(user)));
  };
  const fail = (err, refocus) => {
    if (err.status === 429) {
      setLockedUntil(Date.now() + (err.data?.retry_after || 60) * 1000);
      setNow(Date.now());
    }
    setError({ message: err.message, left: err.data?.attempts_left });
    scene.current?.knock(() => slam(stage.current));
    setPassword('');
    if (refocus) input.current?.focus();
    setBusy(false);
  };
  const invalid = Boolean(error) && !locked;

  return (
    <>
      <div className="lg-night">
        <div ref={stage} className={cx('lg-stage', ready && 'lg-stage-on', ok && 'lg-stage-open')}>
          <div className="lg-view">
            <canvas ref={canvas} className="lg-scene" aria-hidden />
            {ready && !ok && (
              <div className="lg-dust" aria-hidden>
                {DUST.map(([x, y, size, s, at]) => (
                  <i key={x} style={{ left: `${x}%`, top: `${y}%`, width: size * 2, height: size * 2, animationDuration: `${s}s`, animationDelay: `${at + 2}s` }} />
                ))}
              </div>
            )}
            {/* Kadrda logo chizilgan; bu — ekran o'quvchi uchun va sahna ochilmasa ko'rinadigani */}
            <div className="lg-plate">
              <img src={logo} alt="Melores — mebel va eshiklar" width="640" height="153" draggable={false} />
              <p>Since 2010</p>
            </div>
          </div>
          <main className={cx('lg-form', ok && 'lg-away')}>
            <h1 className="lg-title">{ok ? 'Xush kelibsiz' : 'Panelga kirish'}</h1>
            {!step && !forgot && !expired && <p className="lg-sub">Login va parolingizni yozing, eshik ochiladi.</p>}

            {expired && !error && (
              <p className="lg-note" role="status">
                <Clock size={16} className="mt-px shrink-0 text-faint" aria-hidden />
                Sessiya muddati tugadi. Davom etish uchun qayta kiring — ochiq sahifangiz saqlanadi.
              </p>
            )}

            {step ? (
              <TwoFactor step={step} onDone={(user) => { setStep(null); finish(user); }}
                onBack={(message) => { setStep(null); if (message) setError({ message }); }} />
            ) : (
            <form onSubmit={submit} className="lg-step" noValidate>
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

                <div id="pw-msg" className="lg-msg" aria-live="polite">
                  {locked ? (
                    <p className="lg-pop-in lg-err flex items-center gap-1.5" role="alert">
                      <AlertTriangle size={14} className="shrink-0" aria-hidden />
                      {/* sanoq har soniya o'zgaradi — ekran o'quvchi uni har soniya o'qimasin */}
                      <span>
                        Juda ko'p noto'g'ri urinish. <span aria-hidden>Yana <b className="font-semibold tabular-nums">{fmtWait(locked)}</b> kuting.</span>
                        <span className="sr-only">Bir necha daqiqadan keyin qayta urinib ko'ring.</span>
                      </span>
                    </p>
                  ) : error ? (
                    <p className="lg-pop-in lg-err" role="alert">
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
                className={cx('lg-submit', busy && 'lg-submit-busy', ok && 'lg-submit-ok')}
              >
                <span className="relative">{ok ? 'Kirdingiz' : busy ? 'Tekshirilmoqda…' : locked ? 'Biroz kuting' : 'Kirish'}</span>
              </button>
            </form>
            )}

            {!step && (
              <div className="lg-foot">
                <button type="button" onClick={() => setForgot(!forgot)} aria-expanded={forgot} aria-controls="forgot"
                  className="text-[13px] text-soft underline decoration-line underline-offset-4 hover:text-ink">
                  Parolni unutdingizmi?
                </button>
                {forgot ? (
                  <p id="forgot" className="lg-pop-in lg-note">
                    <KeyRound size={16} className="mt-0.5 shrink-0 text-faint" aria-hidden />
                    Adminga ayting — u sizga yangi vaqtinchalik parol beradi. Shu bilan kirib, o'zingizga yangisini qo'yasiz.
                  </p>
                ) : (
                  <p className="lg-hint">Begona kompyuter yoki telefonda ishlagach, «Chiqish»ni bosing.</p>
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </>
  );
}
