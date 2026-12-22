# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A production/KPI management system for a furniture manufacturing company (Melores Mebel), built on Trello + a Telegram bot + a web admin panel. Full spec: `Trello_Telegram_TZ_v2.1_ToLiq.docx` / `TZ_content.txt` (Uzbek). Core business goal: automatically detect underperforming employees via per-task KPI penalties, driven off deadlines tracked in Postgres (not Trello itself, which has no timers or automatic labeling). A second, parallel production pipeline ("Fasad sex" / "Nazorat Trello", spec: `Nazorat_Trello_Bot_TZ_v1.2_sxemalar_bilan.pdf`) shares the same engine — see "Fork/join task chains" and "Project status and roadmap" below.

Three parts sharing one Postgres database:
- `bot/` — Python + aiogram v3.22.0. This is where almost all real functionality lives: Telegram bot, Trello sync, timers, KPI/penalty calculation, scheduler. **This is almost always the directory you'll be working in.**
- `web/` — Node/Express API + React admin panel ("Melores Boshqaruv", rebuilt 2026-12-06: period-filtered stats across all three bots, per-person logins with page/action rights since 2026-12-07). Read-only except employee-add — complex data-entry flows (task creation, client linking) stay in the Telegram bot's Mini App, not here.
- `shared/db-schema.md` — hand-maintained source-of-truth doc for the DB schema. **Update this whenever you change `bot/db/models/`.**

Only `bot/` (via Alembic) may run migrations. `web/` reads/writes the existing schema but never alters it.

## Project status and roadmap

### ⚠️ Read this before writing a module name anywhere

**The stored value and the on-screen name do not match**, and this has
derailed conversations more than once (including with the user, mid-session):

| `departments.module` | Shown to users as | Status |
|---|---|---|
| `"mebel"` | **"Fasad seh"** | frozen |
| `"fasad_sex"` | **"Nazorat Trello"** | the only active work |

So the string `"fasad_sex"` does **not** mean "Fasad seh" — it means the
*other* module. Since 2026-08-04 the raw strings are no longer written at
call sites: use `bot/utils/modules.py`'s `MEBEL` / `NAZORAT_TRELLO`
(frontend: `MODULE.MEBEL` / `MODULE.NAZORAT_TRELLO` + `isMebelModule()` in
`app.js`). The values themselves are deliberately unchanged — they live in
the production DB, in the Mini App's `X-Module` header, and in a dozen
frozen-module guards, so renaming them risks silently breaking mebel for
zero functional gain. `bot/tests/` keep the raw strings on purpose: they pin
what is actually stored, so a changed constant fails a test
(sabotage-verified via `test_sla_engine.py`).

**Two more decoys with the same spelling:** a department *literally named*
"Fasad seh" exists inside the `mebel` chain, and `MiscCategory.FASAD_SEX`
(`"fasad_sex"`) is a misc-task *type* on `tasks.misc_category` — neither is
a module. When talking to the user, always write the display name
("Nazorat Trello"), never the stored value.

### ⏸ "Fasad seh" is also SWITCHED OFF (2026-09-24) — `MEBEL_ENABLED = False`

At the user's request ("hozircha faqat Nazorat Trello ishlasin"), mebel is
disabled by one flag in `bot/utils/modules.py` — **no code was deleted**.
The flag removes it from `/me`'s `available_modules` (so admins land straight
in Nazorat Trello, and mebel-only employees see a "hozircha ishlamayapti"
screen), 403s any `X-Module: mebel` request in `miniapp/auth.py`, skips
`trello_ingest_job` and the stale-claims phase, and drops mebel ORDER rows
from the four job queries in `task_repo` (`_module_enabled()`), so open mebel
tasks simply freeze; `stats_service` also drops mebel employees from
`report_job`'s 20:00/weekly/monthly report. Not covered: MISC tasks (no
department → no module). A **department-less
SUPERVISOR** (Habibulla) resolves to `[NAZORAT_TRELLO]` while the flag is off
(2026-11-14, user — before that he saw the "ishlamayapti" screen) and back to
`[MEBEL]` when it is on; department-less SELLER/OBSERVER always resolve to
`[NAZORAT_TRELLO]` (`_resolve_available_modules()`). Re-enabling = flip the flag, but read its
comment first (ingest will close every card that moved meanwhile, and score
lateness from that moment). `_resolve_available_modules()` itself is
unchanged on purpose — it still encodes the frozen rules.

### Nazorat Trello: orders come ONLY from Trello, bot just notifies (2026-10-06)

User decision: "botdan unaqa ish qilinmasin, faqat trellodan". The Mini App
no longer creates orders in either module (`POST /admin/tasks` 409s,
`screenNewTaskForm` is misc-only). `jobs/nazorat_trello_watch_job.py` (1-min
interval) reads the board's **action log** (`addMemberToCard`) — the board is
whichever one the `fasad_sex` departments' `trello_list_id`s live on (today
the real "nazorat trello", `607fc56f84fe7b68b0b4876f`) — and calls
`notify_trello_card_assigned()`: the added member (matched by
`employees.trello_member_id`) gets "Sizga yangi zakaz" with the card's due,
and department-less supervisors (Habibulla) + all observers get a third-person
copy. Sellers are card members too: a seller added to a card gets "siz
sotuvchi sifatida biriktirildingiz", and when a worker is added, every
SELLER already on that card gets "Zakazingiz kroychiga berildi" — the stage
word is the worker's department name lowercased + "ga" ("ishga" if unknown).
**KPI from Trello (2026-10-24)**: the same job also scores. Adding a
WORKER/BRIGADIER to a card opens a "hold" (`services/trello_hold_service.py`
— one `tasks` ORDER row + one assignment, started at the action time, deadline
= the card's due); the hold closes when a NEW member is added (user's choice —
the old person need not be removed), when that person is removed, when the
card is archived, or when the card moves list (2026-11-04, `plan_list_move()`,
names from the real board: into a list whose name contains "stop" = **pause**,
out of one = resume, paused time added to the deadline; date-list↔date-list
("5 NOYABR") and moves between two lists both carrying the holder's name
("Abdulloh jiyan chizish"→"Abdulloh kroy chizish") are ignored; any other move
closes; a name token shared by two Nazorat Trello workers — e.g. "abdulloh" — never counts as "own list", `ambiguous_tokens()`), and is then scored by the **old** engine
(`penalty_service.finalize_task_and_apply_penalty` — `penalty_rules` brackets
by hours late, early bonus, KPI notifications), against the card's due **at
close time** + paused time. Three guards: members added within `HOLD_GRACE`
(10 min) of each other don't close each other; a hold shorter than 10 min or
with no due is closed unscored; a due that had **already passed when the
person was added** counts as no due (`effective_deadline()`), and a due later
moved to *before* the hand-off is replaced by the due in force at hand-off,
read from the card's Trello `updateCard:due` history (`closing_deadline()` /
`due_at()`, job's `_due_changes()` — user's decision on #202, 2026-11-04: a
real −5 became −1.04; intermediate typos like 03.11→29.11→29.10 are ignored). Pause is done in
`trello_hold_service` itself, not via `timer_service.stop_task/resume_task`
(those move the card and write labels), and `list_stopped_for_auto_resume`
skips Nazorat Trello for the same reason. Also (2026-11-04 audit): a hold opened while the card sits in a stop list
starts paused; leaving a pause with the shifted deadline still past keeps it
`OVERDUE` (`status_after_resume`, else the "muddat o'tdi" alert repeats); only
WORKER/BRIGADIER **in a Nazorat Trello department** get a hold (`_member` —
mebel/department-less staff would be scored the wrong way); fractional balls
are exact (`Fraction`) and rounded half-up (`penalty_service.round_ball`), and
the brigadier share is fractional too for Nazorat Trello. Bot never writes to Trello (sole exception since 2026-12-12: upakovka «Tayyor» moves the card, see the upakovka section): `daily_sync_job` skips Nazorat
Trello orders (no labels), and the worker Mini App has no Stop/Finish for them
(`util.is_trello_owned_order` 409s, `trelloOnly` in `screenTaskDetail`); the same guard 409s admin `/tasks/{id}/deadline`, `/urgent`, `/activate`, `/reassign` and brigadier `/delegate`, so `screenAdminOrderDetail` is read-only and `screenNewWork` only shows an "assign in Trello" hint (2026-10-24).
**Members carried by a copy are ignored** (2026-11-06, user): Copy card/Copy
list makes Trello log `addMemberToCard` for every member ~1 s after `copyCard`
(one "copy list" of a 50-card list ×3 sent ~230 "yangi zakaz" DMs), so an add
within `COPY_WINDOW` (10 s) of the card's `copyCard` opens no hold and sends
nothing (`_copied_with_card()`; only cards ≤10 s old cost a Trello call). This
includes the FASAD copy made at GIPLAB — a hand-added member still counts. The
action-log cursor is persisted in `app_settings.nazorat_trello_cursor`
(migration `b7e2c4d91a05`) so a deploy can't drop a "removed" event; the very
first run only sets it (no retroactive scoring). A **transient** error (Trello 429/5xx,
dropped DB connection, network timeout — `_transient()`) stops the run *without* moving the
cursor, so the action is retried next minute (at most `MAX_RETRIES` = 5, then it is logged and
skipped); a permanent error skips the action as before. `deleteCard`/`moveCardFromBoard`
close the card's holds **unscored** (`close_card_unscored`). Pinned by
`tests/test_nazorat_trello_watch.py` (sabotage-verified).

### Nazorat Trello: per-order Telegram topics (2026-11-05)

Replaces a person who hand-posted an order status template to a group.
`jobs/order_topics_job.py` (5-min interval) opens one forum topic per new
order in a supergroup (Topics on, bot admin with "Manage topics") named
after the Trello card, and posts `services/order_template.py`'s template
there **every morning at `app_settings.order_topics_time`** (default 09:00, editable in the Mini App's Sozlamalar since 2026-11-23 — `schedule_daily()` re-registers the cron; was hardcoded 08:00) (`run_daily`, cron; 3.5 s between sends for
Telegram's group limit) — plus the first message when the topic opens and the
final state when the order reaches the sklad (then the topic is closed); no
mid-day sends on stage change (user, 2026-11-05). Renames the topic with the card. State in `order_topics` (migration `d9e4f2a7b1c3`).
**Since 2026-11-06 it sends a PNG, not text** (user-approved design):
`order_template.analyze()` per card → `order_view()` merges all cards of one
order number (korpus + FASAD) into one picture → `services/order_card_image.py`
draws it with the bundled DejaVu fonts (`bot/assets/fonts/` — Railway has no
system fonts; Pillow in `requirements.txt`). The order finishes only when its
LAST card is out (2600: korpus on time, FASAD 8 days late). The banner reflects
*now* (deadline passed or the current stage over plan), not a past late stage.
"Kim" under REAL = the WORKER/BRIGADIER first added to the order during that
stage (a FASAD copy re-adds Abdulloh — not a seh worker), else a staff name
found in the stage's list name ("GIPLAB Abdulloh"; ambiguous → the bare word).
A joined FASAD card does not trigger a mid-day send. If drawing fails the old
text (`render()`) is sent instead. **Human-factor digest (2026-11-06, user):**
after the 09:00 run every OBSERVER (today: Bahrom) gets one DM listing what a
person must fix — card name not in format (no topic), number reused by another
client, no dates in the name, an order card copied into a date list ("13
DEKABR" — such copies are now excluded from topics, else the topic would never
close), Trello members not registered in the bot, orders whose image failed.
Stateless: rebuilt each morning, nothing sent when clean. If Trello/Telegram is
down at 09:00, `run_daily` retries 6×5 min, then DMs "hisobot ketmadi". A
failing topic creation no longer blocks updates of existing orders. Off
unless env `ORDER_GROUP_CHAT_ID` and `ORDER_TOPICS_SINCE` are set (Railway
variables; only cards created after SINCE count — "bugundan keyingilar").
Rules are the user's, verified against the real board's history:
- **new order** = the *first* card of an order number created after SINCE
  (`new_orders()`), not "created in list X": intake moved from "zakaz tushti
  stopda" (2026-07) to "KANTROLNIY AVAZ AKA" (2026-10). The FASAD card is
  `copyCard`-ed from the korpus card at GIPLAB, so a later card with a known
  number joins that topic, and a copy of a pre-SINCE order is ignored; its
  kroy history lives on the korpus card (`render(sibling_events=...)`).
- **polniy uy** = 3+ order numbers with the same "Ism aka Manzil" (first 3
  words after the number) arriving together → one topic "… — POLNIY UY"; the
  job waits `SETTLE` (3 min) while any new card is younger, since a house's
  cards are created seconds apart. A later order of an open house joins it.
- **same client, 2 orders within 48 h (2026-11-24, boss: 2680/2681)** — when a
  new single-order topic opens and an open topic holds an order of the same
  "Ism aka Manzil" with another number created up to `TWIN_WINDOW` (48 h)
  earlier (`order_template.twin_thread()`), every ADMIN + OBSERVER gets a DM
  "bitta zakazmi yoki ikkitami?" with inline buttons (`twin:1|0:new:old`,
  `handlers/common/order_merge.py` — the bot's only callback handler, ADMIN/
  OBSERVER only). «Bitta» → `order_topics_job.merge_topics()` (under `_lock`)
  moves the new topic's rows to the old thread (`signature=None` so its image
  is posted there on the next run, `topic_name=None`), reopens the old topic if
  closed, and deletes the new one (needs "delete messages"; else posts a note
  and closes it). Asked once, at topic creation — no state is stored.
- **plan (re-cut 2026-11-06, user)**: KONTROL is its own stage, 1 day from the
  card's arrival in "KANTROLNIY AVAZ AKA" (days before the card existed are not
  Avaz's); KROY = jiyan 2 + kroychi 2 days from the card's move into one of
  Abdulloh's lists ("jiyan chizish"/"kroy chizish"), real starts there too;
  USTANOVKA = "Dastafka qilingan"/brigade/ustanovka lists after the sklad →
  "yopilgan zakazlar(punkti kop zakazlar)" (korpus cards end in "bitkan
  korpuslar (ARXIV)"), planned from the sklad to the topshirish muddati (inside
  the overall 60/30/45 term, user), responsible always "Avaz Axrarov · Mohir
  Mavlonov" (`UST_RESPONSIBLE`). **The order and its topic now close only when
  every card is in a CLOSED list**, not at the sklad (`FINISH_KINDS = ("CLOSED",)`).
  The image's BALL column is the bot's own hourly penalty (`hourly_penalty` over
  global `penalty_rules`, every started hour past the stage plan; done or current
  stage only), Topshirish row = jami. It is display-only — no kpi_logs are
  written. Ustanovka names show only once ustanovka has started. **Moves back
  undo moves forward** (`rollback()`, 2669: Kontrol → 2 min in Abdulloh kroy →
  back to "zakaz tushti stopda" = still Kontrol, kroy never started); "zakaz
  tushti stopda" is `INTAKE` (rank of Kontrol). STOP/INTAKE lists are pauses:
  they never end a stage, and pause time extends that stage's plan (Kontrol,
  Kroy, Raspil; Seh via `seh_stop`). Stepper: Kontrol, Kroy, Raspil, Seh, Sklad, Ustanovka, Topshirish.
  **Kroy + GIPLAB = one "Kroy" stage (2026-12-09, user):** "GIPLAB Abdulloh"/"Fayl yeg'ish" lists are
  `KROY` now, so kroy real runs until the card leaves them, plan stays kroy's 4 days (GIPLAB's 1 day is gone).
  **Raspil** takes GIPLAB's slot: real = "material kegan ishlab chiqarish" list until the next list (normally
  "korpus raspilda tayyor"), plan 3 days (`RASPIL_DAYS`) from kroy's REAL end (taminot wait counts against
  raspil); "Kim" is always empty (raspilchilar are not on Trello). Seh plan starts at raspil's real end, but if
  a card entered seh earlier (FASAD runs in parallel with korpus raspil) — at the seh start. SEH shpon 15 days ("Shpon va shkurka
  sehta" → "Malyarka sklad"), laminox 7 ("LAMINOX FAYL TASHALDI" → "Laminox
  100% tayyor"), eman = laminox, 7 days ("Eman yoki muborak fayl tashaldi" →
  "eman 100% tayyor"). Each stage's
  plan starts at the previous stage's REAL end; stop time inside seh extends
  it. Real stage end = first move to a different list (taminot wait is not
  kroy). "Sehdan chiqdi" real = sklad entry, or the next later list for the
  many cards that skip the sklad. "Kim" for a stage = the worker first added in
  that stage, but one added in the last 10 min of a stage belongs to the next
  (people are added just before the card is moved).
  Topshirish muddati = second date in the card name.
- **Web panel feed (2026-12-06):** `order_view()` also returns `model["data"]` (ISO dates, per-stage plan/real/`late_days`, `tone`, `current`, `left_days`, …) and the job stores it in `order_topics.view` (JSONB, migration `c5d1e8a3f2b7`) every time it fetches history — i.e. the 09:00 sweep, new orders, finishes. The web panel's Umumiy holat reads it (`web/src/orders.js`), so the panel's order numbers are the bot's own computation, never re-derived in JS; only "today"-relative values are recomputed live. `bot/_backfill_order_views.py OUT.json [--write]` fills it on demand without sending anything.
- **Job safety (2026-11-05 review):** the daily and 5-min runs share one
  `asyncio.Lock` (else two topics / double sends at 09:00); every send is paced
  `SEND_GAP_SECONDS` (a 25-card polniy uy opens 25 first messages at once);
  the 5-min run fetches card history only for a first message or a card whose
  current list is sklad/later (`FINISH_KINDS`) — the morning run is the only
  full sweep (Trello client has no 429 retry); topic rename is outside the send
  `try` (a failed rename used to drop the saved send → re-send every 5 min);
  a card joining a closed topic (ostatka) reopens it; a topic deleted in
  Telegram stops its tracking; the year of "dd.mm" in a card name is the one
  closest to the card's creation; the daily cron has `misfire_grace_time=3600`.

### Nazorat Trello: raspilchilar — no Trello account, driven by a card LABEL (2026-11-12)

User: raspilchilar never join Trello; they only get the bot link (register by
phone like everyone else, department "Raspil Muborak", role worker, no
`trello_member_id`). A Trello label whose name contains
`departments.trello_label` ("muborak" — the colour is for people, the bot reads
the name, since two labels can share a colour) drives the department:
`addLabelToCard` → `trello_hold_service.open_label_hold()` (one task, ALL active
worker/brigadier of the department assigned, deadline = now +
`default_sla_hours`, 168 = the order-topic plan's 7 days) +
`notification_service.notify_label_order()`; `removeLabelFromCard` or archive →
`close_label_holds()` (scored by the old engine against that deadline).
Label holds are invisible to the member/list/due logic (`open_holds(label=True)`
vs default) — a card moving lists or getting a new member must not close the
raspil. `departments.silent_penalty` (user: "jarima yozayotganini aytmasin"):
the ball is written and shown to supervisors/observers/stats as usual, but the
worker gets no ball DM and has no Ball tab (`/me.hide_score`, `/score` 403);
overdue warnings ("muddat o'tdi", repeated every `overdue_repeat_hours`) still
reach them — they never mention balls. Pinned in `test_nazorat_trello_watch.py`
(label flow) and `test_supervisor_notify.py` 7b (silence, sabotage-verified).
Not done: a label carried by a Copy card adds no `addLabelToCard` action, so a
copied card starts no raspil; the order-topic image's "Kim" for that stage stays empty.
**Raspil brigadier (2026-11-14, user):** if the department has an active
BRIGADIER, the label order goes to the brigadier(s) only (`label_staff()`),
who picks workers in the Mini App's "Yangi ish" (`screenDelegate` →
`POST /brigadier/tasks/{id}/delegate`, allowed for label orders via
`util.is_label_order` — the one exception to `is_trello_owned_order`); workers
then get `notify_task_started`. Not delegated → the brigadier alone is scored
(the usual "no worker → brigadier" rule). The raspil brigadier can also add
workers to their own brigade (`POST /brigadier/members`, label departments
only, `can_add_members`). Same date, `task_service._trello_writes_disabled()`
now covers Nazorat Trello too — `delegate_task` was adding/removing real card
members there.

### Nazorat Trello: korpus upakovka — QR scanner, scored by the old engine (2026-12-02)

Design: `docs/superpowers/specs/2026-12-02-korpus-upakovka-design.md`; code
`services/packing_service.py`, tables `packing_orders/parts/scans` (migration
`a8c4e2f7d913`). The Bazis operator posts the order's detail list (Excel
`.xlsx`/`.csv`, file name carries the order number, e.g. `AA2239_....xlsx`) to the
"Melores Office" **channel** — `handlers/common/packing_list.py` takes
`channel_post` documents **only from channels listed in env `PACKING_CHANNEL_IDS`**
(comma-separated `-100…` ids; 2026-12-07 audit — anyone can add a public bot to
their own channel as admin and replace any order's list / fake "packed"; an
unlisted channel is ignored silently and its id+title logged as a WARNING, which
is how the real id is found; unset = no channel accepted) (bot must be channel admin; files without an order
number are ignored silently) and ADMIN/SUPERVISOR private documents (registered
before the catch-all). Excel is read with stdlib (zip+XML) — no openpyxl; `.xls`
is refused with "save as xlsx". Header row is found by Russian Bazis column names
(`Обозначение`/`Позиция`, `Кол-во`, …); code `07-05` = block 7, position 5.
The Nanxing label QR is plain text `AA2239_07.005` (order 2239, block 07, pos 005).
**Timing/score reuse the department-hold mechanism** (like raspil's label hold):
`departments.trello_start_list` (`"raspilda tayyor"` on "Korpus upakovka") —
when a card moves into a list containing it ("korpus raspilda tayyor 100% tayyor"),
`nazorat_trello_watch_job` calls `packing_service.card_arrived` →
`open_label_hold` (all dept staff, deadline = at + `default_sla_hours` = 24).
That hold is never closed by Trello moves (only stop-list pause/resume,
`plan_start_list_move`); it closes when the last piece is scanned — assignees are
replaced by the people who scanned, then `close_label_holds` scores via
`finalize_task_and_apply_penalty`. `_label_dept_ids` now covers label OR
start-list departments; a packing-dept employee added to a card as a Trello
member is `OTHER` (no second hold → one penalty per delay). Identical parts
share one code/QR (`quantity`/`scanned`); a scan beyond `quantity` is refused but
scanning one label N times can't be detected until labels carry a piece number.
Mini App: `/api/miniapp/packing` (`miniapp/api/packing.py`; packing staff +
admin/supervisor/observer, observer GET-only), worker/brigadier «Upakovka» tab
via `/me.packing`, nav-card on admin/supervisor homes; scanner =
an **in-app camera scanner** (2026-12-15, user: "xuddi scan apparatlardek"; `startPackingScanner` in `app.js`): `getUserMedia` + the phone's `BarcodeDetector`, else `js/vendor/jsqr.min.js` (jsQR 1.4.0, Apache-2.0, loaded only when needed); camera stays on, beep + haptic + green/red flash per read, bottom card = part + «Bekor», top = order N/M; a code counts on the **first** frame it is read (2026-12-15, user: "bittada ursin" — QR carries its own checksum, a bad frame doesn't decode at all), nearest the centre; a non-label QR, another order's label, a part not in the list or already fully scanned is refused **on the phone** at once (`qsPrecheck`, regex = `_LABEL`; nothing sent, so no false green first), otherwise beep/haptic/green fire at once, before the server answers (a later server refusal plays the error sound); the same code again only after it left the frame `QS_GONE_MS` (500) and `QS_SAME_MS` (900) passed; jsQR reads a ≤512 px centre square; Back closes it (`activeScanner`). No camera → Telegram's `showScanQrPopup` (`startTelegramScanner`, one scan per open; hint ≤64 chars or Telegram throws — pinned in `test_i18n_parity.py`). Tested with a fake camera video in headless Edge; a
a single request at a time. Tests: `tests/test_packing.py` (pure + chat routing;
end-to-end flow needs `TEST_DATABASE_URL` = local `vz_test*` Postgres after
`alembic upgrade head`), packing cases in `test_nazorat_trello_watch.py` and
`test_miniapp_authz.py` (all sabotage-verified). Not built: blocks (01/02)
packing, per-piece label numbers, tariffs/money, offline mode, a reminder to the
Bazis operator (no role for him — "list missing" goes to supervisors/observers).
**Fasad + QR/qo'lda (2026-12-09, user):** `packing_orders.kind` (`korpus`/`fasad`,
migration `b4f2d9e6a1c8`, unique `(order_number, kind)` — a korpus and its FASAD share
one number). File kind = `file_kind()` ("fasad"/"фасад" in the file name); Trello kind =
`department_kind()` (start-list department whose name contains "fasad", e.g. "Fasad seh").
A file with no code column is read by size (`_parse_by_size`: quantity + length + width,
identical rows merged): `block = 0`, shown as `№N`, no QR — **the real fasad file sample
has not arrived yet**, columns are assumed Bazis-like. **Shpon PDF (2026-12-09, user: "shpon faylini olishi kerak, u fasad seh uchun"):** the Bazis
operator posts 3 PDFs per order (`AA2661_…_Корпус.pdf`, `…_Шпон.pdf`, `…Кухния.pdf`); only a `.pdf` whose name has
"шпон"/"shpon" is taken (`is_list_pdf`), as a **fasad** list — and since 2026-12-13 (user: "korpus qismi ham xuddi shunaqa")
also `…_Корпус.pdf` as a **korpus** list (same layout; its «Ткт» column extracts as "Не т", sometimes split over lines, hence
`Н\s*е\s*т` in `_PDF_ROW`; checked on 54 real samples in `new/bazis_namunalar/`, every «Поз:» row read; the one old-format
file AA2268 "№1 ХДФ …" is not read). "…_Размер.pdf" is a drawing and is not taken. `pdf_text()` (pypdf, new dependency) — Bazis embeds
NotoSans with Cyrillic missing from ToUnicode, so А..я (glyph id = code − 614) is added to the cmap in memory;
`parse_pdf_text()` reads each "Листовой раскрой: <material>" section's "Поз: N Деталь: <name> <L> <W> <qty> Да|Нет|Не т"
rows (cutting cards skipped), identical name+size+material merged, `block = 0` → manual marking only. A document the
bot does not take is logged (`hujjat olinmadi: … file_id=…`) — that is how a posted file can be fetched for analysis. **The bot writes nothing to the channel/group** (2026-12-11, user) — a taken list or a refused file is only logged. Lists also come from **groups**
now (same `PACKING_CHANNEL_IDS` allowlist; the bot must be a group admin to see
documents). Mini App: opening an order asks "QR bilan / Qo'lda" (skipped when no part has
a QR → straight to manual); manual mode = tap a row, one tap = one piece, no confirm
(`manual=true`, counted separately on the web panel), undone rows first, search also by
size. **Manual mode reworked (2026-12-09, user: "ishchiga oson, lekin aldab bo'lmasin"):** rows grouped by material
(sticky header with per-group count), size in large type with the name below, live client-side search (`data-q`, no refetch),
a tap updates only that row/counters (no re-render, the row under the finger never moves) and shows a 6 s «Belgilandi · Bekor»
toast; **the manual mark that would finish an order is refused without proof of the packed bundle**, which goes to
supervisors/observers with the «Qadoqlandi» text (it also says how many pieces were marked by hand and over how many
minutes — too-fast marking is visible). **Since 2026-12-15 every order needs the video, QR-scanned ones too** (user: "bunda ham video so'ralsin"; `finish()` returns `video_needed` whenever `video is None`, `_has_manual` deleted). A measurement spot-check was considered and
dropped: the size is on screen, so it proves nothing. **Proof = video, not a photo — fasad AND korpus (2026-12-12, user: "faqat videoxabar yoki video, boshqa hech narsani qabul qilmasin", then "korpusda ham"):**
the photo path (Mini App JPEG, `decode_photo`, `photo_needed`) was deleted; the finishing manual mark returns `video_needed`; the Mini App
closes and the bot asks in chat (`packing_service.request_video` → in-memory `_video_wait`, 1 h, lost on deploy = re-tap);
`handlers/common/packing_video.py` (right after packing_list) takes only a `video_note`/`video` from that employee — not
forwarded; anything else gets "faqat videoxabar yoki video"; commands and replies pass through; nobody waiting = `SkipHandler`
with no DB hit — then calls `mark(video=(kind, file_id))`, and the video goes to supervisors (`notify_packing_done`).
**The video is reviewed (2026-12-15, user):** it reaches supervisors/observers with «✅ Tasdiqlash / ❌ Rad etish» (`pkv:ok|no:<order>`, `handlers/common/packing_review.py`); the first press decides (`packing_service.decide_video`, row lock), every recipient's message is edited to «✅ Tasdiqladi / ❌ Rad etdi: <tg://user link name> · time» — the sent messages live in `packing_orders.video_review` (JSONB, migration `f3a7c9e1b5d8`). «Rad etish» first asks the reason (text, voice, video note; `ForceReply`, in-memory 1 h wait), then the reason itself is `copy_message`d to the packers. **A rejection reopens the order** (same day, user: "karta joyida qolsin"): `packed_at = NULL`, its `packing_records` deleted, marks kept, the Trello card is not moved back (`pick_done_list` won't move it again either), the ball (hold) stays as scored at the first close; the packers get the reason + «🔁 Zakaz qayta ochildi» with the Mini App button and press «Tayyor» + a new video. `video_review.rejections` survives the new review, and while it is >0 `_finish` writes no money — `decide_video("ok")` writes it (`finisher` kept in the review). Temporary: test orders 9901 (korpus) and 9902 (fasad) send their video only to their packer (`notify_packing_done`, remove with the test). (History: from the 2026-12-12 audit until 2026-12-15 only orders with a manual mark needed it — else mark
by hand, scan the last QR, no proof); a video that arrives when the piece is no longer the last returns `not_last` (nothing
is written, the wait stays); finishing drops every `_video_wait` of that order. A re-uploaded list without codes keeps its
marks by **content** (`_part_key`: name+size+material), not by row position. A packing department's staff see/mark only their own kind (`request["packing_kind"]`,
404 otherwise); admin/rahbar/kuzatuvchi see both. **Fasad packing is live (2026-12-11, user):** a separate department **"Fasad upakovka"** (id 107, Nazorat Trello,
SLA 24) — not "Fasad seh", whose staff keep their Trello member holds. `trello_start_list` may hold **several
comma-separated words** (`start_list_words()`); here `"malyarka sklad,laminox 100%,eman 100%"` = the three lists where
shpon/laminox/eman seh ends, so a FASAD card moving into any of them opens the 24 h packing hold. Cards already sitting
in those lists before 2026-12-11 got no hold (no move event) — packed without a deadline. All 50 imported fasad lists
were checked against the board that day: every one still has an open card, so none were removed. **«malyarka qurishda turgan zakazlar» = heads-up only (2026-12-21, user: "qurishda listiga faqat ogohlantirish borsin"):** a FASAD card moving into a list containing `packing_service.DRYING_LIST` ("malyarka qurishda", checked only when no start list matched) → `card_drying()` → `notify_packing_soon` («Tez orada fasad upakovkaga keladi … muddat hali boshlanmadi») to the order's web-panel assignees, else the Fasad upakovka department (`label_staff`) + `packer_ids`; no hold, no `arrived_at`, no ball — those still start at «Malyarka sklad». Nobody set → only logged. Pinned in `test_packing.py` (flow) and `test_nazorat_trello_watch.py` (sabotage-verified).
**Topshirish from the web panel (2026-12-12, user: "rahbar yoki admin xohlagan odamiga topshiriq bera olsin"):** `packing_orders.assignee_ids` (int[], migration `a3e9c5f1b7d2`). Upakovka page → order dialog «Kim qadoqlaydi» (route right `'full'` = admin/rahbar only) → `manage.js` `POST /api/manage/packing/:id/assignees` → bot `/api/internal/packing/orders/{id}/assignees` → `packing_service.assign()` (active WORKER/BRIGADIER, any department; packed → 409; new assignees get a DM with the Mini App button, `notify_packing_assigned`; audit `packing.assign`). Assigned order = **only** the assignees see/mark it in the Mini App (`can_see`, `list_orders(viewer=)`, `_hidden` in `miniapp/api/packing.py`) — a non-packing employee with an assigned order passes the middleware and gets the «Upakovka» tab (`/me.packing` via `has_assigned`); empty list = the department as before. The open hold's `task_assignments` = the assignees (`_sync_hold_staff`, also on `card_arrived`) so overdue warnings reach them; the ball still goes to whoever marked the pieces (`_finish`).
**Fasad seh (mebel) workers can pack too (2026-12-13, user: "fasad seh tomondagi barcha ishchilar ro'yxati chiqsin"):** the
assign picker and the packers picker list mebel Shpon/Shkurka/Kraska staff as "Fasad seh · Shpon" (`manage.js` `PACKING_DEPT_NAME`),
`assign()` no longer refuses them, and an unassigned order's dialog opens the picker at once. Mebel flows are untouched — they
pack Nazorat Trello orders. In the Mini App such a user (no enabled module) with `/me.packing` gets `nav.packingOnly`:
Nazorat Trello module, tabs = Upakovka + Profil only (worker tabs would show their frozen mebel tasks). Their packing ball is
written but the web panel's people pages still hide mebel employees (money shows in the packing report). **Brigade share for
Nazorat Trello tasks** is now written only when the worker's brigade belongs to the task's department
(`penalty_service._share_department_for_task`, `only_department_id`; mebel tasks unchanged) — else a cross-department packer's
own brigadier (e.g. the mebel Shpon brigadier) took a share of packing balls (`test_penalty_responsible.py` 10, sabotage-verified).
**Upakovka TZ — pul, «Tayyor», Trello'ga ko'chirish (2026-12-12, user: "`Upakovka_modul_TZ.md`da nima aytilgan bo'lsa
shunday ishlasin", "bot kartani o'zi keyingi listga o'tkazsin"):** migration `f1c7b3e9a2d4` (`packing_settings/records/ratings`,
`packing_orders.corpus_mode`; schema doc). Start lists now follow the real board: Fasad upakovka = `"malyarka sklad"`
("Malyarka sklad oralgan fasadlar 24 soat"), Korpus upakovka = `"sehga keldi"` ("Korpus sehga keldi upakovka bo'lmadi");
`card_kind_ok()` — a FASAD card counts only for fasad and vice versa. **The last mark no longer closes the order**: the
packer presses «✅ Tayyor» / «✅ 100% o'raldi» (`POST /packing/orders/{id}/finish` → `packing_service.finish()`: `incomplete`,
`no_list` (m² unit needs the list), `no_mode` (korpus: razmerli / blokli·QR / blokli·ptichka first, `/mode`),
`video_needed` (always without a video, since 2026-12-15 — video flow unchanged, `packing_video` calls `finish(video=)`), `ok`, `packed`).
`_finish` writes `packing_records` (money split among WORKER/BRIGADIER markers by pieces, `packing_money.split`; nobody
marked → the finisher), closes the ball hold as before (old engine untouched), then **moves the card in Trello**
(`_move_card_done` → `pick_done_list()`: only if the card still sits in a start list, to the first list containing
`packing_settings.done_list` — "dostavka qilinishi" / "korpus sklad"; errors logged, never block) — **the one place the bot
writes to the Nazorat Trello board**. Money: `packing_money.order_amount` — rate (fasad `base_price` 1500, korpus per mode,
default 0) ± `fast_bonus`/`slow_penalty` per unit by hours since arrival (≤24 / ≤72 / more, all in settings). Rating:
after ustanovka the Vazifa job `ask_ratings` also sends `handlers/common/packing_rating.ask` (Bonus/Norma/Sifatsiz per kind,
`pk:rt:` callback, BRIGADIER/ADMIN/SUPERVISOR) → `rate()`, one per order, booked to the **Tashkent month of the rating**
(`balance_month`); the web panel corrects it (`POST /api/manage/packing/:id/rating` → bot internal, replace). Extra packers
of any department: `packing_settings.packer_ids` (`packer_kinds()`; viewer = `(employee_id, kinds)`); `/me.packing_kinds`
gives the Mini App tabs «Fasad upakovka» / «Korpus upakovka» (`screenPacking(kind)`, two kinds → `screenPackingHome`), each
with the checklist, zone (green/yellow/red), estimate and `/packing/report` (month). Web: menu split into two pages (both
right `packing`; `props.kind`), money/rating columns, order money + rating correction, monthly report
(`/api/a/packing/report`, `summarizeReport`), Sozlamalar → «Upakovka» (`web/src/routes/packing.js`: prices/hours/checklist/
lists → `settings.manage`, direct UPDATE + audit `packing.settings`, start list via bot internal `/departments/{id}`;
packers → new action `packing.manage`, which also gates assigning orders and rating). Orders that sat in a start list before
this deploy have no `arrived_at` → standard price. Tests: `test_packing_money.py`, `test_packing.py` (flow needs
`TEST_DATABASE_URL`: `pgserver` from the bot venv works — `pgserver.get_server(dir)` then `CREATE DATABASE`), web
`test_packing.js`, `test_access.js`, `test_csv.mjs` (sabotage-verified).

### Nazorat Trello: fasad holati + montajchi da'vosi — 3-modul (2026-12-02)

User decisions (2026-12-02): fasad status = **Trello position only** for now (QR packing of fasad waits
for a fasad file sample); installer claims live in the **Vazifa bot** (separate repo), **Bahrom
(observer) picks the culprit**, and a claim sent more than 3 h after delivery is **accepted but marked
late** (kodeks: the installer is responsible). Here: `services/fasad_status.py` (pure: open `FASAD …`
cards grouped by current list, days in list from the board's last 1000 `updateCard:idList/createCard/
copyCard` actions — a card with no action in that window shows "N+ kun"; closed/date/money/photo lists
excluded) + `GET /admin/fasad` (60 s in-process cache, read-only, 404 for mebel) + `screenFasad` nav-card on
admin/supervisor homes. Tests: `tests/test_fasad_status.py`, `test_miniapp_authz.py` 8-qatlam. The claim
flow itself is in `Desktop/vazifa bot` (`vazifa_claims`, `trello.py` reads "Dastafka qilingan" moves; it
also reads `packing_*` read-only to show who scanned the order).
**3-bo'lim closed (2026-12-09, user):**
- *Fasad holati + upakovka*: `GET /admin/fasad` attaches each card's FASAD packing state by order number
  (`packing_service.fasad_progress()` → `fasad_status.attach_packing()`, never mutates the 60 s cache): "ro'yxat
  tashlanmagan" / "N tadan M tasi" / "qadoqlandi".
- *Kroy guruhi* (kodeks "muddat kroy guruhiga tashlangan paytdan"; user chose: the **kroychi's plan**): env
  `KROY_GROUP_CHAT_ID` — a group **or channel** (user: the kroychi gets files from a channel; channel posts
  arrive as `channel_post`, so both handlers are registered on `message` and `channel_post`) (unset = off; a group/
  channel titled "kroy" logs its id as a WARNING). **Live 2026-12-09:** `KROY_GROUP_CHAT_ID` = `PACKING_CHANNEL_IDS` = `-1002309216072`
  ("Melores office 2025", private channel, bot is admin) — so the kroychi plan starts when the Bazis file lands there. `handlers/common/kroy_group.py`
  (registered **before** packing, ends with `SkipHandler` so a list file there still reaches packing) records the
  first time an **open** `order_topics` number appears in a message/caption/file name → `kroy_posts` (migration
  `c7e3a9f1d2b4`; non-order numbers like sizes are dropped by that filter). `order_template._plan(kroy_posted=)`:
  KROY plan start = the earlier of that post and the card's real Kontrol end — affects the topic image, its
  display-only BALL and `order_topics.view` (web panel) from the next history fetch (09:00 sweep); the real
  `kpi_logs` holds still use the card's due. Bot needs to be group admin. Tests: `tests/test_kroy_group.py`,
  `test_order_topics.py` (sabotage-verified).
- *Catch-all fix*: `start.on_any_other_message` is now **private-only** — before, any registered employee's
  message in a group where the bot is admin (upakovka, kroy, order topics) got the "Mini App'ni oching" reply.
- *Chala zakaz*: already handled in the Vazifa bot (sellers' tasks go to the "chala zakaz" group) — no 3-hour
  rule to build (user).
- *Brigadir bahosi*: Vazifa bot `vazifa_ratings` + `jobs.ask_ratings` (10 min): a card leaving a brigade list
  ("Mirodilla ustanovka", "Olim brigada"; not stop, not another brigade) → that list's Ustanovka brigadier (name
  token matching exactly one) gets "100% zo'r / Kamchilik bor", once. Shown on the web panel's Montaj da'volari
  (`summarizeRatings`). Money (+500 so'm/kv.m) waits for tariffs.

### Ta'minot (Bazis + 1C + zakaz narxlari) — moved out to `Desktop/bazis bot` (2026-12-17, user)

User: "bu alohida proekt bo'ladi". The F1 code (supply_orders sync, supply roles, catalog + price history, Mini App
«Zakazlar», web «Katalog») was removed from this repo; a copy of the code, the 6 commits as patches, TZ, analysis,
F1 plan, Bazis samples and the chat live in `Desktop/bazis bot`. **The tables stay in the prod DB** (`supply_*`,
`catalog_*`, migration `b8d3f1a6c2e9` stays in the chain — `d4b9e2f7a1c6` revises it) and `env.py` hides them from
autogenerate. Audit labels `catalog.*`/`supply.roles` stay in `Audit.jsx` so old log rows still read. Don't rebuild it here.

### One bot: Vazifa + Checklist inside the Trello bot (2026-12-11, user: "ishchilar 3 ta botdan ro'yxatdan o'tib yurmasin")

The Vazifa bot (`Desktop/vazifa bot`, d348f71) and the Checklist bot (`Desktop/checklist bot`, 4eba2ca) were copied
into `bot/vazifa/` and `bot/checklist/` (commit 3b125d9 = byte-for-byte copy, the next one = adaptation) and run
**inside the Trello bot's process**, switched by two flags in `bot/utils/sections.py` (`CHECKLIST_ENABLED`,
`VAZIFA_ENABLED`, both **True** since the 2026-12-12 cutover). Code-level changes that matter:
- **Chat routing** (`main.build_dispatcher()`): client_link, order_merge, kroy_group, packing_list, start, ball,
  checklist, vazifa, then `start.fallback_router` (the "Mini App'ni oching" catch-all, moved out of `start.router`
  so it runs LAST). Registration/`/start` is the Trello bot's only; its `_after_start()` calls each section's
  `on_started()` (membership, undelivered vazifa tasks, pending checklist questions). A contact shared without
  `/start` registers too (`on_contact_without_start`). Checklist owns a text only when it is an answer (reply to
  the question — questions now carry a `ForceReply` — or a question is open); if the sender can also give tasks it
  asks "javobmi yoki yangi vazifami?" (`cl:ans`/`cl:vz`), else `SkipHandler`. A **reply to a question** sent while
  a Vazifa/other FSM step is open is still saved as the answer (`on_question_reply_mid_step`, clears that state), and
  `on_started` skips a day already past its deadline. Vazifa with `handlers.MERGED = True`
  passes non-creator/non-installer messages on (`SkipHandler`) instead of "Vazifani faqat admin…". A private
  document with no order number in its name skips packing and reaches Vazifa. `/ball` (`handlers/common/ball.py`)
  replaces both bots' `/ball` (Trello/Vazifa/Checklist/Qo'lda split, Vazifa so'm, oylik kuni).
- **Mini Apps** are sub-apps of the Trello Mini App server (`miniapp/server.mount_sections`): `/vazifa/`,
  `/checklist/` — same domain, as Bot API 10.2 blocks Mini App methods from foreign origins. Their `webapp.py`
  strip the prefix (`rel_path`) before the `/api/` and `/api/internal/` auth checks; frontends use relative
  `api`. Root `client_max_size` is 15 MB when Vazifa is on (task files). `/me.sections` drives two nav-cards
  (Vazifa = everyone; Checklist = its own `scope()`). A user with no Trello module (mebel staff, department-less
  workers — 15 of 36 on 2026-12-11) gets a greeting + those cards, not the red "ishlamayapti" banner. Sections are
  plain page navigations (`location.href`; their root Back = `"../"`), so each bootstrap hides the previous page's
  stale MainButton/BackButton, and the splash plays once per Mini App window (`sessionStorage`, all three `splash.js`).
- **Removed from the copies:** each bot's own polling/`main.py`, its TCPSite, and every `set_chat_menu_button`
  call (Checklist's `sync_menus` reset the *global* menu button — it would have removed the Trello Mini App button).
  Each section keeps its own `AsyncIOScheduler` (`start_sections()`), its job ids and Sozlamalar re-scheduling.
- **Web panel:** `web/src/routes/manage.js` `BOTS.vazifa/checklist.merged` — when true, panel calls go to the
  Trello bot URL + `/vazifa` / `/checklist` (key unchanged: HMAC of DATABASE_URL). Flip it in the SAME commit as
  the bot flag (`tests/test_bot_url.js`).
- aiogram is pinned to **3.32.0** (Bot API 10.4): 3.33/3.34 crash on import under Python 3.11 (Railway).
  Vazifa buttons use `style` (Qabul = success, Rad/Bekor = danger).
- **Vazifa chat «Kimga?» is multi-select (2026-12-21, user):** department buttons toggle ✅ → «➡️ Keyingi» (`vz:depok`), then the union of those departments' staff (a `— Bo'lim —` header row per department, a person in two departments shown once) toggles ✅ → «➡️ Keyingi» (`vz:empok`); each picked person gets their **own** task (`create_one` per person, task department = the button's). Only a new task is multi; reassign («Boshqaga berish») and a claim's culprit pick one person with one tap. An id not in the shown list is refused (`STALE`). Web panel «Yangi vazifa» does the same (bo'lim chips + a checkbox list per department, `lib.js` `pickGroups`/`pickList`, `test_csv.mjs`): body `picks: [{dep, assignee_id}]` → Vazifa `panel.py` validates **all** picks first (one wrong person = 409, nothing created; duplicate = 400, max `MAX_PICKS` 100), then `create_one` per person; the old `dep` + `assignee_id` shape still works. Reassign stays one person on both.

**Cutover — DONE 2026-12-12 ~02:40 Tashkent, both sections at once** (old bots: `redirect.py` in each repo, on while
Railway variable `REDIRECT_TO=melorestrellobot` is set — removing it brings the old bot back as it was, the way to
roll back together with flags False + `merged: false`; `--write` ran without `--announce`; 2 checklist members had
never opened the Trello bot and get no questions until they /start it). The steps, for reference: (1) push the old bot's
repo in "redirect" mode (replies "endi hammasi @melorestrellobot da", no jobs/webapp) — two bots must never run the
same jobs; (2) `bot/_cutover_sections.py` (dry run, then `--write [--announce]`) — rebuilds
`checklist_members`/`vazifa_members` for the **Trello** bot: an old member who never opened the Trello bot would
otherwise be fined as "blocked" (Checklist's rule); it also lists `vazifa_groups` and whether the Trello bot is in
each (add it as admin there — `/ulash` links stay valid, they are chat ids); (3) one commit: flag True +
`manage.js` `merged: true`; push, verify deploy. Old vazifa messages/files are tied to the old bot (only 1 task
existed). Not built: private-chat topics (needs a phone test on a test bot first), disabled buttons.

Tests: `tests/test_sections_mount.py` (no DB), `tests/test_sections_routing.py` (21 scenarios — routing, registration,
inactive employee, checklist remind/blocked/never-opened/21:00/digest link/catch_up, Mini App + internal API under
`/checklist/` and `/vazifa/`; needs `TEST_MERGED_DATABASE_URL`, a throwaway local Postgres — it DROPS the schema and
runs `alembic upgrade head`), copied `test_vazifa_*.py` / `test_checklist_*.py` (Vazifa's need `TEST_DATABASE_URL`,
also dropped each run — use a different DB from the merged one; `test_packing.py`'s DB flow needs an alembic-migrated
DB). **`VAZIFA_MERGED=1`** runs the old Vazifa bot's whole scenario set (`flow`, `scenarios`, `claims`, `ratings`,
`panel`) through `main.build_dispatcher()` (both sections on), the alembic schema and the Trello Mini App server's
`/vazifa/` path — only the deliberately changed replies differ (`tf.NOT_CREATOR`, /start, registration, /ball). Run
both modes after touching either bot's code. Merged `/ball` keeps the old Vazifa per-task lines (10, silent-department
tasks hidden); `_after_start()` skips inactive employees (the old bots didn't recognise them).

### Nazorat Trello: 11 visible departments (2026-10-02)

At the user's request only 11 `fasad_sex` departments show in the Mini App:
Zakas tushdi, Kontrolniy zamer, Kroychi, Korpus, Fasad seh, Korpus upakovka,
Sklat, Dastavka, Ustanovka, Laminoks, Raspil Muborak (renamed from the old
chain names; "Raspil Muborak" is new and **not wired into the chain**). The
other 12 are `departments.is_hidden = true` — filtered out of
`GET /admin/departments` only, **not deleted**, still in the order chain. So
an order still walks Kroychi → Gip-lab (hidden, no staff) and stalls there in
`PENDING_SETUP` until the user gives a new chain order. Note the name clash:
a `fasad_sex` department is now literally named "Fasad seh".

### ⛔ "Fasad seh" (the `mebel` module) is FINISHED AND FROZEN — do not change it

**The only active work in this repo is "Nazorat Trello" (the `fasad_sex`
module), tracked in `.claude/nazorat-trello/`.** The furniture line
(`departments.module == "mebel"`, shown in the Mini App as **"Fasad seh"**)
was declared 100% complete and working in production by the user on
2026-07-31. Its planning docs were deleted that day precisely because there
is no remaining work on it.

This is a hard constraint, not a preference:

- **Never change mebel behaviour to implement a Nazorat Trello request.**
  The two modules share one engine (`task_service`, `timer_service`,
  `penalty_service`, `stats_service`, the Mini App frontend), so it is very
  easy to "fix" something for `fasad_sex` and silently alter a live mebel
  production flow.
- **Before editing any shared file, find the module boundary.** Run
  `grep -rn '"mebel"' bot/services/ bot/jobs/ bot/miniapp/` and
  `grep -n 'nav.module' bot/miniapp/public/js/app.js`. Mebel-specific
  behaviour is expressed as `module == "mebel"` guards at call sites, not as
  separate files — if your change is inside or above one of those guards,
  stop and re-scope it.
- **Prefer adding a `fasad_sex`-side guard over changing shared logic.** A
  new branch that only fires for `fasad_sex` is safe; changing the common
  path is not.
- **If a change genuinely cannot avoid touching mebel, ask first.** Do not
  decide on the user's behalf that the mebel impact is acceptable.
- Mebel documentation is deliberately **kept** below (see "Mebel module:
  Trello-first sync + claim-gated KPI", plus the mebel notes under Mini App,
  Settings and Gotchas). It is there so you can avoid breaking mebel — not
  as an invitation to work on it.

### What is built

TZ §1-13/16-17 (the production core: employee database, Trello structure,
timers/reminders/Stop, KPI/penalties, stats/dashboard, client notifications,
sales CRM) is implemented and committed — full band-by-band traceability
lives in `shared/db-schema.md` (every table/column cites its TZ section) and
in git history (`git log --oneline` — commits are phase-labeled).

On top of that core, a second parallel production pipeline
("Fasad sex" / **"Nazorat Trello"**, `departments.module == "fasad_sex"`)
reuses the same engine rather than duplicating it (10 phases, merged to
`main` and deployed on Railway as of 2026-07-24). A third tag,
`departments.factory_name`, separates future multi-factory stats and is
orthogonal to `module` — it is **not** the multi-tenant `organization_id`
work (that was dropped along with the SaaS plan), don't conflate them.

Nazorat Trello's code and schema are complete: a real 17-department chain
exists (its own Trello board, full linear/fork/join wiring), the
department-edit/fork-target/seller-picker Mini App screens that manage it
are live, and role routing works for every role in both modules
(`tabDefsForRole()` no longer forces `screenAdminHome` for `fasad_sex`).
Material-type templates (Laminoks, Eman/dub — 3 stages each) were added
2026-07-31.

### SPEC.md — the SLA/dashboard layer on top of Nazorat Trello (2026-08-01)

`SPEC.md` (repo root) is a second, later TZ covering the same system. Most
of it was already built; the genuine gaps were implemented in four
commits, **all scoped to `fasad_sex`** (design doc:
`docs/superpowers/specs/2026-07-31-nazorat-trello-sla-design.md`):

- **§5.1 SLA engine** — `departments.default_sla_hours`. A new stage's
  `deadline` is now pre-computed at the moment the order *enters* the
  stage (`task_service.resolve_stage_deadline()`, called from
  `_spawn_pending_stage()`), not when a supervisor gets around to typing
  it. The stage still opens `PENDING_SETUP` (it waits on *two* things —
  deadline *and* employee; SLA only solves the first), and
  `activate_pending_stage(deadline=None)` keeps the pre-computed value.
- **§5.2 queue rule** — `daily_quota_orders` / `sla_urgent_hours` /
  `sla_over_quota_hours` + `tasks.is_urgent`. "Within quota" reuses
  `default_sla_hours`, so unsetting the quota columns silently falls back
  to the plain SLA. Day boundary is the **Tashkent** calendar day.
- **§5.3 block SLA** — `departments.sla_block_id`. Consecutive same-block
  departments share one deadline (carried forward, never recomputed) and
  **only the block exit scores KPI** (`penalty_service._is_inside_sla_block()`)
  — otherwise one late block wrote a penalty per stage.
- **§6.1 STOP freezes the timer** — `resume_task()` adds the paused span to
  `deadline` and to `tasks.stopped_seconds_total`. A STOPPED `fasad_sex`
  task no longer flips `OVERDUE` or gets the "deadline near" warning
  (`task_repo._timer_running()`).
- **§5.4** — `app_settings.deadline_warning_hours` (4; was a hardcoded 24)
  and `overdue_repeat_hours` (12, `0` = off) + a repeat-reminder phase in
  `overdue_watch_job`.
- **§7/§8** — `departments.telegram_chat_id` (sex group), `employees.manager_id`
  (self-FK; notified on a subordinate's penalty and overdue task, **not** on
  bonuses), `app_settings.penalize_all_assignees`.
- **§11** — `stats_service.get_order_funnel()` / `get_stage_bottlenecks()` /
  `get_stop_stats()` + CSV export. No new table. Bottleneck duration
  subtracts `stopped_seconds_total`; an *ongoing* stop is counted **only up
  to now**, not to the period end (the default period is the current month,
  so `until` is in the future — counting it inflated 6 real hours to 30).

**Mebel is untouched, and that is enforced in code, not by leaving columns
NULL.** Two of these settings live on the *global* `app_settings` singleton
and therefore reached mebel on their first cut — both were real regressions,
caught on re-audit and fixed:

- `deadline_warning_hours` silently moved mebel's "1 kun qoldi" notification
  from 24h to 4h. `task_repo.list_deadline_approaching()` now picks the window
  per row with a SQL `CASE`: mebel always gets `MEBEL_DEADLINE_WARNING_HOURS`
  (24), everything else gets the setting.
- `penalize_all_assignees` would have changed mebel KPI scoring the moment an
  admin toggled it. `penalty_service._penalize_all_for_task()` returns `True`
  unconditionally for mebel.

The two notification channels (sex group, manager chain) were likewise moved
from "the column is NULL for mebel" to an explicit `module == "mebel"` guard
(`notification_service._is_mebel()`) — an admin *can* browse to a mebel
department/employee in the Mini App, so data-only safety was not safety. Those
fields are also hidden from the mebel edit screens. The lesson for future work:
**a new `app_settings` scalar is shared by both modules by default** — if it
changes behaviour, it needs a module guard at the read site, not just a
conservative default. `tests/test_sla_engine.py` pins the mebel path (the
guard is sabotage-verified), and the per-module warning window was confirmed
against the real DB.

Deliberately **not** built (confirm before
adding): §3 `Company`/multi-tenant and §10 tariff plans (SaaS was dropped),
§7 speed-tier bonus (removed as 8.6-band on 2026-07-27), §3 `NotificationLog`.
§13's open questions: #1/#7 were already closed in `.claude/nazorat-trello/`,
#5 was answered **calendar hours (24/7)**, #2/#3 are answered by SPEC itself,
#4 by the existing `penalty_rules`, #6/#8 are data/SaaS, not code.

### Nazorat Trello configuration (2026-08-01) — history; now on the REAL board

**Current state (verified 2026-10-06):** the visible `fasad_sex` departments'
`trello_list_id`s point at the **real** "nazorat trello" board
(`607fc56f84fe7b68b0b4876f`), which is what `nazorat_trello_watch_job`
reads. The bot only *reads* that board now. The text below is the history of
the demo-board period.


The 23 `fasad_sex` departments are now wired to **"Nazorat Trello demo"**
(`6a6b9b185fcbec9605db82a0`, 49 lists — a copy of the real `nazorat trello`
board, cards not copied), at the user's explicit instruction. They previously
pointed at "Fasad sex — Ishlab chiqarish"; that board is no longer referenced.

**Re-synced to the real board 2026-08-02** — the demo copy still carried two
lists the real board had since archived ("Xasan aka Brigada", "Odil
ustanovka"), and its list order was the exact reverse of the real one. Both
were archived on the demo board and every list repositioned to match, so the
two boards now show the same 49 lists in the same order (cards deliberately
still not copied — the demo's value is that it is card-less and safe to write
to). Fallout worth knowing: **"Odil ustanovka" was the Montaj (Ustanovka)
department's `trello_list_id`**, so it was remapped to **"Mirodilla
ustanovka"** — a *guess*, since the real board splits installation across
per-installer brigade lists and nothing says which one Montaj means (same
open question as whether Montaj should be 7 departments). If the demo board
is ever re-synced again, re-check every `trello_list_id`/`stop_target_list_id`
against the surviving lists — a stale id doesn't error, the card just never
moves.

SLA values came from two sources, in this order: **the demo board's own list
names** ("kraska seh 72 soat" → 72, "Shpon sehta yasalvotti 15 sutka" → 360),
then SPEC.md §4 where the board is silent. Four values are **guesses awaiting
confirmation** — Korpus qismi 24, Ichki qism 24, Shkurka 72, Montaj 48 (SPEC
§13 #6 is still unanswered). §5.2's queue rule is on **"Start"** only (norma 5,
urgent 24, over-quota 72).

Two things were deliberately left unset:
- **`telegram_chat_id`** — real Telegram group ids can't be invented; the bot
  has to be added to each group first.
- **`sla_block_id`** — SPEC §5.3 wants shkurka+kraska+malyarka as one 15-day
  block, but the board gives those stages their own hours (kraska 72, malyarka
  24). The two are mutually exclusive (a block overrides per-stage deadlines),
  so per-stage won and the block is one field-edit away.

The three fork branches (Korpus qismi / Ichki qism / Fasad qismi) have
`trello_list_id = NULL` on purpose — the real board has no list for them, and
a card never moves on fork, so NULL is correct rather than a stale id pointing
at a different board.

**Verified end-to-end on the demo board** (2026-08-01): a real card was created,
stopped/resumed (deadline shifted by the paused span), advanced two stages with
deadlines auto-computed from `default_sla_hours` (Kontrol +24h, Start +48h), and
confirmed to physically move into the right list. The card and all DB rows were
deleted afterwards — `fasad_sex` is back to 0 tasks, 0 employees.

### What is left

`.claude/nazorat-trello/` holds the planning docs (**read its `README.md`
first**), but it predates the Trello-first switch and is partly stale (its
`04`/`05` are closed, the `06` Cache-Control gap was fixed 2026-07-31). Open as
of 2026-10:

- **Data, not code**: Nazorat Trello employees are being registered (a handful
  so far) — each needs `trello_member_id` set or Trello events can't be tied to
  them; no `fasad_sex` brigades/brigadiers exist; `telegram_chat_id` and
  `manager_id` are unset everywhere.
- **Business decisions pending**: the order chain still runs through the 12
  hidden departments (Kroychi → hidden Gip-lab), "Raspil Muborak" is not wired
  in, and whether Habibulla (department-less supervisor) should reach Nazorat
  Trello's Mini App while mebel is off.
- `docs/AUDIT_NATIJA.md` / `TALABLAR_AUDIT.md` are the 2026-08-04 TZ audit;
  its TZ 5.3 "seller notified on stage advance" was only half done there
  (sellers are now notified via the Trello watch job instead).

When a doc there says a decision is blocked, **ask** — don't invent a
business rule to fill the gap.

## Commands

All commands run from `bot/`, using the venv at `bot/.venv` (already configured as the VS Code interpreter via `.vscode/settings.json`).

```
# Setup
cd bot
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

# Migrations
alembic revision --autogenerate -m "description"
alembic upgrade head

# Run the bot
python main.py
```

Web panel: `cd web && npm install && npm run build && npm start` (`npm run build` compiles `web/client/` into the git-ignored `web/dist/`, which `server.js` serves; for UI work run `npm run dev:client` (Vite, proxies `/api` to `WEB_PORT`) next to `npm start`). Tests: `node tests/test_analytics.js && node tests/test_orders.js && node tests/test_vazifa.js && node tests/test_checklist.js && node tests/test_packing.js && node tests/test_claims.js && node tests/test_employee_add.js && node tests/test_access.js && node tests/test_checklist_manage.js && node tests/test_titles.js && node tests/test_ball.js && node tests/test_login.js && node tests/test_stepup.js && node tests/test_role_sudo.js && node tests/test_bot_url.js && node tests/test_seller.js && node tests/test_csv.mjs && node tests/test_motion.mjs && node tests/test_gantt.mjs`. Reads the **same root `.env`** as `bot/` (`dotenv.config({ path: '../.env' })`), plus its own `WEB_SESSION_SECRET` — `server.js` exits immediately at startup if it is unset.

**There is no test framework** — no pytest in `requirements.txt`. `bot/tests/` holds a small number of **plain runnable scripts** instead, each executed directly and asserting with bare `assert`, no fixtures, no DB, no network:

```
# Run one:
.venv/Scripts/python tests/test_trello_board_map.py     # 25 real board list names -> classification
.venv/Scripts/python tests/test_penalty_responsible.py  # who a KPI score is written to (+ penalize_all_assignees)
.venv/Scripts/python tests/test_brigade_membership.py   # brigade auto-linking rules
.venv/Scripts/python tests/test_miniapp_cache_headers.py # Cache-Control on Mini App responses
.venv/Scripts/python tests/test_miniapp_authz.py        # role gate + department scope + initData signature
.venv/Scripts/python tests/test_sla_engine.py           # SPEC.md SLA: per-stage/quota/block, STOP freeze, mebel guards
.venv/Scripts/python tests/test_module_isolation.py     # mebel vs fasad_sex data never mixes in the Mini App
.venv/Scripts/python tests/test_penalty_rule_guard.py   # penalty_rules edit guard (open-ended top bracket) + validation
.venv/Scripts/python tests/test_blocked_notify.py       # blocked-bot alert: dedup, no admin cascade, mebel excluded
.venv/Scripts/python tests/test_supervisor_notify.py    # nazoratchi recipients (incl. department-less) + TZ 7.2 stage-completed
.venv/Scripts/python tests/test_i18n_parity.py          # uz/ru key parity + every t("key") in app.js resolves
.venv/Scripts/python tests/test_nazorat_trello_watch.py # Trello action log -> holds/KPI + notification recipients
.venv/Scripts/python tests/test_hourly_penalty.py      # Nazorat Trello per-hour penalty, started-hour rounding, mebel untouched
.venv/Scripts/python tests/test_order_topics.py        # order template stages/plan, new-order + polniy uy grouping, topic job
.venv/Scripts/python tests/test_daily_report.py        # 21:30 daily report: Trello + checklist columns, ≤40 chars wide for phones
.venv/Scripts/python tests/test_packing.py              # korpus upakovka: QR/Excel parsing, chat routing (+ local-DB flow with TEST_DATABASE_URL)
.venv/Scripts/python tests/test_fasad_status.py        # fasad holati: FASAD kartalari ro'yxat bo'yicha, kun, muddat
.venv/Scripts/python tests/test_kroy_group.py          # kroy guruhi: raqam olish, faqat ochiq zakaz, guruhda catch-all jim
.venv/Scripts/python tests/test_internal_api.py          # web panel -> bot boshqarish: kalit, mebel himoyasi, set_active
.venv/Scripts/python tests/test_sections_mount.py        # birlashgan bot: /vazifa/, /checklist/ sub-app, bayroqlar
.venv/Scripts/python tests/test_sections_routing.py      # birlashgan bot: chat kimniki (TEST_MERGED_DATABASE_URL)

# Run all (there is no runner — this loop is the whole "test suite"):
for t in tests/test_*.py; do printf "%-42s " "$t"; .venv/Scripts/python "$t" >/dev/null 2>&1 && echo OK || echo FAIL; done
```

Two checks worth running alongside them, since neither is covered by the scripts above and both have broken silently before:

```
.venv/Scripts/python -c "import main"                   # every module still imports (catches missing enum/column wiring)
node --check miniapp/public/js/app.js && node --check miniapp/public/js/i18n.js
```

`i18n.js` is now covered by `tests/test_i18n_parity.py` (it was previously an
untested, hand-diffed file): it asserts `uz`/`ru` hold the same key set — a key
added to `uz` but not `ru` renders as the raw key string for Russian users, with
no error — **and** that every literal `t("key")` in `app.js` actually exists.
Run it after touching either file.

Follow that shape for anything new here: fake the repositories, keep it importable and runnable on its own. Beyond those, verification is done by writing a one-off script that calls services directly against the **real** Railway Postgres DB and, for Trello-touching work, a real Trello board — never the production **"Fasad seh"** board (see Gotchas below before assuming the "Test" board is a safe target). Pattern used throughout this codebase's history: write a temp `bot/_smoke_<feature>.py` script, run it with `.venv/Scripts/python`, assert expected DB/Trello state, then delete test rows (watch FK ordering — see Gotchas) and delete the script when done. `bot/_seed_demo_data.py` is a **different, standing** script (deliberately *not* prefix-matched or deleted like the `_smoke_*` ones) that populates a full realistic dataset — org structure, multi-stage tasks in every status, KPI history, sales leads — via the real service layer against a **brand-new Trello board it creates itself** (`TrelloClient.create_board`/`create_list`); re-run it any time a fresh demo/walkthrough dataset is needed, but it errors on duplicate names/phones if run twice without clearing prior demo rows first. `bot/_backfill_mebel_trello_tracking.py` is a third category — not one-shot-and-delete like `_smoke_*`, not a standing demo-data seeder like `_seed_demo_data.py`, but a **repeatable rollout-prep** script: idempotent, safe to re-run, meant to run against production immediately before `jobs/trello_ingest_job.py` first polls a newly-configured mebel department's real `trello_list_id` (see "Mebel module: Trello-first sync" above).

Production deploy target is **Railway** (`bot/railway.json`, `python main.py` as a long-running polling worker — not a webhook; it does still expose the Mini App on a public domain, see "Deploy note" under Mini App). Railway project **truthful-prosperity**, environment `production`: service **Trello-bot** (repo `meloress/Trello-bot`, Root Directory `bot`) and **Web-panel** (same repo, Root Directory `web`) — it listens on `WEB_PORT` (3000), not Railway's injected `PORT`, so its domain's **target port must be 3000** (it was unset and the panel 502'd until 2026-12-06); the project also hosts unrelated services (Melores-Bot, Hisobotchi-bot, several Postgres). Deploys are GitHub auto-deploy on push to `main`, and **that trigger has silently stopped firing more than once (Sept–Oct 2026)** — after a push, confirm the new commit hash actually deployed; if not, the dashboard's "Deploy Latest Commit" fixes it (plain "Redeploy" re-runs the *old* commit). The local `railway` CLI is logged in as melores00@gmail.com but `railway link` can't find the project; the Railway GraphQL API with the CLI's token (`~/.railway/config.json`; send `User-Agent: railwayapp-cli` or Cloudflare returns 403) can read `deployments` / `deploymentLogs`. **Railway never runs Alembic**: a model change that adds a column must be migrated against the production DB *before* the push, or every query on that table fails as soon as the new code starts. Deploy as its own service with Root Directory set to `bot/`; it reads env vars the same way locally (`config.Settings` via `.env`/`BASE_DIR`), so on Railway set `BOT_TOKEN`/`TRELLO_API_KEY`/`TRELLO_TOKEN`/`DATABASE_URL` as service environment variables instead (no `.env` file gets deployed — it's git-ignored).

## Architecture

### Layering (strict, one-way)

```
handlers/  → services/  → db/repositories/  → db/models/
              ↓
           trello/client.py
```

- **`db/models/`** — SQLAlchemy 2.0 `Mapped`/`mapped_column` models. All inherit `TimestampedBase` (`db/base.py`), which supplies `id`/`created_at`/`updated_at` — never redeclare these. Enums (`utils/enums.py`: `Role`, `TaskStatus`, `TaskType`) are stored `native_enum=False` (plain VARCHAR + no CHECK constraint) so adding a new enum value is a cheap additive migration, not a blocking `ALTER TYPE`.
- **`db/repositories/`** — one class per model extending `BaseRepository` (generic CRUD: `get_by_id`, `list_all`, `create`, `update`, `delete`). Repositories only `flush()`, never `commit()`. Add query methods here, not ad-hoc queries in services.
- **`services/`** — business logic, one module per concern (not classes — this is a deliberate, consistent choice across the codebase: `task_service`, `timer_service`, `penalty_service`, `notification_service`, `stats_service`, `settings_service`, `employee_service`, `registration_service`, `trello_sync_service`, `client_service`, `sales_service`). Each public function is its own **Unit of Work**: opens `async_session()`, does repository calls, `commit()`s, returns live ORM objects. This works safely because the session maker uses `expire_on_commit=False` (`core/database.py`) — returned objects stay readable after commit without a re-query.
- **`handlers/`** — aiogram routers. Deliberately tiny now: only `common/start.py` (`/start` — registration + a Mini App button, and a `StateFilter(None)` catch-all that redirects any other idle-state message to the Mini App) and `common/client_link.py` (`/mijoz` — clients aren't employees and can't open the Mini App, so this one flow stays chat-only). Every other role-specific flow that used to live under `handlers/admin/`, `handlers/worker/`, `handlers/brigadier/`, `handlers/sales/` has been fully ported into `miniapp/api/*.py` and those directories were deleted — see "Mini App" below. The "primary business call fails loud, secondary effects (notifications) are `try/except`-wrapped and logged-only" split still applies, just inside `miniapp/api/*.py` now.
- **`trello/client.py`** — thin `aiohttp` wrapper, `async with TrelloClient(...)`. Only implements what's actually used (boards, lists, cards, card `due`, labels, list-move, members, checklists) — no comments or webhooks yet.

### Web panel (`web/`) — a separate app, not a client of `bot/`

`web/` is Node/Express (`web/src/`, API only) plus a **React SPA** (`web/client/` — Vite + React 18 + Tailwind 3 + Recharts + lucide-react, all in `dependencies`, not `devDependencies`, because Railway installs with `--omit=dev` and must still run `npm run build`). It cannot import `bot/`'s Python code, so its SQL is hand-written against the shared schema — if a bot changes what a column means (task status values, `kpi_logs.reason` prefixes, the 10-minute `HOLD_GRACE`), update `web/src/routes/analytics.js` too.

- **Auth** (`web/src/auth.js` + pure `web/src/access.js`, rebuilt 2026-12-07 — user: per-person logins "katta kompaniyalarnikidek", web panel only, Mini App untouched; spec `docs/superpowers/specs/2026-12-07-web-panel-loginlar-design.md`): everyone has their own login in `web_users` (bot migration `e7a1c3b5d920`; no bot model, `env.py` hides `web_*`), password `crypto.scrypt`. Rights = **pages** (the 8 menu ids) + **actions** (`employee.add`, `employee.edit`, `penalty.cancel`, `vazifa.manage`, `checklist.manage`, `settings.manage`, `users.manage`); a login linked to an employee whose role is `admin`/`supervisor` (Rahbar) gets everything (`rightsOf`). **Enforced on the server:** `server.js` mounts `requireAuth, guard` on all of `/api` after login/session; `guard` looks the path up in `access.rightFor()`'s table and **rejects any path not in it** — a new endpoint or page must be added there or it 403s (`tests/test_access.js`, sabotage-verified). Someone with `users.manage` but not full rights can only grant rights they hold and can't touch admin/rahbar logins or their own (`canManage`). Sessions are a stateless signed cookie `userId.tokenVersion.exp.HMAC(WEB_SESSION_SECRET)`, but every request re-reads the `web_users` row (`sessionUser`), so disabling a login, firing the linked employee, changing rights or "hamma qurilmalardan chiqish" (`token_version+1`) applies on the next request. **There is no shared/backup login any more** (2026-12-13, user, audit M-4: the old `admin` + `WEB_ADMIN_PASSWORD` id-0 login was deleted; the login name `admin` stays reserved). **Security pass 2026-12-13** (summary: `docs/SECURITY.md`; the full report `SECURITY_AUDIT.md` is local-only, gitignored): full-rights logins need a Telegram code after the password (`/api/login` → `{two_factor, challenge}`, no cookie; `/api/login/verify`; bot `/api/internal/security/code`) or a one-time backup code from Profil (`web_backup_codes`, sha256 only); lockout per IP (5/15 min) **and** per login name (10/15 min), each lock alerts every active ADMIN via `/api/internal/security/alert`; failed logins are `login.fail` audit rows; logout bumps `token_version`; changing the password or making backup codes always needs a Telegram code (`auth.stepUp`, purpose-bound challenge — a password-change code is refused by `/api/login/verify`; skipped only for the forced first-login change; a login with no Telegram and no backup codes gets 403 `no_channel` — the admin resets it, Profil shows that instead of the form; wrong code = 400, not 401, which would log the user out), the change form refuses a current password the browser filled (`PasswordInput onAutofill` + `autofilled()` at submit — client-side only, the code is the real gate), login management (`POST /api/users`, `/users/:id`, `/users/:id/password`) and giving/taking the admin/rahbar role (employee edit, add, fire/return of an admin/rahbar — `access.roleNeedsSudo` + `auth.sudoValid` in `manage.js`/`employees.js`, `tests/test_role_sudo.js`) need `auth.requireSudo` — one Telegram code via `POST /api/me/sudo`, then 15 min, bound to `token_version`, in memory; the client answers a `403 { sudo }` with `components/SudoDialog.jsx` and `lib.js api()` retries the request once; every code message and the owner's "password/backup codes changed" note carry a «Bu men emasman» button (bot `handlers/common/web_security.py`, `wsec:ask|lock|no:<web_users.id>`) that, confirmed by the linked employee's own Telegram, sets `web_users.is_active=false` + `token_version+1`, writes audit `security.lock` and alerts ADMINs — the bot's only write to a `web_*` table, the current password there is limited to 5 wrong tries per 15 min, and the owner gets a Telegram note via bot `/api/internal/security/notify` (also on an admin reset); `ui.jsx` `useRevealGuard` disables the eye button for a value the browser/password manager filled until the field is cleared; sessions last until «Chiqish» (user: "avtomatik chiqmasin" — 400-day cookie re-issued by every `/api/session`, no idle logout; revocation is `token_version`); a browser that passed the Telegram code gets a `melores_trust` cookie (HMAC of user id + `token_version`, 400 days, refreshed each login) and later logins from it skip the code — user: "chiqish bosilsa shundan keyin so'ralsin", so «Chiqish»/password change/logout-all/admin reset (all bump `token_version`) revoke it everywhere; passwords ≥10 chars via `access.passwordProblem`, and a full-rights login whose current password fails it is flagged `must_change_password` at login (`auth.mustRenew`). Admin-set or reset passwords force a change on first login (`must_change_password`; guard 403s everything but `/api/me*`). Every successful write and login goes to `web_audit_log` (`src/audit.js`, page "Kim nima qildi"). Since 2026-12-07 `details` carry what the page needs to read like a sentence: login → `ip` + raw `ua` (shown as "Chrome · Windows · IP …" by `lib.js` `deviceName`), `employee.edit` → `{ employee_id, changes: { field: [old, new] } }` (`employees.js` `changeLog`, department/brigade by name), `user.edit` → `before: { pages, actions }` for the +/− diff, and `employee_id` / `user_id` on every row so names link to `#/employees/:id` / `#/users/:id` (the Users page opens that card); rows written earlier lack these and `GET /api/audit` falls back to matching the target's name. `lib.js` `auditLines()` turns any row, old or new, into those lines (`test_csv.mjs`). The page groups by Tashkent day (Bugun / Kecha / "4 dekabr, juma"), filters by kind and person, and exports what is shown. Pages: Profil `#/profile` (own rights grouped like the menu — open page names link to the page, Boshqaruv shown when `users.manage`; "Oxirgi harakatlarim": last 10 logins with device/IP and last 30 own actions, from `GET /api/me`'s `history` — `users.js` `ownHistory()`, shared with the Users card history, both rendered by `Users.jsx` `HistoryList` via `auditLines`), Panelga kirish `#/users` (status tiles/filter, admin/rahbar-without-login prompt, per-login card with rights + history from `GET /api/users/:id/history`; the create/edit dialog has templates Kuzatuvchi/Buxgalter/Bo'lim boshlig'i (`access.TEMPLATES`; `users.manage` is never in a template), pages grouped like the menu with a one-line `hint` each, and each action's `needs` pages auto-ticked when it is ticked (`lib.js` `withNeededPages`/`pagesMissing`); after create/reset it shows a ready-to-send Telegram message (`loginMessage`); no period picker there or on Profil — `noPeriod` in `main.jsx`), Kim nima qildi `#/audit`; buttons a user may not use are hidden via `lib.js`'s `can()` (cosmetic — the server decides). QA pattern used: run the real `server.js` against prod with `config/db` swapped for one client inside `BEGIN … ROLLBACK` (savepoint per query). `GET /api/session` returns the user and rights. Login/parol oynalari (2026-12-08): `ui.jsx` `PasswordInput` (ko'z tugmasi + Caps Lock) Login va `PasswordForm`da bir xil; `PasswordForm` yozayotganda `lib.js` `newPasswordState()` bilan tekshiradi (yana N ta belgi, eskisidan farq, mos keldi — tugma faqat hammasi to'g'ri bo'lsa ochiladi); login blokida `fmtWait()` sanog'i soniyalab kamayadi; "Parolni unutdingizmi?" — adminga aytish izohi. Xodim sahifasida `users.manage` borlarga «Panelga kirishi» bloki (`Users.jsx` `PanelAccess`, `GET /api/users`dan): logini bo'lsa holati, oxirgi kirish, ko'radigan sahifalari va login kartasiga havola; yo'q bo'lsa «Login ochish» → `#/users/new-<employee id>` (dialog shu xodim tanlangan holda ochiladi; admin/rahbarga — faqat to'liq huquqli). Yopiq sahifa (`main.jsx` `NoAccess`) sahifa nomini, kimdan so'rashni (`GET /api/me/admins` — `users.manage` borlarning faqat ismlari, zaxira admin kirmaydi) va ochiq sahifalarni ko'rsatadi. **Brute-force guard (2026-12-07):** 5 wrong passwords per IP within 15 min → `429` with `retry_after` until the window ends (in-memory `Map`, keyed by Railway's `X-Real-IP`, resets on restart — `test_login.js`); a 401 from `/api/login` is a wrong password, not an expired session (`lib.js`'s `api()` skips the `unauthorized` event for it); an expired session mid-use shows a "sessiya tugadi" note on the login screen. The cookie is `secure` behind HTTPS. **Security headers (2026-12-07 audit)** are set in `server.js` (`SECURITY_HEADERS`: CSP `script-src 'self'` — no inline scripts, which is why the theme bootstrap lives in `client/public/theme.js` — fonts only from Google Fonts, `frame-ancestors 'none'`, HSTS, nosniff); a new external resource must be added to that CSP or it is silently blocked. CSV export goes through `lib.js`'s `csvCell()` which prefixes `'` to text starting with `= + - @` (Excel formula injection from Trello card / task names), pure numbers and phones untouched (`tests/test_csv.mjs`).
- **Stats API** (`web/src/routes/analytics.js`, `/api/a/overview|employees|employees/:id|departments|orders|vazifa|checklist|packing|claims` — every panel endpoint lives here): every endpoint takes `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive **Tashkent** days, default = current month, `parseRange()`, pinned by `web/tests/test_analytics.js`). Definitions the numbers rest on: a **stage** = one completed Nazorat Trello `tasks` ORDER row (one person's hold); it is **scored** only if it has a deadline and lasted ≥10 min (same rule the bot uses before writing a ball) — unscored stages are counted but never in "o'z vaqtida %"; work time subtracts `stopped_seconds_total`; ball source comes from `SOURCE_SQL` (in `analytics.js`). Employees of `mebel` departments are excluded (module is off). Open-now lists ignore the period.
- **Umumiy holat** is the panel's main screen and leads with **orders** (`order_topics.view`, see the order-topics section): in-production count by live state (late / stopped / kontrol / on time), the Kontrol→Kroy→Raspil→Seh→Ustanovka pipeline (orders there now + per-stage plan adherence over the period), overdue / due-in-7-days lists with a per-order plan-vs-real dialog; then people KPIs **compared with the previous period of equal length** (`prevRange()`). `summarizeOrders()` is pure and pinned by `web/tests/test_orders.js` (sabotage-verified). **Xodimlar** uses the same feed per person: `personStages()` matches each stage's `who` (the bot writes the employee's `full_name`) to employees — stages finished in the period vs plan, stages in hand now — plus a readiness block for staff with no `trello_member_id` (their Trello work never reaches KPI) or no `telegram_id`, and each row's previous-period total. **Xodim sahifasi** (`/api/a/employees/:id`) reuses the other pages' pure summarizers for one person — `summarizeVazifa` over the tasks they are an assignee of, `summarizeChecklist` over their `checklist_days` (keyed by `employees.id` since the 2026-12-07 merge), `personStages` for order stages — plus `rank` (place by period ball among worker/brigadier) and a "late right now" block across all three bots; the Checklist answers dialog and Vazifa task dialog are imported from those pages, not duplicated. **Zakaz bosqichlari** (`/api/a/orders`) = the same `summarizeOrders()` feed as a full register (open + `delivered.list` in the period, each with a 5-stage plan-vs-real strip), per-stage real vs plan duration (`avg_days` / `avg_plan_days`, plus `scored`/`late` for the overall "bosqichlar rejada" %), previous-period comparison, and the old per-person Trello holds below. **Bo'limlar** (`/api/a/departments`) = the bot's pipeline per stage with who worked it (`stagePeople()`, same `who` matching) + a card per visible department (staff, missing Trello/Telegram, Trello stages vs SLA, open now, ball vs previous period) with a staff/open-work dialog; the bot's stage keys are deliberately **not** mapped to department rows (Seh ≠ "Fasad seh"). **Vazifalar** (`/api/a/vazifa`, `/api/a/vazifa/:id` = the task's `vazifa_events` history) is summarized by pure `web/src/vazifa.js` (`test_vazifa.js`, sabotage-verified) with the Vazifa bot's **own** definitions (its `webapp.py` `/api/stats` + `/api/dashboard`): a done task is late iff `vazifa_penalties.hours > 0` for that assignee (the bot counts only running time — review time is not lateness; a cancelled penalty still counts its hours, not its ball), overdue = `sent/accepted` past deadline, attention = overdue + refused + review older than `vazifa_settings.review_remind_hours`. Change those rules in the vazifa bot → change `vazifa.js`. **Checklist** (`/api/a/checklist`, `/api/a/checklist/:id` = that employee's answers with text) is summarized by pure `web/src/checklist.js` (`test_checklist.js`, sabotage-verified) with the Checklist bot's own rules (`webapp.py /api/stats`, `service.on_day`): a day counts only if closed **and** delivered or blocked (never-started = not the employee's fault, shown separately); a question is sent on a day only if `is_active` and `day <= d <= until_day`; a late answer = written after the day's `closed_at`. The same counted-day rule (`CL_COUNTED`) now feeds Xodimlar' and Umumiy holat's checklist %. **Upakovka** (`/api/a/packing`, `/api/a/packing/:id` = parts still unscanned + scan log) is summarized by pure `web/src/packing.js` (`test_packing.js`, sabotage-verified): due = the department hold's `tasks.deadline` (stop-list time already added by the bot), else `arrived_at + default_sla_hours`; on time = `packed_at <= due`; it also shows what blocks go-live (no `trello_start_list`, no staff, staff without Telegram) as facts. **Montaj da'volari** (`/api/a/claims`, `/api/a/claims/order/:number` = that order's bot stage `who` + who packed it) is summarized by pure `web/src/claims.js` (`test_claims.js`, sabotage-verified) from the Vazifa bot's claim flow: the reviewer picking a culprit creates a vazifa task, so **culprit = that task's first assignee**; `late` = sent >3 h after delivery (NULL = delivery time unknown). If `order_topics.view` is missing (pre-migration) the order block shows a notice instead of failing.
- **Mening sahifam (2026-12-13, user: "har bir ishchi faqat o'zini profilini ko'radi", login-parol keyin beriladi):** `#/me` — `pages/MyPage.jsx` → `EmployeeDetail.jsx` `EmployeeView self` (Xodim sahifasi bilan bitta komponent; `self` — tahrirlash, ball qo'shish, «Panelga kirishi» yo'q). Server: `GET /api/a/me` (= `employeeDetail(req.user.employee_id)` — id so'rovdan olinmaydi), `/api/a/me/vazifa/:id` (faqat o'zi `vazifa_assignees`da bo'lsa, aks holda 404), `/api/a/me/checklist`; `access.js`da `'any'`. Menyuda «Shaxsiy → Mening sahifam» faqat xodimga bog'langan loginga; bosh sahifa bo'lmaydi, agar boshqa sahifa ochiq bo'lsa. Ishchi logini = xodimga bog'langan, sahifasiz login (shablon «Ishchi (faqat o'zi)», `TEMPLATES.self`; Users dialogi bog'langan loginni sahifasiz ham saqlaydi). Profil boshi `ProfileHero` (`.pf-*`): muqova, avatar, jami ball, reyting o'rni, bo'lim/brigada/brigadir/telefon/tizimda/keyingi oylik kuni (`profile`), Telegram/Trello holati; `packing` — davrdagi upakovka puli (`packing_records`). Xodimga login ochishni hali faqat admin/rahbar qiladi (bog'lash — `full`).
- **Sotuvchi — o'z zakazlari (2026-12-12, user):** a non-full login whose name matches a card's seller (`order_topics.view.seller`, the "( Ism )" in the card name) gets Umumiy holat's order block, Zakaz bosqichlari, Bo'limlar' pipeline, Upakovka, Montaj da'volari and the menu badges filtered to **its own orders by default**; `?scope=all` (header «Mening zakazlarim / Hammasi», only shown when `/api/session`'s `user.seller` is non-empty) shows everything. `src/seller.js` — `sellerNames()` (pure, `tests/test_seller.js`, sabotage-verified) matches whole words of the login's `full_name`, `login` and linked employee's name; admin/rahbar and logins linked to a non-seller employee are never filtered. Seller logins were unlinked on that date, hence name matching; a seller whose name is on no card sees everything. Packing/claims are filtered by order number. People pages (Xodimlar, Vazifalar, Checklist) are not scoped.
- **Dizayn yangilanishi (2026-12-22, user: "dizaynini eng so'ngi imkoniyatlardan foydalanib yaxshilab chiq") — quyidagi eski yozuvlardan ustun:** *Umumiy holat* tepasi = sex taxtasi (`components/Orders.jsx` `Board`): zakazlar bosqich ustunlarida birka bo'lib turadi (qizil — kechikkan, qancha kech bo'lsa shuncha to'q), tepadagi sonlar filtr. *Zakaz bosqichlari* = «Kalendar / Jadval» (`localStorage orders.view`; kalendar `components/Gantt.jsx`, sof hisob `client/src/gantt.js` `orderBars/ganttScale/searchHits`, `tests/test_gantt.mjs`): botning o'z reja/haqiqiy sanalari, bosqich faqat bot `late` degan bo'lsa qizil, muddat = romb. Qidiruv `components/Palette.jsx` (Ctrl+K — `e.code`, ruscha klaviaturada ham; telefonda pastki menyudan): sahifa, zakaz, xodim — faqat huquqi bor narsa. Telefonda pastki menyu `.tabbar` (3 sahifa + Qidirish + Menyu). Birka/qator bosilganda zakaz oynasiga aylanadi (`useOrderDialog`, view transition, `html.vt-order`). **Olib tashlandi:** `OrdersHero`, `FlowTrack`, `PageHeader` banneri va `PageItem`, `.app-glow`, `.ui-grad`, bosqich davomiyligi Recharts grafigi (o'rniga `Pipeline`dagi reja/amalda chiziqlari). Yopishqoq ustunli yangi jadval/kalendarda `.gt-name`dagi `margin-top: 1px`ni unutmang.
- **Harakat/animatsiya (2026-12-13, user: "zamonaviy va tez, harakat maksimal"; spec `docs/superpowers/specs/2026-12-13-web-panel-motion-design.md`):** yangi paket yo'q — hammasi `index.css`dagi `ui-*` keyframe'lar + umumiy komponentlarda. Sahifa almashishi `useRoute` ichida `document.startViewTransition` (yo'q brauzerda oddiy); menyu foni `.nav-pill` (view-transition-name) sirpanadi; `#main` sahifa bloklari va `.grid` bolalari CSS `nth-child` bilan ketma-ket chiqadi (faqat mount — sahifa kodi tegilmaydi; `<dialog>` chiqarib tashlangan). **Ikki qoida (2026-12-13 review):** selektorlar `:where(...)` ichida (kuchi 0 — `.skel`, `animate-spin` o'z animatsiyasini saqlaydi) va fill mode `backwards`, hech qachon `both` emas (`both` oxirgi kadrni ushlab, hover transform'ni, `opacity-50`ni va z-index'ni buzardi); `Metric` va zakazlar soni `useCountUp` (sof `numberParts`/`formatParts`, `tests/test_motion.mjs`) bilan sanaydi; `Loading` = skelet (`compact` — karta/oyna ichida); barcha `<dialog>` prujina + backdrop blur; `DataTable` `.ui-row` faqat birinchi 800 ms (saralashda React qatorni ko'chiradi — animatsiya qayta boshlanardi); neytral raqam `.ui-grad`; soyalar `shadow-card`/`shadow-lift` (`--shadow-*`, dark alohida); `.app-glow` fon dog'lari faqat ≥1024 px (qobiq `isolate` — busiz body foni ostida qolardi). **3D (2-bosqich, o'sha kun — birinchisi "sezilmadi"):** `Metric` va zakazlar hero bloki `.ui-tilt` — `ui.jsx` `installTilt()` (bitta `pointermove`, faqat sichqonchali qurilma) `--rx/--ry/--mx/--my` yozadi, karta og'adi va yorug'lik o'tadi (`data-tilt` = burchak); hover ko'tarilishi shu transform ichida (`--lift`) — Tailwind `hover:translate` qo'shmang, u egilishni bosib qoladi. **3-bosqich (o'sha kun):** Pipeline tepasida jonli sxema (`FlowTrack` — bekatlar, nuqtalar oqadi, kech bekat "nafas oladi"); `Metric spark` — davr boshidan o'sib boruvchi qiymat (`lib.js` `sparkPath`/`runningSum`/`runningPct`; yig'indi 0 bo'lsa chaqiruvchi `null` beradi); Xodimlar'da shohsupa (`podium()` — jarimasizlar orasidan eng yaxshi 3; `Employees.jsx` `Seat`: shisha karta, medal halqasi + tanga, 1-o'rinda toj/nurlar, bo'sh o'rin ham ko'rinadi, `ui-seat`/`ui-plinth`/`ui-stage`); zakaz oynasi tik vaqt chizig'i (`.ui-tl`); `Empty` rasmli (`tone="good"` — yashil belgi), sahifalardagi qo'lda yozilgan bo'sh `<p>`lar shunga almashgan; mavzu tugmasi doira bo'lib yoyiladi (`html.vt-theme` + `--vt-x/y/r`); Login chap tomoni (`.lg-aside`, `.lg-fhex`, `.lg-line`). Testlar `tests/test_motion.mjs`. **4-bosqich (2026-12-14, user: "dizaynni yanada yaxshilaylik" — jadvallar, menyu, sahifa boshlari):** `PageHeader` = `.ph` banner, belgisi menyu bandidan (`ui.jsx` `PageItem` context, `main.jsx` beradi — sahifalar uzatmaydi; Profil = `CircleUser`); menyu `.rail-logo`, `.nav-pill` (chap yorug' chiziq), `.rail-user` kartochka, aksent `--rail-accent` (menyu ikkala mavzuda to'q — `text-brand` ishlatmang); tepada `greeting()` (Toshkent soati) faqat ≥1024 px; `DataTable` — `.dt`: telefonda (<640 px) har qator kartochka (`td[data-label]`, `c.wrap` → `.dt-wide` to'liq qator), ustun sarlavhasi o'rniga «Saralash» `<select>`. **5-bosqich (2026-12-14):** zakaz oynasida «yo'l xaritasi» (`Orders.jsx` `RouteMap`, `.rm-*`: yo'l hozirgi bekatgacha chiziladi, mashina yetib keladi, bekat ustida `who` bosh harflari, ostida +N kun / vaqtida / hozir; `stageKind` vaqt chizig'i bilan umumiy) va Xodimlar'da «Oy poygasi» (`Race`, `.race-*`; `/api/a/employees` endi `race` — har xodimning Toshkent kunlik ball yig'indisi; sof `lib.js` `raceFrames`, `test_motion.mjs`, sabotage-verified; telefonda ism tepada, chiziq ostida). **6-bosqich (2026-12-14, user: "silliq, optimallashtir"):** poyga kunma-kun sakramaydi — `requestAnimationFrame` + sof `lib.js` `raceAt(frames, order, t)` (kasr kun, ball chiziqli, o'rin shu ondagi ballga qarab; `test_motion.mjs`, sabotage-verified), qator almashishi CSS `transform` (`--ease-glide`), chiziqlar `race-side` ichida faqat `translate3d` (left/width animatsiyasi yo'q); surgich shu kunga silliq o'tadi. Doimiy to'lqinlar (`ui-ripple`: kech bekat, joriy bosqich, spark nuqtasi, mashina, login avatari) — box-shadow emas, statik halqa + transform/opacity; `ui-sheen` transform bilan; zakaz xaritasi mashinasi `translate(calc(var(--at) * 1cqw …))` (`.rm-road` container) — `left` emas, oyna kengaymaydi; avval mashinaning `ui-cur` animatsiyasi o'zining oq halqasi/soyasini o'chirib qo'yardi. QA endi `scratchpad/qa-server.cjs` bilan (zaxira admin yo'q): haqiqiy `web/src/routes`, soxta to'liq foydalanuvchi, GET'dan boshqasi 405. Sahifa almashishi, `.grid` kartalari (`ui-flip`), bloklar (`ui-rise3d`) va oynalar perspective + rotateX bilan, ≤650 ms. `prefers-reduced-motion` CSS va JS sanashni o'chiradi; Recharts grafiklari bundan mustasno (avvaldan shunday). Qorong'i `--canvas` 13 17 20 (panel/grafik ranglari o'zgarmagan). QA: backup admin cookie'sini `.env`dan qo'lda imzolab (login/audit yozilmaydi) faqat GET, headless Edge CDP `setDeviceMetricsOverride` 1440/390.
- **Frontend** (`web/client/src/`): sidebar grouped into "Ishlab chiqarish" / "Odamlar" with red attention counts from `GET /api/a/badges` (2026-12-07: orders = Umumiy holat's "Kechikmoqda" `states.late`, tasks = Vazifa `attention.length`, packing = `now.overdue`, claims = pending; each computed by that page's own loader — `vazifaData()`/`packingData()`/`CLAIM_ROWS` were extracted for this, 60 s cache, menu polls every 5 min), header shows the period in words ("1–7 dekabr 2026 · 7 kun") + a refresh button that remounts the page, `document.title` per page, Esc/scroll-lock on the phone drawer, period picker as a `<select>` on phones; hash routes (`#/overview`, `#/employees/:id`, …, `lib.js`'s `useRoute`), one global period picker (persisted in `localStorage`), `components/DataTable.jsx` (sort/search/CSV-for-Excel with BOM and `;`) for every table — reuse it rather than hand-rolling a table. Fonts: Unbounded (titles, big numbers) + Golos Text (Cyrillic-capable). Colours are RGB tokens in `client/src/index.css` (`--canvas/panel/ink/brand/good/bad…`, light + dark under both `prefers-color-scheme` and `data-theme`) exposed as Tailwind colours; chart series `--s-trello/--s-checklist/--s-vazifa` are the dataviz reference slots 1–3, **validated** (`validate_palette.js --pairs all`, both modes) — re-run it before changing them. Status colour never appears alone (`Status` = icon + text). QA was done with headless Edge + CDP screenshots at 1440 and 390 px, light and dark.
- **Employee-add** (`web/src/routes/employees.js` + `web/src/trello.js`, reworked 2026-12-07): a write path in `web/` (needs the `employee.add` right), hand-duplicating the bot's rules (pure `validate()`/`planBrigade()` pinned by `web/tests/test_employee_add.js`, sabotage-verified): phone is **required** (the employee registers by sharing it — no phone = can never register), duplicate phone is checked on the **last 9 digits** like `find_by_normalized_phone` (exact-string matching let "+998 90…" and "90…" become two people), duplicate name case-insensitively, a Trello account already linked to someone is refused, a brigadier needs a department (a worker may be department-less since 2026-12-07). The insert runs in one transaction with the create-path of `sync_brigade_links` (brigadier → adopts the department's brigadier-less brigade or creates "{Department} — {Name}", brigade-less workers there join it; worker → the department's only brigade, or the one picked). `next_payment_date` is set by hand (Python model default, not a DB default). The Trello field is a picker of the Nazorat Trello board's members (`GET /api/employees/trello-members`, board found like the bot's `_resolve_board_id`, 5-min cache), already-linked members shown disabled with who holds them; free text only if Trello is unreachable. The old Gmail branch was dropped (nothing reads `employees.gmail`). «Yangi bo'lim» next to the department select (only with `settings.manage`) opens Sozlamalar's own `DeptDialog` (exported from `Settings.jsx`) and selects the created department; the outer dialog's `onClose` ignores the inner dialog's `close` (React bubbles it). **Lavozimlar (2026-12-09, user: "yangi rol qo'sha olishi kerak"):** a new *role type* would need code, so a "lavozim" is a name + which of the 6 roles it works like (`web_titles` / `web_employee_titles`, migration `d2a8f4c6b913`, web-only — the bots never see it; `employees.role` is set to the base role). The add/edit form shows titles next to the 6 role cards plus «Lavozim qo'shish» (`settings.manage`); Sozlamalar has a «Lavozimlar» tab (delete = staff keep their role). Server checks the title's role equals the posted role (`titles.js` `titleError`, `tests/test_titles.js`). On edit the title is written by web after the bot saves the other fields. Shown via `lib.js` `roleName()` (Xodimlar, Xodim sahifasi, Bo'limlar); audit field `title`, and role changes now read «Rol:» ("Lavozim" means the title). **QA note:** the local server talks to the prod DB — test writes only inside `BEGIN … ROLLBACK`.
- A Telegram Mini App now exists (`bot/miniapp/`) — see the dedicated "Mini App" section below. This supersedes the earlier "no Mini App, deliberate choice" stance, and has since gone further: the bot is now **Mini-App-only** for every operational role — chat commands/inline keyboards for admin/worker/brigadier/seller flows were removed entirely, not kept as a parallel interface.
- Routes live under `/api/*` (`web/src/routes/`), each protected by the `requireAuth` middleware from `auth.js`.
- **4-modul, "Barcha botlar" panel (2026-12-02, user: extend this panel, same shared password; view + manage):** since 2026-12-06 everything lives in `analytics.js` (above; `control.js` was deleted once its last list moved there); `SOURCE_SQL` = ball source by `kpi_logs.reason` prefix `Checklist:` / `Vazifa:` / else Trello. **Read-only on purpose**: `safe()` returns `null` on a missing table (`42P01`), since `vazifa_*`/`checklist_*` belong to other repos and `packing_*` may not be migrated yet. **Manage actions go through the bots' Python services, never re-written in JS** (even "deactivate employee" runs `sync_brigade_links`, vazifa penalty cancel recomputes `next_payment_date`). Built so far (2026-12-07): Trello bot employee edit + deactivate/reactivate — `web/src/routes/manage.js` (`/api/manage/employees/:id[/active]`) calls `bot/miniapp/internal.py` (`/api/internal/*`, the admin Mini App's own `employee_detail`/`update_employee` handlers + an idempotent `set_active`, run as a synthetic ADMIN; mebel employees/departments 403). Key = `HMAC-SHA256(WEB_SESSION_SECRET, "melores-internal-api")` — that secret is already identical on both Railway services; bot URL = `BOT_INTERNAL_URL` or Railway's `RAILWAY_SERVICE_TRELLO_BOT_URL`, so **locally the manage calls 503** (local QA can't write through the prod bot). The web side sends only changed fields (`editFields()`, pinned in `test_employee_add.js`) and pre-checks last-9-digit phone / Trello-already-linked conflicts (the bot only checks exact phone). Pinned by `bot/tests/test_internal_api.py` (auth + mebel guard sabotage-verified). **Penalty cancel (2026-12-07)** uses the same pattern in the other two repos: `POST /api/manage/vazifa/penalties/:id/cancel` → Vazifa bot `/api/internal/penalties/{id}/cancel`, `POST /api/manage/checklist/days/:id/cancel` → Checklist bot `/api/internal/days/{id}/cancel-penalty` — each is that bot's own Mini App cancel handler (kpi_logs row deleted, `next_payment_date` recomputed, employee DM), run as a synthetic "Web panel" admin. Their key is HMAC-SHA256(**DATABASE_URL**, "melores-internal-api") — WEB_SESSION_SECRET isn't set there, DATABASE_URL is identical on all four services and whoever holds it can already write the DB, so no new Railway variable was needed. URLs: `RAILWAY_SERVICE_VAZIFA_BOT_URL` / `RAILWAY_SERVICE_CHECKLIST_BOT_URL` (override `VAZIFA_INTERNAL_URL` / `CHECKLIST_INTERNAL_URL`); the bot table is `BOTS` in `manage.js`. UI: `components/CancelPenalty.jsx` (two-step confirm) inside `TaskDialog` (per-penalty list) and `AnswersDialog` (per day — cells carry `day_id`/`penalty`/`cancelled`), so it also works from Xodim sahifasi. Pinned by `tests/test_internal.py` in both repos (sabotage-verified). **Sozlamalar `#/settings` (2026-12-09, user: "rahbar va adminda web da 100% huquq", part 1 = Trello bot)** — right `settings.manage`; `web/src/routes/settings.js` reads directly (`GET /api/settings/trello`: Nazorat Trello departments with staff count, penalty rules without mebel ones, `app_settings`, reminders) and writes only through `bot/miniapp/internal.py`: `POST /departments[/{id}]` (own `department_fields()` — only name, `default_sla_hours` 1..8760, `trello_label`, `trello_start_list`, `telegram_chat_id`, `trello_list_id`, `factory_name`, `silent_penalty`, `is_hidden`; `module` forced to Nazorat Trello; duplicate name/label/start-list refused), `DELETE /departments/{id}`, `POST /settings`, `POST/PUT/DELETE /reminders[/{index}]`, `POST/DELETE /penalty-rules[/{id}]` — the last ones are the admin Mini App's own handlers (cache refresh, job re-schedule, open-top-row guard). The internal middleware 403s any mebel employee/department/rule, also a `department_id` in the body. Web sends only changed fields (`changed()`), checks a reminder index still holds the same time before PUT/DELETE (`sameReminder`, else 409 — the list is index-addressed), translates the bot's terse 409 texts (`plainError`), and audits each write as `settings.edit` with a before/after diff. Legacy chain fields (next department, fork, join, quota SLAs, block, auto-resume, stop target) are deliberately **not** on the web — orders are Trello-only; they stay in the Mini App. Tests: `web/tests/test_settings.js`, `test_access.js`, `test_csv.mjs`, `bot/tests/test_internal_api.py` (sabotage-verified). **Vazifa bot from the panel (same day, part 2)** — right `vazifa.manage` (new task + controls) and `settings.manage` (its settings and groups, "Vazifa bot" tab of Sozlamalar); `web/src/routes/vazifa.js` → Vazifa bot `panel.py` → `actions.py`, the very functions its chat buttons now call (that repo moved the chat handlers' core there; its chat-flow tests stayed green and caught every sabotage). Vazifalar page: «Yangi vazifa» dialog (`pages/VazifaManage.jsx`: department/person list = the bot's own "Kimga?" picker, deadline typed as **Tashkent** time and sent with `+05:00`, ball/sum from the bot's fixed choices, optional file ≤10 MB that the bot first sends to the giver's own chat and then copies to the worker) and a «Boshqarish» block in `TaskDialog` (approve/send back for review, deadline, reassign, cancel). The task is given **in the name of the login's linked employee** (`req.user.employee_id` → `actor_id`; unlinked login, incl. backup admin → 409), «Barchaga» only with full rights (as in the bot). Only `/api/vazifa/tasks` accepts a 15 MB JSON body, parsed after auth (`server.js` `BIG_JSON_PATH`; elsewhere 100 kB → 413). Audit `vazifa.create` / `vazifa.control`. **Checklist bot from the panel (same day, part 3)** — right `checklist.manage` (questions) and `settings.manage` (its settings, rahbarlar, nazoratchilar — "Checklist bot" tab of Sozlamalar); `web/src/routes/checklist.js` reads questions straight from `checklist_questions` (`is_active AND until_day IS NULL` = the ones still asked daily, i.e. exactly what the bot lets you edit) and writes only through the Checklist bot's `/api/internal/*` aliases of its own Mini App handlers (questions add/edit/delete/up, viewers, leaders, settings — the bot decides the start day, ends a sent question and starts a new one on edit, re-schedules jobs, 409s schedule edits while answers are awaited). UI: `pages/ChecklistManage.jsx` — «Har kungi savollar» block on the Checklist page and `ChecklistSettingsTab`. Settings/viewers send only changes (`settingChanges`/`listDiff`, `tests/test_checklist_manage.js`). Audit `checklist.question`, `settings.edit` with `bot: 'checklist'`. **Qo'lda ball (same day, user: no DM, no `next_payment_date` shift, add AND edit, admin/rahbar only)** — `POST /api/manage/ball` / `PUT /api/manage/ball/:id` (`manage.js`, pure rules in `src/ball.js`, `tests/test_ball.js`); route right `'full'` — not a page/action, so it can never be granted to a login (`test_access.js`). Web writes `kpi_logs` directly (no bot call: nothing else to recompute, by the user's choice): new rows are `"Qo'lda: sabab"` → 4th source `manual` in `SOURCE_SQL` (chart colour `--s-manual`, validated adjacent-pairs both modes); an edit appends `" · Qo'lda o'zgartirildi: −3 → −1 (sabab)"` to the reason (prefix kept), `0` deletes the row, write is guarded by `WHERE score/reason = what was read`. **Vazifa/Checklist rows are refused (409)** — their bots own them (`vazifa_penalties.kpi_log_id` is re-synced, `checklist_days.kpi_log_id`), use their «Jarimani bekor qilish». UI: Xodim sahifasi «Ball tarixi» — «Ball qo'shish» + pencil per row (`pages/BallManage.jsx`); audit `ball.add` / `ball.edit`. **«Nega?» izohi (2026-12-14, user: "tushunarli, telefonda joy olmasin"):** `kpi_logs`da vazifaga havola yo'q, shuning uchun Ball tarixi sababi matndan o'qiladi — sof `lib.js` `explainBall(log, ctx)` (`tests/test_ball_explain.mjs`, sabotage-verified): Trello kech/erta, Checklist, Vazifa, qo'lda, brigadir ulushi, «tuzatildi … avval» → qisqa sarlavha + bitta qator, `<details>` ochilsa kunlar bo'yicha bo'lish («1–2-kun, har kuni −1 · 3-kun −3 · 4-kun (5 soat) −0,63 = −5,63»). Bo'lish faqat jadval (`ball_rules` = `penalty_rules` umumiy + bo'limniki, `plus_ball_*` — `employeeDetail` qaytaradi) bilan qayta hisob saqlangan ballga AYNAN teng chiqsa ko'rsatiladi (eski avgust mebel yozuvlari — yo'q). Bot sabab matnini o'zgartirsa — regexlarni ham. Mening sahifamda ham shu.

### Mini App (`bot/miniapp/`) — the only operational UI now; chat is just the front door

A Telegram Mini App (WebView opened from an inline `web_app` button, `keyboards/miniapp_kb.build_miniapp_button()`, or the persistent Menu Button set in `main.py`) is now the **sole** interface for all six roles — every admin/worker/brigadier/seller flow that used to have a chat command or inline keyboard has been ported here and the old `handlers/admin/`, `handlers/worker/`, `handlers/brigadier/`, `handlers/sales/` directories (and their `states/*.py`/`keyboards/*_kb.py` support files) were deleted. Chat now only handles `/start` (registration + Mini App button) and `/mijoz` (client self-linking — clients aren't employees and can't open the Mini App); any other message gets a `StateFilter(None)` catch-all in `handlers/common/start.py` that just points at the Mini App button. Unlike `web/`, the Mini App is **not** a separate Node app: `bot/main.py` runs an `aiohttp.web` server (`miniapp/server.py`) *inside the same process* as the polling loop via `asyncio.gather()` — no new deploy target, no logic duplicated in a second language. Every endpoint calls the exact same `services/*.py` functions the old chat handlers used (`task_service`, `timer_service`, `penalty_service`, `employee_service`, `settings_service`, `sales_service`, `stats_service`) — the one deliberate exception to the "hand-duplicate in the other language" pattern `web/` established, chosen specifically because these are **write** paths with real side effects (Trello card moves, KPI penalties); duplicating that logic in JS was rejected as the highest-risk kind of divergence bug.

- **Auth**: Telegram WebApp `initData` (HMAC-SHA256, keyed by `SHA256(bot_token)` per Telegram's own spec) verified in `miniapp/auth.py`'s `auth_middleware`, sent by the frontend as an `X-Telegram-Init-Data` header on every `fetch()` (never as a URL param — Telegram doesn't append anything to the WebApp URL itself, the frontend reads `Telegram.WebApp.initData` client-side). Resolves to an `Employee` via `telegram_id` — the only identity check left in the system now that chat-side `RoleAccessMiddleware` is gone. Role-gating is done at the **sub-app** level, not per-handler decorators: `/api/miniapp/admin`, `/brigadier`, `/seller` are separate nested `aiohttp.web.Application`s each with their own `role_middleware(...)`, mounted under the parent `api_app` (which only requires "is an active employee") — `request["employee"]` set by the parent's `auth_middleware` propagates through to sub-app middlewares since it's the same `Request` object. `common`/`worker` routes carry no role gate — worker actions rely on task *assignment*, not role.
- **Module isolation is per-endpoint code too, and it is a *product* requirement, not a nicety** (added 2026-08-01 after the user reported mebel employees showing up inside Nazorat Trello). The two modules share one database but are two separate companies: an employee, department, brigade, task or stat belonging to one must never appear in the other. The mechanism is a single `X-Module` request header — `app.js`'s `api()` attaches `nav.module` to every `fetch()`, and `miniapp/util.py` turns it into a filter: `current_module(request)` (the raw string, for service calls like `stats_service.get_monthly_stats(module=...)`) and `module_scope(request, session)` → the set of `department_id`s in that module, applied via `in_module(scope, department_id)`. Rules that matter: **no header → no filter** (so jobs/scripts/`_smoke_*` callers are unaffected), an **unknown** module name yields an empty scope (a typo'd header hides everything rather than showing everything), and a row whose `department_id` is `NULL` — a department-less admin/supervisor — belongs to *neither* module and therefore shows in **both**, mirroring `_department_scope_ok()`'s "department-less SUPERVISOR is global" convention. `MISC` tasks have no department at all (`create_misc_task` never sets one), so `GET /admin/misctasks` scopes them by their **assignees'** departments instead. Filtered so far: `/departments`, `/employees`, `/brigades`, `/misctasks`, `/pending-setup`, `/reassign-candidates`, `/pending-claims`, `/dashboard`, `/stats`, `/stats/export`, `/penalty-rules` (global `department_id IS NULL` rows deliberately show in **both** modules — they are the shared fallback). **Any new list endpoint needs this filter** — the failure mode is silent and user-visible, not an error. Deliberately *not* module-filtered: `jobs/report_job.py`'s scheduled report (no request context; it only drops employees of a *disabled* module, via `stats_service._active_employees_in_enabled_modules()`), and the SPEC.md §11 endpoints (`/stats/funnel`, `/bottlenecks`, `/stops`, `/stopped-orders`), which already take an explicit `?module=` query param. Pinned by `bot/tests/test_module_isolation.py` (sabotage-verified).
- **Resource-ownership checks are per-endpoint code, NOT automatic** — `auth_middleware`/`role_middleware` only prove "this is a real, active employee of role X"; they say nothing about whether the caller owns the specific `task_id`/`lead_id`/`employee_id` in the URL. A real-DB audit (2026-07-22) found several endpoints that skipped this and let any authenticated caller act on any other employee's records — since fixed, and now the required pattern for every new endpoint that takes a resource id: `miniapp/api/worker.py`'s `_is_assigned(task_id, employee_id)` gates `start`/`stop`/`resume`/`finish`/task-detail (a `common`/`worker` route reachable by any role, so the task-assignment check *is* the only authorization); `miniapp/api/brigadier.py`'s `_employee_in_scope()` restricts `/members/{employee_id}/...` to the requester's own brigade (BRIGADIER) or department (SUPERVISOR), and `_resolve_brigade()`'s `brigade_id` query param is likewise clamped to the requester's own department, not taken at face value; `miniapp/api/seller.py`'s `_own_lead()` restricts `/leads/{lead_id}/...` to `lead.assigned_seller_id == employee.id`; `miniapp/api/admin.py`'s `_department_scope_ok()` (added 2026-07-22, same audit family) restricts SUPERVISOR to their own department across ~10 endpoints there (employee list/detail/edit/toggle-active, task create/activate/reassign, brigadier/brigade lookups) — ADMIN stays unrestricted, and a department-less SUPERVISOR (global) is also unrestricted, mirroring `_resolve_brigade()`'s convention. When adding a new endpoint under an id path param, ask "could a different employee of the same allowed role pass a different id here" — if yes, it needs one of these checks or a new one shaped like them. `services/timer_service.py`'s `stop_task`/`resume_task`/`finish_task` additionally re-check the assignment themselves (an optional `employee_id` param — `None` for non-employee callers like `daily_sync_job`'s Trello-archive auto-close) as defense-in-depth beneath the API-layer check; `start_task` deliberately does **not** get this, since its job is to *attach* employee_ids to a task, not gate on pre-existing assignment.
- **Getting the `Bot` instance inside a handler**: use `request.config_dict["bot"]`, **never** `request.app["bot"]`. `app["bot"] = bot` is only ever set on the root `aiohttp.web.Application`, and aiohttp's `add_subapp()` does **not** chain state to child apps (no automatic inheritance at any depth) — `request.app` returns whichever (sub-)app owns the matched route, so for `/admin`, `/brigadier`, `/seller` handlers (two levels of subapp nesting) `request.app["bot"]` raises `KeyError` even though it happens to work for `common`/`worker` routes (one level, and only because `notify_task_started` etc. wrap it in `try/except` — the equivalent unwrapped `bot = request.app["bot"]` in `stop_task`/`finish_task` would 500). `request.config_dict` is aiohttp's built-in `ChainMapProxy` across every ancestor app in `match_info.apps` and is the only reliable way to read root-level state from arbitrarily nested sub-apps — found and fixed via the `_smoke_*` real-DB verification workflow (see Commands section), not by inspection.
- **Frontend** (`miniapp/public/`, vanilla JS/CSS, no build step, no framework): reuses the web panel's validated design tokens as a **static copy** (`public/css/app.css` — bot can't import `web/`'s CSS across languages) since Telegram WebApp messages can't be styled any other way. Navigation is two layers: a persistent **bottom tab-bar** (`#tabbar`, `tabDefsForRole()`/`renderTabBar()` in `app.js`, rendered fresh after every screen change) picks the active section per role (Worker: Buyurtmalar/Vazifalar/Ball/Profil; Admin/Supervisor: Bosh sahifa/Statistika/Xodimlar/Profil, with Sozlamalar reachable from Profil rather than as its own tab; Brigadier: Brigada/Profil; Seller: Lidlarim/Profil), and within a section a JS-side push/pop stack (`nav.stack`) drives Telegram's native `BackButton` for drill-down screens (task detail, employee edit, etc.) — `switchTab()` resets the stack, `show()`/`goBack()` push/pop within it, and `replaceTop()` re-renders the current top-of-stack entry in place (same screen, fresh data) **without** growing or wiping the stack — use this, not `show()`, for "refresh this same screen after an action" (e.g. after a toggle/save that isn't navigating anywhere) and not `resetTo()` for "switch what this screen displays" (e.g. the new-task form's Order/Misc segmented control) unless the screen is genuinely a tab root with nothing below it to preserve — a 2026-07-22 audit found ~15 call sites conflating these three and either corrupting the back-stack (`resetTo()` from a non-root screen silently drops its ancestors) or pushing duplicate/self-referential entries (`goBack()` immediately followed by `show()` of the very screen `goBack()` already re-rendered, or `show()` of the screen already on top). The primary action per screen is always Telegram's native `MainButton` (never an in-page "submit" button) — `setMainButton()`/`hideMainButton()` wrap it. Real per-screen dynamic content (task titles, employee names, department names) is **not** translated — only UI chrome (labels, statuses, buttons) is, via `public/js/i18n.js`'s `uz`/`ru` dictionary, because those are free text an admin typed in, not strings this system owns a translation for.
- **The full visual redesign (2026-07-28 plan) is implemented in code** (2026-07-28) — the premium-minimal direction (plan doc since deleted) is live: indigo/violet accent tokens (`#4f3ff0` light / `#8676ff` dark) replaced the old olive-green palette across `app.css`'s `:root`/`@media`/`[data-theme]` blocks, the emoji glyphs in `app.js` were replaced with an inline SVG line-icon sprite (`index.html`'s `<symbol id="ic-*">` defs, drawn via a small `icon(name)` helper) — except `setMainButton()` labels, which stay plain-text emoji since Telegram's native button can't render HTML — and a motion layer (`applyStagger()`/`animateNumbers()` wired centrally into `renderCurrent()`, a sliding tab-bar pill, slide/fade screen transitions) was added, all gated behind `prefers-reduced-motion`. Verified so far only via a mocked local server + headless screenshots (light/dark, two roles) — **still needs a real Telegram WebView check on-device** before this note (and the plan doc) can be considered fully closed out.
- **Sign→colour for any score/ball goes through `scoreClass()` / `heroTone()` / `scoreSigned()` in `app.js` — never write the ternary inline.** These three helpers were introduced 2026-07-28 because every screen had hand-rolled its own and several were wrong in ways that misinform the user about money: `.chart-head .big` (the worker's own monthly total) had `color: var(--positive)` hardcoded in CSS, so a **negative** month rendered green; three `hero-tile` call sites used `>= 0 ? "positive" : ""`, so a negative score fell through to plain body text instead of red (and `0` was painted green); and `.member-top .score.neg` shared a CSS rule with `.zero`, painting a brigade member's negative score neutral grey. Rules now: `> 0` → `--positive`, `< 0` → `--critical`, `== 0` → `--ink-soft` (neutral, **not** green). `heroTone()` returns the `hero-tile`'s own `positive`/`critical` vocabulary (that class is also used for non-score counts like "completed this month", which is why it wasn't collapsed into `scoreClass`). An overdue deadline tile is `critical`, not `warn` — `warn` means "due within a day", overdue is a different state.
- **SUPERVISOR ("Nazoratchi" / sex nachalnigi) now has its own screen set, split out of the admin one** (2026-08-14, TZ §2/§3/§6.1). `tabDefsForRole()` used to return the *same* four tabs for `admin` and `supervisor`; `supervisor` is now its own branch — **Nazorat** (`screenSupervisorHome`), **Buyurtmalar** (`screenSupervisorOrders`), **Xodimlar** (`screenSupervisorTeam`), Profil. The home screen is TZ §6.1's "Nazorat doskasi" ("barcha yo'nalishlardan kechikkan va stop'dagi kartalar shu yerda jamlanadi"): overdue/stopped counters, the pending-claim queue inline, then the overdue+stopped orders. Deliberately **absent** vs. admin: Sozlamalar, xodim tahrirlash, penalty-rule editing, task creation (xodim **qo'shish** was opened 2026-11-14, user: Nazorat Trello only, roles `STAFF_ADDABLE_ROLES` = worker/brigadier/seller, Nazorat Trello departments only, a department-bound supervisor only into their own — enforced in `admin.create_employee`) — the controller watches and approves, per TZ §3 ("muddatlarni kuzatish"). No new role gate: these screens call the same `/admin/*` endpoints, already scoped by `_department_scope_ok()`. Three pieces are shared rather than duplicated — `claimCardsHtml()`/`bindClaimCards()` (also used by `screenPendingClaims`) and `orderRowHtml()`/`bindOrderRows()`. One new endpoint, `GET /admin/employees/{id}/score` (this month's KPI log for *another* employee — the ranking says who is underperforming, this says why); `GET /admin/orders` gained an `assignees` list. **TZ §7.1/§7.5 say the nazoratchi also creates tasks and presses Stop — deliberately not built**, since mebel orders only originate from Trello and Stop is claim-gated there; that part of TZ v2.1 predates the Trello-first rewrite. Ask before "restoring" it.
- **A department-less SUPERVISOR used to receive ZERO notifications** — fixed 2026-08-14, and it was live for the whole mebel rollout. Eight notification functions each hand-rolled `list_by_department(task.current_department_id)` + `role == SUPERVISOR`, so a supervisor with `department_id IS NULL` was never found, even though the rest of the system treats exactly that row as **global** (`_department_scope_ok()`'s convention). The only supervisor in production was stored that way, so none of TZ §7.2's four signals ("1 kun qoldi", "muddat o'tdi", "Stop bosildi", per-claim) ever reached them — everything was visible in the Mini App and silent in Telegram. All eight sites now call one `notification_service._add_supervisors(session, recipients, department_id)`, which matches the department **or** `department_id IS NULL`. Its `ponytail:` comment names the ceiling: a department-less supervisor gets **both** modules' signals (harmless today — Nazorat Trello has 0 tasks — and the fix if it stops being harmless is to give them a department, not to add a module column to `employees`). Pinned, sabotage-verified, by `tests/test_supervisor_notify.py`. **If you add a ninth notification, call the helper — don't re-copy the loop.**
- **The nazoratchi is a Fasad seh-only role, and gets a third-person copy of every worker-facing event** (2026-08-14, after the first on-device test). Two parts. (a) `_resolve_available_modules()` (`miniapp/api/common.py`) used to hand a department-less SUPERVISOR **both** modules, so they got the module chooser on launch and a "switch system" button in Profil — it now returns `[MEBEL]`, which also removes both UI affordances for free (the frontend gates them on `available_modules.length > 1`). Sozlamalar was likewise narrowed to `role === "admin"`. The same rule had to be repeated in the **employee list** (2026-08-14, reported from the device): `in_module()` treats a `department_id IS NULL` row as belonging to neither module and therefore shows it in **both**, which is right for ADMIN but wrong for a supervisor — the three department-less supervisors were showing up inside Nazorat Trello's Xodimlar tab. `miniapp/util.employee_in_module(scope, module, employee)` wraps `in_module()` with that one exception and is what `GET /admin/employees` now calls; `in_module()` itself is unchanged, so every other filtered endpoint keeps the old convention. Giving Nazorat Trello its own supervisor later means assigning them a `fasad_sex` **department** — that branch still works, and it also switches off this exception — not adding a module column. Note this is a UI-level restriction; `X-Module` is still whatever the client sends, and `_department_scope_ok()` still treats a department-less supervisor as global. (b) Events whose only recipient was the worker now also reach supervisors, **reworded in the third person** — a controller reading "Sizga yangi vazifa" learns nothing about who took it. `notify_task_started` → "{worker} — «{title}» ishini oldi … Muddat: … (3 kun)", `notify_penalty_applied` → "{worker}: -8 ball · sabab" (**both** penalty and bonus, unlike the `manager_id` chain which deliberately only forwards penalties), `notify_task_reassigned` → "old → new". The shared helper is `_supervisor_chat_ids(session, department_id, exclude)`; `exclude` is what keeps one person from getting two differently-worded messages for the same event when they are both supervisor and assignee/manager. **`notify_daily_reminder` is deliberately NOT forwarded** — it is a per-worker morning nag, so a supervisor would get one message per worker per reminder slot (~12/day here); if a daily digest is wanted, build one, don't forward this.
- **OBSERVER ("Kuzatuvchi") is a read-only supervisor** (2026-10-06, TZ §3 "faqat ko'rish"): same tabs as SUPERVISOR (`tabDefsForRole`) minus the claim approve/reject block; the `/admin` role gate includes OBSERVER but `miniapp/auth.observer_read_only_middleware` 403s every non-GET — except `POST /admin/employees` (2026-11-14, same limits as the supervisor's add). `_add_supervisors()` adds all observers for non-mebel departments and `notify_admins_report` includes them. Pinned in `test_miniapp_authz.py` / `test_supervisor_notify.py`.
- **Settings and employee edits are ADMIN-only writes** (2026-12-12 audit — a SUPERVISOR could `POST /admin/employees/{own id}` with `role=admin`): `miniapp/auth.admin_only_writes_middleware` 403s any non-GET by a non-ADMIN to `/admin/departments`, `/settings`, `/reminders`, `/penalty-rules`, `/employees/{id}` (adding an employee, `POST /admin/employees`, stays open as above). One Trello account can't be linked to two employees (409). Web panel mirror: `access.employeeDenied()` — a non-full login can't edit its own employee or touch/assign admin/rahbar.
- **An approved pause/resume claim notified nobody at all** — fixed 2026-08-14 with `notify_stage_paused()` / `notify_stage_resumed()`, called from `claim_service.approve_claim()` right after the timer mutation. In mebel, Stop is two-step (brigadier submits a claim → supervisor approves → only *then* does `timer_service.stop_task()` run), and the approval path sent nothing: the requester got "your request was approved" and the fact that the job had actually stopped reached no one else. These two deliberately do **not** reuse `notify_task_stopped()`, which also writes to the worker, the assigned sellers and the sex group — that would widen the frozen module's message volume; they are supervisor-only, third person, and drop the actor from the recipient list so the approving supervisor doesn't get their own decision back. `overdue_watch_job`'s auto-resume phase is deliberately left alone: `stopped_auto_resume_after_hours` is NULL on all three mebel departments, so it never fires there (checked against the DB).
- **TZ §7.2's "Bosqich yakunlandi → Nazoratchi" was the one row of that table never implemented** — added 2026-08-14 as `notification_service.notify_stage_completed()`. It is called from `penalty_service.finalize_task_and_apply_penalty()` (which covers mebel's Trello-driven auto-close, `daily_sync_job`'s archive-close, and claim approval) **and** separately from `miniapp/api/worker.py`'s fasad_sex finish, which computes KPI itself rather than going through that wrapper — the same split, and the same reason, as `notify_kpi_logs`. ORDER only: a MISC task has no department and no chain, so "stage" is meaningless there.
- **Splash animation on every launch**: `index.html` includes a `#melores-splash` overlay (`css/splash.css`/`js/splash.js`, added 2026-07-29) that plays a brand rotor/logo assembly animation once per app open, before any role/module content shows — shared across every role and both modules since it lives at the single entry point, not per-screen. `js/app.js`'s `bootstrap()` wraps the real boot logic (renamed `_bootstrap()`) in `Promise.all([_bootstrap(), splash.ready])` so the splash never cuts the animation short on a fast network, and never outlives a slow one — `splash.hide()` only fires once both are done.
- **Language preference**: `employees.language` (`a1c9f3e7d502` migration, default `'uz'`) — set from the Mini App's own Profile screen (`POST /me/language`), not from the chat (no bot command sets it). Switching it re-renders the *entire* app in that language, not just the Profile screen.
- **Long/growing list screens use a category-then-drill-down pattern, not one flat list**: `screenEmployees()`/`screenFullStats()` (`miniapp/public/js/app.js`) each show a short set of role-based `nav-card`s with counts (worker/brigadier/etc.) rather than every row at once — tapping one opens `screenEmployeesByRole(role)`/`screenStatsByRole(role)`, which re-fetches the same endpoint and filters client-side (cheap at this org's scale; a `ponytail:` comment on the employees version flags server-side filtering as the upgrade path if headcount reaches the thousands). Follow this for any new admin-facing list that could grow past a couple dozen rows, rather than dumping everything into one scrollable screen.
- **New task creation is misc-only in both modules** (since 2026-10-06): orders come only from Trello, so `screenNewTaskForm()` always renders the misc form (`trelloOnly`) and `POST /admin/tasks` 409s for any department. The Order/Misc segmented-control code is still there, just never shown.
- **Admin home surfaces two queue-style alerts inline** rather than requiring a push-notification tap: `screenAdminHome()` fetches `GET /admin/pending-setup` and `GET /admin/reassign-candidates` alongside the dashboard and renders an `.alert-card` for each non-empty queue (the same lists the old "Sozlash"/"Ko'rib chiqish" notification buttons used to open) — `notification_service.notify_stage_pending_setup`/`notify_reassignment_candidate` still push a heads-up DM, but plain-text now (no `reply_markup`), pointing at the Mini App section instead of an inline button. `notify_task_started` (the "you've been assigned" DM) is the one notification that **does** still attach a button — a `keyboards.miniapp_kb.build_miniapp_button()` inline keyboard — since that message is the primary way a brigadier/worker learns to open the app at all; don't assume all notifications follow the plain-text-only pattern.
- **A blocked bot is now escalated, not just logged** (2026-08-04, TZ 5.6): `_send()` catching `TelegramForbiddenError` calls `_report_blocked()`, which tells the employee's `manager_id` and every ADMIN that notifications are not reaching that person. Three things keep it from becoming a storm: an in-process `_blocked_reported` set (one alert per employee per bot run), `report_block=False` on the alert sends themselves (so admins who also blocked the bot don't cascade), and a `_is_mebel()` guard — the channel is a Nazorat Trello requirement and must not add new traffic to the frozen module. Telegram cannot report a *muted* chat at all, so blocking is the only part of §5.6 that is enforceable in code. Pinned by `tests/test_blocked_notify.py`.
- **Deploy note**: `config.settings.port` (env `PORT`, default `8080`) is the Mini App's listen port; `config.settings.miniapp_base_url` (env `MINIAPP_BASE_URL`) must be a public HTTPS URL for the `web_app` button / `bot.set_chat_menu_button()` call in `main.py` to activate at all — both are skipped silently (not an error) when unset, so the bot keeps polling fine in local dev with no public domain (just with a dead Mini App button). **Deployed and live** on the bot's Railway service (public domain enabled, `MINIAPP_BASE_URL` set) — the same always-on service that already ran the polling loop, not a new one; the user deploys via Railway's GitHub auto-deploy (push to `origin/main`), not via Railway CLI from this session.
- **`aiohttp`'s `add_static` does not serve `index.html` for the bare `/` request** — it treats `/` as a directory listing and 403s when `show_index=False` (which this app always sets). Telegram always opens a Mini App at `/`, so this hit every single launch until `server.py` added an explicit `app.router.add_get("/", _index)` *before* the `add_static` call. If you add more static-serving paths, remember plain `add_static` alone never covers the root of that path.

### Exceptions

Each service module defines its own exception classes (`TaskNotFoundError`, `InvalidTaskStateError`, `DepartmentNotConfiguredError`, `PenaltyRuleNotConfiguredError`, etc.) rather than sharing a common hierarchy. Handlers catch these by name and translate to user-facing Uzbek text; anything unexpected falls through to a generic `except Exception` + `logger.exception` + generic error message, so a bug never silently fails a Telegram interaction.

### Remaining chat FSM conventions

Only two `StatesGroup`s are left (`states/registration_states.py`, `states/client_states.py`) since every other multi-step flow moved into the Mini App's REST endpoints (no FSM there — each screen just does a fetch). `handlers/common/start.py`'s `StateFilter(None)` catch-all means any new chat `StatesGroup` **must** get its state-specific handlers registered before that catch-all would otherwise intercept free-text input meant for the new flow — mirror the existing `RegistrationStates`/`ClientLinkStates` pattern (state-specific handler in its own router, checked in `main.py`'s router-inclusion order) rather than adding raw `@router.message()` handlers with no state filter. This ordering rule bit a real feature once already: adding the (since-removed) `handlers/common/daily_report.py` without re-checking `main.py`'s router list left `common_start_router`'s catch-all registered *before* `common_client_link_router`, silently swallowing every `/mijoz` message from a fresh/idle user — found and fixed (2026-07-24) only by tracing aiogram's actual dispatch order, not by inspection. Re-verify this order any time a router is added or reordered.

- **The daily photo/video report feature (Fasad sex Phase 8) was fully removed from the code on 2026-07-31** at the user's request ("kunlik rasm/video umuman kerak emas"), so `/start` and `/mijoz` are now the *only* two chat flows. It used to be a third chat-only exception with a deliberately non-FSM, state-independent `F.photo | F.video` filter (a job has no `Dispatcher`/FSM-storage access, so it couldn't set chat state before prompting). That pattern is gone along with `handlers/common/daily_report.py`, `jobs/daily_report_job.py`, `services/daily_report_service.py`, and the submission model/repo. Removal was safe because the feature had **never been used in production** (0 submission rows, 0 employees flagged). Like the 8.6 removal below, it was **code-only**: `daily_report_submissions` plus the `employees.daily_report_required` / `app_settings.daily_report_time` columns still exist in the DB (both have a `server_default`, which is why dropping them from the models is safe) — dropping them needs a separate, explicitly-requested migration. If a genuinely stateful multi-step chat flow is ever needed, use the `RegistrationStates`/`ClientLinkStates` FSM approach, not the removed filter pattern.

- **Registration/client-linking is phone-verified via Telegram's own contact-share button, not typed text** (changed 2026-07-22, `services/registration_service.py`/`client_service.py`): both `waiting_for_contact` states only accept a `message.contact` (a `KeyboardButton(request_contact=True)`), never free-typed input — a plain-text message in that state gets re-prompted, it's never treated as a name or phone number. This replaced an earlier ism/typed-phone flow that let anyone claim a coworker's identity by typing their name. The handler also checks `message.contact.user_id == message.from_user.id` — some Telegram clients let a user attach a *different* contact card from their address book, so this rejects sharing someone else's number. Matching against the DB uses `EmployeeRepository`/`ClientRepository`'s `find_by_normalized_phone()` (via `utils/formatters.normalize_phone()`, last-9-digits comparison) rather than an exact string match, since admins type phone numbers in inconsistent formats (`+998...`/`998...`/spaced) when creating the record.

- Timezone: Tashkent is fixed UTC+5 (no DST) — hardcoded as `TASHKENT_TZ` in `utils/formatters.py`. Mini App deadlines are picked via `<input type="datetime-local">` and converted client-side (`app.js`) before being sent as ISO 8601 UTC; chat's old `DD.MM.YYYY HH:MM` local-time parsing is gone along with the handlers that did it.
- Worker task/score views (`GET /tasks`, `/misctasks`, `/score` in `miniapp/api/worker.py`) are split by `TaskType` the same way the old `/tasks`/`/misctasks`/`/myscore` commands were — `ORDER` and `MISC` never merge in one list, and score uses `penalty_service.month_bounds()` + `KpiLogRepository.list_by_employee_in_range()`, newest-first.

### Production task lifecycle (the core domain model)

A `tasks` row is either `task_type=order` (backed by a real Trello card) or `task_type=misc` (a Trello-free ad-hoc assignment, `trello_card_id` always NULL). Orders move through a **chain of departments** (mebel is `Shpon → Shkurka → Kraska`), each hop being its own `tasks` row:

- `departments.next_department_id` (self-FK) defines the standard pipeline; `NULL` = final stage.
- `tasks.previous_task_id` (self-FK) chains a stage back to its predecessor; multiple stage-rows share the same `trello_card_id` (not unique — only *one* non-`COMPLETED` row per card is "current" at a time, an app-level invariant, not a DB constraint).
- Finishing a stage (`timer_service.finish_task`) is deliberately **not** where stage-advancement happens — `task_service.advance_task_stage()` is called separately, only from the worker's "Yakunlash" handler, never from `finish_task` itself or from `daily_sync_job`'s Trello-archive-triggered auto-close path (archiving a card means the *whole order* terminated, not "advance to next stage" — conflating these two was a real bug caught during development).
- A new stage starts life as `status=PENDING_SETUP`, waiting on **two** things: a deadline and an assignee. Which of those the system fills in itself depends on the module:
  - **mebel** — neither. `deadline` stays `NULL` until a supervisor/admin enters it (`activate_pending_stage`). (In practice mebel ORDERs no longer go through `PENDING_SETUP` at all — `sync_trello_card_stage` creates them directly `ACTIVE` with the deadline read off the Trello card.)
  - **fasad_sex** — the **deadline is pre-computed** from `departments.default_sla_hours` at the moment the order enters the stage (`task_service.resolve_stage_deadline()`, SPEC.md §5.1), so the clock runs from the real hand-off, not from whenever a supervisor got around to tapping the button. The stage still sits in `PENDING_SETUP` because the *assignee* is still missing; `activate_pending_stage(deadline=None)` keeps the pre-computed value. 20 of the 23 `fasad_sex` departments have real SLA hours set (the other three are terminal/"no deadline" stages), so this is the live path, not a dormant feature.
  `jobs/daily_sync_job.py` excludes `PENDING_SETUP` rows from its open-tasks scan in both modules.
- **A live deadline can be rewritten by hand, but only for `fasad_sex`** (added 2026-08-04, TZ 2.3). Before that, `tasks.deadline` was only ever written at creation, at `activate_pending_stage`, and by the Stop/Resume shift — a running order's deadline could not be changed at all. `POST /admin/tasks/{id}/deadline` (`miniapp/api/admin.py`) is now the one path that does it, and it deliberately accepts a datetime **in the past** (the TZ asks for "ortga ham"). Three side effects that are easy to miss: it clears `day_left_notified_at`/`last_overdue_reminder_at` (otherwise pushing a deadline forward means the "muddat yaqin" warning never fires again), it flips `OVERDUE`→`ACTIVE` when the new deadline is in the future, and it pushes the new `due` to the Trello card (`TrelloClient.set_card_due`, secondary effect). It 409s for mebel — that module re-reads the deadline off Trello every 5 minutes, so a DB-side edit would be silently overwritten. Since `deadline` is what KPI scoring is computed from, the change is `logger.info`-logged with the actor's `employee_id` (there is no audit table), and `notification_service.notify_deadline_changed()` tells the assignees, their brigadier and the department SUPERVISOR.
- **Urgency is togglable after creation too** (same date, TZ 2.6): `POST /admin/tasks/{id}/urgent` sets `tasks.is_urgent` on the current stage row and, when the department has `sla_urgent_hours`, recomputes `deadline = now + that`. Clearing the flag deliberately leaves the deadline alone (re-lengthening it would un-do work already done under the short clock). The flag propagates forward on its own via `_spawn_pending_stage()`.
- Both of the above are reachable from **`GET /admin/orders`** → `screenAdminOrders`/`screenAdminOrderDetail` in `app.js` — a plain list of open ORDER rows in the current module. It exists because there was previously *no* admin-facing screen showing a running order at all, only the "pending setup" and "reassign" queues.
- Trello card membership and the "Bosqichlar" checklist track the same chain: `task_service.create_task()` adds assigned employees as real card members (via `employees.trello_member_id`, resolved once at employee-creation time) and creates one checklist item per department in the chain; `advance_task_stage()` checks off the just-finished department and drops its employees from the card; `activate_pending_stage()` re-adds the new stage's employees. All of this is a secondary effect (logged on failure, never blocks the primary DB write).
- **Assignment is two-stage, not direct-to-worker**: `create_task()`/`activate_pending_stage()` are still generic (`employee_ids: list[int]`), but the Mini App now always calls them with a **single** id — the department's brigadier (picked via `GET /admin/departments/{id}/brigadiers`, `miniapp/api/admin.py`), never a worker directly. The brigadier is therefore the sole `task_assignments` row and the deadline clock runs against them. `notify_task_started` pings the brigadier to open the Mini App; there they see the task in their "🆕 Yangi ish" queue (`GET /brigadier/pending-delegation`) and call `POST /brigadier/tasks/{id}/delegate` (`task_service.delegate_task()`) to hand it to specific worker(s) from **their own brigade only** (`EmployeeRepository.list_by_brigade`, enforced in `miniapp/api/brigadier.py` before the service call) — this fully replaces the brigadier's `task_assignments` row with the chosen worker(s), the same "no partial/co-assignment, full handoff" rule `reassign_task_brigade()` already used. `notify_task_started` fires again for the newly-assigned worker(s). The brigadier keeps earning their `brigade_share_ratio` KPI cut regardless (`penalty_service` derives it from `brigades.brigadier_id`, not from `task_assignments` membership). Because a brigadier's own `employees.brigade_id` is set to the very brigade they lead (see the circular-FK gotcha below), `stats_service.get_brigade_monthly_stats()` returns the brigadier alongside their workers in one list — `miniapp/api/brigadier.py`'s `/brigade` endpoint doesn't separate them, so the Mini App frontend (`screenBrigadierHome()`) splits the brigadier's own record out by `employee_id` to show it as a distinct score tile rather than one more member-card.
- **Who gets scored is "the workers, or failing that the brigadier" — never nobody.** `penalty_service._write_scores_for_employees()` picks the responsible party in two steps: if the assignee set contains any `Role.WORKER` they are scored (plus the 8.4-band brigade share to their brigadier, as before); if it contains **no** worker, the `Role.BRIGADIER` assignees are scored the **full** amount with no share on top. Before 2026-07-28 the second case wrote nothing at all, which mattered because *every* mebel stage starts brigadier-only (`sync_trello_card_stage` assigns the brigadier) — so a brigadier who simply never added a worker to the Trello card put the task permanently outside the KPI system, for themselves and everyone else. Roles other than WORKER/BRIGADIER are never scored in either branch. Two guards keep double-penalising impossible: the share step is skipped for non-WORKER, and `_apply_brigade_share_for_worker` already returns `None` when `brigade.brigadier_id == worker.id`. `bot/tests/test_penalty_responsible.py` pins all of this (plain `python tests/test_penalty_responsible.py` — no pytest, no DB, fake repos).
- **Only `task_service.ASSIGNABLE_ROLES` (WORKER, BRIGADIER) can become a task assignee from a Trello card** — both `sync_trello_card_stage()` and `trello_ingest_job`'s steady-state member-diff filter on it. Without the filter, any active employee with a `trello_member_id` who happened to be a card member became the assignee; a real ADMIN account had done exactly that on production task #129, and since admins are never scored, that task sat silently outside the KPI system. Being on a Trello card is not the same as being assigned the work.
- **Writing a KPI log and telling the employee about it are two different things — `penalty_service.notify_kpi_logs(bot, kpi_logs)` is the single helper that does the second, and every path that writes KPI logs must call it.** Added 2026-07-28 after a real bug: KPI scores were being written correctly but two of the four paths never notified anyone, so workers were penalized silently. The paths and how they get it: `finalize_task_and_apply_penalty()` (the "finish + penalty + notify + swallow-and-log every failure mode" wrapper — used by `daily_sync_job`, `trello_ingest_job`, and now `claim_service.approve_claim`) calls it internally; `miniapp/api/worker.py`'s fasad_sex finish calls it directly after `calculate_and_apply_task_penalty()`; `task_service.reassign_task_brigade(..., bot=...)` calls it for the 8.3-band immediate old-brigade penalty. **`calculate_and_apply_task_penalty()` and `apply_penalty_for_employees()` never notify on their own** — they have no `Bot` handle by design, so calling either one directly means you own the notification. `notify_kpi_logs` no-ops silently on `bot=None` (seed/smoke scripts).
- **`claim_service.approve_claim` routes FINISH through `finalize_task_and_apply_penalty(bot, ..., finished_at=claimed_at, employee_id=...)`, not through `finish_task` + `calculate_and_apply_task_penalty` by hand** (changed 2026-07-28). Doing it by hand had two real consequences: the worker was never told their ball changed, and a `PenaltyRuleNotConfiguredError` (lateness past the last bracket) propagated out of the endpoint as a 500 *after* the task was already `COMPLETED` — leaving the claim `PENDING` forever, invisible to both the review queue (which filters out COMPLETED tasks) and the stale-claim reminder job (same filter). The wrapper swallows-and-logs all three failure modes, so approval always resolves the claim. `employee_id` is threaded through so `finish_task`'s defense-in-depth assignment check isn't lost.
- **`stats_service.KPI_ROLES = (WORKER, BRIGADIER)`** (added 2026-07-22) is the "who actually earns KPI" list used to filter `get_monthly_stats()`'s results for anything KPI-facing — the dashboard's `avg_score`/`top_performer` tiles and the full `/admin/stats` ranking (`miniapp/api/admin.py`) both filter through it. `get_monthly_stats()` itself stays **unfiltered** (all active employees, any role) because it also backs the dashboard's plain "faol xodim" headcount tile, which should include admins/sellers/etc. — don't add a role filter inside `get_monthly_stats()` itself, filter at the call site with `KPI_ROLES` instead, or you'll silently shrink that headcount tile too.
- `jobs/overdue_watch_job.py` runs hourly (alongside `daily_sync_job.py`'s daily Trello-label sync) and owns **six** independent phases, each wrapped in its own `try/except` so one failure can't stop the rest: (1) the deadline-approaching warning — window is `app_settings.deadline_warning_hours` for `fasad_sex`, a fixed 24h for mebel; (2) flipping tasks past their deadline to `OVERDUE`; (3) repeat overdue reminders every `overdue_repeat_hours` (`fasad_sex` only); (4) signaling tasks overdue by 48h+ for manual brigade reassignment, for departments with `auto_reassign_after_48h=True`; (5) auto-resuming `STOPPED` stages whose department sets `stopped_auto_resume_after_hours`; (6) stale-claim escalation at +2h/+6h/+24h (mebel only). If you add a phase, register it in `run()` with the same swallow-and-log shape and extend the summary log line. The actual brigade swap is always a human decision (Mini App's "🔁 Ko'rib chiqish kutilmoqda" queue, `miniapp/api/admin.py`'s `reassign_task` → `task_service.reassign_task_brigade()`), which penalizes the old brigade immediately and stamps `tasks.reassigned_at` so the eventual completion penalty is computed from that timestamp instead of the original `deadline` (no double-penalizing the new brigade for time it didn't own).
- **Stop/Finish are available for `OVERDUE` tasks, not just `ACTIVE`** (fixed 2026-07-27, a real gap — a worker had no way to act on a task once it flipped to `OVERDUE`): `timer_service.stop_task()`'s status guard is `(ACTIVE, OVERDUE)`, and `miniapp/public/js/app.js`'s `screenTaskDetail()` renders the Stop button/Finish `MainButton` for either status. `finish_task()` never needed this — it already allowed any non-`COMPLETED` status. This applies to fasad_sex and any worker-facing task view; mebel's own worker view has no action buttons at all regardless of status (see below).
- **Fork/join (Fasad sex extension)**: `next_department_id` above describes the linear case only. A department can instead be a **fork point** — `department_fork_targets` (`department_id` → N `target_department_id` rows) lets `advance_task_stage()` spawn multiple parallel branch tasks from one completed stage, all sharing `previous_task_id` (no `fork_root_task_id` column exists — sibling lookup assumes each branch is exactly one department deep before rejoining, see the `# ponytail:` comment at the sibling-query call site for the upgrade path if that stops holding) and the same `trello_card_id`. A department can also be a **join point** (`requires_join=True`): `advance_task_stage()` won't create its task until every sibling branch (found via that shared `previous_task_id`) is `COMPLETED` — until then it returns `None` for each branch that finishes early, same as "order complete" returns `None`, so a `None` result is now ambiguous between the two (check `department.requires_join` if the distinction matters at a call site). Because of this, **`advance_task_stage()`'s return type is `Task | list[Task] | None`**, not just `Task | None` — every caller must handle the list case. The Trello card deliberately stays in the fork-point's list for the whole fork duration (a card can't be in 3 lists at once) and only moves once, at join-fire, to the join department's list — per-branch progress is visible via the "Bosqichlar" checklist (rewritten as a BFS over `_collect_department_chain_names()` to handle the fan-out/fan-in shape; produces identical output to the old linear walk when there's no fork) and the DB, not card position. Join-fire is serialized per card with `pg_advisory_xact_lock(hashtext(card_id))` (fixed 2026-07-31), so two branches finishing at once can't both spawn the join task. This whole Mini-App-driven chain is currently unused — Nazorat Trello orders come only from Trello now (see the top of this file).
- Read `shared/db-schema.md`'s `tasks` table section for the full narrative — it's kept current and is the fastest way to re-orient on this subsystem.

### Mebel module: Trello-first sync + claim-gated KPI (merged 2026-07-27)

Scoped strictly to `departments.module == "mebel"` (displayed in the Mini App's module chooser as **"Fasad seh"** — not to be confused with the department *literally named* "Fasad seh" inside this same module's chain, or with the unrelated `fasad_sex`/"Nazorat Trello" module above; this naming collision has confused the team more than once, including mid-conversation). `fasad_sex` is completely untouched by this — same shared engine (`task_service`, `timer_service`, `penalty_service`), every change here is a `module == "mebel"` guard at the call site, not a rewrite. When touching `task_service.py`'s card-mutation helpers (`_add_members_to_card`/`_remove_members_from_card`/`_create_stage_checklist`) or `timer_service.py`'s stop-list-move helpers, grep for `"mebel"` across `bot/services/`/`bot/jobs/` to find every gated spot before assuming a new Trello-write call site needs a new guard.

- **Trello is the only place a mebel ORDER task/stage gets created, advanced, or reassigned — the bot never writes to Trello for this module.** `jobs/trello_ingest_job.py` (5-minute `"interval"` trigger, the only non-`"cron"` job in this codebase) reads one **whole board** and classifies every list on it *by name* each poll. **No Trello list id is stored for mebel anywhere** (`departments.trello_list_id` is unused by this module — it is a fasad_sex-only column now): the only configuration is `app_settings.mebel_trello_board_id` plus `departments.trello_list_keywords` (comma-separated, e.g. Kraska = `"kraska,malyarka"`). See the dedicated section below for why.
- **List classification lives in `services/trello_board_map.py`** and runs on every poll, so the board is the source of truth: a **queue marker** in the name wins first (`QUEUE_MARKERS` — "hali boshlanmadik", "hali tasdiqlanmadi", "chiqqan", "dastavka", "ustanovka", "bitkan", …), otherwise a department keyword match makes it that department's **work** list, and anything unrecognised falls back to `QUEUE` so an unknown list can never silently start work. Consequences that matter: a newly-added brigade list ("Sardor shpon brigada 48 soat") is picked up on the next poll with zero configuration, a deleted list simply stops appearing, and swapping the Trello account/token only requires updating the one board-id setting. `bot/tests/test_trello_board_map.py` pins all 25 real board list names against their expected classification — **run it after touching the markers or keywords**, since a bad rule silently turns a work list into a queue (no error, work just never starts).
- **Card-in-list semantics drive the whole lifecycle** (this replaced a `next_department_id`-driven state machine): a card in a **work** list starts/continues that department's stage; a card seen in **any queue list** means it left the work list, so the open task for that card is auto-finished through `penalty_service.finalize_task_and_apply_penalty()` (scores + notifies). `sync_trello_card_stage()` creates the row **directly `ACTIVE`** (no `PENDING_SETUP`), and `next_department_id` is now informational for mebel — physical card movement, not the configured chain, decides what happens next. Mini App finish claims still work alongside this (early finish before the card moves). **Out of scope**: fork/join — a Trello card can't be in three lists at once.
- **Deadlines come from Trello, never from the DB**: the card's own `due` wins; failing that, the **hours parsed out of the list name** (`"kraska ELYOR 72 soat"` → now + 72h, via `trello_board_map.parse_hours`); failing both, no task is created and the card waits (logged). This is deliberate — the user sets durations by renaming lists in Trello, so there is no per-list duration column to keep in sync.
- **`app_settings.mebel_ingest_start_at` is the go-live cutoff.** Cards whose `dateLastActivity` predates it are skipped entirely. Without it, pointing at a real board floods the system: the production board had ~118 open cards that were already past due, each of which would have become an `ACTIVE` task, flipped `OVERDUE` on the next hourly job, and eventually charged a penalty for lateness that predates the system. A card rejoins the flow the moment it is touched in Trello (moved, member added), since that refreshes `dateLastActivity`.
- **Assignment from brigadier to worker also happens in Trello, not the Mini App** (changed 2026-07-27, superseding the fasad_sex-style `delegate_task()` picker for this module): a brigadier adds the specific worker(s) as card members directly in Trello; the ingest job's steady-state member-diff (`_sync_open_task` in `jobs/trello_ingest_job.py`) detects the change and calls `set_assignees_from_trello()` (full `task_assignments` replacement, same semantics as `delegate_task()`). **It takes a list — every resolvable worker on the card is assigned and notified**, because a brigadier splits one job across several workers; assigning only the first (the pre-2026-07-28 behaviour) left the rest with no task and no message. Then `notify_task_started()` goes to the new assignees and `notification_service.notify_task_delegated_via_trello()` to whoever was previously assigned (confirms their Trello action was picked up). `miniapp/api/brigadier.py`'s `POST /tasks/{id}/delegate` now 409s for mebel tasks — the Mini App's "🆕 Yangi ish" queue (`screenNewWork` in `app.js`) shows a "assign via Trello" hint instead of the worker-picker for mebel items, fasad_sex unchanged.
- **A worker's own Mini App has no Pause/Finish for mebel tasks at all** (changed 2026-07-27) — `screenTaskDetail()` shows task info (and a pending-claim banner, if one exists) only, never a Stop button or Finish/Resume `MainButton`, and `miniapp/api/worker.py`'s `/pause-claim`/`finish-claim` (not just the legacy `/stop`/`/finish`) now 409 for mebel too. Instead, **the brigadier submits Pause/Finish on the worker's behalf** from a new drill-down: `screenMemberTasks` (brigadier's per-member task list) → tap a task → `screenMemberTaskDetail` — calling `miniapp/api/brigadier.py`'s `POST /members/{employee_id}/tasks/{task_id}/pause-claim`/`finish-claim` (scoped by `_employee_in_scope` + a same-file `_is_member_assigned` check: the target worker must be in the brigadier's own brigade AND actually assigned to that task). The resulting `TaskClaim.employee_id` is still the **worker's** id, not the brigadier's — the claim represents whose work it is, not who tapped the button; `services/claim_service.py` and its approval math are otherwise unchanged. `miniapp/util.py`'s `is_mebel_task()` (promoted from a `worker.py`-local helper) is the shared module-gate used by both files.
- **Brigades are never created by hand — `employee_service.sync_brigade_links()` owns them** (2026-07-29). There is no "create brigade" screen or endpoint; saving an employee whose role is BRIGADIER get-or-creates one brigade per department they lead (`"{Department} — {Full name}"`, the name is deliberately readable since it appears in notifications), sets the brigadier's own `employees.brigade_id`, and links every brigade-less WORKER in that department. A worker never picks a brigade — their **department** decides it (ambiguous only if a department has 2+ brigades, in which case they're left alone for manual selection). Leading a second department (the real Kraska+Shkurka case) is `led_department_ids` on `POST /admin/employees/{id}` — not a column, it's derived from `brigades.brigadier_id`. Dropping one nulls `brigadier_id` but **never deletes the brigade** (KPI history hangs off it); a later brigadier for that department adopts the orphan rather than creating a second brigade. Demoting someone out of BRIGADIER releases their brigades automatically. Consequence for callers: `BrigadeRepository.list_by_brigadier_id()` returns a **list** (was `get_by_brigadier_id()`, which crashed with `MultipleResultsFound` the moment a second brigade existed), and `miniapp/api/brigadier.py`'s `_resolve_brigade`/`_employee_in_scope` work across all of a brigadier's brigades — `GET /brigadier/brigade` accepts `?brigade_id=` and returns `brigades` (the picker) plus `own_score` (computed from the brigadier's own KPI logs, brigade-independent — `employees.brigade_id` can only point at one of them).
- **A worker's Pause/Finish/Resume claim doesn't take effect until a department SUPERVISOR/ADMIN approves it.** Resume joined the claim-gated set on 2026-07-29 (`ClaimActionType.RESUME` — no migration, the column is `native_enum=False`): the brigadier's `POST /members/{id}/tasks/{tid}/resume-claim` replaced an endpoint that used to resume immediately, and the worker's own `POST /tasks/{id}/resume` now 409s for mebel like stop/finish already did. All three action labels come from `notification_service.CLAIM_ACTION_LABELS` / `app.js`'s `CLAIM_PENDING_KEYS`/`CLAIM_ACTION_KEYS` — never re-introduce a two-way ternary, a third action already broke that pattern once. `services/claim_service.py`'s `approve_claim` is the only place `timer_service.finish_task`/`stop_task` actually runs for these, and it passes `claim.claimed_at` — **never** the approval time — into `finished_at`/`stopped_at`, so `penalty_service`'s KPI math is identical no matter how long the claim sat waiting for review. `reject_claim` does the opposite: zero task mutation, the task stays whatever it already was — a claim rejected days later resolves itself for free once the task is eventually really finished, no special-cased "rejection penalty" exists or should be added. Only SUPERVISOR/ADMIN can approve/reject (`miniapp/api/admin.py`'s `/pending-claims`, `/claims/{id}/approve`/`reject`, same `_department_scope_ok` pattern) — a brigadier is notified (`notify_claim_submitted`) but has no approve/reject endpoint, by design (their own action is submitting the claim itself, per the point above). `approve_claim` treats a task that moved on without the claim (archived-complete via the ingest job, or flipped `OVERDUE`) as a resolved-not-error outcome: it still marks the claim `APPROVED` and logs a warning rather than leaving it stuck `PENDING` forever.
- **Stale-claim escalation**: `jobs/overdue_watch_job.py`'s `_process_stale_claims` phase reminds the brigadier + SUPERVISOR/ADMIN at +2h/+6h/+24h of `claimed_at` (`TaskClaim.last_reminder_stage` prevents re-sending the same stage), skipping claims whose task already reached `COMPLETED`.
- **Order creation and two admin-home features are mebel-only removed** (2026-07-28): the Mini App's "New Task" screen (`screenNewTaskForm`) never shows the Order/Misc toggle in mebel context — only the misc-task form renders, since mebel orders now only ever originate from Trello (`miniapp/api/admin.py`'s `POST /tasks` already 409'd on a mebel `department_id` before this, this just stops the frontend offering a dead-end path). The "🗂️ Vazifalar" (admin's all-misc-tasks list) nav-card on `screenAdminHome` is hidden entirely for `nav.module === "mebel"` — fasad_sex is untouched, it still shows there. Misc-task **creation** was deliberately kept in both modules — only the admin's cross-employee "view everything" screen was removed for mebel, not the underlying misc task type. (A "📸 Kunlik hisobotlar" daily-report nav-card was mebel-hidden the same way on this date, but that whole feature has since been deleted outright — see the daily-report note under "Remaining chat FSM conventions".)
- **Capacity stats nav-card is mebel-hidden the same way** (2026-07-28): `screenFullStats()`'s "📐 Kunlik norma (sig'im)" nav-card (`stats_service.get_capacity_vs_actual()`, a TZ Phase 6 fasad_sex feature — planned vs. actual-completed-task-count per department, display-only, never enforced) is hidden when `nav.module === "mebel"`; backend/settings (`daily_quota_points_per_worker`) untouched, fasad_sex keeps it in full.
- **Role vocabulary and the mebel 4-role restriction** (2026-07-28): `ROLE_LABELS` in `app.js` is now **plain text with no emoji** (role names are rendered inside `<option>` elements, where an SVG can't draw) — the icon moved to a parallel `ROLE_ICONS` map consumed via `icon()`. Two labels changed to remove a real ambiguity: SUPERVISOR was "Nazoratchi" and ADMIN was "Rahbar/Admin", so *both* read as "rahbar" to users; now SUPERVISOR = **"Rahbar"** (the department head who approves mebel pause/finish claims) and ADMIN = **"Admin"**. In the mebel module the add/edit-employee role dropdown is filtered to `MEBEL_ROLES` (worker, brigadier, supervisor, admin) via `rolesForModule()` — observer/seller are meaningless on that production floor; `fasad_sex` still offers all six. `rolesForModule(currentRole)` always re-includes the edited employee's existing role so a filtered dropdown can never silently rewrite it on save. **Adding a brand-new employee is filtered further still** (2026-07-29, `NEW_EMPLOYEE_EXCLUDED_ROLES = ["admin", "supervisor"]` in `app.js`): `screenAddEmployee()`'s role `<select>` never offers admin/supervisor at all, in either module — those roles manage, they don't do floor work, and are rare/deliberate, not something to hand out via the add-employee form. `screenEmployeeDetail()` (edit) is untouched by this list, so promoting an existing worker to brigadier/supervisor still works there. The same date, the "Yangi vazifa" misc-task employee checklist (`screenNewTaskForm()`) was narrowed the same way, to `role === "worker" || role === "brigadier"` only — **but that narrowing is now mebel-only** (2026-08-04): TZ §6.2 makes "ofis xodimlari" one of the three misc-task types and §6.3 says a manager assigns to *any* employee, so in `fasad_sex` the list shows every active employee. The mebel branch is unchanged, guarded by `isMebelModule()`. The role **nav-card lists** (`screenEmployees`/`screenFullStats`) deliberately stay data-driven (they list whatever roles actually exist) so nobody becomes invisible.
- **Add-employee department picker is module-scoped** (2026-07-28, real bug fix): `screenAddEmployee()` used to list ALL departments from both modules together (`GET /admin/departments` returns everything, module-agnostic) — an admin adding a new employee while inside "Fasad seh" could accidentally assign them to a `fasad_sex` department and vice versa, since nothing filtered the dropdown. Now filtered to `d.module === nav.module` before rendering, so a new employee can only ever land in a department belonging to whichever module the admin is currently in. Deliberately **not** applied to `screenEmployeeDetail`'s (edit) department dropdown — an existing employee's current department can belong to the *other* module (nothing today prevents browsing to them from the wrong module's Employees tab, since `screenEmployees`/`screenEmployeesByRole` aren't module-filtered either), and filtering there would silently hide their real department from the select, risking an accidental reassignment on save. If the Employees list itself should also become module-scoped, that's a separate, not-yet-requested change — don't assume it from this fix.
- **Rollout status (2026-07-29)**: pointed at the **real production board** ("Fasad seh"), with all demo data purged — exactly three departments, `Shpon → Shkurka → Kraska`. All demo tasks/KPI/brigades/clients/leads were deleted; `bot/_backup_db.py` dumps every table to the gitignored `bot/_backups/` and **should be run before any bulk delete**. A live poll against the real board was verified: 25/25 lists classified, 615 cards processed, 0 errors. The real workforce is now being registered through the Mini App — as of this note, 2 brigadiers + 10 workers, all with real `trello_member_id`s confirmed against the board's actual member list (double-check each one by hand against `GET /boards/{id}/members` before trusting it — one entry was found linked to a same-surname-but-wrong-person Trello username during this rollout). **The Trello API key/token were rotated the same day** (new Trello account) — `app_settings.mebel_trello_board_id` had to be updated to the new board's id (board ids are per-account, rotating the token gave the same physical board a new id) since only that one DB value needs to change, per the "Doskani qanday tushunadi" design above; `.env`'s `TRELLO_API_KEY`/`TRELLO_TOKEN` were updated locally too, but **Railway does not read `.env`** (see the Deploy paragraph above) — rotating the live bot's credentials is a separate, manual step in the Railway dashboard's Variables tab, a `git push` does not touch it. Remaining before the module is genuinely in use: confirm one real card end-to-end. (A separate plan tracked making brigades creatable from the Mini App; it was deleted 2026-07-31 along with the rest of the mebel roadmap when the user declared the module finished — `employee_service.sync_brigade_links()` now owns brigade creation, see the brigade note above.)
- **Poll cost is dominated by the database, not Trello.** A full poll of the real board takes ~79s: Trello returns all 615 cards in under a second, but every `async with async_session()` against Railway Postgres costs ~1.5s (network + `pool_pre_ping`). The job therefore loads the set of open-task card ids **once** (`_open_card_ids()`) and skips the DB entirely for any card that has no open task and is either archived or in a queue list. Before that filter the same poll took 209s — dangerously close to the 5-minute interval. **Any new per-card DB call in this job needs the same treatment**; the remaining headroom is not large.

### Settings: three different mechanisms, don't confuse them

- `app_settings` (singleton table, `services/settings_service.py`, in-process cached) — scalar knobs: `default_penalty_multiplier`, `brigade_share_ratio`, `balls_per_day_shift`, `plus_ball_per_day`, `plus_ball_max_days`, `report_time`, `lead_follow_up_threshold_days`, plus `reminder_schedule`: a JSON list of `{"time": "HH:MM", "urgency": "info"|"warning"|"urgent"}` entries so the daily reminder can escalate through the day. Scalars are edited via the Mini App's Sozlamalar screen (`GET/POST /admin/settings`, `miniapp/api/admin.py`); the reminder list has its own `GET/POST/PUT/DELETE /admin/reminders` CRUD there. Any change to `reminder_schedule` calls `jobs/reminder_job.schedule_all()` (and any change to `report_time` calls `jobs/report_job.schedule_all()`), which tears down and re-registers the corresponding APScheduler jobs to match — job count always mirrors current settings, don't assume a fixed set of job ids.
- `penalty_rules` table — the actual late-penalty bracket schedule (variable number of `[min_hours_late, max_hours_late) → score` rows, optionally department-specific, global fallback via `department_id IS NULL`). Adding a new bracket is a data change, not a schema/code change. An hours-late value not covered by any rule raises `PenaltyRuleNotConfiguredError` — it deliberately does **not** fall back to the nearest known bracket. Brackets currently start at 0h — **live DB values (checked 2026-11-04): `[0,24)→-1, [24,48)→-1, [48,72)→-3, [72,96)→-3, [96,∞)→-5`**; the −1/−2/−5/−8/−12 numbers below are history, always read the table before quoting scores to the user. **Nazorat Trello reads the same table differently (2026-11-04, user decision): each row is the ball *per day* inside that range, split per hour and summed** (`penalty_service.hourly_penalty`, rate = score ÷ range width, open top row ÷ 24, no cap: 36h → −1.5, 48h → −2, 72h → −5, 120h → −13, then −5/day), counting every *started* hour; mebel keeps the one-bracket lookup. That is why `kpi_logs.score` is `NUMERIC(8,2)` (migration `c3f8a1d2e4b6`) and every score is printed through `utils.formatters.fmt_ball` / `scoreSigned()` — never `:+d`, no grace period — 2026-07-29, aligned to the sales department's forwarded official policy ("72 o'tgandan keyin har 24 soat uchun -1 ball..."), which penalizes from the moment the deadline passes, not after an extra free day. There *was* a code-level 24h grace period (`hours_late < 24` → no penalty) that silently shifted every bracket a full day later than the policy intended — removed from `penalty_service.calculate_and_apply_task_penalty`, and the bracket boundaries shifted down 24h to match (same scores, `[24,48)→-1` became `[0,24)→-1`, etc.). **The top bracket must always be open-ended (`max_hours_late IS NULL`)** — `[96,∞)→-12` closes a real production hole: an earlier cut of this table stopped at a fixed upper bound, so any task far enough late silently earned *no penalty at all* (the "no fallback to the nearest bracket" rule above is deliberate, but it means a missing top bracket is a silent gap, not a loud error, on the job paths — and on `reassign_task_brigade` it was a hard 500 instead). If you ever re-cut the bracket table, keep one row with `max_hours_late = NULL` or you re-open that hole. **That invariant is now enforced in code, not just documented** (2026-08-04): the table finally got a UI — `GET/POST/DELETE /admin/penalty-rules` (`miniapp/api/admin.py`) + `screenPenaltyRules`/`screenPenaltyRuleForm` in `app.js`, reachable from Sozlamalar — and `_global_top_rule_survives()` 409s any edit/delete that would leave the *global* set without an open-ended row. It is a pure function, pinned (sabotage-verified) by `bot/tests/test_penalty_rule_guard.py`. Department-specific rows are unguarded on purpose: they fall back to the global set, so losing one is not silent.
- **`app_settings.sales_board_lists` still has no bot UI** — a JSON `{"ezza": {"new_lead": list_id, ...}, "melores": {...}}` map, configured by writing directly to the DB, not through a Telegram flow. Deliberate, not an oversight — don't build a settings UI for it without checking whether that's actually wanted. (`departments.trello_list_id` **did** get a UI on 2026-07-24 — the Mini App's department-edit screen, `screenDepartmentEdit` in `app.js` — so don't assume every Trello-list-id-shaped config field follows this DB-only pattern; check the specific field.)
- `BASE_PAYMENT_DAY = 15` in `penalty_service.py` is still a hardcoded constant pending business confirmation (not in the configurable list above). Check `shared/db-schema.md` before assuming a number is configurable.
- Fasad sex added `daily_quota_points_per_worker` (int, stats-display only — see `stats_service.get_capacity_vs_actual()`, never enforced as a penalty rule) to the same `app_settings` singleton, edited through the same `GET/POST /admin/settings` route. It also added `daily_report_time`, but that one is gone from `AppSettingsSnapshot` as of the 2026-07-31 daily-report removal (the DB column remains, unreferenced).

### Financial suggestions (8.6-band) — removed 2026-07-27

The TZ §8.6 "propose, never execute" money-flagging feature (wage-deduction
flags, advance waivers, and Fasad sex's speed-tier bonus) was fully removed
at the user's request — the Mini App's "Moliyaviy" tab, `services/financial_service.py`,
`miniapp/api/admin.py`'s `/financial/*` and `/speed-tiers/*` routes,
`db/models/financial_suggestion.py`, `overdue_watch_job.py`'s automatic
wage-deduction flagging, and the related settings fields
(`financial_flag_threshold_days`, `advance_threshold_percent`,
`advance_waiver_percent`, `speed_tier_schedule`) are all gone from the
codebase. This was a **code-only** removal — the `financial_suggestions`
table and the four now-unused `app_settings` columns still exist in the
production DB (harmless, unreferenced by any model/code); dropping them
needs a separate, explicitly-requested Alembic migration. If TZ §8.6 is
ever wanted again, treat this note (and git history around that date) as
the reference for the shape it had, rather than reverse-engineering it.

### Client notifications (12-band) — Telegram-only by design

`clients` (`db/models/client.py`) is a separate, deliberately minimal table (name/phone/`telegram_id`) linked from `tasks.client_id` (nullable — never set for `task_type=misc`). A client is created/matched by phone number when an admin builds a task (`services/client_service.find_or_create_client`, wired into the Mini App's `POST /admin/tasks` as an optional step, `miniapp/api/admin.py`); the client then self-links their own Telegram account via `/mijoz` (`handlers/common/client_link.py` — the one remaining chat-only flow, same phone-verified "admin pre-creates the record, the person links themself via Telegram contact-share" pattern as employee registration — see "Remaining chat FSM conventions" above). `notification_service.notify_client_stage_advanced`/`notify_client_task_stopped` fire from `miniapp/api/worker.py`'s `finish_task`/`stop_task` (not from `task_service`/`timer_service` — same secondary-effect convention as everywhere else) and no-op silently if `client_id` or the client's `telegram_id` is `NULL`. SMS was an open TZ question (§19 #11) and was explicitly resolved as Telegram-only — don't add an SMS gateway without re-confirming that decision changed.

### Sales CRM (13-band, Phase 5) — a fully separate domain from `tasks`

`leads` (`db/models/lead.py`) and `call_logs` (`db/models/call_log.py`) are their own table pair, deliberately **not** built on `tasks`/`task_assignments`/`penalty_service` — leads have no deadline, no KPI penalty, no department chain. A lead belongs to a `brand` (`LeadBrand`: `ezza`/`melores`) and moves through a `stage` (`LeadStage`) via `services/sales_service.py`: `advance_lead_stage()` only steps forward through `NEW_LEAD → CONTACTED → OFFER_SENT → AGREED`; closing (`close_lead(won=...)`) can happen from any open stage straight to `CLOSED_WON`/`CLOSED_LOST` — both of those map to the same Trello list ("Yopildi"), since the TZ 6.1-band board only has 5 lists, not 6. Which Trello list a given `(brand, stage)` maps to comes from `app_settings.sales_board_lists` (see Settings section above) — not configured yet raises `SalesBoardNotConfiguredError`. Call logging (`sales_service.add_call_log`) is manual-only (typed into the Mini App's Lidlarim tab, `miniapp/api/seller.py`'s `POST /leads/{id}/calls`) and updates `leads.last_contacted_at`, which `jobs/lead_follow_up_job.py` (daily, 10:00) uses to nudge the assigned seller about stale open leads — re-sent every day the lead stays stale, not a one-shot signal. IP-telephony integration (an automatic call-log source) was explicitly scoped out — no provider was named in the TZ, and building a webhook receiver with nothing to receive from would be dead code; don't add one without confirming a provider first.

## Gotchas

- **`checklist_*` tables belong to a separate repo** (`Desktop/checklist bot`, 2026-11-09): a second Telegram bot (daily per-employee questions 19:00–21:00, penalty per unanswered question) that shares this Postgres. Since **2026-12-07 it uses this repo's `employees` directly** — its own `checklist_employees` table (2026-11-11 copy, then independent) was merged in by `merge_employees.py` in that repo (old rows kept in `checklist_employees_merged_20261207`; all `checklist_*` FKs now point at `employees.id`, no ON DELETE). Employees are added/edited only in the web panel (the checklist Mini App's add/edit/import was removed), which is why a **worker may now be department-less** there (office staff, driver — Checklist/Vazifa only, no Trello work); a brigadier still needs a department. It writes `kpi_logs` (reason prefix `Checklist:`), `employees.next_payment_date` (hand-duplicated `update_payment_date_if_needed` — change both) and `employees.telegram_id` (on /start), and reads `kpi_logs` for the general ball. It creates its own tables via `create_all`; `db/migrations/env.py`'s `include_object` hides them from autogenerate so a migration never drops them. **`vazifa_*` tables** (2026-11-28) likewise belong to a separate repo (`Desktop/vazifa bot`, "Melores Vazifa" task bot) and are hidden by the same filter. That bot uses this repo's `employees` directly (no own employee table) and writes only `kpi_logs` (reason prefix `Vazifa:`), `employees.next_payment_date`, and `employees.telegram_id` (only when NULL).
- **The Trello "Test" board is not a clean sandbox** — discovered 2026-07-17: it contains at least one list with real-looking customer orders (e.g. specific names/addresses in card titles), not just throwaway test fixtures. Treat it as "don't touch, ambiguous provenance" rather than "safe to modify freely." For any new Trello-touching verification work, create a fresh dedicated board (`TrelloClient.create_board`) rather than assuming "Test" is empty/disposable — `bot/_seed_demo_data.py` does exactly this. **Exception, and the default target for Nazorat Trello work: "Nazorat Trello demo"** (`6a6b9b185fcbec9605db82a0`) — a card-less copy of the real `nazorat trello` board, and what the 23 `fasad_sex` departments now point at. Cards created there are safe to make and delete. The account holds several similarly-named boards; before writing, match the board by **exact name**, not by a substring — `Fasad seh`, `Fasad seh demo`, `Fasad sex — Ishlab chiqarish`, `Fasad sex — Ishlab chiqarish (DEMO)`, `nazorat trello` and `Nazorat Trello demo` all coexist, and only the last one is disposable.
- **`core/database.py`'s engine has `pool_pre_ping=True`** — added after a real incident where a `_seed_demo_data.py` run hung indefinitely mid-script with zero error output. Cause: Railway's Postgres proxy silently drops idle connections; without pre-ping, SQLAlchemy hands out a dead connection and the query just hangs forever (no timeout configured anywhere in the stack). Don't remove this to "simplify" the engine config.
- **Circular FK**: `brigades.brigadier_id` ↔ `employees.brigade_id`. Alembic autogenerate warns about an "unresolvable cycle" — harmless, ignore it. But when deleting test data, null out both FK columns before deleting rows, or you'll hit `ForeignKeyViolationError`.
- **Named constraints**: Alembic autogenerate sometimes emits `op.create_foreign_key(None, ...)` / unnamed unique constraints, which breaks `downgrade()`. Always give explicit names when hand-editing a migration (repo convention: `fk_<table>_<column>`).
- **New NOT NULL columns on non-empty tables** need a `server_default` in the migration or `alembic upgrade` fails.
- **`postgresql+asyncpg://`**: `DATABASE_URL` in `.env` is plain `postgresql://` (Railway's format); `config.settings.async_database_url` rewrites the scheme. Use `settings.async_database_url` for the engine, never `settings.database_url` directly.
- Trello card operations should generally happen **before** the corresponding DB write commits (see `task_service.create_task`'s docstring) — the failure mode to avoid is a DB row with no backing Trello card, not the reverse.
- **`web/` and `bot/` share one `.env`**: both `config.py` (`env_file=BASE_DIR/".env"`, where `BASE_DIR` is the repo root, not `bot/`) and `server.js` (`dotenv.config({ path: '../.env' })`, relative to `web/`'s cwd) resolve to the same root-level `.env` — don't create a second `.env` inside `web/` or `bot/`, it won't be picked up.
- **`web/src/routes/analytics.js` re-derives bot rules in SQL by hand** (see "Web panel" above) — a scoring-rule change on the Python side silently goes stale on the dashboard unless you update both.
- **`web.json_response(dict)` doesn't serialize `datetime` — a raw `datetime` field in the response dict 500s, silently, from a bare `TypeError` with no repo-specific error handling around it.** Bit for real in `miniapp/api/admin.py`'s `GET/POST /admin/settings`: those two handlers build their response from `AppSettingsSnapshot`'s fields generically (`{field: getattr(snapshot, field) for field in _SETTING_FIELDS}`), so when `mebel_ingest_start_at` (a `datetime`) got a real value, the endpoint 500'd for every caller until `_serialize_setting()` (`.isoformat()` if `isinstance(value, datetime)`) was added. Every other datetime-returning endpoint in this file already converted by hand — these two just iterate generically and missed it. Any future settings field of a non-JSON-native type needs the same treatment.
- **Don't eyeball chart/status colors — validate them.** A green/red pair chosen by eye for the web dashboard (score chips, chart bars) looked fine but measured ΔE 4–5 on a deuteranopia (red-green colorblind) check — a hard fail, not a style nit. Use the `dataviz` skill's `scripts/validate_palette.js` before shipping any categorical/status color pair; the web panel's current chart tokens in `web/client/src/index.css` are validated results.
- **Headless Edge screenshot QA (Windows) can silently fail to load CDN scripts** (e.g. Chart.js) under its default/reused profile — Edge's "Tracking Prevention" blocks jsdelivr, leaving the page half-rendered with no thrown error visible in a plain screenshot. If a headless verification screenshot looks suspiciously faded/blank, rerun with a fresh `--user-data-dir` before assuming the code is broken.
- **`msedge --headless=new --window-size=W,H` does not reliably render at `W` CSS pixels** — observed `window.innerWidth` coming back ~100px wider than the requested `--window-size` value, with no error or warning. A screenshot taken against an assumed width can make correctly-laid-out elements look like they're overflowing the viewport when they aren't. Before concluding a Mini App layout bug from a headless screenshot, inject a script that reports `window.innerWidth`/`getBoundingClientRect()` for the suspect elements (or `console.log` + read devtools) rather than trusting the requested `--window-size` — this cost real time chasing a phantom overflow bug that didn't exist at the actual rendered width.
- **Telegram's Mini App WebView caches static files aggressively** — after a real Railway redeploy (confirmed live in the dashboard), a user still saw the old `app.js` until fully force-closing and reopening Telegram; a background/foreground switch wasn't enough. **Fixed 2026-07-31**: `miniapp/server.py`'s `no_cache_middleware` (mounted on the root app) sets `Cache-Control: no-cache` on every response — static files, `index.html`, and `/api/miniapp/*` JSON alike. `no-cache`, not `no-store`, so `FileResponse`'s `ETag`/`Last-Modified` still yield cheap `304`s on unchanged files. Pinned by `bot/tests/test_miniapp_cache_headers.py` (no DB, no Telegram — spins the real app on localhost). If you add another static mount, the middleware covers it automatically; don't hand-set `Cache-Control` per handler unless you need something other than `no-cache` (the middleware uses `setdefault`, so an explicit value wins).
- **`jobs/trello_ingest_job.py`'s off-switch is `MEBEL_ENABLED`** (code) **and** data: it also returns immediately when `app_settings.mebel_trello_board_id` is empty or when no mebel department has `trello_list_keywords` set. That is the safe state to leave it in while reconfiguring. Note that a real board plus a registered worker is all it takes to start creating tasks, so set `mebel_ingest_start_at` *before* registering workers, not after. (`bot/_backfill_mebel_trello_tracking.py` predates the name-based rewrite and backfills the `trello_last_seen_*` columns for the old per-department-list flow — it is harmless but no longer part of mebel rollout.)
- **`settings_service.AppSettingsSnapshot` is a frozen dataclass that lists its fields explicitly** — adding a column to `db/models/app_setting.py` is *not* enough, the snapshot and `_load_from_db()` must be updated too or the value is simply invisible at runtime. This bit for real: the new mebel board settings were read with `getattr(app_settings, "...", None)`, so the missing field silently resolved to `None` and the ingest job did nothing at all while appearing to run fine. Read new settings as plain attributes so a missing field raises instead of disappearing.
- **"Fasad seh demo" (formerly "Melores Mebel — DEMO") is a real, sizeable clone of production, not throwaway seed data** — 2026-07-27, a one-off script copied every currently-open list/card/checklist/comment (read-only) from the actual production board `https://trello.com/b/2ErITeBO/fasad-seh` (which itself has 433 lists/3044 cards once archived history is counted — the copy deliberately only took the ~26 open lists/~540 open cards that actually landed, since ~731 open cards turned out to live in lists Trello no longer has any record of at all, 404 on lookup, not just archived). Card *members* were deliberately **not** copied — replicating them would have required adding the board's 20 real employees to the demo board, which sends a real Trello notification. Don't assume this board's card volume/realistic-looking order titles mean it's production, and don't assume a card's member list reflects anything from the real board (every card here starts unassigned).
