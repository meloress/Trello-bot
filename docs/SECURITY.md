# Xavfsizlik — qisqa ma'lumot

2026-12 dagi audit natijasi. To'liq hisobot (fayl/qator, hujum misollari, infratuzilma tafsilotlari)
repoda saqlanmaydi.

> **Holat (2026-12-13):** `melores_app` roli, audit trigger va zaxira kodlar jadvali prod bazada bor. Servislarning
> `DATABASE_URL`i hali `postgres` bilan — Railway'da `melores_app`ga o'tkazilgach shu qator olib tashlanadi.

## Web panelga kirish

- **Har kimning o'z logini.** Umumiy (nomsiz) admin logini yo'q. Kirishlar `web_users` jadvalida.
  Parol `scrypt` bilan saqlanadi.
- **Parol talabi:** kamida 10 belgi. Mashhur parollar, takror yoki ketma-ket belgilar, "melores…/parol…" kabi
  boshlanishlar, login yoki ismning bir qismi qabul qilinmaydi (`web/src/access.js` `passwordProblem`).
- **Admin va rahbar uchun ikki bosqichli kirish.** Paroldan keyin bot Telegram'ga 6 xonali kod yuboradi:
  - kod 5 daqiqa amal qiladi, bir marta ishlatiladi, 5 ta urinish beriladi;
  - 15 daqiqada ko'pi bilan 5 ta kod yuboriladi.

  Kod bilan kirgan brauzer eslab qolinadi: keyingi kirishlarda shu brauzerdan parol yetadi. «Chiqish» (istalgan
  qurilmada), parol almashtirish, «hamma qurilmalardan chiqish» yoki admin parolni tiklasa — hamma brauzerda yana kod
  so'raladi.

  Telegram ishlamasa — Profil'da yaratiladigan 10 ta bir martalik zaxira kod. Bazada faqat xeshi saqlanadi,
  ishlatilganda adminlarga xabar ketadi. Telegram'i ham, zaxira kodi ham yo'q to'liq login kira olmaydi.
- **Parol terib topishga qarshi blok.**
  - Bir IP'dan 5 ta xato → 15 daqiqaga blok.
  - Bitta loginga 10 ta xato (har qanday IP'dan) → 15 daqiqaga blok.

  Blok tushganda hamma faol adminlarga Telegram xabari ketadi. Xato kirishlar "Kim nima qildi" sahifasida
  `login.fail` bo'lib ko'rinadi.
- **Sessiya:** imzolangan cookie, «Chiqish» bosilmaguncha amal qiladi (400 kun, har ochilishda yangilanadi); har so'rovda
  `web_users` qatori qayta o'qiladi. «Chiqish», parol almashtirish va «hamma qurilmalardan chiqish» eski cookie'larni
  darhol bekor qiladi. Avtomatik chiqish yo'q (user qarori) — umumiy kompyuterda ishlagach «Chiqish»ni bosish kerak.
- **Parol almashtirish va zaxira kodlar** (ochiq qolgan kompyuter uchun):
  - hozirgi paroldan tashqari har doim Telegram'ga kelgan kod so'raladi. Kod faqat shu amal uchun, kirish kodi o'rnida
    ishlamaydi. Telegram'i ulanmagan login parolini o'zi almashtira olmaydi — yangisini admin beradi. Birinchi
    kirishdagi majburiy almashtirish kodsiz;
  - hozirgi parolni qo'lda yozish kerak: brauzer yoki parol saqlovchi qo'ygan qiymat o'chiriladi va qabul qilinmaydi;
  - Telegram'dagi kod xabarida va "parol almashtirildi" xabarida «Bu men emasman» tugmasi bor. Tasdiqlansa, login
    yopiladi, hamma qurilmadan chiqariladi va adminlarga xabar ketadi. Qayta yoqishni admin qiladi;
  - hozirgi parol 15 daqiqada 5 marta xato yozilsa — blok; xatolar jurnalda (`password.fail`, `stepup.fail`);
  - parol almashganda, zaxira kodlar yaratilganda va admin parolni tiklaganda egasining Telegram'iga xabar boradi;
  - brauzer yoki parol saqlovchi qo'ygan parolni «ko'z» tugmasi ko'rsatmaydi (maydon tozalanmaguncha).
- **Loginlarni boshqarish** (login ochish, huquq berish, parol tiklash, yoqish/o'chirish) va **admin/rahbar roli**
  (xodimni admin/rahbar qilish, tushirish, admin/rahbarni bo'shatish yoki qaytarish, yangi admin/rahbar) Telegram kodi bilan
  tasdiqlanadi — ochiq qolgan admin kompyuterida begona odam o'ziga login ochib keta olmasin. Kod yozilgach
  15 daqiqa qayta so'ralmaydi; «Chiqish» bu muddatni ham tugatadi.
- **Bir kompyuterda Telegram Desktop ochiq bo'lsa**, kod o'sha kompyuterga ham keladi. Buni kod bilan yopib bo'lmaydi:
  Telegram Desktop'ga mahalliy parol (Sozlamalar → Maxfiylik → Mahalliy parol, avtomatik bloklash bilan) qo'yish va
  kompyuterdan turganda Win+L bosish kerak.
- **Huquqlar serverda tekshiriladi.** `access.js` jadvalida yo'q yo'l rad etiladi.
  Tugmani yashirish faqat qulaylik uchun.

## Brauzer himoyasi
- Web panel: CSP (`script-src 'self'`), `frame-ancestors 'none'`, HSTS, `nosniff`, `Permissions-Policy`.
- CSV eksport (web va bot): `= + - @` bilan boshlangan matn Excel formulasi bo'lib ishlamaydi.
- Mini App: `nosniff`, `Referrer-Policy: no-referrer`. Vazifa fayllaridan rasm/video/audio bo'lmaganlari
  sahifa bo'lib emas, yuklab olinadigan fayl bo'lib beriladi.

## Ichki API (web panel → bot)
- `/api/internal/*` kaliti `HMAC-SHA256(WEB_SESSION_SECRET, "melores-internal-api")` — Trello, Vazifa va Checklist uchun bitta.
  Baza paroliga bog'liq emas. `WEB_SESSION_SECRET` almashtirilsa, kalit ham almashadi:
  o'zgaruvchi ikkala servisda (Trello-bot, Web-panel) bir vaqtda yangilanadi.

## Baza
- Servislar bazaga Railway ichki tarmog'i orqali ulanadi.
- Ilova uchun alohida, superuser bo'lmagan rol (`melores_app`):
  - **qila oladi:** jadvallarda o'qish/yozish;
  - **qila olmaydi:** jadval o'chirish yoki tozalash, tuzilishini o'zgartirish, audit jurnallarini o'zgartirish yoki
    o'chirish, server buyruqlarini ishga tushirish.

  Vazifa/Checklist jadvallari shu rolga tegishli, chunki ular ishga tushganda o'z ustunlarini qo'shadi.
- **Migratsiyalar** (Alembic) faqat `postgres` foydalanuvchisi bilan bajariladi. Railway migratsiya qilmaydi.
- **Audit jurnallari faqat yoziladi.** `web_audit_log` va `supply_audit` dagi trigger UPDATE/DELETE/TRUNCATE'ni rad etadi.
- **Prod bazani o'zgartirishdan oldin:** Railway'da volume backup va `bot/_backup_db.py` (JSON, `bot/_backups/`, git'ga tushmaydi).

## Maxfiy kalitlar
- `.env` git'ga tushmaydi. Git tarixida maxfiy kalit yo'q (2026-12 da tekshirilgan).
- Railway o'zgaruvchilari: `BOT_TOKEN`, `TRELLO_API_KEY`/`TRELLO_TOKEN`, `DATABASE_URL`, `WEB_SESSION_SECRET`.
  Railway `.env` ni o'qimaydi, kalitlar dashboard'da almashtiriladi.

## Ataylab qilinmagan
- Mini App `initData` muddati 24 soat qoldirildi: qisqartirilsa, uzoq ochiq turgan Mini App foydalanuvchini chiqarib yuboradi.
- Login'dan boshqa joyda so'rovlar sonini cheklash yo'q. Foydalanuvchilar ichki xodimlar.
- Mini App'dagi admin amallari jadvalga emas, faqat logga yoziladi.
