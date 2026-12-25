import { useEffect, useRef, useState } from 'react';
import { Camera, Pencil, Trash2 } from 'lucide-react';
import { ROLE, api, can, fmtDt, loadFaces, useFace } from '../lib';
import { Button, Face, cx } from './ui';

const SIDE = 320; // serverga ketadigan rasm tomoni, px
const MAX_BYTES = 68 * 1024; // server chegarasi (src/face.js) 70 KB
const clamp = (v, m) => Math.min(m, Math.max(-m, v));

/** Canvas -> base64 JPEG; og'ir chiqsa sifat pasayadi. Suratning joyi (GPS) kabi yashirin ma'lumoti ham shu yerda qolib ketadi. */
async function toJpeg(canvas) {
  for (const q of [0.88, 0.75, 0.6, 0.4]) {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= MAX_BYTES) {
      return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(blob); });
    }
  }
  throw new Error("Bu rasm juda og'ir — boshqasini tanlang");
}

/** Rasmni doiraga joylash: suriladi (barmoq, sichqoncha, strelkalar) va kattalashadi. Ko'ringan narsa — saqlanadigan narsa. */
function CropDialog({ img, onClose, onSave }) {
  const ref = useRef(null);
  const canvas = useRef(null);
  const drag = useRef(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 }); // x, y — rasm markazining siljishi, SIDE o'lchovida
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fit = SIDE / Math.min(img.naturalWidth, img.naturalHeight);
  const move = (next) => setView((v) => {
    const n = { ...v, ...next(v) };
    const k = fit * n.zoom; // chetida bo'sh joy qolmasin
    return { zoom: n.zoom, x: clamp(n.x, (img.naturalWidth * k - SIDE) / 2), y: clamp(n.y, (img.naturalHeight * k - SIDE) / 2) };
  });
  useEffect(() => { ref.current.showModal(); }, []);
  useEffect(() => {
    const c = canvas.current.getContext('2d');
    const w = img.naturalWidth * fit * view.zoom, h = img.naturalHeight * fit * view.zoom;
    c.imageSmoothingQuality = 'high';
    c.fillStyle = '#fff'; // shaffof PNG qora chiqmasin
    c.fillRect(0, 0, SIDE, SIDE);
    c.drawImage(img, (SIDE - w) / 2 + view.x, (SIDE - h) / 2 + view.y, w, h);
  }, [img, view]);

  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; };
  const pull = (e) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    const k = SIDE / e.currentTarget.clientWidth, dx = (e.clientX - d.x) * k, dy = (e.clientY - d.y) * k;
    drag.current = { id: d.id, x: e.clientX, y: e.clientY };
    move((v) => ({ x: v.x + dx, y: v.y + dy }));
  };
  const up = () => { drag.current = null; };
  const keys = (e) => {
    const s = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
    if (!s) return;
    e.preventDefault();
    move((v) => ({ x: v.x + s[0], y: v.y + s[1] }));
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try { await onSave(await toJpeg(canvas.current)); ref.current.close(); } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="crop-title"
      className="m-auto w-[min(380px,calc(100vw-32px))] rounded-card border border-line bg-panel p-5 text-ink backdrop:bg-black/50">
      <h2 id="crop-title" className="font-display text-[17px] font-semibold">Rasmni joylang</h2>
      <p className="mt-1 text-[13px] text-soft">Rasmni surib, yuzingizni o'rtaga keltiring.</p>
      <canvas ref={canvas} width={SIDE} height={SIDE} tabIndex={0} role="img" aria-label="Profil rasmi. Strelkalar bilan ham suriladi"
        onPointerDown={down} onPointerMove={pull} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}
        className="mx-auto mt-4 block w-[240px] cursor-grab touch-none !rounded-full ring-4 ring-brand/25 active:cursor-grabbing" />
      <label className="mt-5 block text-[13px] text-soft">Kattalashtirish
        <input type="range" min={1} max={4} step={0.01} value={view.zoom} className="race-slider mt-1 block w-full"
          onChange={(e) => { const z = Number(e.target.value); move((v) => ({ zoom: z, x: (v.x * z) / v.zoom, y: (v.y * z) / v.zoom })); }} />
      </label>
      {error && <p className="mt-3 text-[13px] text-bad" role="alert">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={() => ref.current.close()} disabled={busy}>Bekor qilish</Button>
        <Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Saqlanmoqda…' : 'Saqlash'}</Button>
      </div>
    </dialog>
  );
}

function NameForm({ me, save, onDone }) {
  const [name, setName] = useState(me.display_name || me.full_name);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async (value) => {
    setBusy(true);
    setError(null);
    try { await save({ display_name: value }); onDone(); } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) send(name); }} className="space-y-2">
      <label className="block text-[13px] text-soft">Panelda ko'rinadigan ismingiz
        <input value={name} onChange={(e) => { setName(e.target.value); setError(null); }} maxLength={40} autoFocus autoComplete="off"
          aria-invalid={Boolean(error)}
          className="mt-1 block w-full max-w-[340px] rounded-lg border border-line bg-sunken px-3 py-2 text-[16px] text-ink focus:border-brand focus:outline-none" />
      </label>
      {error && <p className="text-[13px] text-bad" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy}>Saqlash</Button>
        <Button type="button" onClick={onDone} disabled={busy}>Bekor qilish</Button>
        {me.display_name && <Button type="button" onClick={() => send(null)} disabled={busy}>Asl ismimga qaytarish</Button>}
      </div>
    </form>
  );
}

/** Profil boshi: rasm va ismni har kim o'zi qo'yadi. Login va asl ism o'zgarmaydi — rahbar adashmasin. */
export default function ProfileCard({ me, onSaved }) {
  const file = useRef(null);
  const [img, setImg] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const photo = useFace(me.full_name)?.photo;
  const save = async (body) => {
    await api('/api/me/profile', { method: 'POST', body: JSON.stringify(body) });
    await loadFaces();
    onSaved();
  };
  const pick = (e) => {
    const f = e.target.files[0];
    e.target.value = ''; // o'sha faylni qayta tanlasa ham ishlasin
    if (!f) return;
    setError(null);
    const url = URL.createObjectURL(f);
    const i = new Image();
    i.onerror = () => { URL.revokeObjectURL(url); setError('Bu rasm ochilmadi. JPG yoki PNG rasm tanlang.'); };
    i.onload = () => (i.naturalWidth && i.naturalHeight ? setImg(i) : i.onerror()); // o'lchamsiz SVG
    i.src = url;
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try { await save({ photo: null }); } catch (x) { setError(x.message); }
    setBusy(false);
  };
  return (
    <section className="pf-hero rounded-card border border-line bg-panel shadow-card">
      <div className="pf-cover" />
      <div className="flex flex-col gap-x-5 gap-y-3 px-5 pb-5 sm:flex-row sm:px-6">
        <div className="relative z-[1] w-[104px] shrink-0">
          <span className="pf-av font-display"><Face name={me.full_name} /></span>
          <button type="button" onClick={() => file.current.click()} aria-label={photo ? 'Rasmni almashtirish' : "Rasm qo'yish"} title={photo ? 'Rasmni almashtirish' : "Rasm qo'yish"}
            className="absolute -right-1 top-3 z-[2] grid h-9 w-9 place-items-center rounded-full border-[3px] border-panel bg-brand text-white hover:brightness-110">
            <Camera size={15} aria-hidden />
          </button>
          <input ref={file} type="file" accept="image/*" onChange={pick} className="hidden" aria-hidden tabIndex={-1} />
        </div>
        <div className="min-w-0 flex-1 sm:pt-3">
          {editing ? <NameForm me={me} save={save} onDone={() => setEditing(false)} /> : (
            <h2 className="font-display text-[22px] font-semibold leading-tight tracking-tight text-ink [overflow-wrap:anywhere]">{me.display_name || me.full_name}</h2>
          )}
          <p className={cx('text-[14px] text-soft', editing ? 'mt-3' : 'mt-1')}>
            Login: <b className="font-medium text-ink">{me.login}</b>
            {me.employee && <> · {ROLE[me.employee.role] || me.employee.role}</>}
          </p>
          <p className="mt-1 text-[12.5px] text-faint">
            Rahbar sizni asl ismingiz bilan ko'radi: <span className="text-soft">{me.full_name}</span>. Asl ism va login o'zgarmaydi.
          </p>
          {me.last_login_at && <p className="mt-0.5 text-[12.5px] text-faint">Oxirgi kirish: {fmtDt(me.last_login_at)}</p>}
          {error && <p className="mt-2 text-[13px] text-bad" role="alert">{error}</p>}
          {!editing && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button onClick={() => file.current.click()}><Camera size={14} aria-hidden /> {photo ? 'Rasmni almashtirish' : "Rasm qo'yish"}</Button>
              <Button onClick={() => setEditing(true)}><Pencil size={14} aria-hidden /> Ismni o'zgartirish</Button>
              {photo && <Button onClick={remove} disabled={busy}><Trash2 size={14} aria-hidden /> Rasmni o'chirish</Button>}
              {me.employee && can('employees') && (
                <a href={`#/employees/${me.employee.id}`} className="px-1 text-[13.5px] font-medium text-brand hover:underline sm:ml-auto">Xodim sahifam</a>
              )}
            </div>
          )}
        </div>
      </div>
      {img && <CropDialog img={img} onClose={() => { URL.revokeObjectURL(img.src); setImg(null); }} onSave={(b64) => save({ photo: b64 })} />}
    </section>
  );
}
