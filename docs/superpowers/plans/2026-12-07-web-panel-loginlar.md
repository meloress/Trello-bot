# Web panel loginlar va ruxsatlar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Panelga har kim o'z login/paroli bilan kiradi; sahifa va amal ruxsatlari serverda tekshiriladi; Profil, Foydalanuvchilar, Jurnal sahifalari.

**Architecture:** Yangi `web_users` / `web_audit_log` jadvallari (bot/ Alembic, qo'lda migratsiya). Sof qoidalar `web/src/access.js`da (testlanadi). `auth.js` sessiyani `userId.tokenVersion.exp.sig` cookie bilan yuritadi, har so'rovda loginni bazadan o'qiydi; `server.js`dagi bitta `guard` har `/api` yo'lini `rightFor()` xaritasi bilan tekshiradi.

**Tech Stack:** Node/Express, pg, Node `crypto.scrypt`; React 18 + Tailwind (mavjud); Alembic (bot/).

**Spec:** `docs/superpowers/specs/2026-12-07-web-panel-loginlar-design.md`

## Global Constraints

- Botlar va Mini App'ga tegilmaydi; bot kodi faqat migratsiya + `env.py` filtri.
- Yangi npm/pip dependency yo'q.
- UI matnlari oddiy, gaplashadigan o'zbekcha (rasmiy emas): "Kim nima qildi", "Nimalarni ko'radi", "Nima qila oladi".
- Login: kichik harf, `^[a-z0-9._-]{3,32}$`; `admin` band. Parol ≥ 8 belgi.
- To'liq huquq: bog'langan xodim `role ∈ {admin, supervisor}` yoki zaxira admin (`login=admin`, `WEB_ADMIN_PASSWORD`, id 0).
- Sahifalar: `overview, orders, departments, packing, claims, employees, tasks, checklist`. Amallar: `employee.add, employee.edit, penalty.cancel, users.manage`.
- Prod migratsiya push'dan OLDIN. Lokal QA prod bazaga yozmaydi (faqat BEGIN…ROLLBACK).

## Review Focus

1. Xaritada yo'q `/api/a/*` yoki `/api/manage/*` yo'li → 403 (ochiq qolmaydi) — Task 2 testi.
2. Login nofaol qilinsa / xodim bo'shatilsa / ruxsat olinsa → keyingi so'rovda kuchga kiradi (cookie hali amalda bo'lsa ham) — Task 3 `sessionUser` testi.
3. `users.manage`li oddiy odam o'ziga yoki boshqaga o'zida yo'q ruxsat bera olmaydi, to'liq huquqlining loginiga tega olmaydi, o'zini tahrirlay olmaydi — Task 2 `canManage` testi.
4. Eski formatdagi (`exp.sig`) cookie → 401, server yiqilmaydi — Task 3 testi.
5. Bir xil login ikki marta (katta-kichik harf farqi bilan) → 409 — Task 4 (unique index `lower(login)` + route xabari).

---

### Task 1: Jadvallar (migratsiya)

**Files:**
- Create: `bot/db/migrations/versions/e7a1c3b5d920_web_users_audit.py` (down_revision = hozirgi `alembic heads`)
- Modify: `bot/db/migrations/env.py:23` — prefikslarga `"web_"` qo'shiladi
- Modify: `shared/db-schema.md` — ikki jadval tavsifi

- [ ] **Step 1:** migratsiya: `web_users` (id serial PK, login varchar(32) NOT NULL, password_hash text NOT NULL, full_name varchar(255) NOT NULL, employee_id int NULL FK `fk_web_users_employee_id` → employees.id, is_active bool NOT NULL default true, pages jsonb NOT NULL default '[]', actions jsonb NOT NULL default '[]', token_version int NOT NULL default 0, must_change_password bool NOT NULL default true, last_login_at timestamptz NULL, created_by int NULL, created_at/updated_at timestamptz NOT NULL default now()); unique index `uq_web_users_login` on `lower(login)`, unique index `uq_web_users_employee_id` on employee_id. `web_audit_log` (id bigserial PK, at timestamptz NOT NULL default now(), user_id int NULL, login varchar(32) NOT NULL, action varchar(40) NOT NULL, target text NOT NULL default '', details jsonb NOT NULL default '{}'), index on `at`. downgrade drops both.
- [ ] **Step 2:** `.venv/Scripts/alembic upgrade head --sql` bilan SQL'ni ko'rish (prod'ga hali qo'llanmaydi — Task 6).
- [ ] **Step 3:** `.venv/Scripts/python -c "import main"` va `alembic check` autogenerate `web_` jadvallarini drop qilmoqchi emasligini ko'rsatadi. Commit.

### Task 2: Sof qoidalar — `web/src/access.js`

**Files:** Create `web/src/access.js`, `web/tests/test_access.js`

**Interfaces — Produces:**
- `PAGES: {id,label}[]`, `ACTIONS: {id,label}[]`, `TEMPLATES: {viewer:{pages,actions}, editor:{pages,actions}}`
- `rightsOf(user) -> {full:boolean, pages:string[], actions:string[]}` — user = `{id, employee_role, pages, actions}`; `full` → hamma.
- `can(rights, right:string) -> boolean` — right = sahifa id yoki amal id.
- `rightFor(method, path) -> string[] | 'any' | null` — kerakli ruxsatlardan biri; `'any'` = kirgan har kim; `null` = noma'lum yo'l (rad).
- `canManage(actorRights, actorId, target|null, newRights) -> null | string` — xato matni yoki null.
- `normLogin(s) -> string|null`, `hashPassword(pw) -> Promise<string>` (`scrypt$<saltHex>$<hashHex>`, N default, 64 bayt), `verifyPassword(pw, stored) -> Promise<boolean>` (timingSafeEqual).

- [ ] **Step 1: test** — asosiy assertlar:
```js
assert.deepStrictEqual(rightsOf({ employee_role: 'supervisor', pages: [], actions: [] }).full, true);
assert.strictEqual(rightsOf({ employee_role: 'worker', pages: ['orders'], actions: [] }).full, false);
assert.strictEqual(can(rightsOf({ employee_role: null, pages: ['orders', 'bogus'], actions: [] }), 'bogus'), false); // noma'lum id tashlanadi
assert.deepStrictEqual(rightFor('GET', '/api/a/vazifa/5'), ['tasks', 'employees']);
assert.deepStrictEqual(rightFor('POST', '/api/manage/checklist/days/3/cancel'), ['penalty.cancel']);
assert.deepStrictEqual(rightFor('GET', '/api/employees/departments'), ['employee.add', 'employee.edit']);
assert.strictEqual(rightFor('GET', '/api/a/yangi-sahifa'), null);
assert.strictEqual(rightFor('GET', '/api/me'), 'any');
// eskalatsiya
const lim = { full: false, pages: ['orders'], actions: ['users.manage'] };
assert(canManage(lim, 7, null, { pages: ['orders', 'tasks'], actions: [] }));      // tasks unda yo'q
assert(canManage(lim, 7, { id: 7 }, { pages: [], actions: [] }));                   // o'zini
assert(canManage(lim, 7, { id: 9, full: true }, { pages: [], actions: [] }));        // to'liq huquqli
assert.strictEqual(canManage(lim, 7, null, { pages: ['orders'], actions: [] }), null);
assert.strictEqual(normLogin(' Bahrom '), 'bahrom'); assert.strictEqual(normLogin('admin'), null); assert.strictEqual(normLogin('a b'), null);
assert(await verifyPassword('parol1234', await hashPassword('parol1234'))); assert(!(await verifyPassword('x', await hashPassword('parol1234'))));
```
- [ ] **Step 2:** `node tests/test_access.js` → FAIL (modul yo'q).
- [ ] **Step 3:** implement. `rightFor` jadvali spetsifikatsiyadagi xaritaning o'zi; `/api/a/badges`, `/api/me*` → `'any'`; `/api/users*`, `/api/audit` → `['users.manage']`.
- [ ] **Step 4:** PASS; sabotaj (masalan `rightFor` noma'lumda `'any'` qaytarsin) → FAIL, qaytariladi. Commit.

### Task 3: Sessiya, kirish, guard, jurnal yozuvchi

**Files:** Modify `web/src/auth.js`, `web/src/server.js`, `web/src/routes/{analytics,employees,manage}.js` (router-level `requireAuth` olib tashlanadi), `web/tests/test_login.js`; Create `web/src/audit.js`

**Interfaces — Produces:**
- `auth.issueToken(userId, tokenVersion) -> string`, `auth.parseToken(token) -> {userId, tv} | null` (imzo + muddat).
- `auth.sessionUser(row|null, tv) -> user|null` — sof: row yo'q / `!is_active` / `employee_active === false` / `token_version !== tv` → null.
- `auth.requireAuth` — `req.user = {id, login, full_name, employee_id, must_change_password, rights}`; zaxira admin: `{id:0, login:'admin', full_name:'Admin (zaxira)', rights:{full:true,…}}` (tokenVersion = 0, faqat cookie imzosi).
- `auth.guard` — `rightFor` → null bo'lsa 403 `"Bu yerga ruxsatingiz yo'q"`; `must_change_password` bo'lsa faqat `/api/me*` va `/api/session` ochiq (423 `{error, must_change_password:true}`).
- `audit.log(req.user, action, target, details={}) -> Promise<void>` — xato bo'lsa faqat console.error (amalni buzmaydi).
- `GET /api/session` → `{user:{id, login, full_name, employee_id, must_change_password, rights}}`.

- [ ] **Step 1: test** `test_login.js`ga: `parseToken(issueToken(5, 2))` → `{userId:5, tv:2}`; eski `"<exp>.<sig>"` → null; muddati o'tgan → null; imzosi buzilgan → null. `sessionUser`: nofaol, bo'shatilgan xodim, tv farqi → null; to'g'ri → user (rights ichida).
- [ ] **Step 2:** FAIL. **Step 3:** implement. Login: body `{login, password}`; `login === 'admin'` → env parol; boshqasi → `SELECT … FROM web_users w LEFT JOIN employees e …` + `verifyPassword`; muvaffaqiyat → `last_login_at = now()`, `audit.log(...,'login')`. Noma'lum login va noto'g'ri parol bir xil xabar ("Login yoki parol noto'g'ri") va bir xil vaqt (noma'lum loginda ham soxta xesh tekshiriladi). IP himoyasi o'zgarmaydi. server.js: `app.use('/api', requireAuth, guard)` login/logout/session'dan keyin. `/api/a/badges` javobidan ruxsat yo'q sahifalar kaliti olib tashlanadi.
- [ ] **Step 4:** barcha `web/tests/*` PASS; `node --check src/server.js`. Commit.

### Task 4: Profil, foydalanuvchilar va jurnal API'si + mavjud amallarni jurnalga yozish

**Files:** Create `web/src/routes/users.js` (me + users + audit); Modify `server.js`, `routes/employees.js` (POST 201 → `audit.log(…,'employee.add', fullName)`), `routes/manage.js` (edit → `employee.edit` + o'zgargan maydonlar; active → `employee.active`; cancel → `penalty.cancel` + xodim ismi va kun)

**Interfaces — Produces (hammasi JSON):**
- `GET /api/me` → session user + `last_login_at`, `employee:{id, full_name, role}|null`.
- `POST /api/me/password {old_password, new_password}` → eski parol tekshiriladi (zaxira admin uchun 400 "Zaxira admin parolini Railway'da o'zgartiring"), `must_change_password=false`, `token_version+1`, yangi cookie beriladi.
- `POST /api/me/logout-all` → `token_version+1`, cookie tozalanadi.
- `GET /api/users` → `{users:[{id, login, full_name, employee_id, employee_name, employee_role, full, pages, actions, is_active, last_login_at}], employees:[{id, full_name, role, has_login}]}` (faol xodimlar tanlov uchun), `pages: PAGES, actions: ACTIONS, templates: TEMPLATES`.
- `POST /api/users {login, password, employee_id?, full_name?, pages, actions}` → 201 `{id}`; 409 band login/xodim; `canManage` xatosi → 403.
- `POST /api/users/:id {pages?, actions?, is_active?, full_name?}`; `POST /api/users/:id/password {password}` → `must_change_password=true`, `token_version+1`.
- `GET /api/audit?from&to` → `{rows:[{at, login, action, target}]}` (`parseRange` qayta ishlatiladi, oxirgi 1000).

- [ ] **Step 1:** prod'da `BEGIN…ROLLBACK` skript (scratchpad) yaratish/tahrirlash/parol tiklash SQL'ini va `lower(login)` unique to'qnashuvini tekshiradi — Task 6 dan keyin ishga tushadi; hozircha `node --check`.
- [ ] **Step 2:** implement; ruxsat tekshiruvi `guard` + `canManage`; `pages/actions` faqat `PAGES/ACTIONS` id'lari saqlanadi. Har muvaffaqiyatli yozuvdan keyin `audit.log`. Commit.

### Task 5: Frontend

**Files:** Modify `client/src/pages/Login.jsx` (login maydoni), `client/src/main.jsx`, `client/src/lib.js` (`useMe()` context), `client/src/pages/Employees.jsx`, `EmployeeDetail.jsx`, `components/CancelPenalty.jsx` (tugmalar `can()` bilan); Create `client/src/pages/Profile.jsx`, `Users.jsx`, `Audit.jsx`, `ChangePassword.jsx`

- [ ] **Step 1:** `main.jsx`: session'dan `user`; `must_change_password` → `ChangePassword` ekrani (boshqa hech narsa); menyu `GROUPS` `can(user.rights, id)` bilan filtrlanadi; yangi guruh "Boshqaruv" (`users` "Kirish loginlari", `audit` "Kim nima qildi") `users.manage` bo'lsa; pastda ism → `#/profile`; ruxsatsiz hash → "Bu sahifani ko'rishga ruxsatingiz yo'q"; bosh sahifa = birinchi ruxsatli, yo'q bo'lsa profil.
- [ ] **Step 2:** amal tugmalari: Xodim qo'shish (`employee.add`), Tahrirlash/Bo'shatish (`employee.edit`), Jarimani bekor qilish (`penalty.cancel`) ruxsat yo'q bo'lsa chizilmaydi.
- [ ] **Step 3:** Profil, Foydalanuvchilar (DataTable + yaratish/tahrirlash oynasi, shablon tugmalari "Faqat ko'radi" / "Ko'radi va o'zgartiradi", to'liq huquqlida belgilar qulflangan va izoh "Admin/rahbar — hamma narsa ochiq"), Jurnal (DataTable, davr bilan).
- [ ] **Step 4:** `npm run build` toza; headless Edge bilan fake server orqali login, menyu filtri, profil, users oynasi 1440/390 px skrinshot (prod'ga yozmasdan). Commit.

### Task 6: Prod'ga chiqarish

- [ ] **Step 1:** `bot/_backup_db.py` emas — faqat yangi jadvallar qo'shiladi; `alembic upgrade head` prod'da (push'dan oldin), `\d web_users` tekshiruvi.
- [ ] **Step 2:** Task 4 ROLLBACK skripti prod'da → OK, `web_users` bo'sh qoladi.
- [ ] **Step 3:** CLAUDE.md "Web panel → Auth" bo'limi yangilanadi; push; Railway Web-panel deploy SUCCESS; jonli: cookie'siz `/api/a/overview` 401; zaxira admin kirishi 200 va `/api/users` 200; yangi formatli soxta foydalanuvchi bo'lmagani uchun 403 yo'llari ROLLBACK skriptida tekshirilgan.
