# Upakovka moduli — texnik topshiriq (TZ)

Bu topshiriq mavjud Trello loyihasiga (Melores, Ezza va boshqa tenantlar) yangi **Upakovka moduli** qo'shish haqida. Avval kodni o'qib chiqing: mavjud menyu, rollar, Trello API integratsiyasi, ustanovka brigadir bo'limi, balans/oylik hisoblash qismlari. Yangi narsani mavjud arxitektura va uslubga moslab yozing. Ishni boshlashdan oldin pastdagi "Aniqlashtirish kerak bo'lgan savollar" bo'limini ko'rib chiqing. Savolga javob bo'lmasa, ko'rsatilgan default'ni qo'llab, nimani tanlaganingizni yozib qoldiring.

---

## 1. Umumiy g'oya

Loyiha bir nechta kompaniyaga (Ezza, Melores va boshqalar) bir xil taktikada ishlaydi. Shuning uchun hamma narsa **sozlanadigan** bo'lishi kerak: narxlar, bonus/jarima summalari, muddatlar, kim upakovkachi ekanligi. Hech narsa kodga qattiq yozilmasin. Hammasi admin panelda o'zgartiriladi.

Upakovka ikki turga bo'linadi:
- **Fasad upakovka**
- **Korpus upakovka**

Har bir upakovkachi ish qilganda puli avtomatik hisoblanib yoziladi. Muddatga qarab bonus yoki jarima qo'shiladi. Keyin ustanovka brigadir sifatni baholaydi, bu ham pulga ta'sir qiladi. Hammasi hisobotda ko'rinadi.

---

## 2. Menyu va bo'limlar

1. Hozir menyuda "Upakovka" degan bo'lim bor. Uni **"Fasad upakovka"** deb qayta nomlang. Boshiga "Fasad" so'zi qo'shiladi.
2. Yoniga alohida **"Korpus upakovka"** bo'limi qo'shing.
3. Har bo'limning pastida zakazlar ro'yxati (spiska) chiqadi.
4. Har bir upakovka bo'limida (fasad ham, korpus ham) ko'rinadigan joyda **"Sifat nazorati / nimalarga e'tibor berish kerak"** bloki bo'lishi kerak. Masalan:
   - "Sifatsiz bo'lsa — qaytar"
   - "Komplektatsiyani tekshir, chala bo'lsa qaytar"
   - "Zarar yoki chizilgan joy bo'lsa upakovka qilma"
5. Bu matn **admin panelda tahrirlanadi**, har bo'lim (fasad/korpus) uchun alohida. Ro'yxat ko'rinishida (checklist) bo'lsa yaxshi. Upakovkachi har zakazni ochganda shu eslatma ko'rinib turadi.

---

## 3. Fasad upakovka

### 3.1 Trello bilan bog'lanish
- Fasad Trello doskasida **"Malyarka sklat o'ralgan fasad"** / **"Malyarka qurish"** ro'yxati (list) bor (aniq nomini koddagi/Trello'dagi sozlamadan oling). Shu listga tushgan zakazlar (kartochkalar) upakovkachining spiskasini hosil qiladi.
- Ma'lumot Trello **API** orqali olinadi. Telegram kanalga tashlangan xabarlardan **o'qimaymiz**. Manba faqat Trello.
- Upakovkachi zakazni o'rab bo'lib **100% o'raldi** deb belgilasa, kartochka Trello'da avtomatik **keyingi etapga (keyingi listga)** o'tadi.

### 3.2 Narx
- Fasad upakovkachining bazaviy narxi: **1 500 so'm** (o'lchov birligi: kvadrat metr deb qabul qilindi, "Savollar"ga qarang). Qiymat admin panelda o'zgaradi.
- Bu qo'shimcha KPI puli. Oylik asosiy maoshdan alohida.

---

## 4. Korpus upakovka

### 4.1 Trello bilan bog'lanish
- Korpus doskasida **"Korpus sexga keldi"** ro'yxati bor. Shu listdagi zakazlar korpus upakovkachining **o'ralmagan zakazlari** spiskasi bo'ladi.
- Zakaz **"Korpus sexga keldi"** listiga o'tishi bilan upakovkachiga **signal** boradi (sirena / bildirishnoma, mavjud notification mexanizmiga mos). Maqsad: u qo'lidagi o'ralmagan zakazlarni tozalab turishi. Ro'yxat nolga yaqin bo'lishi kerak.
- Har zakazda **"Tayyor"** tugmasi bo'ladi. Bosilganda zakaz o'raldi deb hisoblanadi, kartochka Trello'da **Korpus sklat** listiga o'tadi.
- Soat/sutka hisobi uchun vaqt belgisi (timestamp) kerak: kartochka "Korpus sexga keldi"ga kirgan vaqt.
- (Ixtiyoriy, keyingi bosqich) Laminat jarayoni ham xuddi shu mantiqda ulanishi mumkin: "Tayyor" tugmasi, keyingi listga o'tish. Hozircha kodni shunga tayyor qilib yozing, lekin majburiy emas.

### 4.2 Upakovkachi profilidagi tanlov (profil tomoni)
Upakovkachi zakazni o'rashdan oldin so'raladi:

**1-savol: "Blokli o'raysizmi yoki razmerli o'raysizmi?"**
- **Razmerli upakovka**
- **Blokli upakovka**. Bu tanlansa, ichida ikkinchi savol chiqadi:

**2-savol (faqat blokli uchun): "QR kodli yoki ptichkali (belgili)?"**
- QR kodli
- Ptichkali (belgili)

Narx qoidalari:
- Blokli upakovka narxi **razmerli upakovkadan qimmatroq**.
- Blokli ichida QR kodli va ptichkali narxi **bir xil**. Lekin ikkalasi alohida variant sifatida saqlansin (hisobotda ko'rinsin, keyin narxlari ajralishi mumkin).
- Hamma narxlar **admin panelda ko'rinib turadi va o'zgartiriladi**: razmerli narx, blokli narx (QR va ptichkali uchun alohida maydon, boshida bir xil).

---

## 5. Muddat qoidasi (bonus / jarima) — fasad ham, korpus ham

O'rash tezligiga qarab narx o'zgaradi. Hisoblash zakaz upakovkachiga tushgan vaqtdan ("Korpus sexga keldi" / "Malyarka qurish"ga kirgan vaqt) boshlanadi.

| Muddat | Natija | Default |
|---|---|---|
| **24 soat ichida** (1 sutka) | bazaviy narx **+ qo'shimcha bonus** | +500 so'm (kvadratiga) |
| **24 – 72 soat** (2–3 sutka) | **standart narx**, o'zgarishsiz | bazaviy narx |
| **72 soatdan keyin** (3 sutkadan o'tsa) | bazaviy narxdan **kamayadi** | −500 so'm (kvadratiga) |

- Uchala qiymat (bonus summasi, jarima summasi, chegaralar: 24 soat va 72 soat) **admin panelda o'zgartiriladi**. Bizda "qo'shimcha necha pul berishni xohlaysiz" degan maydon bo'ladi. Narxlar mashinaning oyligiga qarab sozlanadi.
- Fasad va korpus uchun sozlamalar alohida bo'lishi mumkin.

### Eslatma ko'rsatish (muhim)
- Upakovkachining **profilida** har bir zakaz yonida qolgan vaqt va narxning hozirgi holati ko'rinib turadi. Masalan: "Bonus oynasi: 5 soat qoldi", "Standart narx: 30 soat qoldi", "Muddat o'tib ketyapti, pulingiz kamayadi!".
- Zakaz muddati o'tib ketayotganda vizual ogohlantirish (rang: yashil / sariq / qizil).
- Admin panelda ham xuddi shu ko'rinish: qaysi zakaz, qaysi upakovkachida, qaysi bosqichda, necha soat o'tgan.

---

## 6. Ustanovka brigadir tomonidan baholash

Ustanovka brigadir zakazni **yopildi** deb ustanovkachilardan olib keyingi bo'limga o'tkazayotganda, shu joyda baholash chiqadi.

Brigadirda ikkita alohida baholash bloki bo'ladi:
- **"Fasad upakovkachini baholang"**
- **"Korpus upakovkachini baholang"**

Har blokda **3 ta tugma**:

| Tugma | Ma'nosi | Pulga ta'siri (default) |
|---|---|---|
| **Bonus** | juda yaxshi, defektsiz | **+500 so'm** |
| **Norma** | normada ("ko'zni yumamiz") | **0**, pul o'zgarmaydi |
| **Sifatsiz / chala keldi** | defekt yoki komplekt chala | **−500 so'm** (jarima) |

Qoidalar:
- Bonus (+500) faqat zakazda **umuman defekt chiqmagan** bo'lsa beriladi.
- Summalar (500) **admin panelda o'zgartiriladi**.
- Fasad va korpus upakovkachi ikkalasi alohida baholanadi. Ikkala upakovka ham shu zakazda ishtirok etgan bo'lsa, brigadir ikkalasini baholaydi.
- Baholash tugmasi bosilmasa zakaz keyingi bosqichga o'tmasligi yoki yumshoqroq: baholash eslatmasi chiqishi kerak. Qaysi variant bo'lishi "Savollar"da.

### Jarima/bonus qaysi oyga yoziladi (muhim)
- Misol: upakovka **noyabrda** qilingan, ustanovka **yanvarda**. Baholash yanvarda bo'ldi. Bonus yoki jarima **yanvar oyining balansiga** yoziladi (baholash qilingan oyga), noyabrdagi yopilgan oylikka tegmaydi.
- Lekin hisobotda bu yozuv **asl zakazga va asl upakovka sanasiga bog'langan holda** ko'rinishi kerak: "Noyabrdagi X zakaz, yanvarda ustanovkada baholandi: −500". Ya'ni upakovkachi jarima yoki bonus **aynan qaysi zakaz uchun** kelganini ko'ra olishi shart.
- Upakovkachi o'z profilida ko'radi: "Senga plyus yoki minus kelyapti" va sababi (qaysi zakaz, qachon o'ralgan, kim baholagan).

---

## 7. Rollar va ruxsatlar (access)

- Upakovkachi bo'lish uchun alohida shtat kerak emas. **Admin panelda har qanday foydalanuvchini** fasad upakovkachi yoki korpus upakovkachi qilib biriktirsa bo'ladi.
- Ruxsatni (dostup) kimlar berishi mumkin: admin, proyekt menejer (Ezzada proyekt menejerlar bor), ustanovka brigadir, shopper va boshqalar. Admin panelda **rol/ruxsat sozlamasi** bo'lsin: kim upakovkachi biriktira oladi, kim narxlarni o'zgartira oladi.
- Loyiha ko'p tenantli: Ezza, Melores va boshqa kompaniyalarning ma'lumotlari, narxlari va sozlamalari bir-biridan ajratilgan, lekin kod bitta.

---

## 8. Pul hisobi va hisobot

### Avtomatik hisob
Upakovkachi zakazni o'raganda avtomatik yoziladi:
- zakaz, sana/vaqt, upakovka turi (fasad / korpus; korpusda razmerli / blokli-QR / blokli-ptichkali)
- bazaviy narx, muddat bonusi yoki jarimasi (§5), brigadir bahosi (§6)
- yakuniy summa

### Hisobot (upakovkachi va admin ko'radi)
Hisobot ma'lumotni **Trello'dan va tizim yozuvlaridan** oladi (Telegram kanaldan emas). Hisobot **oyma-oy** bo'ladi va shularni ko'rsatadi:
1. Shu oyda jami topilgan pul.
2. Qaysi zakazlar o'ralgan (har birida: summa, bonus/jarima, baho).
3. **O'ralmagan zakazlar** punkti (hozir upakovkachining qo'lidagi, hali o'ralmaganlar).
4. Bonus va jarimalar alohida: qaysi zakazdan, qaysi oyda baholangan.
5. Admin uchun: barcha upakovkachilar kesimida jami, muddat bo'yicha ko'rsatkichlar, jarima va bonuslar.

Hisobotni mashina o'zi taklif qilib shakllantirsin (tayyor shablon: filtr oy/upakovkachi/tur bo'yicha), qo'lda to'ldirishga hojat qolmasin.

---

## 9. Admin panel — sozlamalar ro'yxati

Hammasi o'zgartiriladi va hozirgi qiymat ko'rinib turadi:
- Fasad bazaviy narxi (default 1 500)
- Korpus: razmerli narxi
- Korpus: blokli narxi (QR kodli va ptichkali uchun alohida maydon, boshida bir xil)
- 24 soat ichidagi bonus summasi (default +500)
- 72 soatdan keyingi jarima summasi (default −500)
- Vaqt chegaralari (24 soat, 72 soat)
- Brigadir baholash summalari: bonus (+500), sifatsiz (−500), norma (0)
- Sifat nazorati matni/checklist (fasad va korpus alohida)
- Upakovkachilarni biriktirish va ruxsatlar
- Trello list nomlari/ID'lari (qaysi listdan spiska olinadi, tayyor bo'lganda qaysi listga o'tkaziladi)

---

## 10. Ma'lumotlar modeli (taklif, mavjud sxemaga moslang)

- `packing_settings` (tenant bo'yicha): narxlar, bonus/jarima summalari, muddatlar, list ID'lar, checklist matni
- `packing_records`: order/card id, packer_id, packing_type (facade/corpus), corpus_mode (sized / block_qr / block_check), started_at (kartochka listga kirgan vaqt), completed_at, base_price, time_adjustment, time_zone (bonus/standard/penalty), amount
- `packing_ratings`: record_id, rated_by (brigadir), rating (bonus/norm/bad), amount, rated_at, balance_month (baho berilgan oy)
- Hisobot shu jadvallardan quriladi. Zakaz o'rash oyi va baho oyi ikkalasi saqlansin.

---

## 11. Qabul mezonlari (tekshirish ro'yxati)

- [ ] Menyuda "Fasad upakovka" va "Korpus upakovka" alohida, pastida zakaz ro'yxati
- [ ] Har bo'limda tahrirlanadigan sifat nazorati matni ko'rinadi
- [ ] Fasad: Trello'dan spiska olinadi; "100% o'raldi" bosilsa kartochka keyingi listga o'tadi
- [ ] Korpus: "Korpus sexga keldi" spiskasi; "Tayyor" bosilsa Korpus sklatga o'tadi; yangi zakaz kelganda signal
- [ ] Korpusda blokli/razmerli tanlovi, blokli ichida QR/ptichkali tanlovi
- [ ] Narxlar admin panelda ko'rinadi va o'zgaradi
- [ ] Muddat qoidasi (24 soat bonus / 72 soatgacha standart / undan keyin jarima) ishlaydi, qiymatlar o'zgaradi
- [ ] Upakovkachi profilida qolgan vaqt va narx holati ko'rinadi; adminda ham
- [ ] Brigadirda 2 ta baholash bloki (fasad / korpus), har birida 3 tugma, summalar o'zgaradi
- [ ] Noyabrdagi upakovka, yanvardagi baho: pul yanvar balansiga yoziladi, hisobotda asl zakaz bilan bog'langan
- [ ] Upakovkachini admin panelda istalgan foydalanuvchiga biriktirsa bo'ladi; ruxsatlar sozlanadi
- [ ] Oyma-oy hisobot: topilgan pul, o'ralgan zakazlar, o'ralmagan zakazlar, bonus/jarimalar
- [ ] Hamma sozlama tenantga (Ezza, Melores...) alohida

---

## 12. Aniqlashtirish kerak bo'lgan savollar

Javob kelguncha ko'rsatilgan default'ni qo'llang va kodda sozlama sifatida qoldiring.

1. **Narx birligi:** 1 500 so'm nimaga: kvadrat metrga, zakazga yoki dona detalga? *Default: kvadrat metrga, sozlanadigan birlik.*
2. **Muddat boshlanishi:** 24/72 soat sanog'i kartochka "Korpus sexga keldi" / "Malyarka qurish"ga kirgan vaqtdan boshlanadi deb olingan. To'g'rimi? *Default: shunday.*
3. **Baholash majburiymi:** brigadir baholamasa zakaz keyingi bosqichga o'ta oladimi? *Default: baholash eslatmasi chiqadi, lekin "Norma" avtomatik qo'yilib o'tishga ruxsat.*
4. **Brigadir yopish vaqti:** baho "yopildi, keyingi bo'limga o'tkazdi" tugmasi bilan bir joyda chiqadi. Qaysi Trello listi/bosqichda aniq shunday bo'lishini kodda ko'rib, men tasdiqlayman.
5. **Laminat:** korpus upakovka bilan bir xil tugma/o'tish mantiqda ulansinmi, hozirmi yoki keyin?
6. **Signal turi:** "sirena" nima: sayt ichidagi ovozli signal, brauzer bildirishnomasi yoki Telegram? *Default: mavjud notification mexanizmi.*
7. Brigadir bahosidan keyin zakazda defekt keyin chiqsa, qo'shimcha jarima berish imkoni kerakmi? *Default: yo'q, bir zakazga bitta baho; admin tuzatishi mumkin.*

---

## 13. Ish tartibi (agentga)

1. Kodni o'qing, mavjud menyu/rol/Trello/balans mantig'ini toping, qisqa reja yozing.
2. Avval sozlamalar (admin panel) va ma'lumotlar modelini qiling.
3. Keyin fasad upakovka, keyin korpus upakovka.
4. Keyin muddat hisobi va profil/admin ko'rinishi.
5. Keyin brigadir baholash va balansga yozish (oy qoidasi bilan).
6. Oxirida hisobot va testlar. Narx/muddat/baho hisoblash mantig'ini alohida test bilan yoping (24 soat, 48 soat, 80 soat, noyabr-yanvar holati).
7. Mavjud ma'lumotlarni buzmang. Eski "Upakovka" yozuvlari "Fasad upakovka"ga o'tkaziladi, kerak bo'lsa migratsiya yozing.
