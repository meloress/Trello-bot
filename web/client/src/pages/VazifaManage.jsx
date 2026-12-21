import { useEffect, useState } from 'react';
import { CalendarClock, Check, Paperclip, Repeat, RotateCcw, Send, XCircle } from 'lucide-react';
import { api, can, currentUser, fmtBall, pickGroups, pickList } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, cx } from '../components/ui';
import { DeleteButton, Dialog, inputCls } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * Vazifa bot — paneldan (2026-12-09): yangi vazifa, ochiq vazifani boshqarish, bot sozlamalari va guruhlar.
 * Hammasi Vazifa botning o'zi orqali (web/src/routes/vazifa.js -> bot panel.py -> actions.py), shuning uchun
 * xodimga xabar, ball, guruh — Telegram'dagi tugmalar bosilgandagidek.
 */

const MAX_FILE = 10 * 1024 * 1024;
const nf = new Intl.NumberFormat('uz-UZ');
const sumText = (v) => (v ? `${nf.format(v).replace(/,/g, ' ')} so'm` : "so'm yo'q");
const ballText = (b) => (b ? `${fmtBall(-b)} ball` : "ball yo'q");

// Muddat — Toshkent vaqti (UTC+5, yozgi vaqt yo'q). Brauzer qaysi zonada bo'lmasin, kiritilgan vaqt Toshkentniki.
const TZ_MS = 5 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const localStr = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const tashNow = () => new Date(Date.now() + TZ_MS);
export const toIso = (local) => (local ? `${local}:00+05:00` : null);
const QUICK = [
  { label: '+2 soat', make: () => localStr(new Date(tashNow().getTime() + 2 * 3600 * 1000)) },
  { label: 'Bugun 18:00', make: () => `${localStr(tashNow()).slice(0, 10)}T18:00` },
  { label: 'Ertaga 12:00', make: () => `${localStr(new Date(tashNow().getTime() + 86400000)).slice(0, 10)}T12:00` },
  { label: 'Ertaga 18:00', make: () => `${localStr(new Date(tashNow().getTime() + 86400000)).slice(0, 10)}T18:00` },
];
/** Muddat tekshiruvi (bot ham tekshiradi): bo'sh, o'tgan yoki bir yildan uzoq. */
export function deadlineError(local) {
  if (!local) return 'Muddatni tanlang';
  const at = Date.parse(toIso(local));
  if (Number.isNaN(at)) return "Muddat noto'g'ri";
  if (at <= Date.now()) return "Bu vaqt o'tib ketgan";
  if (at > Date.now() + 365 * 86400000) return "Muddat bir yildan uzoq bo'lmasin";
  return null;
}

function DeadlineInput({ value, onChange, error }) {
  return (
    <Field label="Muddat (Toshkent vaqti)" error={error}>
      <input type="datetime-local" value={value} onChange={(e) => onChange(e.target.value)} className={inputCls(error)} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {QUICK.map((q) => {
          const v = q.make();
          return <Button key={q.label} type="button" className="px-2 py-1 text-[12px]" disabled={Boolean(deadlineError(v))} onClick={() => onChange(v)}>{q.label}</Button>;
        })}
      </div>
    </Field>
  );
}

/** Bo'lim tugmalari va xodimlar — botning "Kimga?" ro'yxati bilan bir xil (GET /api/vazifa/options). */
function useOptions() {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    api('/api/vazifa/options').then((data) => setState({ data, error: null })).catch((e) => setState({ data: null, error: e.message }));
  }, []);
  return state;
}

function PersonSelect({ dep, value, onChange, error, exclude = [] }) {
  const people = (dep?.people || []).filter((p) => !exclude.includes(p.id));
  return (
    <Field label="Kimga" error={error} hint={people.some((p) => !p.opened) ? "«botni ochmagan» — vazifa u botga /start bosganda yetib boradi, muddat esa hozirdan sanaladi" : null}>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className={inputCls(error)} disabled={!dep}>
        <option value="">{dep ? (people.length ? 'Tanlang' : "Bu bo'limda faol xodim yo'q") : "Avval bo'limni tanlang"}</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>{p.name}{p.kind === 'brigadier' ? ' — brigadir' : ''}{p.opened ? '' : ' · botni ochmagan'}</option>
        ))}
      </select>
    </Field>
  );
}

/** Bo'lim tugmasi — bosilsa ✓ belgi; bir nechtasini belgilash mumkin (chatdagi ✅ kabi). */
function Chip({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx('inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] transition-colors',
        active ? 'border-brand bg-brand/10 font-medium text-ink' : 'border-line text-soft hover:border-brand/50 hover:text-ink')}>
      {active && <Check size={13} className="text-brand" aria-hidden />}{children}
    </button>
  );
}

/** Belgilangan bo'limlar xodimlari, bo'lim nomi ostida; har odam — belgi (har biriga alohida vazifa). */
function PeoplePicker({ groups, value, onChange, error }) {
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const shown = groups.flatMap((g) => g.people);
  const count = shown.filter((p) => value.includes(p.id)).length;
  return (
    <Field label={`Kimga${count ? ` · ${count} kishi belgilandi` : ''}`} error={error}
      hint={shown.some((p) => !p.opened) ? "«botni ochmagan» — vazifa u botga /start bosganda yetib boradi, muddat esa hozirdan sanaladi"
        : 'Har bir belgilangan odamga alohida vazifa boradi'}>
      {!groups.length ? <p className="text-[13px] text-faint">Avval bo'limni belgilang</p> : (
        <div className={cx('max-h-72 overflow-y-auto rounded-lg border', error ? 'border-bad' : 'border-line')}>
          {groups.map((g) => {
            const ids = g.people.map((p) => p.id);
            const allOn = ids.length > 0 && ids.every((id) => value.includes(id));
            return (
              <div key={g.key} role="group" aria-label={g.label}>
                <div className="sticky top-0 z-[1] flex items-center justify-between gap-2 border-b border-line bg-panel px-3 py-1.5 text-[12.5px] font-semibold text-soft">
                  <span>{g.label}</span>
                  {ids.length > 1 && (
                    <button type="button" className="font-normal text-brand underline"
                      onClick={() => onChange(allOn ? value.filter((x) => !ids.includes(x)) : [...new Set([...value, ...ids])])}>
                      {allOn ? 'Belgini olish' : 'Hammasini belgilash'}
                    </button>
                  )}
                </div>
                {g.people.length ? g.people.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-[13.5px] hover:bg-sunken">
                    <input type="checkbox" checked={value.includes(p.id)} onChange={() => toggle(p.id)} className="h-4 w-4 shrink-0 accent-brand" />
                    <span className="min-w-0 flex-1 truncate">{p.name}{p.kind === 'brigadier' && <span className="text-soft"> — brigadir</span>}</span>
                    {!p.opened && <span className="shrink-0 text-[11.5px] text-warn">botni ochmagan</span>}
                  </label>
                )) : <p className="px-3 py-2 text-[13px] text-faint">Bu bo'limda faol xodim yo'q</p>}
              </div>
            );
          })}
        </div>
      )}
    </Field>
  );
}

const readFile = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error("Faylni o'qib bo'lmadi"));
  r.readAsDataURL(file);
});

/** Yangi vazifa — chatdagi "Yangi vazifa" qadamlari bitta formada. */
export function NewTaskDialog({ onClose, onDone }) {
  const { data: opt, error: optError } = useOptions();
  const [f, setF] = useState({ title: '', text: '', all: false, deps: [], picked: [], deadline: '', penalty_ball: 0, penalty_sum: 0 });
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: null, ...(k === 'all' || k === 'deps' ? { dep: null } : {}) })); setError(null); };
  const toggleDep = (key) => { set('deps', f.deps.includes(key) ? f.deps.filter((x) => x !== key) : [...f.deps, key]); set('all', false); };
  const groups = pickGroups(opt?.departments, f.deps);
  const picks = pickList(groups, f.picked);
  const me = currentUser();
  const full = Boolean(me?.rights.full);
  const noEmployee = Boolean(me && !me.employee_id);

  const submit = async (close) => {
    const e = {};
    const title = f.title.replace(/\s+/g, ' ').trim();
    if (title.length < 3 || title.length > 200) e.title = "Nomi 3–200 belgi bo'lsin";
    if (opt && f.text.trim().length > opt.desc_limit) e.text = `Izoh ${opt.desc_limit} belgidan oshmasin`;
    if (!f.all && !f.deps.length) e.dep = "Bo'limni belgilang";
    if (!f.all && f.deps.length && !picks.length) e.picked = 'Kimga berilishini belgilang';
    const de = deadlineError(f.deadline);
    if (de) e.deadline = de;
    if (file && file.size > MAX_FILE) e.file = 'Fayl 10 MB dan katta';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = { title, text: f.text.trim(), deadline: toIso(f.deadline), penalty_ball: f.penalty_ball, penalty_sum: f.penalty_sum,
        ...(f.all ? { dep: 'all' } : { picks }) };
      if (file) body.file = { name: file.name, mime: file.type, data: await readFile(file) };
      const r = await api('/api/vazifa/tasks', { method: 'POST', body: JSON.stringify(body) });
      setDone(r);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Dialog title="Vazifa yuborildi" onClose={onClose} footer={(close) => <Button variant="primary" onClick={close}>Yopish</Button>}>
        <p className="flex items-start gap-2 text-[14px]"><Check size={18} className="mt-0.5 shrink-0 text-good" aria-hidden />
          {done.ids.length > 1 ? `${done.ids.length} ta vazifa berildi (#${done.ids[0]}–#${done.ids[done.ids.length - 1]}).` : `Vazifa #${done.ids[0]} berildi.`} Bot ijrochiga yubordi.</p>
        {done.failed.length > 0 && (
          <Note tone="warn">Yetib bormadi ({done.failed.length}): {done.failed.join(', ')} — botni ochmagan yoki bloklagan. Botga /start bosishi bilan boradi.</Note>
        )}
        {done.errors?.length > 0 && <Note tone="warn">Ba'zilariga berilmadi ({done.errors.length}): {[...new Set(done.errors)].join('; ')}</Note>}
      </Dialog>
    );
  }

  return (
    <Dialog title="Yangi vazifa" sub="Vazifa sizning nomingizdan beriladi — tekshiruvga kelganini panelda ham, Telegram'da ham qabul qilasiz"
      onClose={onClose} error={error}
      footer={(close) => (
        <>
          <Button type="button" onClick={close} disabled={busy}>Bekor qilish</Button>
          <Button type="button" variant="primary" onClick={() => submit(close)} disabled={busy || !opt || noEmployee}><Send size={14} aria-hidden /> {busy ? 'Yuborilmoqda…' : 'Yuborish'}</Button>
        </>
      )}>
      {noEmployee && <Note tone="warn">Loginingiz xodimga bog'lanmagan — vazifa kimning nomidan berilishini bilmaymiz. Admin «Panelga kirish»da loginni xodimga bog'lasin.</Note>}
      {optError && <ErrorBox error={optError} />}
      {!opt && !optError && <Loading compact />}
      {opt && (
        <>
          <Field label="Nima qilish kerak" error={errors.title}>
            <input value={f.title} onChange={(e) => set('title', e.target.value)} maxLength={200} placeholder="masalan: 2600 zakazning eshiklarini qayta bo'yash" className={inputCls(errors.title)} />
          </Field>
          <Field label="Batafsil (ixtiyoriy)" error={errors.text}>
            <textarea value={f.text} onChange={(e) => set('text', e.target.value)} rows={3} className={cx(inputCls(errors.text), 'resize-y')} />
          </Field>
          <Field label="Bo'lim" error={errors.dep} hint="Bir nechtasini belgilash mumkin">
            <div className="flex flex-wrap gap-1.5">
              {opt.departments.map((d) => <Chip key={d.key} active={!f.all && f.deps.includes(d.key)} onClick={() => toggleDep(d.key)}>{d.label}</Chip>)}
              {full && <Chip active={f.all} onClick={() => set('all', !f.all)}>Barchaga</Chip>}
            </div>
          </Field>
          {f.all
            ? <Note>Har bir faol xodimga alohida vazifa boradi (o'zingizdan tashqari).</Note>
            : <PeoplePicker groups={groups} value={f.picked} onChange={(v) => set('picked', v)} error={errors.picked} />}
          <DeadlineInput value={f.deadline} onChange={(v) => set('deadline', v)} error={errors.deadline} />
          <div className="grid gap-3.5 sm:grid-cols-2">
            <Field label="Kechiksa — ball (sutkasiga)">
              <select value={f.penalty_ball} onChange={(e) => set('penalty_ball', Number(e.target.value))} className={inputCls(false)}>
                {opt.balls.map((b) => <option key={b} value={b}>{b ? `${fmtBall(-b)} ball` : '0 — ball yozilmaydi'}</option>)}
              </select>
            </Field>
            <Field label="Kechiksa — summa (sutkasiga)">
              <select value={f.penalty_sum} onChange={(e) => set('penalty_sum', Number(e.target.value))} className={inputCls(false)}>
                {opt.sums.map((s) => <option key={s} value={s}>{s ? sumText(s) : "0 — summa yo'q"}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Fayl yoki rasm (ixtiyoriy, 10 MB gacha)" error={errors.file}
            hint="Fayl avval sizning Telegram chatingizga boradi, bot uni ijrochiga o'sha yerdan yuboradi">
            <label className={cx(inputCls(errors.file), 'flex cursor-pointer items-center gap-2')}>
              <Paperclip size={15} className="text-faint" aria-hidden />
              <span className={cx('min-w-0 flex-1 truncate', !file && 'text-faint')}>{file ? `${file.name} · ${(file.size / 1048576).toFixed(1).replace('.', ',')} MB` : 'Tanlash'}</span>
              <input type="file" className="sr-only" onChange={(e) => { setFile(e.target.files[0] || null); setErrors((x) => ({ ...x, file: null })); }} />
            </label>
            {file && <button type="button" className="mt-1 text-[12.5px] text-soft underline" onClick={() => setFile(null)}>Faylni olib tashlash</button>}
          </Field>
        </>
      )}
    </Dialog>
  );
}

const OPEN = ['sent', 'accepted', 'refused', 'review'];
const REASSIGNABLE = ['sent', 'accepted', 'refused'];

/** Ochiq vazifa uchun boshqaruv (TaskDialog ichida): chatdagi boshqaruv kartasi tugmalari. */
export function TaskControls({ task, onDone }) {
  const [mode, setMode] = useState(null);
  const [reason, setReason] = useState('');
  const [deadline, setDeadline] = useState('');
  const [dep, setDep] = useState('');
  const [person, setPerson] = useState(null);
  const [opt, setOpt] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (mode === 'reassign' && !opt) api('/api/vazifa/options').then(setOpt).catch((e) => setError(e.message)); }, [mode, opt]);
  if (!can('vazifa.manage') || !OPEN.includes(task.status)) return null;

  const run = async (action, body = {}) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/vazifa/tasks/${task.id}/${action}`, { method: 'POST', body: JSON.stringify(body) });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const pick = (m) => { setMode(m); setError(null); setReason(''); setDeadline(''); setDep(''); setPerson(null); };
  const reasonOk = reason.replace(/\s+/g, ' ').trim().length >= 3;
  const active = task.assignees.filter((a) => !a.removed_at).map((a) => a.employee_id);

  return (
    <section className="mt-5 rounded-lg border border-line p-3" aria-label="Boshqarish">
      <h3 className="mb-2 text-[14px] font-semibold">Boshqarish</h3>
      <div className="flex flex-wrap gap-2">
        {task.status === 'review' && <Button variant="primary" disabled={busy} onClick={() => pick('approve')}><Check size={14} aria-hidden /> Qabul qilish</Button>}
        {task.status === 'review' && <Button disabled={busy} onClick={() => pick('back')}><RotateCcw size={14} aria-hidden /> Qaytarish</Button>}
        <Button disabled={busy} onClick={() => pick('deadline')}><CalendarClock size={14} aria-hidden /> Muddatni o'zgartirish</Button>
        {REASSIGNABLE.includes(task.status) && <Button disabled={busy} onClick={() => pick('reassign')}><Repeat size={14} aria-hidden /> Boshqaga berish</Button>}
        <Button disabled={busy} className="text-bad" onClick={() => pick('cancel')}><XCircle size={14} aria-hidden /> Bekor qilish</Button>
      </div>
      {mode && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          {mode === 'approve' && <p className="text-[13.5px]">Vazifa yopiladi, ijrochiga «qabul qilindi» boradi{task.overdue ? ', kechikkan soatlar uchun jarima yoziladi' : ''}.</p>}
          {(mode === 'back' || mode === 'cancel') && (
            <Field label={mode === 'back' ? 'Nima uchun qaytaryapsiz' : 'Bekor qilish sababi'} hint="Ijrochiga shu matn boradi">
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} className={cx(inputCls(false), 'resize-y')} />
            </Field>
          )}
          {mode === 'cancel' && <p className="text-[12.5px] text-soft">Shu paytgacha yozilgan jarima qoladi.</p>}
          {mode === 'deadline' && <DeadlineInput value={deadline} onChange={setDeadline} error={deadline ? deadlineError(deadline) : null} />}
          {mode === 'reassign' && (opt ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Bo'lim">
                <select value={dep} onChange={(e) => { setDep(e.target.value); setPerson(null); }} className={inputCls(false)}>
                  <option value="">Tanlang</option>
                  {opt.departments.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                </select>
              </Field>
              <PersonSelect dep={opt.departments.find((d) => d.key === dep)} value={person} onChange={setPerson} exclude={active} />
            </div>
          ) : !error && <Loading compact />)}
          {error && <p className="text-[13px] text-bad" role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={busy} onClick={() => pick(null)}>Ortga</Button>
            {mode === 'approve' && <Button variant="primary" disabled={busy} onClick={() => run('approve')}>Ha, qabul qilish</Button>}
            {mode === 'back' && <Button variant="primary" disabled={busy || !reasonOk} onClick={() => run('back', { reason })}>Qaytarish</Button>}
            {mode === 'cancel' && <Button variant="danger" disabled={busy || !reasonOk} onClick={() => run('cancel', { reason })}>Ha, bekor qilish</Button>}
            {mode === 'deadline' && <Button variant="primary" disabled={busy || Boolean(deadlineError(deadline))} onClick={() => run('deadline', { deadline: toIso(deadline) })}>Saqlash</Button>}
            {mode === 'reassign' && <Button variant="primary" disabled={busy || !person} onClick={() => run('reassign', { dep, employee_id: person })}>Berish</Button>}
          </div>
        </div>
      )}
    </section>
  );
}

const VZ_FIELDS = [
  { k: 'refuse_window_min', label: 'Rad etish vaqti', unit: 'daqiqa', min: 0, max: 1440, hint: "Ijrochi shuncha vaqt ichida rad eta oladi, keyin vazifa o'zi qabul qilinadi. 0 — rad etib bo'lmaydi" },
  { k: 'warn_before_min', label: 'Muddat yaqinlashganda ogohlantirish', unit: 'daqiqa qolganda', min: 0, max: 1440, hint: "0 — ogohlantirmaydi" },
  { k: 'overdue_repeat_hours', label: 'Kechikkan vazifa haqida qayta eslatish', unit: 'soatda bir', min: 0, max: 72, hint: '0 — qayta eslatmaydi' },
  { k: 'review_remind_hours', label: 'Tekshiruvda turgan vazifani eslatish', unit: 'soatdan keyin', min: 0, max: 72, hint: "Vazifa bergan odamga «tekshirib qo'ying» deb eslatadi" },
];
const listText = (v) => (v || []).join(', ');
const splitList = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

/** Sozlamalar sahifasidagi «Vazifa bot» bo'limi: Mini App'dagi admin sozlamalari va guruhlar. */
export function VazifaSettingsTab() {
  const [state, setState] = useState({ data: null, error: null });
  const load = () => api('/api/vazifa/settings').then((data) => setState({ data, error: null })).catch((e) => setState({ data: null, error: e.message }));
  useEffect(() => { load(); }, []);
  const [f, setF] = useState(null);
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const s = state.data?.settings;
    if (s) setF({ ...Object.fromEntries(VZ_FIELDS.map((x) => [x.k, String(s[x.k])])), deadline_presets: listText(s.deadline_presets), stats_times: listText(s.stats_times) });
  }, [state.data]);
  if (state.error) return <ErrorBox error={state.error} onRetry={load} />;
  if (!state.data || !f) return <Loading />;

  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: null })); setMsg(null); };
  const save = async () => {
    const e = {};
    const body = {};
    for (const x of VZ_FIELDS) {
      const v = f[x.k].trim();
      if (!/^\d+$/.test(v) || Number(v) < x.min || Number(v) > x.max) e[x.k] = `${x.min}–${x.max} oralig'ida butun son`;
      else body[x.k] = Number(v);
    }
    const presets = splitList(f.deadline_presets);
    if (presets.length < 1 || presets.length > 8 || presets.some((p) => !/^(\+\d+[hm]|(today|tomorrow) \d{1,2}:\d{2})$/.test(p))) {
      e.deadline_presets = "1–8 ta, vergul bilan: +2h, +30m, today 18:00, tomorrow 12:00";
    } else body.deadline_presets = presets;
    const times = splitList(f.stats_times);
    if (times.length > 4 || times.some((t) => !/^([01]?\d|2[0-3]):[0-5]\d$/.test(t))) e.stats_times = '0–4 ta, vergul bilan: 09:00, 18:00';
    else body.stats_times = times.map((t) => t.padStart(5, '0'));
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api('/api/vazifa/settings', { method: 'PUT', body: JSON.stringify(body) });
      setMsg({ ok: true, text: 'Saqlandi — bot darhol shu bilan ishlaydi' });
      load();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  const removeGroup = async (g) => {
    try {
      await api(`/api/vazifa/groups/${g.id}`, { method: 'DELETE' });
      load();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: err.message });
      return false;
    }
  };

  return (
    <div className="space-y-5">
      <Card title="Vazifa bot sozlamalari" hint="Vazifa botining Mini App'idagi «Sozlamalar» bilan bir xil">
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          {VZ_FIELDS.map((x) => (
            <Field key={x.k} label={x.label} error={errors[x.k]} hint={x.hint}>
              <div className="flex items-center gap-2">
                <input inputMode="numeric" value={f[x.k]} onChange={(e) => set(x.k, e.target.value)} className={cx(inputCls(errors[x.k]), 'mt-0 max-w-[9rem]')} />
                <span className="text-[13px] text-soft">{x.unit}</span>
              </div>
            </Field>
          ))}
          <Field label="Muddat tugmalari" error={errors.deadline_presets} hint="Vazifa berishda chiqadigan tayyor muddatlar. +2h — 2 soat, +30m — 30 daqiqa, today 18:00 — bugun 18:00, tomorrow 12:00 — ertaga">
            <input value={f.deadline_presets} onChange={(e) => set('deadline_presets', e.target.value)} className={inputCls(errors.deadline_presets)} />
          </Field>
          <Field label="Statistika vaqtlari" error={errors.stats_times} hint="Kuniga shu vaqtlarda rahbarlarga vazifalar statistikasi boradi. Bo'sh — yubormaydi">
            <input value={f.stats_times} onChange={(e) => set('stats_times', e.target.value)} placeholder="masalan: 09:00, 18:00" className={inputCls(errors.stats_times)} />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant="primary" onClick={save} disabled={busy}><Check size={14} aria-hidden /> Saqlash</Button>
          {msg && <p className={cx('text-[13px]', msg.ok ? 'text-good' : 'text-bad')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        </div>
      </Card>
      <Card title="Ulangan guruhlar" hint="Vazifa xabarlari boradigan Telegram guruhlari. Guruh ulash — guruhda botga /ulash yozib">
        {state.data.groups.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {state.data.groups.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1"><span className="font-medium">{g.title}</span><span className="ml-2 text-[13px] text-soft">{g.department}</span></span>
                <DeleteButton what={`«${g.title}»`} onDelete={() => removeGroup(g)} />
              </li>
            ))}
          </ul>
        ) : <Empty>Guruh ulanmagan — vazifa xabarlari faqat odamlarga shaxsan boradi.</Empty>}
      </Card>
    </div>
  );
}

