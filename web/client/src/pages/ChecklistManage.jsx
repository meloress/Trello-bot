import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, Check, Pencil, Plus, Search } from 'lucide-react';
import { ROLE, api, fmtBall, fmtDay, useApi } from '../lib';
import { Button, Card, Empty, ErrorBox, Loading, Status, cx } from '../components/ui';
import { DeleteButton, Dialog, inputCls } from '../components/Dialog';
import { Field, Note } from './Employees';

/**
 * Checklist bot — paneldan (2026-12-09): har kungi savollar (Checklist sahifasida), rahbarlar, nazoratchilar va
 * bot sozlamalari (Sozlamalar sahifasida). Yozish Checklist botning o'zi orqali (web/src/routes/checklist.js),
 * shuning uchun savol qaysi kundan boshlanishi va yuborilgan savolni tahrirlash qoidasi Mini App'dagidek.
 */

const ballText = (p, rate) => (p === null || p === undefined ? `${fmtBall(-(rate ?? 0))} (umumiy)` : fmtBall(-p));
const todayIso = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10); // Toshkent

/** Ko'p kishini tanlash: qidiruv, belgilash, tanlanganlar soni. disabled(p) — sabab matni yoki null. */
function PeoplePicker({ people, value, onChange, disabled = () => null, label }) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) => p.full_name.toLowerCase().includes(q.trim().toLowerCase()));
  const pickable = shown.filter((p) => !disabled(p));
  const allOn = pickable.length > 0 && pickable.every((p) => value.includes(p.id));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const toggleAll = () => onChange(allOn ? value.filter((id) => !pickable.some((p) => p.id === id))
    : [...new Set([...value, ...pickable.map((p) => p.id)])]);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-soft">{label} · tanlandi: <b className="text-ink">{value.length}</b></span>
        {pickable.length > 1 && <button type="button" onClick={toggleAll} className="text-[12.5px] text-brand hover:underline">{allOn ? 'Hammasini olib tashlash' : 'Hammasini belgilash'}</button>}
      </div>
      <label className="relative mt-1.5 block">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism bo'yicha qidirish" aria-label={`${label}: qidirish`}
          className={cx(inputCls(false), 'mt-0 pl-9')} />
      </label>
      <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-line">
        {shown.map((p) => {
          const why = disabled(p);
          return (
            <li key={p.id} className="border-b border-line last:border-b-0">
              <label className={cx('flex items-center gap-2.5 px-3 py-2 text-[13.5px]', why ? 'cursor-not-allowed text-faint' : 'cursor-pointer hover:bg-sunken/70')}>
                <input type="checkbox" checked={value.includes(p.id)} disabled={Boolean(why)} onChange={() => toggle(p.id)} className="h-4 w-4 accent-[rgb(var(--brand))]" />
                <span className="min-w-0 flex-1 truncate">{p.full_name}
                  <span className="ml-1.5 text-[12px] text-faint">{[ROLE[p.role] || p.role, p.department].filter(Boolean).join(' · ')}</span>
                </span>
                {why ? <span className="shrink-0 text-[12px]">{why}</span> : p.started_bot === false && <span className="shrink-0 text-[12px] text-warn">botni ochmagan</span>}
              </label>
            </li>
          );
        })}
        {!shown.length && <li className="px-3 py-3 text-[13px] text-faint">Hech kim topilmadi</li>}
      </ul>
    </div>
  );
}

function PointsChoice({ options, value, onChange, rate }) {
  return (
    <Field label="Muhimligi — javob berilmasa jarima" hint={`Odatiy jarima: ${fmtBall(-(rate ?? 0))} ball har javobsiz savolga`}>
      <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Ball">
        {options.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={value === p} onClick={() => onChange(p)}
            className={cx('rounded-lg border px-3 py-1.5 text-[13.5px] font-medium', value === p ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft hover:bg-sunken')}>
            {fmtBall(-p)}
          </button>
        ))}
      </div>
    </Field>
  );
}

function NewQuestionDialog({ data, preselect, onClose, onDone }) {
  const [text, setText] = useState('');
  const [points, setPoints] = useState(data.points[0] ?? null);
  const [who, setWho] = useState(preselect ? [preselect] : []);
  const [readers, setReaders] = useState([]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async (close) => {
    if (text.trim().length < 1) return setError('Savol matnini yozing');
    if (!who.length) return setError('Kim javob berishini tanlang');
    setBusy(true);
    setError(null);
    try {
      const r = await api('/api/checklist/questions', { method: 'POST', body: JSON.stringify({ text: text.trim(), points, employee_ids: who, reader_ids: readers }) });
      onDone(`${r.count} kishiga yozildi — ${r.day} ${data.start_time} dan boshlab har kuni so'raladi`);
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title="Yangi savol" sub={`Har kuni ${data.start_time} da so'raladi, o'chirmaguningizcha. ${data.start_time} dan keyin yozilsa — ertadan boshlanadi.`}
      onClose={onClose} error={error}
      footer={(close) => <>
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Savol matni" hint={`${text.length} / 1000`}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3}
          placeholder="Masalan: Bugun qaysi mijozlarga qo'ng'iroq qildingiz?" className={inputCls(false)} />
      </Field>
      {data.points.length > 0 && <PointsChoice options={data.points} value={points} onChange={setPoints} rate={data.rate} />}
      <PeoplePicker label="Kim javob beradi" people={data.people} value={who} onChange={setWho}
        disabled={(p) => (p.has_telegram ? null : "Telegram yo'q")} />
      <PeoplePicker label="Javobni kim ko'radi (ixtiyoriy)" people={data.people} value={readers} onChange={setReaders} />
      <Note>Xodim javob yozishi bilan javob shu odamlarga ham boradi. Admin va rahbarlar {data.deadline_time} dagi yig'mani baribir oladi.</Note>
    </Dialog>
  );
}

function EditQuestionDialog({ q, data, onClose, onDone }) {
  const options = [...new Set([...data.points, ...(q.points !== null ? [q.points] : [])])].sort((a, b) => a - b);
  const [text, setText] = useState(q.text);
  const [points, setPoints] = useState(q.points); // umumiy ball bilan turgan savolga jimgina boshqa ball qo'yilmasin
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async (close) => {
    if (!text.trim()) return setError('Savol matnini yozing');
    if (points === null) return setError('Muhimligini tanlang');
    setBusy(true);
    setError(null);
    try {
      await api(`/api/checklist/questions/${q.id}`, { method: 'PUT', body: JSON.stringify({ text: text.trim(), points }) });
      onDone("Saqlandi");
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/checklist/questions/${q.id}`, { method: 'DELETE' });
      onDone("O'chirildi — ertadan so'ralmaydi");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };
  return (
    <Dialog title="Savolni o'zgartirish" sub={q.full_name} onClose={onClose} error={error}
      footer={(close) => <>
        <DeleteButton what="Savol" onDelete={async () => { const ok = await remove(); if (ok) close(); return ok; }} />
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => save(close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      <Field label="Savol matni" hint={`${text.length} / 1000`}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} className={inputCls(false)} />
      </Field>
      {options.length > 0 && <PointsChoice options={options} value={points} onChange={setPoints} rate={data.rate} />}
      <Note>Savol allaqachon yuborilgan bo'lsa, o'tgan kunlar o'zgarmaydi — yangi matn keyingi yuborishdan boshlab so'raladi.</Note>
    </Dialog>
  );
}

/** Checklist sahifasidagi blok: kimga qanday savol har kuni so'ralyapti. */
export function QuestionsCard({ onChanged }) {
  const { data, error, reload: load } = useApi('/api/checklist/questions');
  const [dialog, setDialog] = useState(null); // { kind: 'new', preselect } | { kind: 'edit', q }
  const [msg, setMsg] = useState(null);
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const m = new Map();
    for (const x of data?.questions || []) {
      if (!m.has(x.employee_id)) m.set(x.employee_id, { id: x.employee_id, name: x.full_name, list: [] });
      m.get(x.employee_id).list.push(x);
    }
    return [...m.values()];
  }, [data]);
  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!data) return <Card title="Har kungi savollar"><Loading compact /></Card>;
  const names = new Map(data.people.map((p) => [p.id, p.full_name]));
  const needle = q.trim().toLowerCase();
  const shown = groups.filter((g) => g.name.toLowerCase().includes(needle) || g.list.some((x) => x.text.toLowerCase().includes(needle)));
  const today = todayIso();
  const done = (text) => { setMsg(text); load(); onChanged?.(); };
  const up = async (x) => {
    try {
      await api(`/api/checklist/questions/${x.id}/up`, { method: 'POST' });
      load();
    } catch (err) {
      setMsg(err.message);
    }
  };

  return (
    <Card title="Har kungi savollar" pad={false}
      hint={`Har kuni ${data.start_time} da yuboriladi, javob muddati ${data.deadline_time}. ${data.questions.length} ta savol, ${groups.length} kishiga`}
      actions={<Button variant="primary" onClick={() => setDialog({ kind: 'new' })}><Plus size={15} aria-hidden /> Yangi savol</Button>}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
        <label className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism yoki savol bo'yicha qidirish" aria-label="Savollardan qidirish" className={cx(inputCls(false), 'mt-0 pl-9')} />
        </label>
        {msg && <p className="text-[13px] text-soft" role="status">{msg}</p>}
      </div>
      {shown.length ? (
        <ul className="divide-y divide-line">
          {shown.map((g) => (
            <li key={g.id} className="px-5 py-3">
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <span className="text-[14px] font-semibold text-ink">{g.name} <span className="font-normal text-faint">· {g.list.length} savol</span></span>
                <Button className="px-2 py-1 text-[12.5px]" onClick={() => setDialog({ kind: 'new', preselect: g.id })}><Plus size={13} aria-hidden /> Savol</Button>
              </div>
              <ol className="space-y-1">
                {g.list.map((x, i) => (
                  <li key={x.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-sunken/60">
                    <span className="num w-5 shrink-0 pt-px text-right text-[12.5px] text-faint">{i + 1}.</span>
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-pre-line text-[13.5px] text-ink">{x.text}</span>
                      <span className="text-[12px] text-faint">
                        javobsiz {ballText(x.points, data.rate)} ball
                        {x.reader_ids?.length ? ` · javobni ko'radi: ${x.reader_ids.map((id) => names.get(id) || `#${id}`).join(', ')}` : ''}
                      </span>
                      {x.day > today && <Status tone="warn">{fmtDay(x.day)} dan boshlanadi</Status>}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      {i > 0 && <button type="button" onClick={() => up(x)} aria-label="Bitta yuqoriga" title="Bitta yuqoriga" className="rounded-lg p-2.5 sm:p-1.5 text-soft hover:bg-panel hover:text-ink"><ArrowUp size={15} /></button>}
                      <button type="button" onClick={() => setDialog({ kind: 'edit', q: x })} aria-label="O'zgartirish" title="O'zgartirish" className="rounded-lg p-2.5 sm:p-1.5 text-soft hover:bg-panel hover:text-ink"><Pencil size={15} /></button>
                    </span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      ) : <div className="p-5"><Empty>{groups.length ? 'Hech narsa topilmadi' : "Hali savol yo'q — «Yangi savol» bilan boshlang."}</Empty></div>}
      {dialog?.kind === 'new' && <NewQuestionDialog data={data} preselect={dialog.preselect} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'edit' && <EditQuestionDialog q={dialog.q} data={data} onClose={() => setDialog(null)} onDone={done} />}
    </Card>
  );
}

/* ---------------- Sozlamalar sahifasi: «Checklist bot» ---------------- */

const CL_FIELDS = [
  { k: 'start_time', label: 'Savol yuborish vaqti', type: 'time', hint: 'Har kuni shu vaqtda xodimlarga savollar ketadi' },
  { k: 'deadline_time', label: 'Javob muddati', type: 'time', hint: "Shu vaqtgacha javob bermagan savolga jarima yoziladi, rahbarlarga yig'ma boradi" },
  { k: 'remind_every_min', label: 'Eslatish oralig\'i', unit: 'daqiqa', min: 0, max: 240, hint: "Javob bermaganlarga shuncha daqiqada bir eslatadi. 0 — eslatmaydi" },
  { k: 'penalty_per_question', label: 'Odatiy jarima', unit: 'ball har javobsiz savolga', min: 0, max: 10, decimal: true, hint: "Savolga alohida ball qo'yilmagan bo'lsa shu yoziladi" },
];
const parsePoints = (s) => s.split(/[\s;]+/).map((x) => x.replace(',', '.')).filter(Boolean).map(Number);
const pointsText = (v) => (v || []).map((x) => String(x).replace('.', ',')).join(' ');

function ViewerDialog({ viewer, people, taken, onClose, onDone }) {
  const [who, setWho] = useState(viewer?.id ?? '');
  const [ids, setIds] = useState(viewer?.employee_ids || []);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async (list, close) => {
    if (!who) return setError('Kim nazoratchi bo\'lishini tanlang');
    setBusy(true);
    setError(null);
    try {
      await api(`/api/checklist/viewers/${who}`, { method: 'PUT', body: JSON.stringify({ employee_ids: list }) });
      onDone();
      close();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={viewer ? viewer.full_name : 'Nazoratchi qo\'shish'} sub="Nazoratchi Checklist botida panelni ochadi va har kuni javoblar yig'masini oladi"
      onClose={onClose} error={error}
      footer={(close) => <>
        {viewer && <DeleteButton what={`${viewer.full_name}ning nazoratchiligi`} onDelete={() => send([], close)} />}
        <Button type="button" onClick={close}>Bekor qilish</Button>
        <Button type="button" variant="primary" disabled={busy || !ids.length} onClick={() => send(ids, close)}><Check size={14} aria-hidden /> Saqlash</Button>
      </>}>
      {!viewer && (
        <Field label="Kim">
          <select value={who} onChange={(e) => { setWho(Number(e.target.value) || ''); setIds((x) => x.filter((i) => i !== Number(e.target.value))); }} className={inputCls(false)}>
            <option value="">Tanlang…</option>
            {people.filter((p) => !taken.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        </Field>
      )}
      <PeoplePicker label="Qaysi xodimlarni kuzatadi" people={people.filter((p) => p.id !== who)} value={ids} onChange={setIds} />
    </Dialog>
  );
}

export function ChecklistSettingsTab() {
  const { data, error, reload: load } = useApi('/api/checklist/settings');
  const [f, setF] = useState(null);
  const [errors, setErrors] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState(null); // null | 'new' | viewer
  const [leader, setLeader] = useState('');
  useEffect(() => {
    const s = data?.settings;
    if (s) setF({ ...Object.fromEntries(CL_FIELDS.map((x) => [x.k, String(s[x.k])])), points: pointsText(s.points) });
  }, [JSON.stringify(data?.settings)]); // rahbar/nazoratchi qo'shilganda yozib turilgan, hali saqlanmagan sozlama o'chmasin
  if (error) return <ErrorBox error={error} onRetry={load} />;
  if (!data || !f) return <Loading />;

  const people = data.employees || [];
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: null })); setMsg(null); };
  const save = async () => {
    const e = {};
    const body = {};
    for (const x of CL_FIELDS) {
      const v = f[x.k].trim().replace(',', '.');
      if (x.type === 'time') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) e[x.k] = 'Vaqtni SS:DD shaklida yozing';
        else body[x.k] = v;
      } else if (!(x.decimal ? /^\d+(\.\d+)?$/ : /^\d+$/).test(v) || Number(v) < x.min || Number(v) > x.max) {
        e[x.k] = `${x.min}–${x.max} oralig'ida ${x.decimal ? 'son' : 'butun son'}`;
      } else body[x.k] = Number(v);
    }
    if (!e.start_time && !e.deadline_time && body.start_time >= body.deadline_time) e.deadline_time = 'Javob muddati yuborish vaqtidan keyin bo\'lsin';
    const pts = parsePoints(f.points);
    if (!pts.length || pts.length > 6 || pts.some((p) => Number.isNaN(p) || p < 0.05 || p > 10)) e.points = "1–6 ta son, har biri 0,05 dan 10 gacha, bo'sh joy bilan: 0,2 0,5 1";
    else body.points = [...new Set(pts.map((p) => Math.round(p * 100) / 100))].sort((a, b) => a - b);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api('/api/checklist/settings', { method: 'PUT', body: JSON.stringify(body) });
      setMsg({ ok: true, text: 'Saqlandi — bot darhol shu bilan ishlaydi' });
      load();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  const setLeaderOn = async (id, on) => {
    try {
      await api(`/api/checklist/leaders/${id}`, { method: 'PUT', body: JSON.stringify({ on }) });
      setLeader('');
      load();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: err.message });
      return false;
    }
  };
  const leaderIds = new Set(data.leaders.map((l) => l.id));

  return (
    <div className="space-y-5">
      <Card title="Checklist bot sozlamalari" hint="Checklist botining Mini App'idagi «Sozlamalar» bilan bir xil">
        <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
          {CL_FIELDS.map((x) => (
            <Field key={x.k} label={x.label} error={errors[x.k]} hint={x.hint}>
              <div className="flex items-center gap-2">
                <input type={x.type || 'text'} inputMode={x.type ? undefined : 'decimal'} value={f[x.k]} onChange={(e) => set(x.k, e.target.value)}
                  className={cx(inputCls(errors[x.k]), 'mt-0 max-w-[9rem]')} />
                {x.unit && <span className="text-[13px] text-soft">{x.unit}</span>}
              </div>
            </Field>
          ))}
          <Field label="Ball variantlari" error={errors.points} hint="Savol yozishda tanlanadigan jarimalar (muhimlik). Bo'sh joy bilan: 0,2 0,5 1">
            <input value={f.points} onChange={(e) => set('points', e.target.value)} className={inputCls(errors.points)} />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant="primary" onClick={save} disabled={busy}><Check size={14} aria-hidden /> Saqlash</Button>
          {msg && <p className={cx('text-[13px]', msg.ok ? 'text-good' : 'text-bad')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        </div>
        <p className="mt-3 text-[12.5px] text-faint">Savollar ketib, javob kutilayotgan paytda ({data.settings.start_time}–{data.settings.deadline_time}) vaqtlarni o'zgartirib bo'lmaydi.</p>
      </Card>

      <Card title="Rahbarlar" hint="Checklist botida panelni ochadi va har kuni hamma xodimning javoblar yig'masini oladi. Admin bularsiz ham oladi">
        {data.leaders.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {data.leaders.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 font-medium">{l.full_name}</span>
                <DeleteButton what={`${l.full_name}ning rahbarligi`} onDelete={() => setLeaderOn(l.id, false)} />
              </li>
            ))}
          </ul>
        ) : <Empty>Rahbar tayinlanmagan.</Empty>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select value={leader} onChange={(e) => setLeader(e.target.value)} aria-label="Rahbar qilinadigan xodim" className={cx(inputCls(false), 'mt-0 max-w-xs')}>
            <option value="">Xodimni tanlang…</option>
            {people.filter((p) => !leaderIds.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <Button disabled={!leader} onClick={() => setLeaderOn(Number(leader), true)}><Plus size={14} aria-hidden /> Rahbar qilish</Button>
        </div>
      </Card>

      <Card title="Nazoratchilar" hint="Kamida bitta xodim biriktirilgan odam Checklist botida panelni ochadi va javoblar yig'masini oladi"
        actions={<Button onClick={() => setViewer('new')}><Plus size={14} aria-hidden /> Nazoratchi qo'shish</Button>}>
        {data.viewers.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {data.viewers.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{v.full_name}</span>
                  <span className="block truncate text-[12.5px] text-soft">{v.employee_ids.length} xodim: {v.employee_ids.map((i) => nameOf.get(i) || `#${i}`).join(', ')}</span>
                </span>
                <Button className="px-2 py-1 text-[12.5px]" onClick={() => setViewer(v)}><Pencil size={13} aria-hidden /> O'zgartirish</Button>
              </li>
            ))}
          </ul>
        ) : <Empty>Nazoratchi yo'q.</Empty>}
      </Card>
      {viewer && <ViewerDialog viewer={viewer === 'new' ? null : viewer} people={people} taken={new Set(data.viewers.map((v) => v.id))} onClose={() => setViewer(null)} onDone={load} />}
    </div>
  );
}
