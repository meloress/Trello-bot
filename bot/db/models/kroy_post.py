from datetime import datetime

from sqlalchemy import BigInteger, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from db.base import TimestampedBase


class KroyPost(TimestampedBase):
    """Zakaz kroy guruhiga BIRINCHI marta tashlangan payt (kodeks, 2026-12-09): kroychining rejasi
    (`order_template._plan`) shundan boshlanadi. `handlers/common/kroy_group.py` yozadi."""

    __tablename__ = "kroy_posts"

    order_number: Mapped[str] = mapped_column(String(10), unique=True, nullable=False)
    posted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    chat_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    message_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
