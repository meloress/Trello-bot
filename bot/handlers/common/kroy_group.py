"""Kroy guruhi (kodeks, 2026-12-09): "muddat buyurtma kroy guruhiga tashlangan paytdan yoqiladi".

Bot (guruh yoki KANAL ADMINI — aks holda xabarlarni ko'rmaydi) env `KROY_GROUP_CHAT_ID` guruh/kanalidagi har
xabarning matni / izohi / fayl nomidan zakaz raqamini qidiradi va raqam BIRINCHI ko'ringan paytni
`kroy_posts`ga yozadi. Kroychining rejasi (`order_template._plan`) shundan boshlanadi.

Faqat hozir kuzatilayotgan (ochiq `order_topics`) zakaz raqami olinadi: guruhda o'lcham ("2700 mm"),
telefon va h.k. sonlar ham bo'ladi — begona son keyinchalik shu raqamli yangi zakazning rejasini
buzmasin. Bot guruhga hech narsa yozmaydi. Xabarni "yutmaydi" (`SkipHandler`) — shu guruh
upakovka ro'yxati guruhi ham bo'lsa, fayl `packing_list` routeriga ham boradi.
"""

import logging
import re

from aiogram import F, Router
from aiogram.dispatcher.event.bases import SkipHandler
from aiogram.types import Message
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from config import settings
from core.database import async_session
from db.models.kroy_post import KroyPost
from db.models.order_topic import OrderTopic

logger = logging.getLogger(__name__)

router = Router(name="common_kroy_group")

_NUM = re.compile(r"(?<![\d.,])(\d{3,6})(?![\d.,]?\d)")  # "2645", "AA2645_..."; "14.10", "2,5" emas
_GROUPS = {"group", "supergroup", "channel"}  # kanal postlari channel_post bo'lib keladi


def numbers_in(message: Message) -> list[str]:
    """Xabardagi hamma son (matn, izoh, fayl nomi), takrorsiz, kelgan tartibda; boshidagi 0 olib tashlanadi."""
    text = " ".join(x for x in (message.text, message.caption,
                                message.document.file_name if message.document else None) if x)
    out = []
    for m in _NUM.finditer(text):
        n = str(int(m.group(1)))
        if n not in out:
            out.append(n)
    return out


async def record(numbers: list[str], posted_at, chat_id: int, message_id: int) -> list[str]:
    """Ochiq zakaz raqamlarini yozadi (birinchisi qoladi). Qaytaradi: YANGI yozilgan raqamlar."""
    if not numbers:
        return []
    async with async_session() as session:
        known = set((await session.scalars(select(OrderTopic.order_number).where(
            OrderTopic.order_number.in_(numbers), OrderTopic.finished_at.is_(None)))).all())
        fresh = [n for n in numbers if n in known]
        if not fresh:
            return []
        added = (await session.scalars(insert(KroyPost).values([
            {"order_number": n, "posted_at": posted_at, "chat_id": chat_id, "message_id": message_id}
            for n in fresh]).on_conflict_do_nothing(index_elements=["order_number"]).returning(
            KroyPost.order_number))).all()
        await session.commit()
    return list(added)


@router.channel_post(F.chat.type.in_(_GROUPS), F.func(lambda m: settings.kroy_group_chat_id is not None
                                                  and m.chat.id == settings.kroy_group_chat_id))
@router.message(F.chat.type.in_(_GROUPS), F.func(lambda m: settings.kroy_group_chat_id is not None
                                                  and m.chat.id == settings.kroy_group_chat_id))
async def on_kroy_message(message: Message) -> None:
    try:
        added = await record(numbers_in(message), message.date, message.chat.id, message.message_id)
        if added:
            logger.info("kroy guruhi: %s — %s", ", ".join(added), message.date.isoformat())
    except Exception:
        logger.exception("kroy guruhi: xabar %s yozilmadi", message.message_id)
    raise SkipHandler()


@router.channel_post(F.chat.type.in_(_GROUPS), F.func(lambda m: settings.kroy_group_chat_id is None
                                                  and "kroy" in (m.chat.title or "").lower()))
@router.message(F.chat.type.in_(_GROUPS), F.func(lambda m: settings.kroy_group_chat_id is None
                                                  and "kroy" in (m.chat.title or "").lower()))
async def on_unconfigured(message: Message) -> None:
    # Haqiqiy guruh id'si shu logdan olinadi (PACKING_CHANNEL_IDS bilan bir xil yo'l)
    logger.warning("kroy guruhi: KROY_GROUP_CHAT_ID sozlanmagan — guruh %s (%s) kuzatilmaydi",
                   message.chat.id, message.chat.title)
    raise SkipHandler()
