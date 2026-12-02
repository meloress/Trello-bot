from __future__ import annotations

from typing import TYPE_CHECKING, Optional

from sqlalchemy import Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from db.base import TimestampedBase
from utils.modules import MEBEL

if TYPE_CHECKING:
    from db.models.brigade import Brigade
    from db.models.employee import Employee
    from db.models.task import Task


class Department(TimestampedBase):
    """Yo'nalish/sex (Fasad sexi, Stolyar, Shkurka, Kraska va h.k.)."""

    __tablename__ = "departments"

    name: Mapped[str] = mapped_column(String(100), nullable=False)
    # 7.1/7.2-band: shu yo'nalishga tegishli vazifalar qaysi Trello ro'yxatiga
    # (list) yoziladi. NULL = hali sozlanmagan — bunday yo'nalish uchun
    # task_service.create_task() aniq xato ko'taradi (raqamni o'zi taxmin qilmaydi).
    trello_list_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    # 6.1/7.4-band: standart ishlab chiqarish ketma-ketligidagi KEYINGI bo'lim
    # (masalan Stolyar.next -> Shkurka). NULL = zanjirning so'nggi bosqichi —
    # shu bo'limda vazifa yakunlansa, buyurtma to'liq COMPLETED bo'ladi
    # (task_service.advance_task_stage() shu ustunga qaraydi).
    next_department_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("departments.id", name="fk_departments_next_department_id"), nullable=True
    )
    # 8.3-band: "ba'zi yo'nalishlarda 2 kundan ortiq kechiksa, buyurtma
    # avtomatik boshqa brigadaga o'tkaziladi" — bu qoida barcha yo'nalishda
    # majburiy emas, shu sabab bo'lim darajasida yoqiladi/o'chiriladi
    # (admin panel, /autoreassign).
    auto_reassign_after_48h: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Fasad sex TZ: ba'zi bo'limlarda buyurtma darhol ACTIVE emas, STOPPED
    # holatda ochiladi (joy tayyor bo'lishini kutish) — task_service.create_task()
    # shu bayroqqa qarab boshlang'ich holatni tanlaydi.
    starts_stopped: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Fasad sex TZ: ba'zi starts_stopped bo'limlar (masalan Sklad) muammo
    # signali bo'lmasa BELGILANGAN soatdan keyin o'zi davom etadi — boshqalari
    # (masalan "Zakaz tushdi") haqiqiy qo'lda signalni cheksiz kutadi. NULL =
    # avtomatik davom etish yo'q (standart, qo'lda resume). Faqat
    # `jobs/overdue_watch_job.py`da o'qiladi.
    stopped_auto_resume_after_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Fasad sex TZ (Phase 3): konvergensiya (join) bo'limi — bir nechta parallel
    # tarmoq shu bo'limga qaytib qo'shiladi. True bo'lsa,
    # task_service.advance_task_stage() bu bo'limga o'tishdan oldin BARCHA
    # qardosh tarmoqlar tugashini kutadi (fork nuqtasi esa
    # department_fork_targets jadvalida belgilanadi).
    requires_join: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # Shu bo'lim qaysi ishlab chiqarish moduliga tegishli. Qiymatlar va
    # ularning EKRANDAGI nomlari `utils/modules.py`da — u yerdagi ogohlantirishni
    # o'qing, chunki ikkalasi MOS EMAS:
    #   MEBEL          = "mebel"      -> ekranda "Fasad seh"   (MUZLATILGAN)
    #   NAZORAT_TRELLO = "fasad_sex"  -> ekranda "Nazorat Trello"
    # Ya'ni bu ustundagi "fasad_sex" qiymati "Fasad seh"ni ANGLATMAYDI.
    # Kodda hech qachon xom matn yozmang, konstantani import qiling.
    #
    # Oddiy VARCHAR, CHECK/enum emas (CLAUDE.md konvensiyasi) — 3-modul
    # keyinchalik qo'shilsa, migratsiya kod o'zgarishisiz kengayadi.
    module: Mapped[str] = mapped_column(String(20), nullable=False, default=MEBEL)
    # Fasad sex TZ, §9 "ikkinchi zavod": shu bo'lim qaysi FIZIK zavod/filialga
    # tegishli — `module`dan MUSTAQIL (module = qaysi ishlab chiqarish
    # tizimi, factory_name = qaysi jismoniy joylashuv). NULL = hali
    # belgilanmagan (bitta zavod bo'lgan davrdagi bo'limlar). Faqat statistikani
    # zavod bo'yicha ajratish uchun (stats_service.py), UI/CRUD'dan tashqari
    # boshqa hech qanday mantiqqa ta'sir qilmaydi.
    factory_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    # Fasad sex TZ (Phase 5): "Stop" bosilganda karta shu Trello ro'yxatiga
    # ko'chirilishi kerak bo'lgan bo'limlar uchun maqsad list (masalan
    # "stopda"). NULL = standart xatti-harakat — Stop faqat DB status/label
    # o'zgartiradi, karta joyidan qo'zg'almaydi (timer_service.stop_task()).
    # `trello_list_id`dan MUSTAQIL — Resume bosilganda karta ANIQ shu
    # ustunga emas, bo'limning ODATIY `trello_list_id`siga qaytariladi.
    stop_target_list_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    # Mebel moduli: bu bo'limga QAYSI Trello ro'yxatlari tegishli ekanini
    # NOMI bo'yicha aniqlaydigan kalit so'zlar (vergul bilan, katta-kichik
    # harf farqsiz). Masalan Shpon -> "shpon", Kraska -> "kraska,malyarka".
    #
    # Nega ro'yxat ID'lari emas: haqiqiy boardda bitta bosqichga bir nechta
    # ro'yxat to'g'ri keladi (har brigadaga bittadan: "Zoxid shpon brigada",
    # "Abror shpon brigada", ...), va ular vaqti-vaqti bilan qo'shiladi/
    # o'chiriladi/nomi o'zgaradi. ID saqlansa har o'zgarishda bazani qo'lda
    # yangilash kerak bo'lardi va Trello hisobi almashtirilsa hammasi
    # buzilardi. Kalit so'z bilan esa yangi "Sardor shpon brigada" ro'yxati
    # qo'shilsa — keyingi pollda o'zi Shpon bo'limiga tushadi, hech qanday
    # sozlash kerak emas. NULL = bu bo'lim Trello'dan sinxronlanmaydi.
    trello_list_keywords: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    # SPEC.md §5.1: bosqichning standart SLA'si (soatda). Buyurtma shu
    # bo'limga o'tgan ANIQ paytdan boshlab `deadline = entered_at + shu qiymat`
    # avtomatik hisoblanadi (`task_service._spawn_pending_stage()`), ya'ni
    # soat nazoratchi tugma bosgan paytdan emas, buyurtma haqiqatda bosqichga
    # kirgan paytdan ketadi.
    #
    # NULL = SLA yo'q (bugungi xatti-harakat: muddat butunlay qo'lda
    # kiritiladi). Mebel modulida bu ustun UMUMAN o'qilmaydi — u yerda muddat
    # Trello kartadan/list nomidan keladi (`trello_board_map.parse_hours`).
    default_sla_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # SPEC.md §5.2 — "chizish" bosqichining kunlik navbat qoidasi:
    #   srochniy            -> sla_urgent_hours       (24)
    #   kun ichida <= norma -> default_sla_hours      (48)  <-- yuqoridagi ustun
    #   normadan oshgan     -> sla_over_quota_hours   (72)
    # Uchalasi NULL bo'lsa oddiy `default_sla_hours` ishlaydi (navbat qoidasi
    # o'chiq) — shuning uchun "norma ichida" uchun alohida ustun kerak emas.
    # "Kun ichidagi tartib" = shu bo'limda shu KALENDAR kunda (Toshkent)
    # yaratilgan bosqichlar soni.
    daily_quota_orders: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    sla_urgent_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    sla_over_quota_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # SPEC.md §5.3 "blok SLA": bir xil qiymatga ega KETMA-KET bo'limlar bitta
    # blok (shkurka + kraska + malyarka). Blok ichidagi bosqichlar o'z
    # muddatini olmaydi — muddat blokka KIRGANDA bir marta qo'yiladi (masalan
    # 15 kun) va blokdan chiqquncha ko'chib boraveradi. Jarima ham faqat
    # blokdan CHIQISHDA hisoblanadi, aks holda bitta kechikish uchun blokdagi
    # har bosqich alohida jarima yozgan bo'lardi.
    #
    # NULL = bo'lim hech qanday blokka kirmaydi (standart).
    sla_block_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    # SPEC.md §8: "har sexning o'z Telegram guruhi bor (fasad guruhi, krovat
    # guruhi va h.k.)". Yangi vazifa biriktirilganda va muddat o'tganda
    # shaxsiy xabar bilan bir qatorda shu guruhga ham yuboriladi. Bot guruhga
    # a'zo qilingan bo'lishi kerak. NULL = guruh yo'q, hech narsa yuborilmaydi.
    # Manfiy son sifatida saqlanadi (Telegram guruh ID'lari `-100...`), lekin
    # ustun VARCHAR — supergroup ID'lari int32'ga sig'maydi va matn sifatida
    # saqlash Telegram API uchun ham to'g'ridan-to'g'ri yaroqli.
    telegram_chat_id: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    # Mini App'ning bo'lim ro'yxatlaridan (`GET /admin/departments` — xodim
    # qo'shish/tahrirlash, Bo'limlar ekrani) yashiriladi, lekin O'CHIRILMAYDI:
    # buyurtma zanjiri (`next_department_id`, fork/join) o'zgarmaydi.
    # Faqat ko'rinish — boshqa hech qanday mantiqqa ta'sir qilmaydi.
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Nazorat Trello, Trello'ga kirmaydigan bo'lim (2026-11-12, raspil): kartaga
    # nomida shu so'z bo'lgan label qo'yilsa — zakaz bo'limning hamma ishchisiga
    # beriladi, label olinsa (yoki karta arxivlansa) tugaydi va baholanadi.
    # Muddat = qo'yilgan payt + `default_sla_hours` (`trello_hold_service`).
    trello_label: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    # Ball yoziladi, lekin xodimning O'ZIGA aytilmaydi (xabar ham, Mini App "Ball"
    # bo'limi ham yo'q) — faqat rahbar/nazoratchi ko'radi. Muddat ogohlantirishlari boradi.
    silent_penalty: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    # Korpus upakovka (2026-12-02): karta nomida shu so'z bo'lgan listga o'tsa
    # ("raspilda tayyor") — bo'limning hamma ishchisiga hold ochiladi (muddat =
    # o'tgan payt + `default_sla_hours`). Hold Trello'dan emas, oxirgi detal QR
    # orqali belgilanganda yopiladi (`services/packing_service.py`).
    trello_start_list: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)

    brigades: Mapped[list["Brigade"]] = relationship(back_populates="department")
    employees: Mapped[list["Employee"]] = relationship(back_populates="department")
    tasks: Mapped[list["Task"]] = relationship(back_populates="current_department")
    next_department: Mapped[Optional["Department"]] = relationship(
        remote_side="Department.id", foreign_keys=[next_department_id]
    )
