from apscheduler.schedulers.asyncio import AsyncIOScheduler

# misfire_grace_time: standart 1 s — bot 1 s dan ortiq band bo'lsa (rasm chizish, PDF) 20:00 hisoboti kabi
# cron ishi jim tashlab ketilardi (2026-12-12 audit). 5 daqiqagacha kechiksa ham bajariladi.
scheduler = AsyncIOScheduler(timezone="Asia/Tashkent", job_defaults={"misfire_grace_time": 300, "coalesce": True})
