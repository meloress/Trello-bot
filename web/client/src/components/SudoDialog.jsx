import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ShieldCheck } from 'lucide-react';
import { Button } from './ui';
import { CodeField, useConfirm } from '../pages/ChangePassword';

/**
 * Loginlar bilan ishlashdan oldin Telegram kodi (server 403 { sudo: true } qaytarsa, lib.js api() shuni so'raydi va
 * o'sha so'rovni qayta yuboradi). Tasdiqlangach 15 daqiqa so'ralmaydi (auth.js requireSudo).
 */
function SudoDialog({ onDone }) {
  const ref = useRef(null);
  const c = useConfirm('/api/me/sudo');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const finish = (ok) => { ref.current?.close(); onDone(ok); };
  const send = async () => {
    setBusy(true);
    setError(null);
    try { if (await c.send({})) finish(true); } catch (x) { setError(x); } finally { setBusy(false); }
  };
  useEffect(() => { ref.current.showModal(); send(); }, []); // ochilishi bilan kod yuboriladi
  const submit = (e) => { e.preventDefault(); if (c.ready && !busy) send(); };
  const codeErr = error?.field === 'code' ? error.message : null;
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); finish(false); }} aria-labelledby="sudo-title"
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <h2 id="sudo-title" className="flex items-center gap-2 font-display text-[17px] font-semibold">
          <ShieldCheck size={18} className="text-brand" aria-hidden /> Siz ekanligingizni tasdiqlang
        </h2>
        <p className="text-[13.5px] text-soft">
          Loginlar va huquqlar bilan ishlash (login ochish, huquq berish, parol tiklash, admin/rahbar rolini berish yoki olish)
          uchun Telegram'ga kelgan kod kerak — kompyuteringiz ochiq qolsa, begona odam bularni qila olmasin. Keyingi 15 daqiqa
          qayta so'ralmaydi.
        </p>
        <CodeField c={c} error={codeErr} />
        {error && !codeErr && <p className="text-[13px] text-bad" role="alert">{error.message}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy || !c.ready || (Boolean(error?.data?.no_channel))}>
            {busy ? 'Kuting…' : c.step ? 'Tasdiqlash' : 'Kodni yuborish'}
          </Button>
          <Button type="button" onClick={() => finish(false)}>Bekor qilish</Button>
        </div>
      </form>
    </dialog>
  );
}

let open = null; // bir vaqtda bitta oyna: parallel so'rovlar shu va'dani kutadi
/** -> true (tasdiqlandi) | false (bekor). */
export function askSudo() {
  if (open) return open;
  open = new Promise((resolve) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    root.render(<SudoDialog onDone={(ok) => { open = null; resolve(ok); setTimeout(() => { root.unmount(); el.remove(); }); }} />);
  });
  return open;
}
