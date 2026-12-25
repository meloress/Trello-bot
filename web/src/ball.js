/**
 * Qo'lda ball (2026-12-09, user): faqat admin va rahbar. Xodimga xabar bormaydi, oylik kuni surilmaydi.
 * Qo'shilgan ball `kpi_logs`ga "Qo'lda: sabab" bo'lib yoziladi (panelda alohida manba).
 * Bor ballni o'zgartirish: Trello bot va qo'lda yozilganlar. Vazifa/Checklist ballari o'z botining jadvaliga
 * bog'langan (vazifa_penalties / checklist_days) — bot ularni qayta yozadi, shuning uchun ular o'sha
 * sahifadagi «Jarimani bekor qilish» orqali. Sof funksiyalar — tests/test_ball.js.
 */
const MANUAL = "Qo'lda: ";
const EDITED = " · Qo'lda o'zgartirildi: ";
const MAX = 1000;

// analytics.js SOURCE_SQL bilan bir xil tartib
function sourceOf(reason) {
  const r = String(reason || '');
  if (r.startsWith('Checklist:')) return 'checklist';
  if (r.startsWith('Vazifa:')) return 'vazifa';
  if (r.startsWith("Qo'lda:")) return 'manual';
  return 'trello';
}

const editable = (reason) => !['checklist', 'vazifa'].includes(sourceOf(reason));

/** Ball: son, 2 xonagacha kasr, |v| <= 1000; 0 faqat o'zgartirishda (= o'chirish). */
function checkScore(v, allowZero) {
  const s = typeof v === 'string' ? v.trim().replace(',', '.').replace('−', '-') : v;
  const n = s === '' || s === null || s === undefined ? NaN : Number(s);
  if (!Number.isFinite(n) || Math.abs(n) > MAX || Math.round(n * 100) !== Math.round(n * 1e6) / 1e4) return null;
  if (n === 0 && !allowZero) return null;
  return Math.round(n * 100) / 100;
}

/** Sabab: 3–300 belgi. */
function checkNote(s) {
  const t = String(s ?? '').trim().replace(/\s+/g, ' ');
  return t.length >= 3 && t.length <= 300 ? t : null;
}

const fmt = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${String(Math.abs(v)).replace('.', ',')}`;
const manualReason = (note) => `${MANUAL}${note}`;
/** Sabab matni oxiriga izoh: botda ham, panelda ham ball qo'lda o'zgarganini ko'rsatadi; prefiks (manba) o'zgarmaydi. */
const editedReason = (reason, before, after, note) => `${reason}${EDITED}${fmt(before)} → ${fmt(after)} (${note})`;

/**
 * Mening sahifam: bo'limi `silent_penalty` bo'lsa (raspil — "jarima yozayotganini aytmasin") ball xodimning o'ziga ko'rinmaydi —
 * Mini App va botdagi /ball bilan bir xil. d — employeeDetail javobi; ball/jarima raqamlari umuman yuborilmaydi.
 */
const SCORE_KEYS = new Set(['ball', 'amount', 'penalty', 'penalties', 'penalty_ball', 'penalty_sum', 'points']);
const noScore = (x) => (Array.isArray(x) ? x.map(noScore) : x && typeof x === 'object' && !(x instanceof Date)
  ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, !SCORE_KEYS.has(k) ? noScore(v) : Array.isArray(v) ? [] : typeof v === 'number' ? 0 : null]))
  : x);
function hideScore(d) {
  const employee = { ...d.employee, prev_total: null };
  for (const k of ['total', 'trello', 'checklist', 'vazifa', 'manual', 'penalties', 'prev_penalties']) employee[k] = 0;
  return { ...d, hide_score: true, employee, logs: [], rank: null, ball_rules: { rules: [] }, vazifa: noScore(d.vazifa), checklist: noScore(d.checklist) };
}

module.exports = { hideScore, sourceOf, editable, checkScore, checkNote, manualReason, editedReason, MAX };
