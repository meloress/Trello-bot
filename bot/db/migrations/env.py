import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy.ext.asyncio import create_async_engine

from config import settings
from db.base import Base
from db import models  # noqa: F401  -- barcha modellarni Base.metadata'ga ro'yxatdan o'tkazadi

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def include_object(obj, name, type_, reflected, compare_to):
    """`checklist_*` jadvallari alohida "checklist bot" repo'siniki va `vazifa_*` —
    Vazifa bot repo'siniki (shu bazada), `web_*` — web panel loginlari (modeli botda yo'q), `supply_*`/`catalog_*` — ta'minot
    F1 (2026-12-17 da alohida "bazis bot" loyihasiga ko'chirildi, jadvallar bazada qoldi) —
    autogenerate ularni "ortiqcha" deb DROP qilishni taklif qilmasin."""
    table = obj if type_ == "table" else getattr(obj, "table", None)
    return not (table is not None and table.name.startswith(("checklist_", "vazifa_", "web_", "supply_", "catalog_")))


def run_migrations_offline() -> None:
    context.configure(
        url=settings.database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, include_object=include_object)
    with context.begin_transaction():
        context.run_migrations()


async def run_migrations_online() -> None:
    connectable = create_async_engine(settings.async_database_url)
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
