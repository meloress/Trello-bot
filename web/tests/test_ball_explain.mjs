// node tests/test_ball_explain.mjs — Ball tarixi: sabab matnidan "nega shuncha" izohi (lib.js explainBall).
import assert from 'assert';
import { explainBall } from '../client/src/lib.js';

// bazadagi jadval (2026-12-14): [0,24) -1, [24,48) -1, [48,72) -3, [72,96) -3, [96,∞) -5
const rules = [[0, 24, -1], [24, 48, -1], [48, 72, -3], [72, 96, -3], [96, null, -5]]
  .map(([min, max, score]) => ({ min_hours_late: min, max_hours_late: max, score, department_id: null }));
const ctx = { rules, plus_ball_per_day: 1, plus_ball_max_days: 3 };
const ex = (reason, score) => explainBall({ reason, score }, ctx);

// Trello kechikish: kunlarga bo'linadi, bir xil kunlar birlashadi, jami saqlangan ballga teng
{
  const x = ex('Kechikish: "2685 Mahmud aka Tuzel  nomozxona ( Abdurahm ) 26.11 - 26.12" vazifasi muddatidan 77 soat kech tugatildi', -5.63);
  assert.strictEqual(x.title, '2685 Mahmud aka Tuzel nomozxona ( Abdurahm ) 26.11 - 26.12');
  assert.strictEqual(x.what, 'Muddatdan 3 kun 5 soat kech tugatildi');
  assert.deepStrictEqual(x.parts, [{ label: '1–2-kun, har kuni', v: -1 }, { label: '3-kun', v: -3 }, { label: '4-kun (5 soat)', v: -0.63 }]);
  assert.deepStrictEqual(x.edits, []);
}
// Jadval o'zgargan eski yozuv: hisob mos kelmasa — bo'lish ko'rsatilmaydi (yolg'on raqam chiqmasin)
assert.strictEqual(ex('Kechikish: "E4023 Sadulla aka" vazifasi muddatidan 164 soat kech tugatildi', -12).parts, null);
// Keyin tuzatilgan yozuv
{
  const x = ex('Kechikish: "2659 Furqat aka" vazifasi muddatidan 25 soat kech tugatildi (tuzatildi: kartaning 04.11 12:51 dagi list ko\'chishi bo\'yicha, avval -4,88)', -1.04);
  assert.deepStrictEqual(x.parts, [{ label: '1-kun', v: -1 }, { label: '2-kun (1 soat)', v: -0.04 }]);
  assert.deepStrictEqual(x.edits, ["Keyin tuzatilgan: avval −4,88 edi (kartaning 04.11 12:51 dagi list ko'chishi bo'yicha)"]);
}
// Muddatdan oldin: to'liq kun uchun bonus; to'liq kun bo'lmasa — 0 va sababi aytiladi
{
  const x = ex('"2519 Sarvar aka" vazifasi muddatidan 44 soat oldin tugatildi', 1);
  assert.strictEqual(x.what, 'Muddatdan 1 kun 20 soat oldin tugatildi');
  assert.deepStrictEqual(x.parts, [{ label: "1 to'liq kun oldin", v: 1 }]);
  const z = ex('Kechikish: "2583 Doniyor aka" vazifasi muddatidan 14 soat oldin tugatildi (tuzatildi: muddat bo\'yicha, avval -26,13)', 0);
  assert.strictEqual(z.parts, null);
  assert.strictEqual(z.rule, "Bonus faqat to'liq kun oldin tugatilsa beriladi");
}
// Checklist, Vazifa, qo'lda, brigadir ulushi
{
  const c = ex('Checklist: 3 ta savolga javob berilmadi (12.12.2026)', -0.6);
  assert.strictEqual(c.what, '12 dekabr kuni 3 ta savolga javob berilmadi');
  assert.deepStrictEqual(c.parts, [{ label: '3 ta savol, har biri', v: -0.2 }]);
  const v = ex('Vazifa: #12 «Ombor hisobotini topshirish» — muddatdan 4 soat kech', -0.25);
  assert.strictEqual(v.title, 'Ombor hisobotini topshirish');
  assert.deepStrictEqual(v.parts, [{ label: 'kuniga −1,5, shundan 4 soatga', v: -0.25 }]);
  const m = ex("Qo'lda: Mijoz shikoyati · Qo'lda o'zgartirildi: −3 → −1 (kelishildi)", -1);
  assert.strictEqual(m.title, 'Mijoz shikoyati');
  assert.strictEqual(m.what, "Admin yoki rahbar qo'lda yozgan");
  assert.deepStrictEqual(m.edits, ["Keyin o'zgartirildi: −3 → −1 (kelishildi)"]);
  const s = ex('Shpon — Abrayev Ilhom: Mahmudov Abrorxon "E4023 Sadulla aka" vazifasi bo\'yicha -12 ball olgani uchun ulushingiz (33%)', -4);
  assert.strictEqual(s.what, 'Brigadasidagi Mahmudov Abrorxon −12 ball oldi, brigadir ulushi 33%');
}
assert.strictEqual(ex('Boshqa nimadir', 2), null); // tanish bo'lmagan matn — oddiy sabab ko'rinadi
console.log('test_ball_explain: OK');
