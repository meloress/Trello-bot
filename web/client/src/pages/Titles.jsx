import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { ROLE, api, useApi } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, cx } from '../components/ui';
import { DeleteButton, Dialog, inputCls } from '../components/Dialog';
import { Field, Note, ROLE_HINT, ROLE_ORDER } from './Employees';

/**
 * Lavozimlar (2026-12-09): "Haydovchi", "Buxgalter" kabi nomlar. Har biri 6 ta roldan biri kabi ishlaydi —
 * xodimning roli o'sha bo'ladi, botlar uchun hech narsa o'zgarmaydi; nom panelda ko'rinadi.
 */
export function TitleDialog({ onClose, onSaved }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('worker');
  const [error, setError] = useState(null); // { msg, field }
  const [busy, setBusy] = useState(false);
  const save = async (close) => {
    if (name.trim().length < 2) return setError({ field: 'name', msg: 'Lavozim nomini yozing' });
    setBusy(true);
    try {
      const t = await api('/api/employees/titles', { method: 'POST', body: JSON.stringify({ name, role }) });
      onSaved(t);
      close();
    } catch (x) {
      setError({ msg: x.message, field: x.field });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="Yangi lavozim" sub="Masalan: Haydovchi, Buxgalter, Omborchi. Bot uni tanlangan rol kabi ishlatadi, panelda esa lavozim nomi ko'rinadi."
      onClose={onClose} error={error && error.field !== 'name' ? error.msg : null}
      footer={(close) => <>
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Lavozim nomi" error={error?.field === 'name' ? error.msg : null}>
        <input value={name} maxLength={60} autoFocus onChange={(e) => { setName(e.target.value); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
          placeholder="masalan: Haydovchi" className={inputCls(error?.field === 'name')} />
      </Field>
      <Field label="Qaysi rol kabi ishlaydi">
        <div role="radiogroup" aria-label="Qaysi rol kabi ishlaydi" className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ROLE_ORDER.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => setRole(r)}
              className={cx('flex flex-col justify-start rounded-lg border px-3 py-2 text-left', role === r ? 'border-brand bg-brand/5' : 'border-line hover:border-brand/40')}>
              <span className="block text-[13.5px] font-medium">{ROLE[r]}</span>
              <span className="mt-0.5 block text-[11.5px] leading-snug text-faint">{ROLE_HINT[r]}</span>
            </button>
          ))}
        </div>
      </Field>
      {['admin', 'supervisor'].includes(role) && <Note tone="warn">Bu lavozimdagi xodim botlarda va panelda {ROLE[role].toLowerCase()} huquqini oladi.</Note>}
    </Dialog>
  );
}

/** Sozlamalar sahifasidagi «Lavozimlar» bo'limi. */
export function TitlesTab() {
  const { data, error, reload } = useApi('/api/employees/titles');
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState(null);
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const remove = async (t) => {
    try {
      await api(`/api/employees/titles/${t.id}`, { method: 'DELETE' });
      reload();
      return true;
    } catch (x) {
      setMsg(x.message);
      return false;
    }
  };
  return (
    <Card title="Lavozimlar" hint="Har bir lavozim 6 ta roldan biri kabi ishlaydi. Xodim qo'shishda rollar qatorida chiqadi"
      actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} aria-hidden /> Yangi lavozim</Button>}>
      {msg && <p className="mb-3 text-[13px] text-bad" role="alert">{msg}</p>}
      {data.length ? (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {data.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.name}</span>
                <span className="ml-2 text-[13px] text-soft">{ROLE[t.role]} kabi ishlaydi · {t.staff} xodim</span>
              </span>
              <DeleteButton what={`«${t.name}»`} onDelete={() => remove(t)} />
            </li>
          ))}
        </ul>
      ) : <Empty>Lavozim qo'shilmagan — xodimlar faqat 6 ta rol bilan qo'shiladi.</Empty>}
      <p className="mt-3 text-[12.5px] text-faint">Lavozim o'chirilsa, uning xodimlari o'z rolida qoladi — faqat lavozim nomi yo'qoladi.</p>
      {adding && <TitleDialog onClose={() => setAdding(false)} onSaved={() => reload()} />}
    </Card>
  );
}
