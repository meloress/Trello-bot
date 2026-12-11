"""Birlashgan bot (2026-12-11): Vazifa va Checklist Mini App'lari Trello serverining /vazifa/ va
/checklist/ yo'lida (`miniapp/server.py` `mount_sections`).

Eng muhim tekshiruv — himoya: ikkala bo'limning `auth` middleware'i "/api/" bilan boshlanuvchi
yo'lni tekshiradi; prefiks ostida yo'l "/vazifa/api/..." bo'lib qoladi va `rel_path()` bo'lmasa
himoya UMUMAN ishlamas edi (so'rov handlerga imzosiz yetib borardi). Sabotaj bilan tekshirilgan:
`rel_path` prefiksni olib tashlamasa — 401/403 o'rniga 500 (handler `request["me"]`siz).

Bazaga ulanmaydi, Telegram'ga chiqmaydi: 401/403 bazadan OLDIN qaytadi.
"""

import asyncio
import os
import sys
from pathlib import Path

os.environ.setdefault("BOT_TOKEN", "123456:TEST")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import aiohttp  # noqa: E402
from aiohttp import web  # noqa: E402

from utils import sections  # noqa: E402


async def _run(enabled: bool) -> int:
    sections.CHECKLIST_ENABLED = sections.VAZIFA_ENABLED = enabled
    from miniapp.server import create_app  # noqa: PLC0415
    runner = web.AppRunner(create_app(bot=object(), bot_username="test_bot"))
    await runner.setup()
    site = web.TCPSite(runner, host="127.0.0.1", port=0)
    await site.start()
    base = f"http://127.0.0.1:{runner.addresses[0][1]}"
    checks = 0
    try:
        async with aiohttp.ClientSession() as http:
            async def status(path, **kw):
                async with http.get(base + path, allow_redirects=False, **kw) as resp:
                    return resp.status, resp.headers, await resp.text()

            # Trello'ning o'zi o'zgarmagan
            assert (await status("/"))[0] == 200
            assert (await status("/api/miniapp/me"))[0] == 401
            checks += 2
            for prefix in ("/vazifa", "/checklist"):
                st, headers, body = await status(prefix + "/")
                if not enabled:
                    assert st == 404, (prefix, st)  # o'chiq bo'lim — hech narsa ochilmaydi
                    checks += 1
                    continue
                assert st == 200 and "<html" in body.lower(), (prefix, st)
                assert headers.get("Cache-Control") == "no-cache"
                assert (await status(prefix + "/css/app.css"))[0] == 200
                st, headers, _ = await status(prefix)
                assert st == 302 and headers["Location"] == prefix + "/", (st, headers.get("Location"))
                st, headers, _ = await status(prefix + "?screen=answers")
                assert st == 302 and headers["Location"] == prefix + "/?screen=answers"  # xabar tugmasi parametri
                # Telegram imzosisiz — 401 (prefiks olib tashlanmasa 500 bo'lardi)
                assert (await status(prefix + "/api/me"))[0] == 401, prefix
                assert (await status(prefix + "/api/me", headers={"X-Telegram-Init-Data": "user=1&hash=x"}))[0] == 401
                # Web panel yo'li — kalitsiz va noto'g'ri kalit bilan 403
                assert (await status(prefix + "/api/internal/settings"))[0] == 403, prefix
                assert (await status(prefix + "/api/internal/settings", headers={"X-Internal-Key": "x"}))[0] == 403
                checks += 8
    finally:
        await runner.cleanup()
    return checks


async def main() -> None:
    off = await _run(False)
    on = await _run(True)
    print(f"test_sections_mount: OK ({off} o'chiq + {on} yoqilgan tekshiruv)")


if __name__ == "__main__":
    asyncio.run(main())
