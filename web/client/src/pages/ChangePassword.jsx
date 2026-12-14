import { useRef, useState } from 'react';
import { AlertTriangle, Check, KeyRound } from 'lucide-react';
import { api, getMe, newPasswordState } from '../lib';
import { Button, PasswordInput, autofilled, cx } from '../components/ui';
import { Field } from './Employees';

const input = (bad) => cx('w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');
const Ok = ({ children }) => <span className="inline-flex items-center gap-1 text-good"><Check size={13} aria-hidden />{children}</span>;

/**
 * Muhim amal (2026-12-13: parol almashtirish, zaxira kodlar): server Telegram kodini so'rasa ({ two_factor }), forma kod
 * maydonini ochadi va o'sha so'rovni kod bilan qayta yuboradi. send() — javob, yoki null (kod so'raldi).
 */
export function useConfirm(path) {
  const [step, setStep] = useState(null);
  const [code, setCode] = useState('');
  const reset = () => { setStep(null); setCode(''); };
  const send = async (body) => {
    try {
      const res = await api(path, { method: 'POST', body: JSON.stringify(step ? { ...body, challenge: step.challenge, code: code.trim() } : body) });
      if (res.two_factor) { setStep(res); setCode(''); return null; }
      reset();
      return res;
    } catch (err) {
      if (err.data?.expired || err.status === 429) reset();
      else if (err.field === 'code') setCode('');
      throw err;
    }
  };
  const digits = code.replace(/\s/g, '');
  const ready = !step || /^\d{6}$/.test(digits) || code.trim().length >= 10; // 6 raqam yoki zaxira kod
  return { step, code, setCode, send, reset, ready };
}

/** Kod maydoni (useConfirm kod so'raganda ko'rinadi). */
export function CodeField({ c, error }) {
  if (!c.step) return null;
  const hint = c.step.sent
    ? `Telegram'ga @melorestrellobot 6 xonali kod yubordi — 5 daqiqa amal qiladi.${c.step.backup_left ? " Telegram'ga kira olmasangiz — zaxira kod yozing." : ''}`
    : "Kod Telegram'ga yuborilmadi — zaxira kodlardan birini yozing (masalan abcde-fghjk).";
  return (
    <Field label="Tasdiqlash kodi" error={error} hint={hint}>
      <input autoFocus autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={20} value={c.code}
        onChange={(e) => c.setCode(e.target.value)} placeholder={c.step.sent ? '123456' : 'abcde-fghjk'} aria-invalid={Boolean(error)}
        className={cx(input(error), 'mt-1.5 tracking-[0.2em] tabular-nums')} />
    </Field>
  );
}

/** Parolni almashtirish formasi: Profil sahifasida va birinchi kirishda (majburiy) ishlatiladi. */
export function PasswordForm({ onDone, submitLabel = 'Parolni almashtirish' }) {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [error, setError] = useState(null); // serverdan: { message, field }
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [caps, setCaps] = useState(false);
  const c = useConfirm('/api/me/password');
  const oldRef = useRef(null);
  const refuseFilled = () => { // brauzer qo'ygan hozirgi parol — o'chiriladi, egasi o'zi yozadi
    setF((v) => ({ ...v, old: '' }));
    setError({ field: 'old_password', message: "Brauzer saqlagan parol bu yerda qabul qilinmaydi — hozirgi parolni o'zingiz yozing" });
  };
  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setError(null); setOk(false); };
  const st = newPasswordState(f);

  const submit = async (e) => {
    e.preventDefault();
    if (!st.ready || !c.ready || busy) return;
    if (!c.step && oldRef.current && autofilled(oldRef.current)) return refuseFilled(); // maydonga tegmasdan bosilgan bo'lsa
    setBusy(true);
    setError(null);
    try {
      if (!(await c.send({ old_password: f.old, new_password: f.next }))) return; // Telegram kodi so'raldi
      setF({ old: '', next: '', again: '' });
      setOk(true);
      onDone?.();
    } catch (x) {
      setError({ message: x.message, field: x.field });
      if (x.field === 'old_password' || x.status === 429) setF((v) => ({ ...v, old: '' })); // noto'g'ri parol ekranda qolmasin
    } finally {
      setBusy(false);
    }
  };
  const err = (k) => (error?.field === k ? error.message : null);
  // Yozayotganda: yangi parol yetarlimi, ikkinchisi mos keldimi — tugmani bosmasdan ko'rinadi
  const nextErr = err('new_password') || (st.next === 'same' ? 'Eski paroldan farq qilsin' : null);
  const nextHint = st.next === 'short' ? `Yana ${st.missing} ta belgi kerak (kamida 10 ta)`
    : st.next === 'ok' ? <Ok>Yetarli</Ok> : "Kamida 10 ta belgi, oson topiladigan emas (12345…, melores…, ismingiz). Boshqa joyda ishlatmagan parolingiz bo'lsin.";
  const againErr = st.again === 'mismatch' ? 'Mos kelmayapti — qaytadan yozing' : null;
  const againHint = st.again === 'match' ? <Ok>Mos keldi</Ok> : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-3.5">
      {/* parol saqlovchi (brauzer) yangi parolni qaysi loginga yozishni bilsin */}
      <input type="text" name="username" autoComplete="username" value={getMe()?.login || ''} readOnly hidden />
      <Field label="Hozirgi parol" error={err('old_password')}>
        <PasswordInput ref={oldRef} aria-label="Hozirgi parol" autoComplete="off" value={f.old} onChange={on('old')} onCaps={setCaps} disabled={Boolean(c.step)}
          onAutofill={c.step ? undefined : refuseFilled}
          wrapClassName="mt-1.5" className={input(err('old_password'))} aria-invalid={Boolean(err('old_password'))} />
      </Field>
      <Field label="Yangi parol" error={nextErr} hint={nextHint}>
        <PasswordInput aria-label="Yangi parol" autoComplete="new-password" value={f.next} onChange={on('next')} onCaps={setCaps} disabled={Boolean(c.step)}
          wrapClassName="mt-1.5" className={input(nextErr)} aria-invalid={Boolean(nextErr)} />
      </Field>
      <Field label="Yangi parolni yana bir marta" error={againErr} hint={againHint}>
        <PasswordInput aria-label="Yangi parolni yana bir marta" autoComplete="new-password" value={f.again} onChange={on('again')} onCaps={setCaps} disabled={Boolean(c.step)}
          wrapClassName="mt-1.5" className={input(againErr)} aria-invalid={Boolean(againErr)} />
      </Field>
      {caps && (
        <p className="flex items-center gap-1.5 text-[13px] text-warn">
          <AlertTriangle size={14} className="shrink-0" aria-hidden /> Caps Lock yoqilgan — harflar katta bo'lib yozilyapti
        </p>
      )}
      <CodeField c={c} error={err('code')} />
      {error && !error.field && <p className="text-[13px] text-bad" role="alert">{error.message}</p>}
      {ok && <p className="text-[13px] text-good" role="status">Parol almashdi. Boshqa qurilmalarda qayta kirish kerak bo'ladi.</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy || !st.ready || !c.ready}>
          <KeyRound size={15} aria-hidden /> {busy ? 'Saqlanmoqda…' : c.step ? 'Tasdiqlash' : submitLabel}
        </Button>
        {c.step && <Button type="button" onClick={() => { c.reset(); setError(null); }} disabled={busy}>Bekor qilish</Button>}
      </div>
    </form>
  );
}

/** Admin bergan parol bilan birinchi kirish: avval o'z parolini qo'yadi, keyin panel ochiladi. */
export default function ChangePassword({ user, onDone, onLogout }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <p className="flex items-center gap-2.5 font-display text-[19px] font-semibold text-ink">
          <img src="/mark-red.png" alt="" className="lg-logo-in h-8 w-auto" draggable={false} />Melores
        </p>
        <h1 className="mt-8 font-display text-[22px] font-semibold tracking-tight text-ink">Salom, {user.full_name}!</h1>
        <p className="mt-1 text-[14px] text-soft">
          Sizga berilgan parol vaqtinchalik — uni admin ham biladi. Panelni ochishdan oldin o'zingizga yangi parol qo'ying,
          uni faqat siz bilasiz.
        </p>
        <div className="mt-6 rounded-card border border-line bg-panel p-5">
          <p className="mb-4 text-[13px] text-soft">Login: <b className="font-medium text-ink">{user.login}</b></p>
          <PasswordForm onDone={onDone} submitLabel="Saqlash va panelni ochish" />
        </div>
        <p className="mt-4 text-[12.5px] text-faint">
          Hozirgi parol — admin bergan parol. Uni unutgan bo'lsangiz, adminga ayting: yangisini beradi.
        </p>
        <button onClick={onLogout} className="mt-3 text-[13px] text-soft underline hover:text-ink">Chiqish</button>
      </div>
    </div>
  );
}
