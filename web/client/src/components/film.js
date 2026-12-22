/*
 * Kirish sahifasidagi shkaf (2026-12-22, user: "telefonda qotib qoladi, visual chiroyliroq qil"). Avval telefonning o'zi
 * har kadrda 3D hisoblardi — qotardi. Endi sahna Blender'da oldindan chizilgan (web/client/film/), bu yerda faqat tayyor
 * WebP kadrlar ko'rsatiladi: rasm asosiy oqimdan tashqarida ochiladi, telefon ulgurmasa kadr tashlab ketiladi.
 *
 * .film = ketma-ket yopishtirilgan WebP fayllar (har birining uzunligi o'z RIFF sarlavhasida). Yuklanishi bilan o'ynaydi.
 * Kadrlar: 0..BUILT shkaf yig'iladi; BUILT..LIT ichi yorishib eshik qiya ochiladi; LIT..END eshiklar ochilib, kamera shkaf ichiga kiradi va belgi
 * qarshisida to'xtaydi (kamera tez yuradi — shu qismi sekundiga 48 kadr, qolgani 24);
 * END dan keyingi DENIED ta kadr — xato parol: eshiklar yopilib uriladi, chiroq lipillab o'chadi, javonlar qizil yonib so'nadi.
 */
export const BUILT = 44, LIT = 60, END = 120, DENIED = 32;
const TICK = 1000 / 24;
const SLAM = 6; // xato parol kadrlari ichida eshik urilgan payt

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

/**
 * Yig'ilishni boshlasa bo'ladimi: `n` kadr `ms` ichida keldi. Sekin tarmoqda darhol boshlansa film bo'lak-bo'lak o'ynardi
 * (45 kadrdan 18 tasi, uzilish 1,5 s gacha) — qolgani o'ynab bo'lguncha yetib keladigan bo'lgandagina boshlanadi.
 */
export const canStart = (n, ms) => n > BUILT || (n >= 4 && ((BUILT + 1 - n) * ms) / n < BUILT * TICK * 0.8);

/**
 * Xato parol: ko'rsatiladigan kadrlar ro'yxati. Eshik hozir qancha ochiq bo'lsa, yopilish o'sha joyidan boshlanadi
 * (scene.py `swing`: ochiqlik = 1 − t²). Kadrlar hali kelmagan bo'lsa — yorishish shunchaki teskari o'ynaydi.
 */
export function denyFrames(pos, loaded) {
  const at = Math.min(pos, LIT), list = [];
  if (loaded <= END + DENIED) {
    for (let i = at - 2; i > BUILT - 2; i -= 2) list.push(Math.max(BUILT, i));
    return list;
  }
  const from = Math.max(0, Math.round((SLAM + 1) * Math.sqrt(1 - (at - BUILT) / (LIT - BUILT))) - 1);
  for (let i = END + 1 + from; i <= END + DENIED; i += 1) list.push(i);
  return list;
}

/** Birinchi kadr chizilganda `onReady`, kirish uchun keragi kelganda `onLoaded`. Yuklanmasa yoki WebP ochilmasa `onFail` — forma sahnasiz ishlayveradi. */
export function playFilm(canvas, url, { still = false, onReady, onLoaded, onFail }) {
  const ctx = canvas.getContext('2d');
  const stop = new AbortController();
  const frames = [];
  let pos = -1, goal = BUILT, slam = [], onSlam = null, onEnd = null, last = 0, started = still, awake = false, loaded = false;

  const load = async () => {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) throw new Error(`film ${res.status}`);
    const reader = res.body.getReader();
    const t0 = performance.now();
    let rest = new Uint8Array(0);
    for (;;) {
      const { done, value } = await reader.read();
      if (done || (still && frames.length > LIT)) break; // harakatsizda eshik ochilishi kerak emas
      const buf = new Uint8Array(rest.length + value.length);
      buf.set(rest); buf.set(value, rest.length);
      rest = takeFrames(buf, (f) => frames.push(new Blob([f], { type: 'image/webp' })));
      started ||= canStart(frames.length, performance.now() - t0);
      if (!loaded && frames.length > END) { loaded = true; onLoaded?.(); } // xato parol kadrlari fonda kelaveradi
      wake();
    }
    reader.cancel();
    if (!loaded) onLoaded?.();
  };
  const show = async (i) => {
    const bmp = await createImageBitmap(frames[i]);
    if (stop.signal.aborted) return;
    if (canvas.width !== bmp.width) { canvas.width = bmp.width; canvas.height = bmp.height; }
    ctx.globalAlpha = i > END && pos <= END ? 0.5 : 1; // yopilish boshi: chiroq kuchi sal farq qilsa ham sakramaydi
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    if (pos < 0) onReady();
    pos = i;
    if (i === END) onEnd?.();
    if (onSlam && (i >= END + 1 + SLAM || i === BUILT)) { onSlam(); onSlam = null; }
  };
  /** Keyingi ko'rsatiladigan kadr; hozircha qiladigan ish bo'lmasa -1 */
  const pick = (late) => {
    if (still) return frames[goal] && goal !== pos ? goal : -1;
    if (pos < 0) return frames.length ? 0 : -1;
    if (slam.length) { slam.splice(0, Math.min(late, slam.length) - 1); return slam.shift(); }
    if (pos > END) pos = BUILT; // xato parol tugadi: oxirgi kadr = yopiq shkaf
    if (pos === goal || !(started || goal === END)) return -1;
    const want = Math.min(nextFrame(pos, goal, late), frames.length - 1);
    return want === pos ? -1 : want;
  };
  const tick = async (now) => {
    if (stop.signal.aborted) return;
    const k = goal === END && pos >= LIT && pos < END ? 2 : 1; // kirish — 48 kadr/s
    const late = Math.floor(((now - last) * k) / TICK + 0.1);
    if (late >= 1) {
      const want = pick(Math.min(late, 3 * k)); // ulgurmagan telefon kadr tashlaydi, vaqti cho'zilmaydi
      if (want < 0) { awake = false; return; } // turibdi — sikl ham to'xtaydi (batareya); wake() uyg'otadi
      last = late > 3 * k ? now : last + (late * TICK) / k;
      if (want !== pos) await show(want);
    }
    requestAnimationFrame(run);
  };
  const run = (t) => tick(t).catch(fail);
  const wake = () => {
    if (awake || stop.signal.aborted) return;
    awake = true;
    last = Math.max(last, performance.now() - TICK); // uxlagan vaqti «kechikish» emas — bittadan qadam
    requestAnimationFrame(run);
  };
  const fail = (e) => { if (!stop.signal.aborted) { stop.abort(); onFail(e); } };
  load().catch((e) => loaded || fail(e)); // kirishga keragi keldi — xato parol kadrlari kelmasa ham sahna qoladi

  return {
    /** 0..1 — ichkaridagi chiroq va eshik tirqishi */
    light(v) { goal = BUILT + Math.round(Math.min(1, Math.max(0, v)) * (LIT - BUILT)); wake(); },
    /** Xato parol; `hit` — eshik urilgan payt */
    knock(hit) { if (!still && pos >= BUILT) { slam = denyFrames(pos > END ? BUILT : pos, frames.length); onSlam = slam.length ? hit : null; wake(); } },
    /** Shkaf ichiga kirish; qaytgan promise — kamera to'xtaganda */
    open() {
      slam = []; onSlam = null; if (pos > END) pos = BUILT; goal = END; wake();
      return new Promise((done) => { onEnd = done; });
    },
    destroy() { stop.abort(); },
  };
}
