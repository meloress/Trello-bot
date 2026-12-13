import { useState } from 'react';
import { AlertTriangle, Check, KeyRound } from 'lucide-react';
import { api, getMe, newPasswordState } from '../lib';
import { Button, PasswordInput, cx } from '../components/ui';
import { Field } from './Employees';

const input = (bad) => cx('w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');
const Ok = ({ children }) => <span className="inline-flex items-center gap-1 text-good"><Check size={13} aria-hidden />{children}</span>;

/** Parolni almashtirish formasi: Profil sahifasida va birinchi kirishda (majburiy) ishlatiladi. */
export function PasswordForm({ onDone, submitLabel = 'Parolni almashtirish' }) {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [error, setError] = useState(null); // serverdan: { message, field }
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [caps, setCaps] = useState(false);
  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setError(null); setOk(false); };
  const st = newPasswordState(f);

  const submit = async (e) => {
    e.preventDefault();
    if (!st.ready) return;
    setBusy(true);
    try {
      await api('/api/me/password', { method: 'POST', body: JSON.stringify({ old_password: f.old, new_password: f.next }) });
      setF({ old: '', next: '', again: '' });
      setOk(true);
      onDone?.();
    } catch (x) {
      setError({ message: x.message, field: x.field });
    } finally {
      setBusy(false);
    }
  };
  const err = (k) => (error?.field === k ? error.message : null);
  // Yozayotganda: yangi parol yetarlimi, ikkinchisi mos keldimi — tugmani bosmasdan ko'rinadi
  const nextErr = err('new_password') || (st.next === 'same' ? 'Eski paroldan farq qilsin' : null);
  const nextHint = st.next === 'short' ? `Yana ${st.missing} ta belgi kerak (kamida 8 ta)`
    : st.next === 'ok' ? <Ok>Yetarli</Ok> : "Kamida 10 ta belgi, oson topiladigan emas (12345…, melores…, ismingiz). Boshqa joyda ishlatmagan parolingiz bo'lsin.";
  const againErr = st.again === 'mismatch' ? 'Mos kelmayapti — qaytadan yozing' : null;
  const againHint = st.again === 'match' ? <Ok>Mos keldi</Ok> : null;

  return (
    <form onSubmit={submit} noValidate className="space-y-3.5">
      {/* parol saqlovchi (brauzer) yangi parolni qaysi loginga yozishni bilsin */}
      <input type="text" name="username" autoComplete="username" value={getMe()?.login || ''} readOnly hidden />
      <Field label="Hozirgi parol" error={err('old_password')}>
        <PasswordInput aria-label="Hozirgi parol" autoComplete="current-password" value={f.old} onChange={on('old')} onCaps={setCaps}
          wrapClassName="mt-1.5" className={input(err('old_password'))} aria-invalid={Boolean(err('old_password'))} />
      </Field>
      <Field label="Yangi parol" error={nextErr} hint={nextHint}>
        <PasswordInput aria-label="Yangi parol" autoComplete="new-password" value={f.next} onChange={on('next')} onCaps={setCaps}
          wrapClassName="mt-1.5" className={input(nextErr)} aria-invalid={Boolean(nextErr)} />
      </Field>
      <Field label="Yangi parolni yana bir marta" error={againErr} hint={againHint}>
        <PasswordInput aria-label="Yangi parolni yana bir marta" autoComplete="new-password" value={f.again} onChange={on('again')} onCaps={setCaps}
          wrapClassName="mt-1.5" className={input(againErr)} aria-invalid={Boolean(againErr)} />
      </Field>
      {caps && (
        <p className="flex items-center gap-1.5 text-[13px] text-warn">
          <AlertTriangle size={14} className="shrink-0" aria-hidden /> Caps Lock yoqilgan — harflar katta bo'lib yozilyapti
        </p>
      )}
      {error && !error.field && <p className="text-[13px] text-bad" role="alert">{error.message}</p>}
      {ok && <p className="text-[13px] text-good" role="status">Parol almashdi. Boshqa qurilmalarda qayta kirish kerak bo'ladi.</p>}
      <Button variant="primary" disabled={busy || !st.ready}>
        <KeyRound size={15} aria-hidden /> {busy ? 'Saqlanmoqda…' : submitLabel}
      </Button>
    </form>
  );
}

/** Admin bergan parol bilan birinchi kirish: avval o'z parolini qo'yadi, keyin panel ochiladi. */
export default function ChangePassword({ user, onDone, onLogout }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-sm">
        <p className="font-display text-[19px] font-semibold text-ink">Melores</p>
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
