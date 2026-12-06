import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '../lib';

export default function Login({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/login', { method: 'POST', body: JSON.stringify({ password }) });
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden flex-col justify-between bg-rail p-12 text-rail-ink lg:flex">
        <p className="font-display text-[18px] font-semibold">Melores</p>
        <div>
          <p className="font-display text-[40px] font-semibold leading-[1.1] tracking-tight">
            Har bir zakaz,
            <br />
            har bir bosqich,
            <br />
            har bir xodim.
          </p>
          <p className="mt-4 max-w-md text-[15px] text-rail-soft">
            Trello, Checklist va Vazifa botlaridan yig'ilgan ma'lumot bitta joyda: kim qayerda kechikyapti va nega.
          </p>
        </div>
        <p className="text-[13px] text-rail-soft">Ishlab chiqarish nazorati</p>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <form onSubmit={submit} className="w-full max-w-sm">
          <h1 className="font-display text-[24px] font-semibold tracking-tight">Panelga kirish</h1>
          <p className="mt-1 text-[14px] text-soft">Rahbariyat uchun umumiy parolni kiriting.</p>
          <label className="mt-6 block text-[13px] font-medium text-soft" htmlFor="pw">
            Parol
          </label>
          <input
            id="pw"
            type="password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-line bg-panel px-3 py-2.5 text-[15px] focus:border-brand focus:outline-none"
          />
          {error && <p className="mt-2 text-[13px] text-bad" role="alert">{error}</p>}
          <button
            disabled={busy || !password}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-brand py-2.5 text-[15px] font-medium text-brand-ink hover:bg-brand/90 disabled:opacity-50"
          >
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Kirish
          </button>
        </form>
      </div>
    </div>
  );
}
