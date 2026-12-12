# Web panel motion & polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Panel ichini zamonaviy, harakatli va tez qilish — 21 sahifani alohida tahrirlamasdan, umumiy komponentlar va CSS orqali.

**Architecture:** Hamma effekt `web/client/src/index.css` (keyframes + tokenlar) va umumiy komponentlarda (`ui.jsx`, `Dialog.jsx`, `DataTable.jsx`, `charts.jsx`, `main.jsx`). Sahifa ichidagi `.grid` bolalari CSS `nth-child` bilan ketma-ket chiqadi — sahifa kodi o'zgarmaydi. Raqam sanash = sof `lib.js` funksiyalari + `useCountUp` hook.

**Tech Stack:** React 18, Tailwind 3, Recharts 2, CSS View Transitions / scroll-driven animations (progressive), yangi paket yo'q.

**Spec:** `docs/superpowers/specs/2026-12-13-web-panel-motion-design.md`

## Global Constraints
- Yangi npm paket yo'q.
- UI harakati ≤ 400 ms, grafik chizilishi ≤ 700 ms; faqat `transform`/`opacity`/`filter`/`background-position`.
- `prefers-reduced-motion: reduce` — hech narsa qimirlamaydi (CSS qoidasi bor; JS sanash ham darhol yakuniy qiymat).
- Ma'lumot yangilanganda (davr o'zgarishi) kartalar qayta "uchib" kirmaydi; raqam eski qiymatdan yangisiga sanaydi.
- Login sahifasi (`lg-*` klasslar) o'zgarmaydi.
- CSP: inline skript yo'q (`server.js`), yangi tashqi resurs yo'q.
- Status rangi yolg'iz emas (ikonka + matn) — saqlanadi; gradient faqat neytral (`tone` yo'q) raqamga.

## Review Focus
- Metric qiymati son emas ("—", "3 / 10", "2 soat 30 daq", `null`) → o'zgarmay ko'rinadi, `NaN` yo'q → `test_motion.mjs`.
- Kasr/manfiy/foiz/bo'shliqli son ("−12,5", "85,3%", "1 234") → formati saqlanadi → `test_motion.mjs`.
- View Transitions yo'q brauzer (Firefox) → menyu/sahifa o'tishi baribir ishlaydi (Task 3 QA).
- Telefon 390 px: transform'dan gorizontal scroll chiqmaydi, fon dog'lari telefonda o'chadi (Task 5 QA).
- Qorong'i rejimda gradient raqam o'qiladi (Task 5 QA skrinshot).

---

### Task 1: Raqam sanash (sof funksiyalar + hook)

**Files:**
- Modify: `web/client/src/lib.js` (oxiriga)
- Modify: `web/client/src/components/ui.jsx` (`useCountUp`, `Metric`)
- Create: `web/tests/test_motion.mjs`

**Interfaces:**
- Produces: `numberParts(v) -> {pre, n, dec, post, minus} | null`, `formatParts(parts, x:number) -> string`, `useCountUp(value) -> string|number` (ui.jsx).

- [ ] **Step 1: Test** — `node tests/test_motion.mjs`:
```js
assert.strictEqual(numberParts('—'), null);
assert.strictEqual(numberParts('3 / 10'), null);      // ikki son — sanalmaydi
assert.strictEqual(numberParts(null), null);
assert.strictEqual(formatParts(numberParts('85,3%'), 85.3), '85,3%');
assert.strictEqual(formatParts(numberParts('85,3%'), 40), '40,0%');
assert.strictEqual(formatParts(numberParts('−12,5'), 6.25), '−6,3');
assert.strictEqual(formatParts(numberParts('1 234'), 1234), '1 234');
assert.strictEqual(formatParts(numberParts(17), 9), '9');
assert.strictEqual(formatParts(numberParts('+4 ball'), 2), '+2 ball');
```
- [ ] **Step 2:** FAIL ko'rish (import yo'q).
- [ ] **Step 3:** `numberParts`: string/number; regex bitta son `[+−-]?\d[\d  ]*(?:[.,]\d+)?`, ikkinchi son bo'lsa `null`. `formatParts`: `dec` xona, ming ajratgich asl matnda bo'lsa oddiy bo'shliq, manfiy belgisi asl ("−" yoki "-").
- [ ] **Step 4:** `useCountUp(value)`: `numberParts` null → value; reduced-motion → value; aks holda rAF 380 ms ease-out, avvalgi ko'rsatilgan sondan yangisiga (birinchi marta 0 dan). `Metric` qiymati shu orqali.
- [ ] **Step 5:** PASS; commit.

### Task 2: Komponentlar — Card, Metric, Button, Bar, Loading → skeleton, Delta

**Files:** Modify `web/client/src/index.css`, `web/client/tailwind.config.cjs`, `web/client/src/components/ui.jsx`

- [ ] Tokenlar (index.css): `--ease-out: cubic-bezier(.2,.8,.2,1)`, `--ease-spring: cubic-bezier(.34,1.56,.64,1)`; keyframes `ui-rise` (8px + opacity), `ui-pop` (scale .9→1), `ui-shimmer`, `ui-grow` (scaleX 0→1), `ui-ping` (badge, bir marta).
- [ ] tailwind `boxShadow`: `card` (yumshoq ikki qatlam), `lift` (hover); dark'da kuchliroq — CSS var `--shadow` orqali.
- [ ] `Card`/`Metric`: `shadow-card`, `onClick` bo'lsa hover'da `-translate-y-0.5 shadow-lift`, `transition-[transform,box-shadow,border-color] duration-300`.
- [ ] `Metric` neytral raqam: `bg-gradient-to-br from-ink to-ink/70 bg-clip-text text-transparent`; tone bor bo'lsa oddiy rang.
- [ ] `Button`: `active:scale-[.97]`, transition transform qo'shiladi.
- [ ] `Bar` ichki chiziq: `origin-left animate-[ui-grow_.6s_var(--ease-out)_both]`.
- [ ] `Delta` strelkasi `ui-pop`.
- [ ] `Loading` → skeleton: 4 ta metric-o'lcham blok + 1 katta blok, `ui-shimmer` gradient; `role="status"` va sr-only "Yuklanmoqda…" qoladi.
- [ ] `npm run build` o'tadi; commit.

### Task 3: Qobiq — sahifa o'tishi, menyu "pill", header, badge

**Files:** Modify `web/client/src/lib.js` (`useRoute`), `web/client/src/main.jsx`, `index.css`

- [ ] `useRoute` hashchange: `document.startViewTransition` bo'lsa `startViewTransition(() => flushSync(() => setRoute(...)))`, yo'q bo'lsa oddiy setState.
- [ ] CSS: `::view-transition-old/new(root)` 220 ms fade + 6px siljish; aktiv menyu fon elementi `view-transition-name: nav-pill` (alohida `<span>` absolyut fon, faqat aktiv linkda) — o'tishda o'zi sirpanadi.
- [ ] `main` bolalari: `main > * > .grid > *:nth-child(1..12)` va `main > * > *:nth-child(1..8)` — `ui-rise` 40 ms qadam bilan; faqat mount'da (CSS animatsiya, qayta renderda takrorlanmaydi).
- [ ] Header: `animation-timeline: scroll()` bilan shadow/fon kuchayadi (`@supports` ichida).
- [ ] `Badge`: `ui-ping` bir marta; telefon menyusi orqa foni fade.
- [ ] Firefox'siz QA: `startViewTransition`ni o'chirib (`delete document.startViewTransition` devtools'da) — o'tish ishlaydi; commit.

### Task 4: Dialog, DataTable, grafiklar, zakaz chizig'i

**Files:** Modify `components/Dialog.jsx`, `components/DataTable.jsx`, `components/charts.jsx`, `components/Orders.jsx`, `index.css`

- [ ] Dialog: `dialog[open]` `ui-pop` 260 ms spring; `::backdrop` fade + `backdrop-filter: blur(4px)`. (Barcha `<dialog>`lar uchun CSS — boshqa sahifalardagi o'z dialoglari ham oladi.)
- [ ] DataTable `tbody tr`: birinchi 15 qator `ui-rise` 25 ms qadam (nth-child); hover fon transition.
- [ ] Recharts `Bar`/`Line`: `animationDuration={650} animationEasing="ease-out"`.
- [ ] Orders holat chizig'i bo'laklari: `ui-grow` origin-left.
- [ ] build; commit.

### Task 5: Fon, chuqurlik, QA, deploy

**Files:** Modify `main.jsx`, `index.css`; `CLAUDE.md` (test buyrug'iga `test_motion.mjs`, Web panel bo'limiga bir qator)

- [ ] Fon: `main` orqasida `fixed` 2 ta juda xira (`/0.06`) brand dog'i, sekin drift; `@media (max-width:1023px)` — o'chadi.
- [ ] Dark: `--canvas` biroz chuqurroq, kartaga ichki yuqori yorug' chiziq (`inset 0 1px 0 rgb(255 255 255/.04)`).
- [ ] Hamma web testlar + `node tests/test_motion.mjs`; `npm run build`.
- [ ] Headless Edge: 1440 va 390 px, light/dark, Umumiy holat + Xodimlar + dialog ochiq; `innerWidth` va `scrollWidth` tekshiruvi (gorizontal scroll yo'q). Lokal server PROD DB — faqat o'qish.
- [ ] Commit, push, deploy'ni commit hash bo'yicha tekshirish.
