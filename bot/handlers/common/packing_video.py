"""Upakovka (fasad va korpus): qo'lda yopilayotgan zakazning oxirgi donasi — video bilan (2026-12-12, foydalanuvchi:
"rasm emas videoxabar ... faqat videoxabar yoki video, boshqa hech narsani qabul qilmasin").

Mini App'da oxirgi dona bosilganda server uni yozmaydi ("video_needed") va bot shu xodimdan chatda
video kutadi (`packing_service.request_video`). Shu yerda: kutilayotgan xodimning videoxabari yoki videosi
oxirgi donani belgilaydi va zakazni yopadi (video rahbarlarga boradi). Kutilayotgan paytda boshqa narsa
(rasm, matn, fayl, ovoz...) qabul qilinmaydi; uzatilgan (forward) video ham — o'sha paytda olingan
bo'lishi kerak. Hech kim kutilmasa — jim o'tkaziladi (`SkipHandler`), bazaga ham bormaydi.
Buyruqlar (/start...) va biror xabarga javob (Checklist javobi) har doim o'tkaziladi."""

from aiogram import Bot, F, Router
from aiogram.filters import StateFilter
from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.types import Message

from core.database import async_session
from db.repositories import EmployeeRepository
from services import packing_service

router = Router(name="common_packing_video")

ONLY_VIDEO = ("📹 Faqat videoxabar (dumaloq video) yoki video qabul qilinadi — qadoqlangan paketni "
              "videoga olib yuboring.")
FORWARDED = "📹 Videoni hozir o'zingiz olib yuboring — uzatilgan (forward) video qabul qilinmaydi."
REPLIES = {
    "packed": "Bu zakaz allaqachon qadoqlangan.",
    "all_scanned": "Bu detal allaqachon belgilangan — Mini App'ni ochib tekshiring.",
    "not_found": "Zakaz topilmadi — Mini App'ni ochib tekshiring.",
    "not_last": "Zakazda hali belgilanmagan detal bor — Mini App'ni ochib, qolganini belgilang. "
                "Oxirgisini bosganingizda video yana so'raladi.",
}


def video_of(message: Message) -> tuple[str, str] | None:
    if message.video_note:
        return "video_note", message.video_note.file_id
    if message.video:
        return "video", message.video.file_id
    return None


# StateFilter(None): Vazifa/Checklist qadami ochiq bo'lsa (masalan «Bajarildi» isboti) xabar o'shaniki
@router.message(F.chat.type == "private", StateFilter(None))
async def on_private_message(message: Message, bot: Bot) -> None:
    if not packing_service.waiting_video() or (message.text or "").startswith("/"):
        raise SkipHandler
    async with async_session() as session:
        employee = await EmployeeRepository(session).get_by_telegram_id(message.from_user.id)
    wait = packing_service.pending_video(employee.id) if employee is not None and employee.is_active else None
    proof = video_of(message)
    if wait is None or (proof is None and message.reply_to_message is not None):
        raise SkipHandler
    if proof is None:
        await message.answer(ONLY_VIDEO)
        return
    if message.forward_origin is not None:
        await message.answer(FORWARDED)
        return
    order_id, part_id = wait
    packing_service.drop_video_wait(employee.id)
    res = await packing_service.mark(bot, order_id, part_id, employee.id, video=proof)
    if res.result == "ok":
        await message.answer("✅ Video qabul qilindi — zakaz qadoqlandi.")
    else:
        await message.answer(REPLIES.get(res.result, "Belgilanmadi — Mini App'ni ochib qayta urinib ko'ring."))
