/*
 * Kirish sahifasidagi shkaf (2026-12-22, user: "telefonda qotib qoladi, visual chiroyliroq qil"). Avval telefonning o'zi
 * har kadrda 3D hisoblardi — qotardi. Endi sahna Blender'da oldindan chizilgan (web/client/film/), bu yerda faqat tayyor
 * WebP kadrlar ko'rsatiladi: rasm asosiy oqimdan tashqarida ochiladi, telefon ulgurmasa kadr tashlab ketiladi.
 *
 * .film = ketma-ket yopishtirilgan WebP fayllar (har birining uzunligi o'z RIFF sarlavhasida). Yuklanishi bilan o'ynaydi.
 * Kadrlar: 0..BUILT shkaf yig'iladi; BUILT..LIT ichi yorishib eshik qiya ochiladi; LIT..END eshiklar, keyin belgi ochilib, o'rtasidan ichkariga kiriladi.
 */
export const BUILT = 44, LIT = 60, END = 96;
const TICK = 1000 / 24;
const SLAM = [6, 1, 3, 0, 2, 0, 1, 0]; // noto'g'ri parol: eshik yopilib qaltiraydi (BUILT dan surilish)

/** Oqimdagi baytlardan to'liq WebP'larni ajratadi; qolgan qismini qaytaradi. */
export function takeFrames(buf, onFrame) {
  let at = 0;
  while (buf.length - at >= 12) {
    const size = 8 + new DataView(buf.buffer, buf.byteOffset + at + 4, 4).getUint32(0, true);
    if (buf.length - at < size) break;
    onFrame(buf.slice(at, at + size));
    at += size;
  }
  return buf.subarray(at);
}

/** Keyingi kadr: maqsadga qarab `n` qadam. Kirishda (END) yig'ilish/yorishish tez o'tib ketadi. */
export function nextFrame(pos, goal, n) {
  const step = goal === END && pos < LIT ? n * 4 : n;
  return pos < goal ? Math.min(goal, pos + step) : Math.max(goal, pos - step);
}

/** Birinchi kadr chizilganda `onReady`. Yuklanmasa yoki WebP ochilmasa `onFail` — forma sahnasiz ishlayveradi. */
export function playFilm(canvas, url, { still = false, onReady, onFail }) {
  const ctx = canvas.getContext('2d');
  const stop = new AbortController();
  const frames = [];
  let pos = -1, goal = BUILT, slam = [], last = 0;

  const load = async () => {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new Error(`film ${res.status}`);
    const reader = res.body.getReader();
    let rest = new Uint8Array(0);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const buf = new Uint8Array(rest.length + value.length);
      buf.set(rest); buf.set(value, rest.length);
      rest = takeFrames(buf, (f) => frames.push(new Blob([f], { type: 'image/webp' })));
    }
  };
  const show = async (i) => {
    const bmp = await createImageBitmap(frames[i]);
    if (stop.signal.aborted) return;
    if (canvas.width !== bmp.width) { canvas.width = bmp.width; canvas.height = bmp.height; }
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    if (pos < 0) onReady();
    pos = i;
  };
  const tick = async (now) => {
    if (stop.signal.aborted) return;
    const late = Math.floor((now - last) / TICK + 0.1);
    if (late >= 1) {
      const want = still ? goal : slam.length ? BUILT + slam[0] : pos < 0 ? 0 : nextFrame(pos, goal, Math.min(late, 3));
      if (want === pos) slam.shift();
      else if (frames[want]) {
        last = late > 3 ? now : last + late * TICK;
        slam.shift();
        await show(want);
      }
    }
    requestAnimationFrame((t) => tick(t).catch(fail));
  };
  const fail = (e) => { if (!stop.signal.aborted) { stop.abort(); onFail(e); } };
  load().catch(fail);
  tick(0).catch(fail);

  return {
    /** 0..1 — ichkaridagi chiroq va eshik tirqishi */
    light(v) { goal = BUILT + Math.round(Math.min(1, Math.max(0, v)) * (LIT - BUILT)); },
    knock() { if (!still && pos >= BUILT) slam = [...SLAM]; },
    open() { slam = []; goal = END; },
    destroy() { stop.abort(); },
  };
}
