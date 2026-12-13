from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    bot_token: str
    # Trello botniki bilan BIR XIL baza (Railway'dagi o'sha Postgres).
    database_url: str
    # Web panel -> bot ichki API kaliti (Trello bot bilan bir xil sir; 2026-12-13 audit H-1: DATABASE_URL paroldan ajratildi)
    web_session_secret: str = ""
    # Trello botning Mini App domeni (o'sha MINIAPP_BASE_URL). Bu bo'lim shu domenning
    # /vazifa/ yo'lida turadi (2026-12-11: uchala bot bitta botga birlashtirildi).
    trello_miniapp_url: str = Field("", validation_alias="MINIAPP_BASE_URL")
    # Da'vo: dostavka vaqti Trello'dan (faqat O'QISH). Bo'sh bo'lsa — "noma'lum" (trello.py).
    trello_api_key: str = ""
    trello_token: str = ""
    trello_board_id: str = "607fc56f84fe7b68b0b4876f"  # "nazorat trello" (Trello botniki bilan bir xil)
    # Ish qoidalari (rad etish oynasi, muddat tugmalari, eslatmalar, statistika
    # vaqtlari) — bazada (`vazifa_settings`), Mini App → Sozlamalar. TZ.md §9.

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parent.parent.parent / ".env",  # repo ildizi — Trello bot bilan bitta .env
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def miniapp_base_url(self) -> str:
        """Bo'lim Mini App'i: <Trello domeni>/vazifa/ — bo'sh bo'lsa Mini App tugmalari chiqmaydi."""
        return f"{self.trello_miniapp_url.rstrip('/')}/vazifa/" if self.trello_miniapp_url else ""

    @property
    def async_database_url(self) -> str:
        return self.database_url.replace("postgresql://", "postgresql+asyncpg://", 1)


settings = Settings()
