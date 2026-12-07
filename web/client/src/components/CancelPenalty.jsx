import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { api, can } from '../lib';
import { Button } from './ui';

const small = 'px-2 py-1 text-[12.5px]';

/**
 * Jarimani bekor qilish: ikki bosqich (tasdiq), keyin botning O'ZI bekor qiladi — kpi_logs o'chadi,
 * oylik kuni qayta hisoblanadi, xodimga xabar boradi (web/src/routes/manage.js).
 */
export default function CancelPenalty({ url, what, onDone }) {
  const [step, setStep] = useState('idle'); // idle | confirm | busy | done
  const [error, setError] = useState(null);
  if (!can('penalty.cancel')) return null; // ruxsat yo'q — tugma ko'rinmaydi
  if (step === 'done') return <span className="text-[12.5px] font-medium text-good">bekor qilindi</span>;
  const run = async () => {
    setStep('busy');
    setError(null);
    try {
      await api(url, { method: 'POST', body: '{}' });
      setStep('done');
      onDone?.();
    } catch (x) {
      setError(x.message);
      setStep('confirm');
    }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {step === 'idle' ? (
        <Button type="button" className={small} onClick={() => setStep('confirm')}><Undo2 size={14} aria-hidden /> Bekor qilish</Button>
      ) : (
        <>
          <span className="text-[12.5px] font-medium text-bad">{what} bekor qilinsinmi?</span>
          <Button type="button" className={small} onClick={() => setStep('idle')} disabled={step === 'busy'}>Yo'q</Button>
          <Button type="button" variant="danger" className={small} onClick={run} disabled={step === 'busy'}>Ha, bekor qilish</Button>
        </>
      )}
      {error && <span className="w-full text-[12.5px] text-bad" role="alert">{error}</span>}
    </span>
  );
}
