from datetime import datetime
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    bot_token: str
    trello_api_key: str
    trello_token: str
    database_url: str
    web_port: int = 3000
    # Mini App HTTP serveri (bot jarayoni ichida, aiohttp). Railway public
    # domain yoqilganda $PORT'ni beradi — shu o'zgaruvchi nomi bilan mos keladi.
    port: int = 8080
    miniapp_base_url: str = ""
    # Web panel bilan umumiy sir (web/src/auth.js cookie kaliti) — panel -> bot
    # boshqarish so'rovlari shundan olingan kalit bilan imzolanadi (miniapp/internal.py).
    web_session_secret: str = ""
    # Zakaz topiclari (jobs/order_topics_job.py): superguruh id (-100...) va
    # qaysi paytdan keyin yaratilgan kartalar olinadi. Ikkalasi bo'lmasa — o'chiq.
    order_group_chat_id: int | None = None
    order_topics_since: datetime | None = None
    # Korpus upakovka ro'yxatlari qabul qilinadigan kanal(lar) id'si, vergul bilan
    # (-100...). Bo'sh — kanaldan hech narsa olinmaydi: botni har kim o'z kanaliga
    # admin qilib, istalgan zakaz ro'yxatini almashtira olardi (2026-12-07 audit).
    packing_channel_ids: str = ""
    # Kroy guruhi (kodeks: kroychi muddati zakaz shu guruhga tashlangan paytdan, 2026-12-09):
    # guruh id'si (-100...). Bo'sh — o'chiq; "kroy" nomli guruh id'si logga yoziladi.
    kroy_group_chat_id: int | None = None

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def async_database_url(self) -> str:
        """DATABASE_URL Railway'ning standart postgresql:// sxemasida keladi;
        SQLAlchemy asyncio kengaytmasi esa asyncpg drayverini talab qiladi."""
        return self.database_url.replace("postgresql://", "postgresql+asyncpg://", 1)


settings = Settings()
