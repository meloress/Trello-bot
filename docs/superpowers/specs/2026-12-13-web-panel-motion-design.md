# Web panel — zamonaviy dizayn va animatsiyalar (2026-12-13)

**Maqsad (user):** rahbar panelni har kuni ko'radi — zamonaviy va tez bo'lsin, harakat maksimal.

**Maqsad emas:** joylashuvni o'zgartirish, Login sahifasi (allaqachon bezatilgan), yangi funksiya.
**Anti-maqsad:** sekinlashgan sahifa, o'qib bo'lmaydigan raqamlar, ma'lumot yangilanganda qayta-qayta qimirlash.

## Yo'llar
- **A (tanlandi):** CSS + brauzer imkoniyatlari (View Transitions, @keyframes) + kichik React hook'lar. Yangi paket yo'q.
- B: Framer Motion — ~50 KB, 21 sahifada ko'p o'zgarish, natija A'dan farqi kam.
- C: dizaynni noldan — o'rgangan ekranlar buziladi.

## Qarorlar
- Harakat ≤ 400 ms (grafik chizilishi ≤ 700 ms), faqat `transform`/`opacity`/`filter`; faqat birinchi mount'da; `prefers-reduced-motion` — hammasi o'chadi (mavjud qoida).
- Umumiy: sahifa o'tishi (View Transitions, yo'q bo'lsa fade), menyuda sirpanuvchi tanlov, header aylantirganda shisha, fonda juda xira dog'lar.
- `Card`/`Metric`: ketma-ket chiqish (stagger), hover'da ko'tarilish + soya; raqam sanab chiqadi; `Delta` strelkasi.
- Yuklanish: skeleton shimmer.
- `Dialog`: prujina ochilish, backdrop blur. `DataTable` qatorlari ketma-ket.
- Grafiklar chizilib chiqadi; zakaz bosqich chizig'i to'ladi; menyu badge bir marta pulse.
- Soyalar/chuqurlik tokenlari, qorong'i rejim chuqurroq, asosiy raqamlarga nozik gradient.
- QA: headless Edge 1440/390, light/dark; web testlar; build.

**Builder'ga qoldi:** aniq easing/delay qiymatlari, qaysi elementga qaysi effekt.

## 2-bosqich: 3D (2026-12-13, user: "xech narsa sezmadim, sezilarliroq 3D animatsiya" → A varianti)

Birinchi bosqich juda nozik chiqdi (10 px, ≤400 ms). Endi brauzerning o'z 3D transformlari bilan, yangi paketsiz:
- `Metric` kartalari va zakazlar hero bloki (`.ui-tilt`, `data-tilt` = eng katta burchak, default 7°) sichqoncha tomonga og'adi,
  ustidan brand rangli yorug'lik o'tadi (`installTilt()` — bitta umumiy `pointermove`, faqat `(hover: hover) and (pointer: fine)`).
- Sahifa almashishi: eski sahifa orqaga yotadi, yangisi chuqurlikdan tik turib chiqadi (`vt-out`/`vt-in`, perspective + rotateX).
- Kirish: bloklar `ui-rise3d` (560 ms), `.grid` kartalari `ui-flip` (rotateX −55° → 0, 640 ms, pastki chetidan).
- Oynalar `ui-dialog` — varaqdek aylanib ochiladi (460 ms), fon xiralashishi 6 px.
- Davomiylik chegarasi 400 → 650 ms ga ko'tarildi (sezilarli bo'lishi uchun). Qoidalar o'zgarmadi: `:where`, `backwards`, reduced-motion.
- B varianti (three.js 3D sahna) qilinmadi — yuklanishni sekinlashtiradi.

## 3-bosqich: ko'rinish (2026-12-13, foydalanuvchi: "hammasini qil")

Yetti narsa, yangi paketsiz: zakaz oqimi jonli sxema (Umumiy holat), kartalar tagida davr chizig'i (Umumiy holat, Checklist,
Vazifalar, Upakovka — faqat shu ko'rsatkichning kunlik qiymati bor joyda), Xodimlar'da eng yaxshi 3 talik shohsupa
(jarimasizlar; ball → rejadagi bosqich → checklist), mavzu almashishi doira bo'lib, Login chap tomoni jonli, bo'sh holatlar
rasmli, zakaz oynasi tik vaqt chizig'i. QA: headless Edge 1440/390, 8 tekshiruv PASS, faqat GET.
