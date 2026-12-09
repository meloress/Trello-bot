import { useEffect, useRef, useState } from 'react';
import { Check, EyeOff, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { BOT_SETTINGS, URGENCY, api, fmtBall, fmtHours, useApi } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, Segmented, cx } from '../components/ui';
import { Field, Note } from './Employees';

/**
 * Sozlamalar (2026-12-09): Trello bot Mini App'idagi "Sozlamalar" ekranining hammasi — bo'limlar, jarima jadvali,
 * bot sozlamalari, kunlik eslatmalar. Saqlash botning o'zi orqali (web/src/routes/settings.js), shuning uchun
 * tekshiruvlar va bot ichidagi vaqtlar Mini App'dagi bilan bir xil.
 */

const TABS = [
  { id: 'departments', label: "Bo'limlar" },
  { id: 'rules', label: 'Jarima jadvali' },
  { id: 'bot', label: 'Bot sozlamalari' },
  { id: 'reminders', label: 'Eslatmalar' },
];
const inputCls = (bad) => cx('mt-1.5 w-full rounded-lg border bg-sunken px-3 py-2 text-[14px] text-ink placeholder:text-faint focus:border-brand focus:outline-none',
  bad ? 'border-bad' : 'border-line');
const isInt = (s) => /^\d+$/.test(String(s).trim());
const hoursText = (min, max) => (max === null || max === undefined ? `${min} soatdan ko'p` : `${min}–${max} soat`);

/** Ochiladigan oyna: sarlavha, forma, pastda tugmalar. */
function Dialog({ title, sub, onClose, children, footer, error }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="set-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] overflow-y-auto rounded-card border border-line bg-panel p-0 text-ink backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-panel px-5 py-4">
        <div>
          <h2 id="set-title" className="font-display text-[16px] font-semibold">{title}</h2>
          {sub && <p className="mt-0.5 text-[12.5px] text-soft">{sub}</p>}
        </div>
        <button type="button" onClick={() => ref.current.close()} aria-label="Yopish" className="rounded-lg p-1 text-soft hover:bg-sunken"><X size={18} /></button>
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
function DeleteButton({ what, onDelete, disabled }) {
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

const EMPTY_DEPT = { name: '', default_sla_hours: '', trello_list_id: '', trello_label: '', trello_start_list: '', telegram_chat_id: '',
  factory_name: '', silent_penalty: false, is_hidden: false };

function DeptDialog({ dept, onClose, onSaved }) {
  const [f, setF] = useState(() => (dept ? Object.fromEntries(Object.keys(EMPTY_DEPT).map((k) => [k, dept[k] ?? EMPTY_DEPT[k]])) : EMPTY_DEPT));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); setError(null); };

  const check = () => {
    if (!f.name.trim()) return { field: 'name', msg: "Bo'lim nomini yozing" };
    const sla = String(f.default_sla_hours ?? '').trim();
    if (sla && (!isInt(sla) || Number(sla) < 1 || Number(sla) > 8760)) return { field: 'default_sla_hours', msg: '1 dan 8760 soatgacha butun son' };
    if (String(f.telegram_chat_id).trim() && !/^-?\d+$/.test(String(f.telegram_chat_id).trim())) return { field: 'telegram_chat_id', msg: 'Faqat raqam, masalan -1001234567890' };
    return null;
  };
  const save = async (close) => {
    const bad = check();
    if (bad) return setError(bad);
    setBusy(true);
    try {
      await api(dept ? `/api/settings/trello/departments/${dept.id}` : '/api/settings/trello/departments', { method: 'POST', body: JSON.stringify(f) });
      onSaved();
      close();
    } catch (x) {
      setError({ msg: x.message });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/settings/trello/departments/${dept.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
      return true;
    } catch (x) {
      setError({ msg: x.message });
      return false;
    }
  };
  const err = (k) => (error?.field === k ? error.msg : null);
  const startListNew = f.trello_start_list.trim() && !dept?.trello_start_list;

  return (
    <Dialog title={dept ? dept.name : "Yangi bo'lim"} onClose={onClose} error={error && !error.field ? error.msg : null}
      sub={dept ? `${dept.staff} xodim · o'zgarish Trello bot orqali saqlanadi` : "Nazorat Trello bo'limi. Xodimlarni keyin «Xodimlar» sahifasida shu bo'limga qo'shasiz."}
      footer={(close) => (
        <>
          {dept && <DeleteButton what={`«${dept.name}»`} onDelete={remove} disabled={dept.staff > 0} />}
          <Button type="button" onClick={close}>Bekor qilish</Button>
          <Button type="button" variant="primary" onClick={() => save(close)} disabled={busy}><Check size={15} aria-hidden /> Saqlash</Button>
        </>
      )}>
      <Field label="Nomi" error={err('name')}>
        <input value={f.name} onChange={set('name')} autoFocus={!dept} className={inputCls(err('name'))} placeholder="masalan: Raspil Muborak" />
      </Field>
      <Field label="Reja, soat" error={err('default_sla_hours')}
        hint="Bo'limga tushgan ish shuncha soatda bitishi kerak. Yorliq yoki ro'yxat bilan ochilgan ishning muddati shundan hisoblanadi. Bo'sh — reja yo'q">
        <input value={f.default_sla_hours ?? ''} onChange={set('default_sla_hours')} inputMode="numeric" className={inputCls(err('default_sla_hours'))} placeholder="masalan: 48" />
      </Field>
      <Field label="Trello yorlig'i (Trello'ga kirmaydigan bo'limlar uchun)"
        hint="Kartaga nomida shu so'z bo'lgan yorliq qo'yilsa, ish shu bo'limning hamma ishchisiga ochiladi (raspil kabi). Yorliq olinganda ish yopiladi">
        <input value={f.trello_label} onChange={set('trello_label')} className={inputCls(false)} placeholder="masalan: muborak" />
      </Field>
      <Field label="Boshlanish ro'yxati (upakovka kabi bo'limlar uchun)"
        hint="Karta nomida shu so'z bo'lgan ro'yxatga o'tganda ish bo'limga ochiladi va oxirgi detal QR bilan belgilanganda yopiladi">
        <input value={f.trello_start_list} onChange={set('trello_start_list')} className={inputCls(false)} placeholder="masalan: raspilda tayyor" />
      </Field>
      {startListNew && (
        <Note tone="warn">Shundan keyin bu bo'lim xodimlari Trello'da kartaga qo'shilganda alohida ball olmaydi — ish ro'yxat bo'yicha butun bo'limga ochiladi.</Note>
      )}
      <Field label="Telegram guruh id" error={err('telegram_chat_id')} hint="Bo'limning guruhi — yangi ish va kechikish xabarlari u yerga ham boradi. Bot guruhda bo'lishi kerak">
        <input value={f.telegram_chat_id} onChange={set('telegram_chat_id')} className={inputCls(err('telegram_chat_id'))} placeholder="masalan: -1001234567890" />
      </Field>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Trello ro'yxat id" hint="Bot doskani shu orqali topadi. Bilmasangiz tegmang">
          <input value={f.trello_list_id} onChange={set('trello_list_id')} spellCheck={false} className={inputCls(false)} />
        </Field>
        <Field label="Zavod" hint="Faqat statistikani ajratish uchun">
          <input value={f.factory_name} onChange={set('factory_name')} className={inputCls(false)} />
        </Field>
      </div>
      <label className="flex items-start gap-2.5 text-[13.5px]">
        <input type="checkbox" checked={f.silent_penalty} onChange={set('silent_penalty')} className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]" />
        <span><span className="font-medium text-ink">Ballni xodimning o'ziga aytmaslik</span>
          <span className="block text-[12px] text-faint">Ball yoziladi va rahbar ko'radi, lekin xodimga ball xabari bormaydi</span></span>
      </label>
      <label className="flex items-start gap-2.5 text-[13.5px]">
        <input type="checkbox" checked={f.is_hidden} onChange={set('is_hidden')} className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]" />
        <span><span className="font-medium text-ink">Yashirish</span>
          <span className="block text-[12px] text-faint">Xodim qo'shishda va bo'limlar ro'yxatida ko'rinmaydi. Hech narsa o'chirilmaydi</span></span>
      </label>
      {dept?.staff > 0 && <p className="text-[12px] text-faint">O'chirish uchun avval {dept.staff} xodimni boshqa bo'limga o'tkazing.</p>}
    </Dialog>
  );
}

function DepartmentsTab({ rows, reload }) {
  const [open, setOpen] = useState(null); // null | 'new' | bo'lim
  return (
    <Card pad={false} title="Nazorat Trello bo'limlari" hint="Bosing — o'zgartirish yoki o'chirish"
      actions={<Button variant="primary" onClick={() => setOpen('new')}><Plus size={15} aria-hidden /> Bo'lim qo'shish</Button>}>
      <ul className="divide-y divide-line">
        {rows.map((d) => (
          <li key={d.id}>
            <button onClick={() => setOpen(d)} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 text-left hover:bg-sunken/70">
              <span className="min-w-0">
                <span className={cx('flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium', d.is_hidden ? 'text-soft' : 'text-ink')}>
                  {d.name}
                  {d.is_hidden && <Badge><EyeOff size={12} aria-hidden /> yashirin</Badge>}
                  {d.trello_label && <Badge><Tag size={12} aria-hidden /> yorliq «{d.trello_label}»</Badge>}
                  {d.trello_start_list && <Badge>ro'yxatdan boshlanadi «{d.trello_start_list}»</Badge>}
                  {d.silent_penalty && <Badge>ball aytilmaydi</Badge>}
                </span>
                <span className="block text-[12.5px] text-soft">{d.staff ? `${d.staff} xodim` : 'xodim yo\'q'}</span>
              </span>
              <span className="flex items-center gap-2 text-[13px] text-soft">
                <span className="num">{d.default_sla_hours ? `reja ${fmtHours(d.default_sla_hours)}` : "reja yo'q"}</span>
                <Pencil size={14} aria-hidden className="text-faint" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && <DeptDialog dept={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={reload} />}
    </Card>
  );
}

const Badge = ({ children }) => (
  <span className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[11.5px] font-normal text-soft">{children}</span>
);

/* ---------------- Jarima jadvali ---------------- */

function RuleDialog({ rule, departments, onClose, onSaved }) {
  const [f, setF] = useState({
    department_id: rule?.department_id ?? '', min_hours_late: rule?.min_hours_late ?? '', max_hours_late: rule?.max_hours_late ?? '', score: rule?.score ?? '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setError(null); };
  const check = () => {
    if (!isInt(f.min_hours_late)) return { field: 'min', msg: '0 yoki undan katta butun son' };
    if (String(f.max_hours_late).trim() && (!isInt(f.max_hours_late) || Number(f.max_hours_late) <= Number(f.min_hours_late))) {
      return { field: 'max', msg: "«Dan»dan katta butun son yoki bo'sh (cheksiz)" };
    }
    if (!/^-?\d+$/.test(String(f.score).trim()) || Number(f.score) === 0) return { field: 'score', msg: 'Noldan farqli butun son, jarima — minus bilan (−1)' };
    return null;
  };
  const body = () => ({
    department_id: f.department_id ? Number(f.department_id) : null, min_hours_late: Number(f.min_hours_late),
    max_hours_late: String(f.max_hours_late).trim() ? Number(f.max_hours_late) : null, score: Number(f.score),
  });
  const save = async (close) => {
    const bad = check();
    if (bad) return setError(bad);
    setBusy(true);
    try {
      await api(rule ? `/api/settings/trello/rules/${rule.id}` : '/api/settings/trello/rules', { method: 'POST', body: JSON.stringify(body()) });
      onSaved();
      close();
    } catch (x) {
      setError({ msg: x.message });
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/settings/trello/rules/${rule.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
      return true;
    } catch (x) {
      setError({ msg: x.message });
      return false;
    }
  };
  const err = (k) => (error?.field === k ? error.msg : null);
  return (
    <Dialog title={rule ? 'Qatorni o\'zgartirish' : "Jadvalga qator qo'shish"} onClose={onClose} error={error && !error.field ? error.msg : null}
      sub="Kechikish oralig'i va shu oraliqdagi har bir kun uchun ball"
      footer={(close) => (
        <>
          {rule && <DeleteButton what="Bu qator" onDelete={remove} />}
          <Button type="button" onClick={close}>Bekor qilish</Button>
          <Button type="button" variant="primary" onClick={() => save(close)} disabled={busy}><Check size={15} aria-hidden /> Saqlash</Button>
        </>
      )}>
      <Field label="Qaysi bo'limga" hint="Umumiy — hamma bo'limga. Bo'limga xos qator o'sha bo'limda umumiydan ustun turadi">
        <select value={f.department_id} onChange={set('department_id')} className={inputCls(false)}>
          <option value="">Umumiy (hamma bo'lim)</option>
          {departments.filter((d) => !d.is_hidden || d.id === rule?.department_id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Dan, soat" error={err('min')}><input value={f.min_hours_late} onChange={set('min_hours_late')} inputMode="numeric" className={inputCls(err('min'))} placeholder="0" /></Field>
        <Field label="Gacha, soat" error={err('max')}><input value={f.max_hours_late} onChange={set('max_hours_late')} inputMode="numeric" className={inputCls(err('max'))} placeholder="cheksiz" /></Field>
        <Field label="Ball (kuniga)" error={err('score')}><input value={f.score} onChange={set('score')} className={inputCls(err('score'))} placeholder="-1" /></Field>
      </div>
    </Dialog>
  );
}

function RulesTab({ rules, departments, reload }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="space-y-3">
      <Note>
        Ish muddatidan kechiksa, kechikkan har bir kun uchun shu ball yoziladi va soatlab bo'linadi: 0–24 soat qatorida −1 bo'lsa,
        12 soat kechikkanga −0,5. Eng oxirgi umumiy qatorning «gacha»si bo'sh bo'lishi shart — bo'lmasa juda kech qolgan ish jarimasiz
        o'tib ketadi, bot bunga yo'l qo'ymaydi.
      </Note>
      <Card pad={false} title="Jarima jadvali" hint="Bosing — o'zgartirish yoki o'chirish"
        actions={<Button variant="primary" onClick={() => setOpen('new')}><Plus size={15} aria-hidden /> Qator qo'shish</Button>}>
        {rules.length ? (
          <table className="w-full text-[13.5px]">
            <thead>
              <tr className="text-left text-[12px] text-soft">
                <th className="px-5 py-2 font-medium">Bo'lim</th><th className="px-3 py-2 font-medium">Kechikish</th>
                <th className="px-5 py-2 text-right font-medium">Ball, kuniga</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {rules.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-sunken/70">
                  <td className="px-5 py-2.5">{r.department || <span className="text-soft">Umumiy</span>}</td>
                  <td className="num px-3 py-2.5">{hoursText(r.min_hours_late, r.max_hours_late)}</td>
                  <td className={cx('num px-5 py-2.5 text-right font-semibold', r.score < 0 ? 'text-bad' : 'text-good')}>{fmtBall(r.score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>Jadval bo'sh — kechikkan ishga ball yozilmaydi.</Empty>}
      </Card>
      {open && <RuleDialog rule={open === 'new' ? null : open} departments={departments} onClose={() => setOpen(null)} onSaved={reload} />}
    </div>
  );
}

/* ---------------- Bot sozlamalari ---------------- */

function BotTab({ settings, reload }) {
  const initial = () => Object.fromEntries(BOT_SETTINGS.map((x) => [x.k, x.type === 'bool' ? Boolean(settings[x.k]) : String(settings[x.k] ?? '')]));
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState(null); // { ok, msg }
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(initial()), [settings]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = BOT_SETTINGS.some((x) => String(f[x.k]) !== String(x.type === 'bool' ? Boolean(settings[x.k]) : settings[x.k] ?? ''));

  const check = () => {
    const out = {};
    for (const x of BOT_SETTINGS) {
      const v = String(f[x.k]).trim().replace(',', '.');
      if (x.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) out[x.k] = 'Vaqt: SS:DD, masalan 09:00';
      if (x.type === 'int' && (!isInt(v) || Number(v) < x.min)) out[x.k] = `${x.min} yoki undan katta butun son`;
      if (x.type === 'num' && (v === '' || Number.isNaN(Number(v)) || Number(v) < x.min || Number(v) > x.max)) out[x.k] = `${x.min} dan ${x.max} gacha`;
    }
    return out;
  };
  const save = async () => {
    const bad = check();
    setErrors(bad);
    if (Object.keys(bad).length) return;
    setBusy(true);
    setStatus(null);
    const body = Object.fromEntries(BOT_SETTINGS.map((x) => [x.k, x.type === 'bool' ? f[x.k] : x.type === 'time' ? f[x.k].trim() : Number(String(f[x.k]).replace(',', '.'))]));
    try {
      await api('/api/settings/trello/settings', { method: 'POST', body: JSON.stringify(body) });
      setStatus({ ok: true, msg: 'Saqlandi — bot darhol shu bilan ishlaydi' });
      reload();
    } catch (x) {
      setStatus({ ok: false, msg: x.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Bot sozlamalari" hint="Mini App'dagi «Sozlamalar» bilan bir xil">
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
        {BOT_SETTINGS.map((x) => (x.type === 'bool' ? (
          <label key={x.k} className="flex items-start gap-2.5 text-[13.5px] md:col-span-2">
            <input type="checkbox" checked={f[x.k]} onChange={(e) => setF({ ...f, [x.k]: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[rgb(var(--brand))]" />
            <span><span className="font-medium text-ink">{x.label}</span><span className="block text-[12px] text-faint">{x.hint}</span></span>
          </label>
        ) : (
          <Field key={x.k} label={x.label} error={errors[x.k]} hint={x.hint}>
            <span className="flex items-center gap-2">
              <input value={f[x.k]} type={x.type === 'time' ? 'time' : 'text'} inputMode={x.type === 'time' ? undefined : 'decimal'}
                onChange={(e) => { setF({ ...f, [x.k]: e.target.value }); setStatus(null); }}
                className={cx(inputCls(errors[x.k]), 'max-w-[9rem]')} />
              {x.unit && <span className="mt-1.5 text-[13px] text-soft">{x.unit}</span>}
            </span>
          </Field>
        )))}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <Button variant="primary" onClick={save} disabled={busy || !dirty}><Check size={15} aria-hidden /> Saqlash</Button>
        {dirty && <Button onClick={() => { setF(initial()); setErrors({}); }}>Qaytarish</Button>}
        {status && <span role="status" className={cx('text-[13px]', status.ok ? 'text-good' : 'text-bad')}>{status.msg}</span>}
      </div>
    </Card>
  );
}

/* ---------------- Kunlik eslatmalar ---------------- */

function RemindersTab({ reminders, reload }) {
  const [f, setF] = useState({ time: '', urgency: 'info' });
  const [editing, setEditing] = useState(null); // indeks
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setEditing(null);
      setF({ time: '', urgency: 'info' });
      reload();
    } catch (x) {
      setError(x.message);
    } finally {
      setBusy(false);
    }
  };
  const valid = /^([01]\d|2[0-3]):[0-5]\d$/.test(f.time);
  const save = () => run(() => (editing === null
    ? api('/api/settings/trello/reminders', { method: 'POST', body: JSON.stringify(f) })
    : api(`/api/settings/trello/reminders/${editing}`, { method: 'PUT', body: JSON.stringify({ ...f, was: reminders[editing].time }) })));
  const remove = (i) => run(() => api(`/api/settings/trello/reminders/${i}?time=${encodeURIComponent(reminders[i].time)}`, { method: 'DELETE' }));
  const sorted = reminders.map((r, i) => ({ ...r, i })).sort((a, b) => a.time.localeCompare(b.time));

  return (
    <Card title="Kunlik eslatmalar" hint="Har kuni shu vaqtlarda ochiq ishi bor xodimlarga eslatma boradi">
      {sorted.length ? (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {sorted.map((r) => (
            <li key={r.i} className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4">
              <span className="num w-12 text-[15px] font-semibold text-ink sm:w-14">{r.time}</span>
              <span className="flex-1 text-[13px] text-soft">{URGENCY[r.urgency] || r.urgency}</span>
              <Button className="px-2 py-1 text-[12.5px]" onClick={() => { setEditing(r.i); setF({ time: r.time, urgency: r.urgency }); setError(null); }}
                disabled={busy} aria-label={`${r.time} — o'zgartirish`}><Pencil size={13} aria-hidden /><span className="hidden sm:inline">O'zgartirish</span></Button>
              <Button className="px-2 py-1 text-[12.5px] text-bad" onClick={() => remove(r.i)} disabled={busy} aria-label={`${r.time} — o'chirish`}><Trash2 size={13} aria-hidden /><span className="hidden sm:inline">O'chirish</span></Button>
            </li>
          ))}
        </ul>
      ) : <Empty>Eslatma yo'q — xodimlarga kunlik eslatma bormaydi.</Empty>}
      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
        <Field label={editing === null ? "Yangi eslatma vaqti" : `${reminders[editing]?.time} o'rniga`}>
          <input type="time" value={f.time} onChange={(e) => { setF({ ...f, time: e.target.value }); setError(null); }} className={cx(inputCls(false), 'w-[8.5rem]')} />
        </Field>
        <Field label="Qanday">
          <select value={f.urgency} onChange={(e) => setF({ ...f, urgency: e.target.value })} className={cx(inputCls(false), 'w-[11rem]')}>
            {Object.entries(URGENCY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Button variant="primary" onClick={save} disabled={busy || !valid} className="mb-px py-2">
          {editing === null ? <><Plus size={15} aria-hidden /> Qo'shish</> : <><Check size={15} aria-hidden /> Saqlash</>}
        </Button>
        {editing !== null && <Button onClick={() => { setEditing(null); setF({ time: '', urgency: 'info' }); }} className="mb-px py-2">Bekor qilish</Button>}
      </div>
      {error && <p className="mt-2 text-[13px] text-bad" role="alert">{error}</p>}
    </Card>
  );
}

export default function Settings() {
  const { data, error, loading, reload } = useApi('/api/settings/trello');
  const [tab, setTab] = useState(() => (TABS.some((t) => t.id === sessionStorage.getItem('settingsTab')) ? sessionStorage.getItem('settingsTab') : 'departments'));
  const pick = (id) => { setTab(id); sessionStorage.setItem('settingsTab', id); };
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <div className={cx('space-y-5', loading && 'opacity-60')}>
      <PageHeader title="Sozlamalar" sub="Trello bot: Mini App'dagi sozlamalarning hammasi. Qayerda o'zgartirsangiz ham, ikkalasida bir xil bo'ladi." />
      <Segmented label="Bo'lim" value={tab} onChange={pick} options={TABS} />
      {tab === 'departments' && <DepartmentsTab rows={data.departments} reload={reload} />}
      {tab === 'rules' && <RulesTab rules={data.rules} departments={data.departments} reload={reload} />}
      {tab === 'bot' && <BotTab settings={data.settings} reload={reload} />}
      {tab === 'reminders' && <RemindersTab reminders={data.reminders} reload={reload} />}
    </div>
  );
}
