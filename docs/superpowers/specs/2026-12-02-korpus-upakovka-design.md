# Korpus upakovka va detal tekshirish (QR) — dizayn (2026-12-02)

Manba: `docs/plans/2026-11-28-nazorat-tizimi-tahlil.md` (rahbar TZ 1-modul + ovozli
xabarlar) va foydalanuvchi bilan 2026-12-01/02 suhbati. Foydalanuvchi rejani tasdiqladi.

## Nima uchun

Zakaz obyektga detali yetishmay boradi, ikkinchi mashina qatnaydi, montajchi xatoni
upakovkaga to'nkaydi. Maqsad: har bir detal ro'yxat bilan solishtirib belgilanadi
(kim, qachon), hamma detal belgilanmaguncha zakaz "qadoqlandi" bo'lmaydi, upakovka
vaqti o'lchanadi va kechiksa ball yoziladi.

## Qarorlar (foydalanuvchi)

- **Trello bot ichida** (alohida bot emas). Trello bot va upakovka bir-biriga zid ketmasin.
- Detal ro'yxati — **Bazis'dan chiqarilgan Excel** (2-yo'l). Abdullo uni `.b3d` bilan birga
  **Melores Office** kanaliga tashlaydi; bot kanal admini.
- Mini App'da upakovkachi uchun **QR skaner**; xabarlar bot chatiga.
- Upakovka vaqti Trello'da karta **"korpus raspilda tayyor 100% tayyor"** listiga o'tgan
  paytdan boshlanadi (real doskadagi nom, 2026-12-01 tekshirildi).
- Kechiksa **ball yoziladi**, mavjud soatbay qoida bilan (Nazorat Trello).
- Muddat **24 soat** (bo'lim `default_sla_hours` = 24, bazada allaqachon shunday).
  Mening chaqiruvim (foydalanuvchi javob bermadi, tavsiyamni oldim).
- Ball **skaner qilganlarga**; hech kim skaner qilmagan bo'lsa — bo'limning hammasiga.
  Mening chaqiruvim (tavsiya).

## Topilmalar

- Nanxing birkasidagi QR — oddiy matn: `AA2239_07.005` = zakaz 2239, blok 07, pozitsiya 005.
- `.b3d` faylda har panelning kodi `07-05` (blok-pozitsiya), nomi va materiali bor. Bir xil
  detallar bitta kodni bo'lishadi -> dona bo'yicha sanaladi (`quantity`, `scanned`).
- Bo'lim "Korpus upakovka" (id 82, Nazorat Trello) bor, xodimi yo'q (data ishi).

## Yondashuvlar

1. Alohida "Upakovka" boti — xavfsiz, lekin foydalanuvchi rad etdi (bir botda bo'lsin).
2. Vazifa botida — endigina ishga tushgan botga katta qism, rad etildi.
3. **Trello bot ichida (tanlandi).** Upakovka vaqti — mavjud "bo'lim holdi" mexanizmi
   (raspil label holdi bilan bir xil): bitta `tasks` qatori, ball eski dvigateldan
   (`finalize_task_and_apply_penalty`), "muddat yaqin/o'tdi" eslatmalari, statistika,
   20:00 hisoboti — hammasi tayyor ishlaydi. Yangi ball mantig'i yozilmaydi.

## Dizayn

**Konfiguratsiya:** `departments.trello_start_list` (yangi ustun) — karta nomida shu so'z
bo'lgan listga o'tganda bo'lim holdi ochiladi. "Korpus upakovka" uchun `"raspilda tayyor"`.
Bu ustun bo'lgan bo'lim **skaner bilan yopiladigan** bo'lim hisoblanadi.

**Jadvallar:** `packing_orders` (zakaz raqami unique, karta, hold `task_id`, kelgan va
qadoqlangan vaqt, ro'yxat fayli), `packing_parts` (blok, pozitsiya, nom, o'lchamlar,
material, soni, skaner qilingani; `(order_id, block, position)` unique), `packing_scans`
(kim, qachon, kod, qo'lda/skaner).

**Oqim:**
1. Excel kanalga (yoki admin/rahbar botga shaxsan) tashlanadi -> fayl nomidan zakaz raqami
   -> qatorlar o'qiladi (sarlavha bo'yicha ustunlar topiladi) -> `packing_parts`. Qayta
   tashlansa: kod bo'yicha yangilanadi, skanerlar saqlanadi, ro'yxatdan chiqqan detal
   o'chiriladi. Qadoqlangan zakazga yangi ro'yxat qabul qilinmaydi. Bot javob yozadi.
2. Trello watch job: karta start-listga o'tdi -> hold (24 soat) bo'limning faol
   ishchi/brigadirlariga + `packing_orders.arrived_at` -> xabar upakovkachilarga va
   nazoratchilarga; ro'yxat yo'q bo'lsa — "ro'yxat yo'q" ogohlantirishi.
3. Mini App "Upakovka": zakazlar -> zakaz (progress) -> skaner (`showScanQrPopup`, bir xil
   kod 2,5 s ichida takrorlansa e'tiborsiz) -> server: boshqa zakaz / ro'yxatda yo'q /
   hammasi skanerlangan / QR tanilmadi ogohlantirishlari. Qidiruv + "qo'lda belgilash"
   (alohida belgi). Oxirgi skanerni bekor qilish (o'zi yoki rahbar/admin).
4. Hamma detal skanerlandi -> `packed_at`, hold assignmentlari skaner qilganlarga
   almashtiriladi -> `close_label_holds(..., department_id)` -> ball (kechiksa) +
   xabarlar. Hold yo'q bo'lsa (karta start-listga o'tmagan) — ballsiz qadoqlanadi.
5. Stop: hold ochiq paytda karta stop listiga o'tsa pauza, chiqsa davom (muddat suriladi).
   Boshqa list ko'chishlari upakovka holdini yopmaydi (faqat skaner yopadi).
6. Rahbar/admin/kuzatuvchi: shu ekranlar (kuzatuvchi faqat ko'radi).

**To'qnashmaslik:**
- Bot Trello'ga yozmaydi.
- Upakovka bo'limi xodimi kartaga Trello a'zosi qilinsa ham a'zo-holdi ochilmaydi
  (`_member` -> OTHER) — bitta kechikishga bitta ball.
- Bo'lim holdlari (label + start-list) a'zo/muddat hodisalaridan mustaqil
  (`_dept_hold_ids`); karta arxivlansa yopiladi (raspil bilan bir xil).
- Mebel kodiga tegilmaydi; hamma yangi mantiq `trello_start_list` bo'lgan bo'limda.
- Chat: hujjat handleri catch-all'dan oldin; faqat hujjat (.xlsx/.csv) va faqat kanal
  yoki admin/rahbar shaxsiy chati — /start, /mijoz o'zgarmaydi.
- Migratsiya faqat qo'shadi (1 ustun + 3 jadval), push'dan oldin bajariladi.
- Excel stdlib bilan o'qiladi (zipfile + xml), yangi kutubxona yo'q. `.xls` (eski format)
  qabul qilinmaydi — "xlsx qilib saqlang" javobi.

## Maqsad emas (keyinga)

Bloklar bo'yicha qadoqlash, birkaga dona raqami, tariflar/pul, oflayn rejim, Abdulloga
avtomatik eslatma (uning roli bazada belgilanmagan — hozircha nazoratchilarga boradi).

## Ochiq (data, kod emas)

Rinat/Adham -> "Korpus upakovka"; bot -> Melores Office admini; haqiqiy Excel namunasi
(ustun nomlari tekshiriladi); bir xil detallarning 2 birkasi.
