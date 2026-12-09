import { useState } from 'react';
import { Check } from 'lucide-react';
import { api, fmtBall } from '../lib';
import { Button, Segmented } from '../components/ui';
import { Dialog, inputCls } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * Qo'lda ball (faqat admin va rahbar, server: routes/manage.js /ball). Xodimga xabar bormaydi, oylik kuni surilmaydi.
 * log bo'lsa — o'sha ballni o'zgartirish (0 = o'chirish), aks holda yangi ball.
 */
export function BallDialog({ employee, log, onClose, onSaved }) {
  const [sign, setSign] = useState(log ? (log.score < 0 ? 'minus' : 'plus') : 'minus');
  const [amount, setAmount] = useState(log ? String(Math.abs(log.score)).replace('.', ',') : '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null); // { msg, field }
  const [busy, setBusy] = useState(false);
  const n = Number(amount.trim().replace(',', '.'));
  const score = Number.isFinite(n) && amount.trim() !== '' ? (sign === 'minus' ? -n : n) : null;

  const save = async (close) => {
    if (score === null || n < 0) return setError({ field: 'score', msg: 'Ballni son bilan yozing, masalan 2 yoki 1,5' });
    if (reason.trim().length < 3) return setError({ field: 'reason', msg: log ? "Nega o'zgartirilayotganini yozing" : 'Sababini yozing' });
    setBusy(true);
    try {
      await api(log ? `/api/manage/ball/${log.id}` : '/api/manage/ball', {
        method: log ? 'PUT' : 'POST',
        body: JSON.stringify({ employee_id: employee.id, score, reason }),
      });
      onSaved();
      close();
    } catch (x) {
      setError({ msg: x.message, field: x.field });
    } finally {
      setBusy(false);
    }
  };
  const onKey = (e) => { if (e.key === 'Enter') e.preventDefault(); };
  return (
    <Dialog title={log ? "Ballni o'zgartirish" : "Ball qo'shish"} sub={employee.full_name}
      onClose={onClose} error={error && !['score', 'reason'].includes(error.field) ? error.msg : null}
      footer={(close) => <>
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}>
          <Check size={14} aria-hidden /> {log && score === 0 ? "Ballni o'chirish" : 'Saqlash'}
        </Button>
      </>}>
      {log && (
        <p className="rounded-lg bg-sunken px-3 py-2 text-[13px] text-soft">
          Hozir: <span className="num font-semibold text-ink">{fmtBall(log.score)}</span>
          <span className="block text-ink">{log.reason}</span>
        </p>
      )}
      <Field label={log ? 'Yangi ball' : 'Ball'} error={error?.field === 'score' ? error.msg : null}
        hint={log ? "0 yozsangiz, bu ball butunlay o'chadi" : null}>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Segmented label="Jarima yoki bonus" value={sign} onChange={(v) => { setSign(v); setError(null); }}
            options={[{ id: 'minus', label: 'Jarima (−)' }, { id: 'plus', label: 'Bonus (+)' }]} />
          <input value={amount} inputMode="decimal" autoFocus={!log} onKeyDown={onKey} aria-label="Ball miqdori"
            onChange={(e) => { setAmount(e.target.value.replace(/[^\d.,]/g, '')); setError(null); }}
            placeholder="masalan 2" className={`${inputCls(error?.field === 'score')} !mt-0 w-32`} />
          {score !== null && score !== 0 && <span className="num text-[14px] font-semibold">{fmtBall(score)}</span>}
        </div>
      </Field>
      <Field label={log ? "Nega o'zgartiryapsiz" : 'Sabab'} error={error?.field === 'reason' ? error.msg : null}
        hint={log ? 'Ball yozuvining oxiriga qo\'shiladi — xodim ham, boshqalar ham ko\'radi' : 'Xodimning ball tarixida shu yozuv ko\'rinadi'}>
        <input value={reason} maxLength={300} autoFocus={Boolean(log)} onKeyDown={onKey}
          onChange={(e) => { setReason(e.target.value); setError(null); }}
          placeholder={log ? 'masalan: kechikish zavod sababli bo\'lgan' : 'masalan: shanba kuni qo\'shimcha ishladi'}
          className={inputCls(error?.field === 'reason')} />
      </Field>
      <Note>Xodimga Telegram'da xabar bormaydi, oylik kuni surilmaydi.</Note>
    </Dialog>
  );
}
