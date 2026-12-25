import { useEffect, useRef } from 'react';
import atlas from '../assets/obj/small.webp';

/*
 * 3D buyumlar (2026-12-25): Blender'da chizilgan rasmlar — film/objects.py, film/pack3d.py. Brauzerda 3D hisoblanmaydi.
 * Kichik nusxalari bitta rasmda (small.webp); aylanishi NOM.webp — yonma-yon 25 kadr, faqat kerak bo'lganda yuklanadi.
 */
const STRIPS = import.meta.glob(['../assets/obj/*.webp', '!../assets/obj/small.webp'], { eager: true, query: '?url', import: 'default' });
const url = (n) => STRIPS[`../assets/obj/${n}.webp`];
const NAMES = Object.keys(STRIPS).map((k) => k.split('/').pop().slice(0, -5)).sort(); // tartibi pack3d.py bilan bir xil (alifbo)
const COLS = 7, ROWS = Math.ceil(NAMES.length / COLS), LAST = 24, MID = 12;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

const ready = new Map(); // nom -> yuklanish va'dasi
const load = (n) => {
  if (!ready.has(n)) { const im = new Image(); im.src = url(n); ready.set(n, im.decode().catch((e) => { ready.delete(n); throw e; })); }
  return ready.get(n);
};
const show = (el, f) => {
  if (!el.dataset.on) { el.dataset.on = '1'; el.style.backgroundImage = `url(${url(el.dataset.obj)})`; el.style.backgroundSize = `${(LAST + 1) * 100}% 100%`; }
  el.style.backgroundPosition = `${(Math.round(f) / LAST) * 100}% 0`;
};
/** Bir marta chapga-o'ngga aylanib, o'z holiga qaytadi. */
function swing(el, ms = 1100) {
  if (el.dataset.busy) return;
  el.dataset.busy = '1';
  load(el.dataset.obj).then(() => {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / ms));
      if (el.isConnected) show(el, MID + MID * Math.sin(k * Math.PI * 2) * (1 - 0.35 * k));
      if (k < 1 && el.isConnected) requestAnimationFrame(step); else delete el.dataset.busy;
    };
    requestAnimationFrame(step);
  }).catch(() => { delete el.dataset.busy; });
}

/** `follow` — sahifa boshidagi katta buyum: ochilganda bir aylanadi, keyin sichqoncha tomonga buriladi. */
export default function Obj({ name, size = 30, follow, className = '' }) {
  const ref = useRef(null);
  const i = NAMES.indexOf(name);
  useEffect(() => {
    const el = ref.current;
    if (!follow || !el || still()) return undefined;
    swing(el, 1500);
    if (!mouse()) return undefined;
    let raf = 0, cur = MID, to = MID;
    const step = () => {
      raf = 0;
      if (el.dataset.busy || !ready.has(name)) return;
      cur += (to - cur) * 0.16;
      if (Math.abs(to - cur) < 0.3) cur = to; else raf = requestAnimationFrame(step);
      show(el, cur);
    };
    const move = (e) => {
      const r = el.getBoundingClientRect();
      to = MID + Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / 620)) * MID;
      if (!raf) raf = requestAnimationFrame(step);
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf); };
  }, [name, follow]);
  if (i < 0) return null;
  return (
    <span key={name} ref={ref} data-obj={name} aria-hidden className={`obj ${className}`}
      style={{ '--s': `${size}px`, backgroundImage: `url(${atlas})`, backgroundSize: `${COLS * 100}% ${ROWS * 100}%`, backgroundPosition: `${((i % COLS) / (COLS - 1)) * 100}% ${(Math.floor(i / COLS) / (ROWS - 1)) * 100}%` }} />
  );
}

/** Menyu bandi, tugma yoki karta ustiga borilganda ichidagi buyum aylanadi. Bitta umumiy tinglovchi. */
export function installSwing() {
  if (!mouse() || still()) return;
  let host = null;
  document.addEventListener('pointerover', (e) => {
    const h = e.target instanceof Element ? e.target.closest('a, button, .ui-tilt, .obj-host') : null;
    if (h === host) return;
    host = h;
    const el = h?.querySelector('.obj');
    if (el) swing(el);
  }, { passive: true });
}
