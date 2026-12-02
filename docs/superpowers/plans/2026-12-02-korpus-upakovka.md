# Korpus upakovka (QR) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trello bot ichida korpus upakovkasi: Excel ro'yxat -> QR skaner -> 24 soatlik bo'lim holdi -> ball.

**Architecture:** Yangi `services/packing_service.py` (sof funksiyalar + baza), 3 jadval + 1 ustun,
upakovka vaqti mavjud "bo'lim holdi" mexanizmida (raspil label holdi kabi), Mini App'da
`/api/miniapp/packing` sub-app va 3 ta ekran, kanal/shaxsiy hujjat handleri.

**Tech Stack:** aiogram 3.22, aiohttp, SQLAlchemy 2 async, Alembic, vanilla JS. Yangi kutubxona yo'q.

**Spec:** `docs/superpowers/specs/2026-12-02-korpus-upakovka-design.md`

## Global Constraints

- Bot Trello'ga yozmaydi. Mebel (`module="mebel"`) kodiga tegilmaydi.
- Testlar — oddiy `assert` skriptlari (`bot/tests/test_*.py`), pytest yo'q.
- Migratsiya faqat qo'shadi; prod bazaga push'dan OLDIN, foydalanuvchi ruxsati bilan.
- Har bir `t("key")` `uz` va `ru` da bo'lishi shart (`test_i18n_parity.py`).
- Ball faqat `penalty_service.finalize_task_and_apply_penalty` orqali (yangi ball mantig'i yo'q).

## Review Focus

- Kamera bir QR'ni ketma-ket bir necha marta yuboradi -> klientda 2,5 s dedupe; serverda soni `quantity`dan oshmaydi.
- Ikki upakovkachi oxirgi detalni bir vaqtda skanerlaydi -> zakaz bir marta yopiladi (`FOR UPDATE`).
- Ro'yxat qisman skanerlangandan keyin qayta tashlanadi -> skanerlar saqlanadi, soni yangi `quantity`ga qisqaradi.
- Boshqa zakazning birkasi -> "boshqa zakaz (N)" xabari, hech narsa belgilanmaydi.
- Karta qadoqlangandan keyin start-listga qaytadi -> yangi hold ochilmaydi.

---

### Task 1: Schema

**Files:** Create `db/models/packing.py`, `db/migrations/versions/a8c4e2f7d913_packing.py`; Modify `db/models/department.py`, `db/models/__init__.py`, `shared/db-schema.md`.

- [ ] `departments.trello_start_list String(80) NULL`.
- [ ] `PackingOrder(order_number String(10) unique, trello_card_id String(40)?, card_name String(255)?, task_id FK tasks SET NULL?, arrived_at?, packed_at?, list_file_name String(255)?, list_uploaded_at?)`,
  `PackingPart(order_id FK CASCADE, block int, position int, name String(255), length/width/thickness Numeric(8,1)?, material String(120)?, quantity int, scanned int=0; unique(order_id, block, position))`,
  `PackingScan(part_id FK CASCADE, employee_id FK employees, code String(60), manual bool, scanned_at)`.
- [ ] `alembic upgrade head` on a local throwaway Postgres; `python -c "import main"` OK.

### Task 2: Pure parsing (`services/packing_service.py`)

**Produces:** `parse_label(text) -> (order:str, block:int, pos:int) | None`, `order_number(text) -> str | None`,
`parse_code(text) -> (block, pos) | None`, `read_table(file_name, data: bytes) -> list[list[str]]` (xlsx via zipfile+xml, csv; `.xls` -> `UnsupportedFormat`),
`parse_rows(rows) -> (parts: list[dict], skipped: int)` (header row detection by synonyms; same code summed).

- [ ] Tests in `tests/test_packing.py`: `parse_label("AA2239_07.005") == ("2239", 7, 5)`; `parse_code("07-05") == (7, 5)`, `"7.5"`, `"07.005"`; `order_number("AA2239_Бахриддин_ака.xlsx") == "2239"`; header in row 3 found; duplicate code rows summed; rows without code skipped and counted; xlsx round-trip from a generated workbook; `.xls` raises.

### Task 3: Holds + watch job

**Files:** Modify `services/trello_hold_service.py`, `jobs/nazorat_trello_watch_job.py`.
**Produces:** `match_start_list(list_name, departments) -> Department|None`, `start_list_departments()`, `_dept_hold_ids()` (label OR start-list), `plan_start_list_move(before, after) -> PAUSE|RESUME|KEEP`, `open_dept_hold(card_id, card_name, department, started_at) -> int|None`.

- [ ] Tests (demo/test file): start-list match case-insensitive; stop moves pause/resume, other moves KEEP; upakovka member -> OTHER.
- [ ] Watch job: idList move into start list -> `packing_service.card_arrived(bot, card_id, card_name, at, department)` before the "no holds" early return; dept holds paused/resumed on stop lists.

### Task 4: Packing DB service

**Produces:** `save_list(order_number, file_name, parts) -> SaveResult`, `card_arrived(...)`, `scan(order_id, employee, code) -> ScanResult`, `mark(order_id, part_id, employee)`, `undo_scan(scan_id, employee)`, `list_orders(status)`, `order_detail(order_id)`; completion closes the hold with scanners as assignees via `close_label_holds(bot, card_id, at, department_id)`.

- [ ] Local-Postgres flow test: list upload -> card arrives (hold 24h) -> scans incl. wrong order/unknown/over-count -> last scan packs and closes hold with KPI for late case; re-upload keeps scans; packed order rejects re-upload; card re-entry after packed opens nothing.

### Task 5: Chat intake

**Files:** Create `handlers/common/packing_list.py`; Modify `main.py` (router before `common_start_router`).
- [ ] `channel_post` + private (ADMIN/SUPERVISOR only) documents `.xlsx/.csv/.xls`; reply with result text; other messages untouched.

### Task 6: Mini App API

**Files:** Create `miniapp/api/packing.py`; Modify `miniapp/server.py`, `miniapp/api/common.py` (`/me.packing`).
- [ ] Access: packing-department staff, ADMIN, SUPERVISOR, OBSERVER (GET only). Routes: `GET /packing/orders?state=open|packed`, `GET /packing/orders/{id}`, `POST /packing/orders/{id}/scan {code}`, `POST /packing/orders/{id}/parts/{pid}/mark`, `DELETE /packing/scans/{sid}`.
- [ ] Authz test in `tests/test_miniapp_authz.py` style: worker outside dept 403, observer POST 403.

### Task 7: Frontend

**Files:** Modify `miniapp/public/js/app.js`, `js/i18n.js`, `index.html` (`?v=`), `css/app.css`.
- [ ] Worker tab "Upakovka" when `state.employee.packing`; admin/supervisor nav-card. Screens `screenPacking`, `screenPackingOrder`, scanner loop with dedupe. `node --check`, `test_i18n_parity.py` OK.

### Task 8: Docs + verification

- [ ] CLAUDE.md section, db-schema.md; full test loop; `import main`; ask user before prod migration and push.
