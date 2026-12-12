"""Profil ekrani: joriy xodim ma'lumoti + til tanlash (uz/ru)."""

import logging

from aiohttp import web

from core.database import async_session
from db.models.department import Department
from db.models.employee import Employee
from db.repositories import BrigadeRepository, DepartmentRepository
from miniapp.api import supply
from miniapp.util import err
from services import employee_service, packing_service
from utils.enums import Role
from utils.formatters import ROLE_LABELS
from utils import sections
from utils.modules import ENABLED_MODULES, MEBEL, MEBEL_ENABLED, NAZORAT_TRELLO

routes = web.RouteTableDef()


def _resolve_available_modules(employee: Employee, department: Department | None) -> list[str]:
    """Joriy xodim Mini App'da qaysi modul(lar)ni — "Fasad seh" (`MEBEL`)
    va/yoki "Nazorat Trello" (`NAZORAT_TRELLO`) — ko'ra olishini aniqlaydi.
    Modul tanlash ekranini ko'rsatish/o'tkazib yuborishni frontend shu
    ro'yxatga qarab hal qiladi (nomlar tuzog'i: `utils/modules.py`)."""
    if employee.role == Role.ADMIN:
        return [MEBEL, NAZORAT_TRELLO]
    if employee.role == Role.SUPERVISOR:
        # Bo'limsiz nazoratchi ilgari IKKALA modulni ko'rardi. Amalda
        # nazoratchi — "Fasad seh"ning sex nachalnigi (TZ 2-band: "yo'nalish
        # ustida NAZORATCHI"), Nazorat Trello unga umuman begona. Ikkala
        # modulni ko'rsatish faqat chalkashlik tug'dirardi: modul tanlash
        # ekrani ochilardi va Profilda "tizimni almashtirish" tugmasi turardi.
        #
        # ponytail: rol darajasida qat'iy bog'langan. Nazorat Trelloga o'z
        # nazoratchisi kerak bo'lganda to'g'ri yo'l — unga o'sha modulning
        # bo'limini biriktirish (pastdagi tarmoq buni allaqachon uddalaydi),
        # `employees`ga modul ustuni qo'shish emas.
        if employee.department_id is None:
            # Fasad seh o'chiq turganda (`MEBEL_ENABLED`) bo'limsiz rahbar
            # (Habibulla) Nazorat Trello'ni ko'radi — aks holda Mini App'i
            # butunlay yopiq edi (2026-11-14, user). Mebel yoqilsa — eskicha.
            return [MEBEL] if MEBEL_ENABLED else [NAZORAT_TRELLO]
        return [department.module] if department else [MEBEL]
    if employee.department_id is not None:
        return [department.module] if department else [MEBEL]
    # Sotuvchi/kuzatuvchi faqat Nazorat Trello'da bor (mebel 4 rol bilan
    # cheklangan, `MEBEL_ROLES` app.js'da) va odatda bo'limsiz. Ilgari ular
    # ham [MEBEL] olardi — Fasad seh o'chirilgach (`MEBEL_ENABLED`) Mini App'i
    # butunlay yopilib qoldi.
    if employee.role in (Role.SELLER, Role.OBSERVER):
        return [NAZORAT_TRELLO]
    return [MEBEL]


@routes.get("/me")
async def get_me(request: web.Request) -> web.Response:
    employee = request["employee"]

    department_name = None
    brigade_name = None
    department = None
    async with async_session() as session:
        if employee.department_id is not None:
            department = await DepartmentRepository(session).get_by_id(employee.department_id)
            department_name = department.name if department else None
        if employee.brigade_id is not None:
            brigade = await BrigadeRepository(session).get_by_id(employee.brigade_id)
            brigade_name = brigade.name if brigade else None

    packing_kinds = sorted(await packing_service.packer_kinds(employee.id, department)
                           | await packing_service.assigned_kinds(employee.id))
    return web.json_response(
        {
            "id": employee.id,
            "full_name": employee.full_name,
            "role": employee.role.value,
            "role_label": ROLE_LABELS.get(employee.role, employee.role.value),
            "phone_number": employee.phone_number,
            "department": department_name,
            "brigade": brigade_name,
            "language": employee.language,
            # Raspilchi: Ball bo'limi yo'q (ball faqat rahbar/nazoratchida).
            "hide_score": bool(department and department.silent_penalty),
            # Upakovkachi — Mini App'da «Fasad upakovka» / «Korpus upakovka» tabi (miniapp/api/packing.py):
            # bo'limi, admin panelda biriktirilgani yoki web paneldan topshirilgan ochiq zakazi (2026-12-12).
            "packing_kinds": packing_kinds,
            "packing": bool(packing_kinds),
            # Ta'minot zakazlari (miniapp/api/supply.py): admin/rahbar, sotuvchi yoki ta'minot roli bor
            "supply": await supply.has_access(employee),
            # O'chirilgan modul (`MEBEL_ENABLED`) shu yerda chiqariladi, resolver
            # ichida emas — u muzlatilgan qoidani saqlaydi, qayta yoqish = bayroq.
            "available_modules": [
                m for m in _resolve_available_modules(employee, department) if m in ENABLED_MODULES
            ],
            # Birlashgan bo'limlar (utils/sections.py): Mini App'da /vazifa/ va /checklist/ kartochkalari.
            "sections": await _sections_for(employee),
        }
    )


async def _sections_for(employee) -> dict:
    """Vazifa — har bir xodimga (o'z vazifalari). Checklist paneli — faqat admin, Checklist rahbari
    va nazoratchisiga (Checklist'ning o'z `scope()` qoidasi: bo'sh to'plam = ruxsat yo'q)."""
    result = {"vazifa": sections.VAZIFA_ENABLED, "checklist": False}
    if sections.CHECKLIST_ENABLED:
        try:  # Checklist xatosi butun Mini App'ni (/me) yiqitmasin — faqat kartochka chiqmaydi
            from checklist import service as cl_service  # noqa: PLC0415
            from checklist.db import async_session as cl_session  # noqa: PLC0415
            async with cl_session() as session:
                cl_emp = await cl_service.employee_by_tg(session, employee.telegram_id)
                allowed = await cl_service.scope(session, cl_emp) if cl_emp is not None else set()
            result["checklist"] = allowed is None or bool(allowed)
        except Exception:
            logging.getLogger(__name__).exception("checklist scope xatosi (employee=%s)", employee.id)
    return result


@routes.post("/me/language")
async def set_language(request: web.Request) -> web.Response:
    employee = request["employee"]
    body = await request.json()
    language = body.get("language")
    if language not in ("uz", "ru"):
        return err("invalid_language")

    await employee_service.update_employee(employee.id, language=language)
    return web.json_response({"language": language})
