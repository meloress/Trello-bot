/*
 * Kirishdan panelga o'tish (2026-12-23, user): film yorug'likda tugaydi — yorug'lik ustida turganda panel ostida ochiladi,
 * keyin yorug'lik belgidagi oltiburchak bo'lib yoriladi va panel qismlari joyiga keladi (index.css `entering` / `arriving`).
 * Panel og'ir (yuklanishi, birinchi chizilishi) — aynan ekran qimirlamay turgan paytda bajariladi, film qotmaydi.
 */
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const BUSY = '.lg-night, .boot-mark, .skel'; // hali kirish oynasi, yuklanish belgisi yoki bo'sh kartalar
const DOT = 15; // px: kutish paytida o'rtada urib turgan qizil oltiburchak (`.lg-light-dot`) — panel shundan ochiladi
const MAX_WAIT = 900; // internet sekin bo'lsa yorug'lik ortiq ushlab turmaydi

/** To'liq to'rtburchak, o'rtasida `r` radiusli, `turn` gradusga burilgan oltiburchak teshik */
export function hexHole(w, h, r, turn) {
  const hex = [0, 1, 2, 3, 4, 5, 0].map((i) => {
    const a = ((i * 60 + turn - 90) * Math.PI) / 180;
    return `${(w / 2 + r * Math.cos(a)).toFixed(1)}px ${(h / 2 + r * Math.sin(a)).toFixed(1)}px`;
  });
  return `polygon(evenodd, 0 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 0, ${hex.join(', ')})`;
}

/** `lag` — qizil halqa qatlami kremdan shuncha orqada ochiladi, `from` — boshlang'ich radius */
function open(el, lag, from) {
  const w = el.clientWidth, h = el.clientHeight, full = Math.hypot(w, h) / 2 / Math.cos(Math.PI / 6) + 2, n = 16;
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const t = Math.max(0, (i / n - lag) / (1 - lag));
    return { clipPath: hexHole(w, h, from + (full - from) * t ** 1.8, 60 * (t - 1)) };
  });
  return el.animate(frames, { duration: 800, fill: 'forwards' }).finished;
}

export async function throughLight(commit) {
  const root = document.documentElement;
  const layers = ['lg-light lg-light-red', 'lg-light', 'lg-light-dot'].map((c) => Object.assign(document.createElement('div'), { className: c }));
  document.body.append(...layers);
  root.classList.add('entering');
  try {
    commit();
    const t0 = performance.now();
    do await wait(40); while (document.querySelector(BUSY) && performance.now() - t0 < MAX_WAIT);
    const opened = Promise.all([open(layers[0], 0.07, 0), open(layers[1], 0, DOT)]);
    layers[2].remove();
    await wait(240); // panel qismlari teshik ularga yetib borganda qimirlasin
    root.classList.replace('entering', 'arriving');
    await opened;
  } finally {
    layers.forEach((el) => el.remove());
    root.classList.remove('entering');
    setTimeout(() => root.classList.remove('arriving'), 700);
  }
}
