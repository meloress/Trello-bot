/*
 * Kirishdan panelga o'tish (2026-12-23, user: "shkaf ichiga kirib panel ochilsin, bo'ldi"): film shkaf ichida, belgi qarshisida
 * to'xtaydi. Shu kadr ekranda qolib turganda panel ostida ochiladi, keyin belgining yorug' o'rtasi oltiburchak bo'lib yoriladi
 * va panel qismlari joyiga keladi (index.css `entering` / `arriving`).
 * Panel og'ir (yuklanishi, birinchi chizilishi) — aynan ekran qimirlamay turgan paytda bajariladi, film qotmaydi.
 */
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const BUSY = '.lg-night, .boot-mark, .skel'; // hali kirish oynasi, yuklanish belgisi yoki bo'sh kartalar
const MAX_WAIT = 900; // internet sekin bo'lsa ortiq ushlab turmaydi
// oxirgi kadrda belgi o'rtasidagi yorug' oltiburchak radiusi, kadr eniga nisbatan (o'lchangan)
const WIDE_HOLE = 0.058, PHONE_HOLE = 0.064;

/** To'liq to'rtburchak, o'rtasida `r` radiusli oltiburchak teshik (uchi tepada — belgidagidek) */
export function hexHole(w, h, r) {
  const hex = [0, 1, 2, 3, 4, 5, 0].map((i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180;
    return `${(w / 2 + r * Math.cos(a)).toFixed(1)}px ${(h / 2 + r * Math.sin(a)).toFixed(1)}px`;
  });
  return `polygon(evenodd, 0 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 0, ${hex.join(', ')})`;
}

/** Belgi o'rtasidagi oltiburchak (`from` px) butun ekranga ochiladi */
function open(el, from) {
  const w = el.clientWidth, h = el.clientHeight, full = Math.hypot(w, h) / 2 / Math.cos(Math.PI / 6) + 2, n = 16;
  const frames = Array.from({ length: n + 1 }, (_, i) => ({ clipPath: hexHole(w, h, from + (full - from) * (i / n) ** 1.8) }));
  return el.animate(frames, { duration: 800, fill: 'forwards' }).finished;
}

/** `canvas` — filmning oxirgi kadri; kirish oynasi yo'qolgach ham ekranda turishi uchun nusxasi olinadi */
export async function throughMark(canvas, commit) {
  const root = document.documentElement;
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const layer = Object.assign(document.createElement('div'), { className: 'lg-inside' });
  const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  copy.getContext('2d').drawImage(canvas, 0, 0);
  Object.assign(copy.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  const hole = (canvas.width > canvas.height ? WIDE_HOLE : PHONE_HOLE) * width;
  layer.style.setProperty('--hole', `${hole}px`);
  layer.append(copy, document.createElement('i'));
  document.body.append(layer);
  root.classList.add('entering');
  try {
    await wait(40); // nusxa ekranga chiqib olsin
    commit();
    const t0 = performance.now();
    do await wait(40); while (document.querySelector(BUSY) && performance.now() - t0 < MAX_WAIT);
    const opened = open(layer, hole);
    await wait(240); // panel qismlari teshik ularga yetib borganda qimirlasin
    root.classList.replace('entering', 'arriving');
    await opened;
  } finally {
    layer.remove();
    root.classList.remove('entering');
    setTimeout(() => root.classList.remove('arriving'), 700);
  }
}
