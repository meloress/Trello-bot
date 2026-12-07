import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '../lib';
import { Button, cx } from '../components/ui';
import { Field } from './Employees';

const input = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink focus:outline-none',
  bad ? 'border-bad' : 'border-line focus:border-brand');

/** Parolni almashtirish formasi: Profil sahifasida va birinchi kirishda (majburiy) ishlatiladi. */
export function PasswordForm({ onDone, submitLabel = 'Parolni almashtirish' }) {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [error, setError] = useState(null); // { message, field }
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const on = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setError(null); setOk(false); };

  const submit = async (e) => {
    e.preventDefault();
    if (f.next.length < 8) return setError({ message: 'Yangi parol kamida 8 ta belgi bo\'lsin', field: 'new_password' });
    if (f.next !== f.again) return setError({ message: 'Ikkinchi marta yozilgani mos kelmadi', field: 'again' });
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
  return (
    <form onSubmit={submit} noValidate className="space-y-3.5">
      <Field label="Hozirgi parol" error={err('old_password')}>
        <input type="password" autoComplete="current-password" value={f.old} onChange={on('old')} className={input(err('old_password'))} />
      </Field>
      <Field label="Yangi parol" error={err('new_password')} hint="Kamida 8 ta belgi. Boshqa joyda ishlatmagan parolingiz bo'lsin.">
        <input type="password" autoComplete="new-password" value={f.next} onChange={on('next')} className={input(err('new_password'))} />
      </Field>
      <Field label="Yangi parolni yana bir marta" error={err('again')}>
        <input type="password" autoComplete="new-password" value={f.again} onChange={on('again')} className={input(err('again'))} />
      </Field>
      {error && !error.field && <p className="text-[13px] text-bad" role="alert">{error.message}</p>}
      {ok && <p className="text-[13px] text-good" role="status">Parol almashdi. Boshqa qurilmalarda qayta kirish kerak bo'ladi.</p>}
      <Button variant="primary" disabled={busy || !f.old || !f.next || !f.again}>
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
          Sizga berilgan parol vaqtinchalik. Panelni ochishdan oldin o'zingizga yangi parol qo'ying — uni faqat siz bilasiz.
        </p>
        <div className="mt-6 rounded-card border border-line bg-panel p-5">
          <PasswordForm onDone={onDone} submitLabel="Saqlash va panelni ochish" />
        </div>
        <button onClick={onLogout} className="mt-4 text-[13px] text-soft underline hover:text-ink">Chiqish</button>
      </div>
    </div>
  );
}
