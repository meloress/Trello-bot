import { useEffect, useRef, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button, cx } from './ui';

/** Formalardagi kiritish maydoni (Sozlamalar, Vazifa berish). */
export const inputCls = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink placeholder:text-faint focus:border-brand focus:outline-none',
  bad ? 'border-bad' : 'border-line');

/** Ochiladigan oyna: sarlavha, forma, pastda tugmalar. */
export function Dialog({ title, sub, onClose, children, footer, error }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="set-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-panel px-5 py-4">
        <div className="min-w-0">
          <h2 id="set-title" className="font-display text-[16px] font-semibold">{title}</h2>
          {sub && <p className="mt-0.5 text-[12.5px] text-soft">{sub}</p>}
        </div>
        <button type="button" onClick={() => ref.current.close()} aria-label="Yopish" className="-m-2 shrink-0 rounded-lg p-3 text-soft hover:bg-sunken"><X size={18} /></button>
      </header>
      <div className="space-y-3.5 px-5 py-4">{children}</div>
      <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-panel px-5 py-3">
        {error && <p className="w-full text-[13px] text-bad" role="alert">{error}</p>}
        {footer(() => ref.current.close())}
      </footer>
    </dialog>
  );
}

/** Ikki bosqichli o'chirish tugmasi. */
export function DeleteButton({ what, onDelete, disabled }) {
  const [step, setStep] = useState('idle');
  if (step === 'idle') {
    return <Button type="button" onClick={() => setStep('confirm')} disabled={disabled} className="mr-auto text-bad"><Trash2 size={14} aria-hidden /> O'chirish</Button>;
  }
  return (
    <span className="mr-auto inline-flex flex-wrap items-center gap-2">
      <span className="text-[12.5px] font-medium text-bad">{what} o'chirilsinmi?</span>
      <Button type="button" onClick={() => setStep('idle')} disabled={step === 'busy'}>Yo'q</Button>
      <Button type="button" variant="danger" disabled={step === 'busy'}
        onClick={async () => { setStep('busy'); if (!(await onDelete())) setStep('confirm'); }}>Ha, o'chirish</Button>
    </span>
  );
}

/* ---------------- Bo'limlar ---------------- */
