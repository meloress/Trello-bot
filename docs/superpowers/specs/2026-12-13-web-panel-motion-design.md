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
