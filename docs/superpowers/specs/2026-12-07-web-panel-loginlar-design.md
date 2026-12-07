# Web panel: shaxsiy loginlar, ruxsatlar, profil — dizayn (2026-12-07)

Manba: foydalanuvchi bilan 2026-12-07 suhbati.

## Nima uchun

Hozir panelga bitta umumiy parol bilan kiriladi: kim kirgani noma'lum, hamma hamma
narsani ko'radi va o'zgartira oladi. Foydalanuvchi "haqiqiy katta kompaniyalarnikidek"
boshqaruv istaydi: har kimning o'z logini, kim nimani ko'rishi va nima qila olishi
alohida belgilanadi, har kimning profili bor.

## Qarorlar (foydalanuvchi)

- **Faqat web panel.** Telegram botlar va Mini App'da hech narsa o'zgarmaydi.
- **Admin va rahbar** — hamma sahifa, hamma amal ochiq.
- Boshqa odamlarga admin login yaratadi va belgilaydi: **qaysi panel sahifalari
  ko'rinadi** va **qanday amallar** bajara oladi (faqat kuzatuvchi yoki ma'lumot o'zgartiradi).
  "Bo'lim" = panel sahifasi; kompaniya bo'limi bo'yicha ma'lumot filtri **yo'q**.
- **Profil sahifasi** bo'ladi.
- **1-yo'l:** loginlar alohida jadvalda, xohlasa xodimga bog'lanadi.
- **Login = qisqa nom** (masalan `bahrom`).

## Yondashuvlar

1. **Alohida `web_users` jadvali** (tanlandi) — xodim bo'lmagan odamga ham login berish
   mumkin, uchala bot ishlatadigan `employees`ga parol ma'lumoti qo'shilmaydi.
2. `employees`ga ustunlar — oddiyroq, lekin umumiy jadvalga parol, tashqi odamga login yo'q.
3. Faqat tayyor rollar — eng oddiy, lekin har odamga alohida ruxsat so'raldi. Shablon
   sifatida 1-yo'lga qo'shildi.

## Ruxsatlar modeli

**Sahifalar** (har biri ko'rinadi/ko'rinmaydi): `overview` Umumiy holat, `orders` Zakaz
bosqichlari, `departments` Bo'limlar, `packing` Upakovka, `claims` Montaj da'volari,
`employees` Xodimlar (+ Xodim sahifasi), `tasks` Vazifalar, `checklist` Checklist.

**Amallar:**
- `employee.add` — xodim qo'shish;
- `employee.edit` — xodimni tahrirlash va ishdan bo'shatish/qaytarish;
- `penalty.cancel` — Vazifa va Checklist jarimasini bekor qilish;
- `users.manage` — loginlarni boshqarish va amallar jurnalini ko'rish.

Hech qanday amal belgilanmagan = kuzatuvchi.

**To'liq huquq** (barcha sahifa + barcha amal, belgilar qulflangan) — login bog'langan
xodimning `employees.role` qiymati `admin` yoki `supervisor` (Mini App'da "Rahbar") bo'lsa,
va zaxira admin (pastda). Boshqa hollarda faqat belgilangan ruxsatlar.

**Shablonlar** (formada bir bosishda belgilar qo'yadi, keyin o'zgartirsa bo'ladi):
"Kuzatuvchi" = hamma sahifa, amal yo'q; "Muharrir" = hamma sahifa + `employee.add`,
`employee.edit`, `penalty.cancel`. Mening chaqiruvim.

**O'z huquqini oshirib bo'lmaydi:** `users.manage` bor, lekin to'liq huquqi yo'q odam
boshqaga faqat **o'zida bor** ruxsatlarni bera oladi, to'liq huquqli odamning loginini
tahrirlay/o'chira olmaydi, o'z ruxsatlarini o'zgartira olmaydi.

## Server tomonida tekshirish (asosiy xavfsizlik)

Menyudan yashirish yetarli emas — har API yo'li ruxsatni o'zi tekshiradi, yo'q bo'lsa
`403 {error: "Bu sahifaga ruxsatingiz yo'q"}`:

| Yo'l | Kerakli ruxsat |
|---|---|
| `/api/a/overview` | `overview` |
| `/api/a/orders` | `orders` |
| `/api/a/departments` | `departments` |
| `/api/a/packing`, `/packing/:id` | `packing` |
| `/api/a/claims`, `/claims/order/:n` | `claims` |
| `/api/a/employees`, `/employees/:id` | `employees` |
| `/api/a/vazifa`, `/vazifa/:id` | `tasks` yoki `employees` (Xodim sahifasidagi oyna) |
| `/api/a/checklist`, `/checklist/:id` | `checklist` yoki `employees` |
| `/api/a/badges` | kirgan har kim; faqat ruxsati bor sahifalar kaliti qaytadi |
| `GET /api/employees/departments`, `/trello-members` | `employee.add` yoki `employee.edit` |
| `POST /api/employees` | `employee.add` |
| `GET/POST /api/manage/employees/:id`, `/active` | `employee.edit` |
| `POST /api/manage/vazifa/...`, `/checklist/...` cancel | `penalty.cancel` |
| `/api/users*`, `/api/audit` | `users.manage` |
| `/api/me*` | kirgan har kim |

Xarita bitta joyda (`web/src/access.js`) va testda qotiriladi: `/api/a/` ostida xaritada
yo'q yo'l **rad etiladi** (yangi sahifa qo'shib ruxsatni unutsa — ochiq qolmaydi).

## Kirish va sessiya

- Login formasi: login + parol. Login katta-kichik harfsiz, `a-z0-9._-`, 3–32 belgi.
- Parol `crypto.scrypt` (yangi dependency yo'q), tuz bilan; kamida 8 belgi.
- Cookie: `userId.tokenVersion.exp.HMAC` (`WEB_SESSION_SECRET`, 12 soat). Har so'rovda
  login bazadan o'qiladi: faol emas, `token_version` mos emas, yoki bog'langan xodim
  bo'shatilgan bo'lsa → 401. Shunday qilib ruxsat o'zgarishi, o'chirish, "hamma
  qurilmadan chiqish" darhol ishlaydi. (Per-request bitta kichik so'rov; ponytail:
  sekinlik sezilsa 15 s xotira keshi.)
- **Zaxira admin:** login `admin` + mavjud `WEB_ADMIN_PASSWORD` — to'liq huquq, bazada
  yozuvi yo'q (`userId 0`), hech kim qulflanib qolmasin. `admin` nomini boshqa loginga
  berib bo'lmaydi. Zaxira kirish ham jurnalga yoziladi.
- Mavjud IP bo'yicha himoya (15 daqiqada 5 xato) qoladi.
- Admin bergan yoki tiklagan parol bilan birinchi kirishda **parolni almashtirish
  majburiy** (`must_change_password`). Mening chaqiruvim — katta kompaniyalar odati.
- Eski umumiy-parol cookie'lari yangi formatga mos kelmaydi → hamma bir marta qayta kiradi.

## Baza (bot/ Alembic migratsiyasi, prod'da push'dan oldin)

`web_users`: `id`, `login` (unique, kichik harf), `password_hash`, `full_name`,
`employee_id` (FK employees, nullable, unique), `is_active`, `pages` (jsonb massiv),
`actions` (jsonb massiv), `token_version` int, `must_change_password` bool,
`last_login_at`, `created_by` (web_users.id, nullable), `created_at`, `updated_at`.

`web_audit_log`: `id`, `at`, `user_id` (nullable), `login` (matn — login keyin o'chsa ham
qoladi), `action` (masalan `penalty.cancel`), `target` (matn: "Ali Valiyev — 05.12 jarima"),
`details` jsonb.

Botda model yo'q (bot bu jadvallarni o'qimaydi); `env.py` `include_object` `web_`
prefiksini ham yashiradi, migratsiya qo'lda yoziladi. `shared/db-schema.md`ga yoziladi.

## Jurnalga nima yoziladi

Kirish (muvaffaqiyatli), zaxira admin kirishi, xodim qo'shish, xodimni tahrirlash,
bo'shatish/qaytarish, jarima bekor qilish, login yaratish/tahrirlash/o'chirish/parol
tiklash, parolni o'zgartirish. Muvaffaqiyatsiz kirish yozilmaydi (IP himoyasi bor,
jurnal axlatga to'lmasin). Faqat **muvaffaqiyatli** amal yoziladi.

## Ekranlar

- **Kirish:** login + parol maydoni (hozirgi dizayn).
- **Menyu:** faqat ruxsati bor sahifalar; pastda ism (Profilga havola) va Chiqish.
  Yangi guruh **"Boshqaruv"**: Foydalanuvchilar, Jurnal (faqat `users.manage`).
  Ruxsatsiz sahifa hash'i ochilsa — "Bu sahifaga ruxsatingiz yo'q". Bosh sahifa =
  ruxsat berilgan birinchi sahifa; hech sahifa yo'q bo'lsa — Profil.
- Amal tugmalari (Xodim qo'shish, Tahrirlash, Bo'shatish, Jarimani bekor qilish)
  ruxsat yo'q bo'lsa ko'rinmaydi.
- **Profil** (`#/profile`): ism, login, rol (to'liq huquq / belgilangan), bog'langan xodim
  (`employees` ruxsati bo'lsa Xodim sahifasiga havola), ruxsatlar ro'yxati, oxirgi kirish,
  parolni almashtirish (eski parol so'raladi), "Barcha qurilmalardan chiqish".
- **Foydalanuvchilar** (`#/users`): jadval (DataTable) — login, ism, xodim, huquq,
  holat, oxirgi kirish. "Login yaratish" oynasi: xodimni tanlash (ixtiyoriy; tanlansa
  ism undan olinadi), login, boshlang'ich parol, shablon tugmalari, sahifa va amal
  belgilari. Tahrirlash oynasi: o'sha maydonlar + "Parolni tiklash", "O'chirish/Yoqish".
  Login o'chirilmaydi (jurnal unga bog'liq), faqat nofaol qilinadi.
- **Jurnal** (`#/audit`): davr filtri bo'yicha jadval — vaqt (Toshkent), kim, amal, nima.

## Nima qilinmaydi

Kompaniya bo'limi bo'yicha ma'lumot filtri; 2-bosqichli tasdiq (SMS/Telegram kod);
parolni email orqali tiklash (admin tiklaydi); botlar va Mini App'ga o'zgarish.

## Testlar

`web/tests/test_access.js` (sof funksiyalar, bazasiz; sabotaj bilan tekshiriladi):
rol → to'liq huquq; yo'l → ruxsat xaritasi va xaritada yo'q `/api/a/` yo'lining rad
etilishi; o'z huquqidan ortiq berishning rad etilishi; parol xesh/tekshirish; cookie
imzosi, muddati va `token_version`. `test_login.js` yangi formatga moslanadi. Jonli
tekshiruv: prod'da BEGIN…ROLLBACK ichida login yaratish + Railway'da 403/200 yo'llari.

## Quruvchiga qoldirilgan

Komponent tuzilishi, matnlar, jadval ustunlari tartibi — mavjud panel uslubida.
