/* Melores Mebel — Telegram Mini App. Bitta sahifali ilova: navigatsiya
   stack orqali (Telegram BackButton bilan), asosiy amal doim Telegram
   native MainButton'da. Rol aniqlanishi serverdan (`GET /me`) keladi —
   foydalanuvchi faqat o'z rolining ekranlarini ko'radi. */

const API_BASE = "/api/miniapp";
const root = document.getElementById("app");
const tabbarRoot = document.getElementById("tabbar");
const state = { employee: null, lang: "uz" };
const nav = { stack: [], section: null, module: null, transition: null };
let mainButtonHandler = null;
const MODULE_STORAGE_KEY = "miniapp_module";

/* ╔══════════════════════════════════════════════════════════════════════╗
   ║  DIQQAT: modul qiymati EKRANDAGI NOM BILAN MOS EMAS.                ║
   ║                                                                      ║
   ║    "mebel"      ->  "Fasad seh"       (MUZLATILGAN modul)           ║
   ║    "fasad_sex"  ->  "Nazorat Trello"  (faol ish)                    ║
   ║                                                                      ║
   ║  Ya'ni `"fasad_sex"` matni "Fasad seh"ni ANGLATMAYDI — u BOSHQA     ║
   ║  modul. Shu sabab kodda xom matn yozilmaydi, quyidagi konstantalar   ║
   ║  ishlatiladi (backend tomoni: `bot/utils/modules.py`).               ║
   ╚══════════════════════════════════════════════════════════════════════╝ */
const MODULE = {
  MEBEL: "mebel",            // ekranda "Fasad seh"
  NAZORAT_TRELLO: "fasad_sex",  // ekranda "Nazorat Trello" — "Fasad seh" EMAS
};
const isMebelModule = () => nav.module === MODULE.MEBEL;

/* Rol bo'yicha pastki tab-bar ta'rifi — har biri {key, icon, label, screen}.
   Birinchi element doim shu rolning "uy" ekrani (routeHome()/screenModuleChooser()
   shundan foydalanadi). Ekranlar/backend endpointlar modulga ("Fasad seh"/"Nazorat Trello")
   qarab filtrlanmaydi — xodimning o'z tayinlovlari (task_assignments/brigade_id)
   allaqachon qaysi bo'lim ekanidan qat'iy nazar to'g'ri ma'lumot qaytaradi, shu
   sabab tab to'plami faqat ROLga qarab tanlanadi. `module` faqat ishchining
   "Buyurtmalar" tab yorlig'ini Fasad sex uchun "Bosqichlar"ga almashtirish
   uchun ishlatiladi (pastda screenWorkerOrders). */
function tabDefsForRole(role, module) {
  // Korpus upakovka bo'limi xodimi (`/me.packing`): birinchi tab — QR skaner.
  // Upakovkachi (`/me.packing_kinds`): bitta tur — «Fasad upakovka» yoki «Korpus upakovka» tabi, ikkalasi — «Upakovka».
  const pkKinds = (state.employee && state.employee.packing_kinds) || [];
  const packingTab = pkKinds.length && module === MODULE.NAZORAT_TRELLO
    ? [{ key: "packing", icon: icon("qr"),
         label: pkKinds.length > 1 ? "tab_packing" : pkKinds[0] === "fasad" ? "tab_packing_fasad" : "tab_packing_korpus",
         screen: () => (pkKinds.length > 1 ? screenPackingHome() : screenPacking(pkKinds[0])) }] : [];
  // Moduli yo'q xodim (Fasad seh / mebel ishchisi), lekin upakovka topshirilgan (2026-12-13): faqat Upakovka + Profil —
  // boshqa tablar uning muzlatilgan mebel vazifalarini ko'rsatib qo'yardi.
  if (nav.packingOnly) return [...packingTab, { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile }];
  if (role === "worker") {
    return [
      ...packingTab,
      { key: "orders", icon: icon("box"), label: module === MODULE.NAZORAT_TRELLO ? "tab_stages" : "tab_orders", screen: screenWorkerOrders },
      { key: "tasks", icon: icon("list"), label: "tab_tasks", screen: () => screenTaskList("misc") },
      { key: "score", icon: icon("star"), label: "tab_score", screen: screenWorkerScore },
      { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile },
      // Raspilchi (departments.silent_penalty): ball yoziladi, lekin o'ziga ko'rsatilmaydi.
    ].filter((tab) => !(tab.key === "score" && state.employee && state.employee.hide_score));
  }
  // TZ 2/3-band: nazoratchi (sex nachalnigi) — "biriktirilgan yo'nalish
  // boardini boshqarish, MUDDATLARNI KUZATISH". Uning ekrani rahbarnikidan
  // ataylab boshqacha: sozlama/xodim qo'shish/jarima jadvali emas, TZ 6.1
  // dagi "Nazorat doskasi" mantiqi — kechikkan va to'xtatilgan ishlar bir
  // joyda, tepasida tasdiqlash kutayotgan so'rovlar.
  // Kuzatuvchi (TZ 3-band: "faqat ko'rish, o'zgartirish yo'q") — nazoratchi
  // bilan bir xil ekranlar; tasdiqlash tugmalari yashiriladi, server ham
  // yozuvchi so'rovni rad etadi (`observer_read_only_middleware`).
  if (role === "supervisor" || role === "observer") {
    return [
      { key: "control", icon: icon("alert"), label: "tab_control", screen: screenSupervisorHome },
      { key: "orders", icon: icon("box"), label: "tab_orders", screen: screenSupervisorOrders },
      { key: "employees", icon: icon("users"), label: "tab_employees", screen: screenSupervisorTeam },
      { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile },
    ];
  }
  if (role === "admin") {
    return [
      { key: "home", icon: icon("home"), label: "tab_home", screen: screenAdminHome },
      { key: "stats", icon: icon("chart"), label: "tab_stats", screen: screenFullStats },
      { key: "employees", icon: icon("users"), label: "tab_employees", screen: screenEmployees },
      { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile },
    ];
  }
  if (role === "brigadier") {
    return [
      ...packingTab,
      { key: "brigade", icon: icon("users"), label: "tab_brigade", screen: screenBrigadierHome },
      { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile },
    ];
  }
  if (role === "seller") {
    return [
      { key: "leads", icon: icon("briefcase"), label: "tab_leads", screen: () => screenSellerHome() },
      { key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile },
    ];
  }
  return [{ key: "profile", icon: icon("user"), label: "tab_profile", screen: screenProfile }];
}

function switchTab(tabKey, screenFn) {
  nav.section = tabKey;
  resetTo(screenFn);
}

function renderTabBar() {
  if (!tabbarRoot) return;
  if (!nav.module) {
    // Modul hali tanlanmagan (screenModuleChooser ekranida) — tab-bar modulga
    // tegishli, shu sabab modul tanlanmaguncha ko'rsatilmaydi.
    tabbarRoot.innerHTML = "";
    return;
  }
  const defs = tabDefsForRole(state.employee ? state.employee.role : null, nav.module);
  if (defs.length < 2) {
    tabbarRoot.innerHTML = "";
    return;
  }
  tabbarRoot.innerHTML = `
    <nav class="tab-bar">
      <div class="pill-bg" id="tab-pill"></div>
      ${defs.map((d) => `
        <button class="tab-item" data-key="${d.key}" aria-selected="${d.key === nav.section}">
          <span class="tab-ic">${d.icon}</span><span class="tab-lbl">${esc(t(d.label))}</span>
        </button>
      `).join("")}
    </nav>
  `;
  defs.forEach((d) => {
    tabbarRoot.querySelector(`[data-key="${d.key}"]`).onclick = () => switchTab(d.key, d.screen);
  });
  positionTabPill();
}

/* Aktiv tab tugmasi ustida sirg'anib yuruvchi fon — offsetLeft/offsetWidth
   orqali o'lchab joylashtiriladi (CSS Grid emas, tugmalar flex:1 bo'lgani
   uchun kengliklari teng, lekin haqiqiy piksel o'lchash oyna kengligidan
   qat'iy nazar to'g'ri ishlashini kafolatlaydi). */
function positionTabPill() {
  const pill = tabbarRoot.querySelector("#tab-pill");
  const active = tabbarRoot.querySelector('.tab-item[aria-selected="true"]');
  if (!pill || !active) return;
  pill.style.left = `${active.offsetLeft}px`;
  pill.style.width = `${active.offsetWidth}px`;
}
window.addEventListener("resize", () => positionTabPill());

/* Rol nomlari — SOF MATN (ikonkasiz), chunki bular `<option>` ichida ham
   ishlatiladi, u yerda SVG chizilmaydi. Ikonka alohida `ROLE_ICONS`da.
   "Rahbar" = SUPERVISOR: bo'lim boshlig'i, ishchilarning Pauza/Yakunlash
   so'rovlarini tasdiqlaydi. "Admin" = tizimning to'liq egasi. Avval
   SUPERVISOR "Nazoratchi", ADMIN esa "Rahbar/Admin" deb atalardi — ikkalasida
   ham "rahbar" so'zi bo'lgani uchun chalkashlik chiqardi. */
const ROLE_LABELS = {
  uz: {
    worker: "Ishchi", brigadier: "Brigadir", supervisor: "Rahbar",
    admin: "Admin", observer: "Kuzatuvchi", seller: "Sotuvchi",
  },
  ru: {
    worker: "Работник", brigadier: "Бригадир", supervisor: "Руководитель",
    admin: "Админ", observer: "Наблюдатель", seller: "Продавец",
  },
};

const ROLE_ICONS = {
  worker: "user", brigadier: "users", supervisor: "chart",
  admin: "settings", observer: "user", seller: "briefcase",
};

/* Mebel ("Fasad seh") ishlab chiqarishida atigi to'rt rol ishlatiladi —
   ishchi, brigadir, rahbar, admin. Kuzatuvchi/sotuvchi u yerda ma'noga ega
   emas, shuning uchun xodim qo'shish/tahrirlash ro'yxatida ko'rsatilmaydi
   (bo'lim ro'yxati modulga qarab filtrlangani bilan bir xil naqsh).
   "Nazorat Trello" moduli barcha rollarni saqlab qoladi. */
const MEBEL_ROLES = ["worker", "brigadier", "supervisor", "admin"];

/* Yangi xodim qo'shishda rahbar/admin tanlanmasin — ular boshqaruvchi,
   ishlab chiqarish ishini bajarmaydi, va bu rollar odatda kamdan-kam,
   alohida tayinlanadi (yangi xodim qo'shish orqali emas). Mavjud xodimni
   TAHRIRLASHDA esa cheklanmaydi (masalan ishchini brigadirlikka yoki
   brigadirni rahbarlikka ko'tarish shu orqali qilinadi). */
const NEW_EMPLOYEE_EXCLUDED_ROLES = ["admin", "supervisor"];
// Rahbar/kuzatuvchi ham xodim qo'shadi (2026-11-14) — faqat shu rollar (server ham tekshiradi).
const STAFF_ADDABLE_ROLES = ["worker", "brigadier", "seller"];

/* Claim amali -> i18n kaliti. Uchta amal ham (pauza/yakunlash/davom ettirish)
   rahbar tasdig'ini kutadi, shuning uchun ternary emas, jadval. */
const CLAIM_PENDING_KEYS = {
  pause: "claimPendingPause", finish: "claimPendingFinish", resume: "claimPendingResume",
};
const CLAIM_ACTION_KEYS = {
  pause: "claimActionPause", finish: "claimActionFinish", resume: "claimActionResume",
};

function rolesForModule(alwaysInclude) {
  const all = Object.keys(ROLE_LABELS[state.lang]);
  if (nav.module !== MODULE.MEBEL) return all;
  // Tahrirlashda xodimning JORIY roli ro'yxatdan tushib qolmasligi shart —
  // aks holda saqlash tugmasi uni jimgina boshqa rolga o'zgartirib yuboradi.
  return all.filter((r) => MEBEL_ROLES.includes(r) || r === alwaysInclude);
}

/* Chiziq-uslubidagi SVG ikon — index.html'dagi <symbol id="ic-*"> sprite'idan
   <use> orqali chizadi (emoji glyflar o'rniga, .claude/plans/10-miniapp-qayta-dizayn.md). */
function icon(name) {
  return `<svg class="ic-svg"><use href="#ic-${name}"></use></svg>`;
}

function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function t(key, ...args) {
  const entry = I18N[state.lang][key];
  return typeof entry === "function" ? entry(...args) : entry ?? key;
}

function tg() {
  return window.Telegram && window.Telegram.WebApp;
}

function showError(message) {
  if (message === STALE) return;
  const app = tg();
  if (app && app.showAlert) app.showAlert(message);
  else window.alert(message);
}

function formatDt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  const tash = new Date(d.getTime() + 5 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(tash.getUTCDate())}.${pad(tash.getUTCMonth() + 1)}.${tash.getUTCFullYear()} ${pad(tash.getUTCHours())}:${pad(tash.getUTCMinutes())}`;
}

/* Soat: "12,5 soat" / "12,5 ч" — o'nlik vergul bilan (ball kabi). */
function hoursText(h) {
  return `${String(h).replace(".", ",")} ${t("hourShort")}`;
}

function daysUntil(iso) {
  if (!iso) return null;
  return Math.floor((new Date(iso).getTime() - Date.now()) / 86400000);
}

/* daysUntil()'ni manfiylab kechikishni hisoblash noto'g'ri (har doim 1 kunga
   yuqoriga yaxlitlaydi, masalan 30 daqiqa kechikish "1 kun kechikdi" bo'lib
   chiqadi) — shuning uchun kechikish uchun alohida, to'g'ri floor yo'nalishi. */
function daysLate(iso) {
  if (!iso) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

/* Ball (KPI) ishorasidan rang klassini aniqlashning YAGONA joyi. Avval har
   bir ekran o'z ternary'sini yozardi va ular bir-biriga mos emas edi —
   ba'zilari manfiy ballni yashil (`>= 0 ? "positive"`), ba'zilari kulrang
   qoldirardi. Ball manfiy bo'lsa DOIM qizil bo'lishi shart: bu jarima,
   xodim uni darhol ko'rishi kerak.
     scoreClass()  -> .pos/.neg/.zero    (matn/raqam uchun)
     heroTone()    -> .positive/.critical (hero-tile uchun, mavjud nomlash)
     scoreSigned() -> "+5" / "-3" / "0"  (musbatga aniq "+" qo'yiladi) */
function scoreClass(value) {
  return value > 0 ? "pos" : value < 0 ? "neg" : "zero";
}

function heroTone(value) {
  return value > 0 ? "positive" : value < 0 ? "critical" : "";
}

function scoreSigned(value) {
  // Nazorat Trello jarimasi soatbay — kasr ball (-1,5).
  return (value > 0 ? "+" : "") + String(Math.round(value * 100) / 100).replace(".", ",");
}

function statusClass(status) {
  return { active: "st-active", overdue: "st-overdue", stopped: "st-stopped", completed: "", pending_setup: "st-warn" }[status] || "";
}

function statusLabel(status) {
  return t({ active: "statusActive", overdue: "statusOverdue", stopped: "statusStopped", completed: "statusCompleted", pending_setup: "statusPendingSetup" }[status] || "statusActive");
}

/* Har ekran chizilishi o'z raqamini oladi. Sekin tarmoqda foydalanuvchi boshqa tabga o'tib
   ulgursa, eski ekranning GET javobi kelganda u yangi ekran (va uning MainButton'i) ustidan
   chizilmasin — shu so'rov "eskirgan" deb to'xtatiladi. */
let renderSeq = 0;
const STALE = "__stale_render__";

async function api(path, opts = {}) {
  const seq = renderSeq;
  const app = tg();
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (app && app.initData) headers["X-Telegram-Init-Data"] = app.initData;
  // Ikkala modul (Fasad seh / Nazorat Trello) ma'lumoti aralashmasligi uchun
  // backend joriy modulni SHU sarlavhadan biladi (`miniapp/util.module_scope`).
  if (nav.module) headers["X-Module"] = nav.module;
  let res;
  try {
    res = await fetch(API_BASE + path, Object.assign({}, opts, { headers }));
  } catch (e) {
    throw new Error(t("err_network")); // "Failed to fetch" inglizcha chiqmasin
  }
  if (!opts.method && seq !== renderSeq) {
    const stale = new Error(STALE);
    stale.stale = true;
    throw stale;
  }
  let body = null;
  try {
    body = await res.json();
  } catch (e) {
    /* bo'sh javob */
  }
  if (!res.ok) {
    // Server ba'zan xom kod qaytaradi ("not_found", "forbidden") — foydalanuvchiga oddiy so'z bilan.
    let msg = body && body.error;
    if (!msg || /^[a-z_]+$/.test(msg)) {
      msg = t(res.status === 404 ? "err_not_found" : res.status === 403 ? "err_forbidden" : "error_generic");
    }
    const error = new Error(msg);
    error.status = res.status;
    throw error;
  }
  return body;
}

function setScreen(html) {
  root.innerHTML = html;
}

function hideMainButton() {
  const app = tg();
  if (!app) return;
  if (mainButtonHandler) {
    app.MainButton.offClick(mainButtonHandler);
    mainButtonHandler = null;
  }
  app.MainButton.hide();
}

function setMainButton(text, onClick, color) {
  const app = tg();
  if (!app) return;
  if (mainButtonHandler) app.MainButton.offClick(mainButtonHandler);
  mainButtonHandler = onClick;
  app.MainButton.setText(text);
  // Rang berilmasa — Telegram mavzusi rangi. Avval oldingi ekranning rangi qolib ketardi
  // (to'xtatgandan keyin "Davom ettirish" qizil chiqardi).
  app.MainButton.setParams({ color: color || (app.themeParams && app.themeParams.button_color) || "#4f3ff0" });
  app.MainButton.onClick(mainButtonHandler);
  app.MainButton.show();
}

async function show(renderFn, ...args) {
  nav.stack.push([renderFn, args]);
  nav.transition = "fwd";
  await renderCurrent();
}

async function goBack() {
  if (activeScanner) return activeScanner.close(); // ochiq skaner — orqaga = yopish (kamera o'chadi)
  if (nav.stack.length > 1) {
    nav.stack.pop();
    nav.transition = "back";
    await renderCurrent();
  }
}

async function resetTo(renderFn, ...args) {
  nav.stack = [[renderFn, args]];
  nav.transition = "fade";
  await renderCurrent();
}

/* Joriy ekranni (stackning eng ustidagi yozuvini) YANGI ma'lumot bilan
   qayta chizadi — orqaga qaytishni yo'qotmaydi (resetTo kabi butun stackni
   o'chirmaydi) va stackni o'smaydi (show kabi ustiga qo'shib bormaydi).
   "Shu ekranni o'zini yangilash" holatlari uchun (masalan bir amaldan keyin
   yoki forma turini almashtirganda) mo'ljallangan. */
async function replaceTop(renderFn, ...args) {
  nav.stack[nav.stack.length - 1] = [renderFn, args];
  await renderCurrent();
}

/* Birlashgan bo'limlar (2026-12-11, server: utils/sections.py, `/me.sections`): Vazifa va Checklist
   Mini App'lari shu domenning /vazifa/ va /checklist/ yo'lida — kartochka o'sha sahifani ochadi,
   u yerdagi "Orqaga" shu yerga qaytaradi. Har rolning birinchi tab ekranida chiqadi. */
function sectionCardsHtml() {
  const s = (state.employee && state.employee.sections) || {};
  const cards = [];
  if (s.vazifa) cards.push(`<button class="nav-card" data-section-url="/vazifa/"><span class="ic">${icon("list")}</span><span class="grow">${esc(t("section_vazifa"))}</span><span class="chev">›</span></button>`);
  if (s.checklist) cards.push(`<button class="nav-card" data-section-url="/checklist/"><span class="ic">${icon("check")}</span><span class="grow">${esc(t("section_checklist"))}</span><span class="chev">›</span></button>`);
  // Ta'minot zakazlari (`/me.supply`, miniapp/api/supply.py) — sotuvchiga faqat o'z zakazlari
  if (state.employee && state.employee.supply && nav.module === MODULE.NAZORAT_TRELLO) cards.push(`<button class="nav-card" data-supply="1"><span class="ic">${icon("box")}</span><span class="grow">${esc(t("supplyOrders"))}</span><span class="chev">›</span></button>`);
  return cards.length ? `<div class="section-cards">${cards.join("")}</div>` : "";
}

function bindSectionCards() {
  root.querySelectorAll("[data-section-url]").forEach((el) => {
    el.onclick = () => { location.href = el.dataset.sectionUrl; };
  });
  root.querySelectorAll("[data-supply]").forEach((el) => { el.onclick = () => show(screenSupplyOrders); });
}

function insertSectionCards() {
  const html = sectionCardsHtml();
  if (!html || root.querySelector(".section-cards")) return;
  const title = root.querySelector(".page-title, .greet");
  if (title) title.insertAdjacentHTML("afterend", html);
  else root.insertAdjacentHTML("afterbegin", html);
  bindSectionCards();
}

async function renderCurrent() {
  const seq = ++renderSeq;
  const app = tg();
  if (app) {
    if (nav.stack.length > 1) app.BackButton.show();
    else app.BackButton.hide();
  }
  hideMainButton();
  const [fn, args] = nav.stack[nav.stack.length - 1];
  try {
    await fn(...args);
  } catch (e) {
    if (e && e.stale) return;
    setScreen(`<p class="error-banner">${esc(e.message || t("error_generic"))}</p><button class="btn" id="btn-retry">${esc(t("retry"))}</button>`);
    root.querySelector("#btn-retry").onclick = renderCurrent;
  }
  if (seq !== renderSeq) return;
  if (nav.stack.length === 1 && state.employee && nav.module) {
    const first = tabDefsForRole(state.employee.role, nav.module)[0];
    if (first && nav.section === first.key) insertSectionCards();
  }
  applyStagger();
  animateNumbers();
  if (nav.transition) {
    root.classList.remove("enter-fwd", "enter-back", "enter-fade");
    void root.offsetWidth; // reflow — animatsiyani qayta ishga tushirish uchun
    root.classList.add("enter-" + nav.transition);
    nav.transition = null;
  }
  renderTabBar();
}

/* Har bir ekran render bo'lgach avtomatik ishga tushadi — screen funksiyalarining
   HTML shablonlarini o'zgartirmasdan, kartochka ro'yxatlarga ketma-ket kirish
   animatsiyasini (stagger) qo'shadi. Kamayish (prefers-reduced-motion) CSS'ning
   o'zida hal qilinadi. */
const STAGGER_SELECTOR = ".nav-card, .task-card, .hero-tile, .member-card, .stat-row, " +
  ".emp-row, .lead-card, .alert-card, .fin-card, .kpi-list-item, .settings-row, .toggle-row, .radio-row";
function applyStagger() {
  root.querySelectorAll(STAGGER_SELECTOR).forEach((el, i) => {
    el.classList.add("stagger");
    el.style.setProperty("--i", i);
  });
}

/* Hero-tile va ball raqamlarini 0'dan yakuniy qiymatgacha sanaydi. Matnning
   raqam bo'lmagan qismini (belgi, qo'shimcha matn) o'zgarishsiz qoldiradi;
   raqam ko'rinishida bo'lmagan qiymatlarni (masalan "—", "⚠️", xodim ismi)
   butunlay o'tkazib yuboradi. */
function animateNumbers() {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  root.querySelectorAll(".hero-tile .num, .chart-head .big").forEach((el) => {
    const m = el.textContent.match(/^([+-]?)(\d+)(.*)$/);
    if (!m) return;
    const [, sign, digits, suffix] = m;
    const target = Number(digits);
    // Sana/vaqt ("03.12.2026 02:41") raqam emas — sanalsa boshidagi 0 yo'qolardi ("3.12").
    if (!target || /^0\d/.test(digits) || /[.:]\d/.test(suffix)) return;
    const start = performance.now();
    const dur = 650;
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = `${sign}${Math.round(target * eased)}${suffix}`;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/* ---------- Ishchi ekranlari ---------- */

async function screenWorkerOrders() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [orders, score] = await Promise.all([api("/tasks"), api("/score")]);
  const openTasks = orders.filter((tsk) => tsk.deadline && (tsk.status === "active" || tsk.status === "overdue"));
  const nearest = openTasks.length
    ? openTasks.reduce((a, b) => (new Date(a.deadline) < new Date(b.deadline) ? a : b))
    : null;
  const nearestDays = nearest ? daysUntil(nearest.deadline) : null;
  const nearestPast = nearest ? new Date(nearest.deadline) < new Date() : false;
  // Muddati o'tgan bo'lsa bu OGOHLANTIRISH emas, KRITIK holat — avval sariq
  // "warn" rangida va "⚠️" belgisi bilan ko'rsatilardi, ya'ni muddati bugun
  // tugaydigan vazifadan farq qilmasdi. Kechikish kunini `daysLate()` bilan
  // hisoblaymiz (`daysUntil()`ni manfiylash 1 kunga yuqoriga yaxlitlaydi).
  const nearestTone = nearestDays === null ? "" : nearestPast ? "critical" : nearestDays <= 1 ? "warn" : "";
  const nearestText =
    nearestDays === null
      ? "—"
      : nearestPast
        ? esc(daysLate(nearest.deadline) ? t("lateUnitShort", daysLate(nearest.deadline)) : t("statusOverdue"))
        : nearestDays > 0 ? `${nearestDays} ${esc(t("dayUnitShort"))}` : esc(t("daysLeft", 0));

  setScreen(`
    <p class="greet-wave">${esc(t("greeting"))}</p>
    <p class="greet">${esc(state.employee.full_name)} 👋</p>
    <div class="hero-row">
      <div class="hero-tile ${heroTone(score.total)}"><span class="num">${scoreSigned(score.total)}</span><span class="lbl">${esc(t("currentMonthScore"))}</span></div>
      <div class="hero-tile ${nearestTone}"><span class="num">${nearestText}</span><span class="lbl">${esc(t("nearestDeadline"))}</span></div>
    </div>
    <p class="section-lbl">${esc(t(nav.module === MODULE.NAZORAT_TRELLO ? "myStages" : "myOrders"))}</p>
    ${orders.length ? orders.map((tsk, i) => `
      <button class="task-card ${statusClass(tsk.status)}" data-i="${i}">
        <p class="t-title">${esc(tsk.title)}</p>
        <p class="t-sub">${esc(tsk.department || "")}</p>
        <span class="t-status">${taskStatusLine(tsk)}</span>
      </button>
    `).join("") : `<p class="empty-state">${esc(t(nav.module === MODULE.NAZORAT_TRELLO ? "noStages" : "noOrders"))}</p>`}
  `);
  root.querySelectorAll(".task-card").forEach((el) => {
    const tsk = orders[Number(el.dataset.i)];
    el.onclick = () => show(screenTaskDetail, tsk.id);
  });
}

/* TZ 6.2: maxsus vazifaning TURI — barqaror ichki identifikator, i18n.js'dagi
   mos "miscCategoryX" kaliti bilan chiqariladi.

   DIQQAT, uchinchi ma'no: bu yerdagi "fasad_sex" — MODUL EMAS. U ishlab
   chiqarish sexi uchun vazifa turi (`tasks.misc_category`), yuqoridagi
   `MODULE.NAZORAT_TRELLO` bilan bir xil matn bo'lsa ham butunlay boshqa
   narsa va boshqa ustunda yashaydi. Solishtirishda aralashtirmang. */
const MISC_CATEGORIES = ["office", "fasad_sex", "installer", "welder"];
function miscCategoryKey(v) {
  return "miscCategory" + v.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
}

async function screenTaskList(kind, category) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const url = kind === "order" ? "/tasks" : `/misctasks${category ? `?category=${encodeURIComponent(category)}` : ""}`;
  const tasks = await api(url);
  const filterHtml = kind === "misc" ? `
    <div class="field"><label>${esc(t("miscCategoryLabel"))}</label>
      <select id="f-category-filter">
        <option value="">${esc(t("miscCategoryAll"))}</option>
        ${MISC_CATEGORIES.map((c) => `<option value="${c}" ${category === c ? "selected" : ""}>${esc(t(miscCategoryKey(c)))}</option>`).join("")}
      </select>
    </div>` : "";
  if (!tasks.length) {
    setScreen(`<p class="page-title">${esc(kind === "order" ? t("myOrders") : t("myTasks"))}</p>${filterHtml}<p class="empty-state">${esc(kind === "order" ? t("noOrders") : t("noTasks"))}</p>`);
  } else {
    setScreen(`
      <p class="page-title">${esc(kind === "order" ? t("myOrders") : t("myTasks"))}</p>
      ${filterHtml}
      ${tasks.map((tsk, i) => `
        <button class="task-card ${statusClass(tsk.status)}" data-i="${i}">
          <p class="t-title">${esc(tsk.title)}</p>
          <p class="t-sub">${esc(tsk.department || "")}</p>
          <span class="t-status">${taskStatusLine(tsk)}</span>
        </button>
      `).join("")}
    `);
    root.querySelectorAll(".task-card").forEach((el) => {
      const tsk = tasks[Number(el.dataset.i)];
      el.onclick = () => show(screenTaskDetail, tsk.id);
    });
  }
  const filterSel = root.querySelector("#f-category-filter");
  if (filterSel) filterSel.onchange = () => replaceTop(screenTaskList, kind, filterSel.value || undefined);
}

function taskStatusLine(tsk) {
  if (tsk.status === "stopped") return `${icon("stop")} ${esc(t("statusStopped"))}`;
  if (tsk.status === "overdue") {
    const days = tsk.deadline ? daysLate(tsk.deadline) : null;
    return `${icon("alert")} ${days ? esc(t("daysLate", days)) : esc(t("statusOverdue"))}`;
  }
  if (tsk.status === "active" && tsk.deadline) {
    const days = daysUntil(tsk.deadline);
    return `${icon("clock")} ${esc(t("daysLeft", days))}`;
  }
  return esc(statusLabel(tsk.status));
}

async function screenTaskDetail(taskId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const tsk = await api(`/tasks/${taskId}`);
  const isMebel = tsk.module === MODULE.MEBEL;
  // Nazorat Trello zakazi: vaqt va ball faqat Trello'dan — ishchiga tugma yo'q.
  const trelloOnly = isMebel || (tsk.module === MODULE.NAZORAT_TRELLO && tsk.task_type === "order");
  // STOPPED ham: davom ettirish ham endi tasdiq kutadigan so'rov.
  const pending = isMebel && tsk.status !== "completed" ? (await api(`/tasks/${taskId}/claim-status`)).pending_claim : null;
  const pillClass = tsk.status === "overdue" ? "critical" : tsk.status === "stopped" ? "neutral" : "positive";

  setScreen(`
    <p class="page-title">${esc(tsk.title)}</p>
    <span class="status-pill ${pillClass}">${esc(statusLabel(tsk.status))}</span>
    <div class="panel">
      <div class="kv-row"><span class="k">${esc(t("deadline"))}</span><span class="v">${esc(formatDt(tsk.deadline))}</span></div>
      ${tsk.status === "overdue" && tsk.deadline ? `<div class="kv-row"><span class="k">${esc(t("lateness"))}</span><span class="v">${esc(t("daysLate", daysLate(tsk.deadline)))}</span></div>` : ""}
      <div class="kv-row"><span class="k">${esc(t("department"))}</span><span class="v">${esc(tsk.department || "—")}</span></div>
      ${tsk.client_name ? `<div class="kv-row"><span class="k">${esc(t("client"))}</span><span class="v">${esc(tsk.client_name)}</span></div>` : ""}
    </div>
    ${pending ? `
      <div class="alert-card"><span class="ic">${icon("clock")}</span><span class="grow">${esc(t(CLAIM_PENDING_KEYS[pending.action_type]))}</span></div>
    ` : !trelloOnly && (tsk.status === "active" || tsk.status === "overdue") ? `<button class="btn" id="btn-stop">${icon("stop")} ${esc(t("stop"))}</button>` : ""}
  `);

  // Mebel: ishchi profilida Pauza/Yakunlash tugmasi umuman yo'q — faqat
  // kelgan ish ma'lumoti (va tepadagi pending-claim holati, bo'lsa) ko'rinadi.
  // Amalni endi faqat brigadir o'zining "Brigada" ekranidan turib bosadi.
  if (trelloOnly || pending) return;

  const stopBtn = root.querySelector("#btn-stop");
  if (stopBtn) stopBtn.onclick = () => show(screenStopTask, taskId);

  if (tsk.status === "active" || tsk.status === "overdue") {
    setMainButton(`✅ ${t("finish")}`, async () => {
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api(`/tasks/${taskId}/finish`, { method: "POST" });
        await replaceTop(screenTaskDetail, taskId);
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    }, "#158f5c");
  } else if (tsk.status === "stopped") {
    setMainButton(`▶️ ${t("resume")}`, async () => {
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api(`/tasks/${taskId}/resume`, { method: "POST" });
        await replaceTop(screenTaskDetail, taskId);
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    });
  } else if (tsk.status === "pending_setup") {
    // Boshlash odatda admin/nazoratchi tomonidan sozlanadi (deadline/xodim),
    // shu bosqichda ishchi tomonidan amal yo'q.
  }
}

async function screenStopTask(taskId) {
  setScreen(`
    <p class="page-title">${esc(t("stopReasonPrompt"))}</p>
    <div class="field"><textarea id="reason" placeholder="${esc(t("stopReasonPlaceholder"))}"></textarea></div>
  `);
  setMainButton(`🛑 ${t("stop")}`, async () => {
    const reason = root.querySelector("#reason").value.trim();
    if (!reason) {
      showError(t("stopReasonPlaceholder"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/tasks/${taskId}/stop`, { method: "POST", body: JSON.stringify({ reason }) });
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#d63356");
}

async function screenWorkerScore() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const data = await api("/score");
  const maxAbs = Math.max(1, ...data.logs.map((l) => Math.abs(l.score)));

  setScreen(`
    <p class="page-title">${esc(t("myScore"))}</p>
    <div class="chart-box">
      <div class="chart-head"><span>${esc(t("currentMonth"))}</span><span class="big ${scoreClass(data.total)}">${scoreSigned(data.total)} ${state.lang === "ru" ? "баллов" : "ball"}</span></div>
      ${data.logs.slice(0, 12).map((l) => `
        <div class="bar-row ${scoreClass(l.score)}">
          <span class="day">${formatDt(l.created_at).slice(0, 5)}</span>
          <div class="bar-track"><div class="bar-fill ${scoreClass(l.score)}" style="width:${(Math.abs(l.score) / maxAbs) * 50}%"></div></div>
          <span class="val">${scoreSigned(l.score)}</span>
        </div>
      `).join("")}
    </div>
    ${data.logs.length ? `<p class="section-lbl">${esc(t("details"))}</p>${data.logs.map((l) => `
      <div class="kpi-list-item ${scoreClass(l.score)}">
        <span class="d">${formatDt(l.created_at).slice(0, 5)}</span>
        <span class="why">${esc(l.reason)}</span>
        <span class="amt">${scoreSigned(l.score)}</span>
      </div>
    `).join("")}` : `<p class="empty-state">${esc(t("noScoreYet"))}</p>`}
  `);
}

/* ---------- Rahbar/Nazoratchi ekranlari ---------- */

async function screenAdminHome() {
  // Mebel ("Fasad seh"): Kunlik hisobot va "barcha vazifalar" ko'rish endi
  // faqat Nazorat Trello uchun — bu ikkala nav-card mebel
  // kontekstida umuman ko'rsatilmaydi. Maxsus topshiriq YARATISH ("Yangi
  // vazifa" tugmasi) esa ikkala modulda ham qoladi.
  const mebelOnly = isMebelModule();
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [d, pendingSetup, reassignCandidates, pendingClaims] = await Promise.all([
    api("/admin/dashboard"), api("/admin/pending-setup"), api("/admin/reassign-candidates"), api("/admin/pending-claims"),
  ]);
  setScreen(`
    <p class="page-title">${esc(t("dashboard"))}</p>
    <div class="hero-row">
      <div class="hero-tile"><span class="num">${d.active_employees}</span><span class="lbl">${esc(t("activeEmployees"))}</span></div>
      <div class="hero-tile positive"><span class="num">${d.completed_this_month}</span><span class="lbl">${esc(t("completedThisMonth"))}</span></div>
    </div>
    <div class="hero-row">
      <div class="hero-tile ${heroTone(d.avg_score)}"><span class="num">${scoreSigned(d.avg_score)}</span><span class="lbl">${esc(t("avgScore"))}</span></div>
      <div class="hero-tile"><span class="num" style="font-size:15px;font-family:var(--font)">${esc(d.top_performer || "—")}</span><span class="lbl">${esc(t("topPerformer"))}</span></div>
    </div>
    <button class="nav-card accent" id="nav-newtask"><span class="ic">${icon("plus")}</span><span class="grow">${esc(t("newTaskCta"))}</span><span class="chev">›</span></button>
    ${pendingSetup.length ? `<button class="alert-card" id="nav-pending-setup"><span class="ic">${icon("clock")}</span><span class="grow">${esc(t("pendingSetupAlert", pendingSetup.length))}</span><span class="chev">›</span></button>` : ""}
    ${reassignCandidates.length ? `<button class="alert-card" id="nav-reassign"><span class="ic">${icon("repeat")}</span><span class="grow">${esc(t("reassignAlert", reassignCandidates.length))}</span><span class="chev">›</span></button>` : ""}
    ${pendingClaims.length ? `<button class="alert-card" id="nav-pending-claims"><span class="ic">${icon("list")}</span><span class="grow">${esc(t("pendingClaimsAlert", pendingClaims.length))}</span><span class="chev">›</span></button>` : ""}
    ${mebelOnly ? "" : `<button class="nav-card" id="nav-orders"><span class="ic">${icon("box")}</span><span class="grow">${esc(t("ordersNav"))}</span><span class="chev">›</span></button>`}
    ${mebelOnly ? "" : `<button class="nav-card" id="nav-misctasks"><span class="ic">${icon("folder")}</span><span class="grow">${esc(t("miscTasksNav"))}</span><span class="chev">›</span></button>`}
    ${mebelOnly ? "" : `<button class="nav-card" id="nav-packing"><span class="ic">${icon("qr")}</span><span class="grow">${esc(t("packingTitle"))}</span><span class="chev">›</span></button>`}
    ${mebelOnly ? "" : `<button class="nav-card" id="nav-fasad"><span class="ic">${icon("material")}</span><span class="grow">${esc(t("fasadTitle"))}</span><span class="chev">›</span></button>`}
  `);
  const packingBtn = root.querySelector("#nav-packing");
  if (packingBtn) packingBtn.onclick = () => show(screenPackingHome);
  const fasadBtn = root.querySelector("#nav-fasad");
  if (fasadBtn) fasadBtn.onclick = () => show(screenFasad);
  root.querySelector("#nav-newtask").onclick = () => show(screenNewTaskForm);
  const pendingBtn = root.querySelector("#nav-pending-setup");
  if (pendingBtn) pendingBtn.onclick = () => show(screenPendingSetup);
  const reassignBtn = root.querySelector("#nav-reassign");
  if (reassignBtn) reassignBtn.onclick = () => show(screenReassignList);
  const claimsBtn = root.querySelector("#nav-pending-claims");
  if (claimsBtn) claimsBtn.onclick = () => show(screenPendingClaims);
  const miscTasksBtn = root.querySelector("#nav-misctasks");
  if (miscTasksBtn) miscTasksBtn.onclick = () => show(screenAdminMiscTasks);
  const ordersBtn = root.querySelector("#nav-orders");
  if (ordersBtn) ordersBtn.onclick = () => show(screenAdminOrders);
}

/* TZ 2.3/2.6-band: rahbar uchun OCHIQ buyurtmalar ro'yxati. Ilgari ishlab
   turgan buyurtmaga hech qayerdan yetib bo'lmasdi — faqat "sozlash
   kutilmoqda" va "ko'rib chiqish kutilmoqda" navbatlari bor edi. */
async function screenAdminOrders() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const orders = await api("/admin/orders");
  setScreen(`
    <p class="page-title">${esc(t("ordersNav"))}</p>
    ${orders.length ? orders.map((o, i) => `
      <button class="task-card ${statusClass(o.status)}" data-i="${i}">
        <p class="t-title">${o.is_urgent ? "🔥 " : ""}${esc(o.title)}</p>
        <p class="t-sub">${esc(o.department || "")}</p>
        <span class="t-status">${taskStatusLine(o)}</span>
      </button>
    `).join("") : `<p class="empty-state">${esc(t("noOrders"))}</p>`}
  `);
  root.querySelectorAll(".task-card").forEach((el) => {
    el.onclick = () => show(screenAdminOrderDetail, orders[Number(el.dataset.i)]);
  });
}

async function screenAdminOrderDetail(order) {
  // Zakaz faqat Trello'dan boshqariladi (muddat/srochnost/ijrochi) — bu yerda
  // faqat ko'rish; backend ham /deadline, /urgent'ni 409 qiladi.
  setScreen(`
    <p class="page-title">${order.is_urgent ? "🔥 " : ""}${esc(order.title)}</p>
    <p class="page-sub">${esc(order.department || "")} · ${taskStatusLine(order)}</p>
    <div class="panel">
      <div class="kv-row"><span class="k">${esc(t("deadline"))}</span><span class="v">${esc(formatDt(order.deadline))}</span></div>
    </div>
    <p class="hint">${esc(t("assignViaTrelloHint"))}</p>
  `);
}

async function screenAdminMiscTasks(category) {
  /* Fasad sex TZ, Phase 9 tuzatish: admin/nazoratchi uchun HAMMA MISC
     vazifalar ro'yxati (worker-scoped `/misctasks`dan farqli, faqat o'ziga
     biriktirilganlar bilan cheklanmagan) — `screenTaskList`dagi bitta
     kategoriya-filtri naqshi bilan bir xil. */
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const url = `/admin/misctasks${category ? `?category=${encodeURIComponent(category)}` : ""}`;
  const tasks = await api(url);
  const filterHtml = `
    <div class="field"><label>${esc(t("miscCategoryLabel"))}</label>
      <select id="f-category-filter">
        <option value="">${esc(t("miscCategoryAll"))}</option>
        ${MISC_CATEGORIES.map((c) => `<option value="${c}" ${category === c ? "selected" : ""}>${esc(t(miscCategoryKey(c)))}</option>`).join("")}
      </select>
    </div>`;
  setScreen(`
    <p class="page-title">${esc(t("miscTasksNav"))}</p>
    ${filterHtml}
    ${tasks.length ? tasks.map((tsk) => `
      <div class="fin-card">
        <div class="top"><span class="task">${esc(tsk.title)}</span></div>
        <div class="amount-row">
          ${tsk.misc_category ? `<span class="status-pill neutral">${esc(t(miscCategoryKey(tsk.misc_category)))}</span>` : ""}
          <span class="status-pill ${tsk.status === "active" ? "positive" : tsk.status === "overdue" ? "critical" : "neutral"}">${esc(statusLabel(tsk.status))}</span>
        </div>
        <p class="hint">${esc(tsk.assigned_employee_names.length ? tsk.assigned_employee_names.join(", ") : "—")}</p>
      </div>
    `).join("") : `<p class="empty-state">${esc(t("noMiscTasksAdmin"))}</p>`}
  `);
  const filterSel = root.querySelector("#f-category-filter");
  if (filterSel) filterSel.onchange = () => replaceTop(screenAdminMiscTasks, filterSel.value || undefined);
}

async function screenNewTaskForm(kind) {
  // Mebel ("Fasad seh"): buyurtmalar endi faqat Trello orqali yaratiladi
  // (`trello_ingest_job`) — bu ekranda Buyurtma varianti umuman ko'rsatilmaydi,
  // faqat Maxsus topshiriq (misc) qoladi.
  // 2026-10-06: Nazorat Trello'da ham zakaz FAQAT Trello'da beriladi
  // (`jobs/nazorat_trello_watch_job.py` ishchiga xabar yuboradi) — ikkala
  // modulda ham bu ekranda faqat Maxsus topshiriq qoladi.
  const trelloOnly = true;
  kind = "misc";
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [departments, employees] = await Promise.all([
    trelloOnly ? Promise.resolve([]) : api("/admin/departments"), api("/admin/employees"),
  ]);
  const activeEmployees = employees.filter((e) => e.is_active);
  let selectedBrigadierId = null;

  async function renderBrigadierPicker(departmentId) {
    const container = root.querySelector("#brigadier-picker");
    if (!container) return;
    selectedBrigadierId = null;
    if (!departmentId) {
      container.innerHTML = `<p class="hint">${esc(t("pickDepartmentFirst"))}</p>`;
      return;
    }
    container.innerHTML = `<p class="loading">${esc(t("loading"))}</p>`;
    const brigadiers = await api(`/admin/departments/${departmentId}/brigadiers`);
    if (!brigadiers.length) {
      container.innerHTML = `<p class="empty-state">${esc(t("noBrigadierInDept"))}</p>`;
      return;
    }
    container.innerHTML = brigadiers.map((b, i) => `
      <button class="radio-row" data-i="${i}">${esc(b.brigadier_name)} <span class="hint">(${esc(b.brigade_name)})</span></button>
    `).join("");
    container.querySelectorAll(".radio-row").forEach((el) => {
      const b = brigadiers[Number(el.dataset.i)];
      el.onclick = () => {
        selectedBrigadierId = b.brigadier_id;
        container.querySelectorAll(".radio-row").forEach((r) => r.setAttribute("aria-selected", r === el));
      };
    });
  }

  setScreen(`
    <p class="page-title">${esc(t("newTask"))}</p>
    ${trelloOnly ? "" : `
    <div class="segmented" id="type-toggle">
      <button data-kind="order" aria-selected="${kind === "order"}">${esc(t("orderType"))}</button>
      <button data-kind="misc" aria-selected="${kind === "misc"}">${esc(t("miscType"))}</button>
    </div>
    `}
    ${kind === "order" ? `
      <div class="field"><label>${esc(t("title"))}</label><input id="f-title" type="text" /></div>
      <div class="field"><label>${esc(t("description"))}</label><textarea id="f-desc"></textarea></div>
      <div class="field"><label>${esc(t("deadline"))}</label><input id="f-deadline" type="datetime-local" /></div>
      <div class="field"><label>${esc(t("departmentField"))}</label>
        <select id="f-dept"><option value="">—</option>${departments.filter((d) => d.module !== MODULE.MEBEL).map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</select>
      </div>
      <label class="check-row"><input type="checkbox" id="f-urgent" />${esc(t("isUrgentField"))}</label>
      <p class="section-lbl">${esc(t("brigadierField"))}</p>
      <div id="brigadier-picker"><p class="hint">${esc(t("pickDepartmentFirst"))}</p></div>
      <div class="field"><label>${esc(t("clientName"))}</label><input id="f-client-name" type="text" /></div>
      <div class="field"><label>${esc(t("clientPhone"))}</label><input id="f-client-phone" type="text" inputmode="tel" /></div>
      <p class="section-lbl">${esc(t("sellersField"))} (≤3)</p>
      ${activeEmployees.filter((e) => e.role === "seller").map((e) => `
        <label class="check-row"><input type="checkbox" value="${e.id}" class="f-seller" />${esc(e.full_name)}</label>
      `).join("") || `<p class="hint">${esc(t("noSellers"))}</p>`}
    ` : `
      <div class="field"><label>${esc(t("miscTaskText"))}</label><input id="f-text" type="text" placeholder="${esc(t("miscTaskTextPh"))}" /></div>
      <div class="field"><label>${esc(t("deadline"))}</label><input id="f-deadline" type="datetime-local" /></div>
      <div class="field"><label>${esc(t("miscCategoryLabel"))}</label>
        <select id="f-category">
          <option value="">—</option>
          ${MISC_CATEGORIES.map((c) => `<option value="${c}">${esc(t(miscCategoryKey(c)))}</option>`).join("")}
        </select>
      </div>
      <p class="section-lbl">${esc(t("employeesField"))} (≤3)</p>
      ${/* TZ 6.2/6.3-band: vazifa turlaridan biri aynan "OFIS XODIMLARI", va
            6.3 "rahbar ISTALGAN xodimga vazifa berib, muddat qo'ya oladi"
            deydi. Ilgari bu ro'yxat worker/brigadir bilan cheklangan edi,
            ya'ni ofis xodimi (nazoratchi/sotuvchi/kuzatuvchi) tanlanmasdi va
            `miscCategoryOffice` kategoriyasi amalda ishlatib bo'lmasdi.
            MEBEL ("Fasad seh") MUZLATILGAN: u yerda 2026-07-29 dagi ataylab
            qilingan cheklov (faqat worker/brigadir) o'z holicha qoladi —
            kengaytirish faqat Nazorat Trello talabi. */
        (isMebelModule()
          ? activeEmployees.filter((e) => e.role === "worker" || e.role === "brigadier")
          : activeEmployees).map((e) => `
        <label class="check-row"><input type="checkbox" value="${e.id}" class="f-emp" />${esc(e.full_name)} — ${esc(e.role_label)}</label>
      `).join("")}
    `}
  `);

  root.querySelectorAll("#type-toggle button").forEach((btn) => {
    btn.onclick = () => replaceTop(screenNewTaskForm, btn.dataset.kind);
  });

  if (kind === "order") {
    root.querySelector("#f-dept").onchange = (ev) => renderBrigadierPicker(ev.target.value);

    setMainButton(`➕ ${t("create")}`, async () => {
      const title = root.querySelector("#f-title").value.trim();
      const deptId = root.querySelector("#f-dept").value;
      const deadlineRaw = root.querySelector("#f-deadline").value;
      if (!title || !deptId || !deadlineRaw || !selectedBrigadierId) {
        showError(`${t("title")}, ${t("departmentField")}, ${t("deadline")}, ${t("brigadierField")}`);
        return;
      }
      const sellerIds = Array.from(root.querySelectorAll(".f-seller:checked")).map((el) => Number(el.value));
      if (sellerIds.length > 3) {
        showError(t("sellersField"));
        return;
      }
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api("/admin/tasks", {
          method: "POST",
          body: JSON.stringify({
            title,
            description: root.querySelector("#f-desc").value.trim() || null,
            deadline: new Date(deadlineRaw).toISOString(),
            department_id: Number(deptId),
            brigadier_id: selectedBrigadierId,
            client_full_name: root.querySelector("#f-client-name").value.trim(),
            client_phone: root.querySelector("#f-client-phone").value.trim(),
            seller_ids: sellerIds,
            is_urgent: root.querySelector("#f-urgent").checked,
          }),
        });
        app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
        await goBack();
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    }, "#4f3ff0");
  } else {
    setMainButton(`➕ ${t("create")}`, async () => {
      const text = root.querySelector("#f-text").value.trim();
      const deadlineRaw = root.querySelector("#f-deadline").value;
      const empIds = Array.from(root.querySelectorAll(".f-emp:checked")).map((el) => Number(el.value));
      if (!text || !deadlineRaw || !empIds.length) {
        showError(`${t("miscTaskText")}, ${t("deadline")}, ${t("employeesField")}`);
        return;
      }
      const app = tg();
      app.MainButton.showProgress();
      try {
        const category = root.querySelector("#f-category").value || null;
        await api("/admin/misctasks", {
          method: "POST",
          body: JSON.stringify({ text, deadline: new Date(deadlineRaw).toISOString(), employee_ids: empIds, category }),
        });
        app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
        await goBack();
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    }, "#4f3ff0");
  }
}

/* Yuzlab xodim bo'lganda yagona uzun ro'yxat aralashib chalkash bo'ladi —
   shuning uchun avval rol bo'yicha qisqa kategoriya ro'yxati ko'rsatiladi,
   har biri bosilganda o'sha roldagi xodimlarning o'z alohida ro'yxati ochiladi. */
async function screenEmployees() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const employees = await api("/admin/employees");
  const roles = Object.keys(ROLE_LABELS[state.lang]).filter((r) => employees.some((e) => e.role === r));
  setScreen(`
    <p class="page-title">${esc(t("employeesNav"))} (${employees.length})</p>
    ${roles.map((r) => `
        <button class="nav-card" data-role="${r}">
          <span class="ic">${icon(ROLE_ICONS[r])}</span><span class="grow">${esc(ROLE_LABELS[state.lang][r])}</span><span class="badge">${employees.filter((e) => e.role === r).length}</span><span class="chev">›</span>
        </button>
      `).join("")}
  `);
  root.querySelectorAll(".nav-card").forEach((el) => {
    el.onclick = () => show(screenEmployeesByRole, el.dataset.role);
  });
  setMainButton(`➕ ${t("addEmployee")}`, () => show(screenAddEmployee), "#4f3ff0");
}

async function screenEmployeesByRole(role, departmentId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  // ponytail: to'liq ro'yxatni olib mijozda filtrlaymiz — yuzlab xodim uchun yetarli,
  // minglab bo'lsa /admin/employees?role= kabi serverga filtr qo'shish kerak bo'ladi.
  const all = (await api("/admin/employees")).filter((e) => e.role === role);
  // Bo'lim filtri — faqat shu ro'yxatda haqiqatan uchraydigan bo'limlar
  // (bo'limi yo'q rol, masalan admin, uchun tugmalar umuman chiqmaydi).
  const departments = [...new Map(all.filter((e) => e.department).map((e) => [e.department_id, e.department]))];
  const employees = departmentId ? all.filter((e) => e.department_id === departmentId) : all;
  setScreen(`
    <p class="page-title">${esc(ROLE_LABELS[state.lang][role])} (${employees.length})</p>
    ${departments.length > 1 ? `<div class="lead-brand-row">
      <button class="brand-pill" data-did="" aria-selected="${!departmentId}">${esc(t("allDepartments"))}</button>
      ${departments.map(([id, name]) => `<button class="brand-pill" data-did="${id}" aria-selected="${id === departmentId}">${esc(name)}</button>`).join("")}
    </div>` : ""}
    ${employees.map((e, i) => `
      <button class="emp-row" data-i="${i}">
        <span class="dot-status ${e.is_active ? "on" : "off"}"></span>
        <span class="grow"><div class="name">${esc(e.full_name)}</div>${e.department ? `<div class="role">${esc(e.department)}</div>` : ""}</span>
        <span class="chev">›</span>
      </button>
    `).join("")}
  `);
  root.querySelectorAll(".brand-pill").forEach((btn) => {
    btn.onclick = () => replaceTop(screenEmployeesByRole, role, btn.dataset.did ? Number(btn.dataset.did) : undefined);
  });
  root.querySelectorAll(".emp-row").forEach((el) => {
    const emp = employees[Number(el.dataset.i)];
    el.onclick = () => show(screenEmployeeDetail, emp.id);
  });
}

async function screenEmployeeDetail(employeeId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [employee, departments, allEmployees] = await Promise.all([
    api(`/admin/employees/${employeeId}`), api("/admin/departments"), api("/admin/employees"),
  ]);
  const roleOptions = rolesForModule(employee.role)
    .map((r) => `<option value="${r}" ${r === employee.role ? "selected" : ""}>${esc(ROLE_LABELS[state.lang][r])}</option>`).join("");

  async function renderBrigadeOptions(departmentId, selectedBrigadeId) {
    if (!departmentId) return `<option value="">—</option>`;
    const brigades = await api(`/admin/brigades?department_id=${departmentId}`);
    return (
      `<option value="">—</option>` +
      brigades.map((b) => `<option value="${b.id}" ${b.id === selectedBrigadeId ? "selected" : ""}>${esc(b.name)}</option>`).join("")
    );
  }
  const brigadeOptions = await renderBrigadeOptions(employee.department_id, employee.brigade_id);
  const employeeDepartment = departments.find((d) => d.id === employee.department_id);
  // Bitta brigadir bir nechta bo'limga rahbarlik qilishi mumkin (Kraska +
  // Shkurka) — tanlangan har bir bo'lim uchun brigada avtomatik yaratiladi.
  const ledIds = employee.led_department_ids || [];
  const ledOptions = departments
    .filter((d) => d.module === (employeeDepartment ? employeeDepartment.module : nav.module) && d.id !== employee.department_id)
    .map((d) => `<label class="check-row"><input type="checkbox" class="f-led" value="${d.id}" ${ledIds.includes(d.id) ? "checked" : ""} />${esc(d.name)}</label>`)
    .join("");
  // SPEC.md §7/§8: rahbar — faqat boshqaruvchi rollar, va xodimning o'zi
  // ro'yxatda bo'lmaydi (o'ziga rahbar bo'lish backend'da ham rad etiladi).
  // Mebel ("Fasad seh") MUZLATILGAN: rahbar xabarnomasi u yerda ishlamaydi
  // (backend ham e'tiborsiz qoldiradi), shuning uchun maydon ko'rsatilmaydi.
  const isMebelEmployee = employeeDepartment ? employeeDepartment.module === MODULE.MEBEL : isMebelModule();
  const MANAGER_ROLES = ["brigadier", "supervisor", "admin"];
  const managerOptions = allEmployees
    .filter((e) => e.id !== employee.id && MANAGER_ROLES.includes(e.role))
    .map((e) => `<option value="${e.id}" ${e.id === employee.manager_id ? "selected" : ""}>${esc(e.full_name)} — ${esc(ROLE_LABELS[state.lang][e.role])}</option>`)
    .join("");

  setScreen(`
    <p class="page-title">${esc(employee.full_name)}</p>
    <span class="status-pill ${employee.is_active ? "positive" : "neutral"}">${employee.is_active ? esc(t("activeStatus")) : esc(t("inactiveStatus"))}</span>
    <div class="field"><label>${esc(t("fullName"))}</label><input id="f-name" type="text" value="${esc(employee.full_name)}" /></div>
    <div class="field"><label>${esc(t("phoneNumber"))}</label><input id="f-phone" type="text" inputmode="tel" value="${esc(employee.phone_number || "")}" /></div>
    <div class="field"><label>${esc(t("trelloUsername"))}</label><input id="f-trello" type="text" value="${esc(employee.trello_username || "")}" /></div>
    <div class="field"><label>${esc(t("role"))}</label><select id="f-role">${roleOptions}</select></div>
    <div class="field"><label>${esc(t("departmentField"))}</label>
      <select id="f-dept"><option value="">—</option>${departments.map((d) => `<option value="${d.id}" ${d.id === employee.department_id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>
    </div>
    <div class="field"><label>${esc(t("brigade"))}</label><select id="f-brigade">${brigadeOptions}</select></div>
    ${isMebelEmployee ? "" : `
    <div class="field"><label>${esc(t("managerField"))}</label>
      <select id="f-manager"><option value="">—</option>${managerOptions}</select>
      <p class="hint">${esc(t("managerHint"))}</p>
    </div>`}
    <div class="field" id="led-block" ${employee.role === "brigadier" ? "" : "hidden"}>
      <label>${esc(t("ledDepartments"))}</label>${ledOptions}
    </div>
    <button class="btn ${employee.is_active ? "danger" : "primary"}" id="btn-toggle">${employee.is_active ? esc(t("deactivate")) : esc(t("activate"))}</button>
  `);

  root.querySelector("#f-dept").onchange = async (ev) => {
    const brigadeSelect = root.querySelector("#f-brigade");
    brigadeSelect.innerHTML = await renderBrigadeOptions(ev.target.value ? Number(ev.target.value) : null, null);
  };

  root.querySelector("#f-role").onchange = (ev) => {
    root.querySelector("#led-block").hidden = ev.target.value !== "brigadier";
  };

  root.querySelector("#btn-toggle").onclick = async () => {
    try {
      await api(`/admin/employees/${employeeId}/toggle-active`, { method: "POST" });
      await replaceTop(screenEmployeeDetail, employeeId);
    } catch (e) {
      showError(e.message);
    }
  };

  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const app = tg();
    app.MainButton.showProgress();
    try {
      const deptVal = root.querySelector("#f-dept").value;
      const brigadeVal = root.querySelector("#f-brigade").value;
      const roleVal = root.querySelector("#f-role").value;
      const body = {
        full_name: root.querySelector("#f-name").value.trim(),
        phone_number: root.querySelector("#f-phone").value.trim(),
        trello_username: root.querySelector("#f-trello").value.trim(),
        role: roleVal,
        department_id: deptVal ? Number(deptVal) : null,
        brigade_id: brigadeVal ? Number(brigadeVal) : null,
        ...(isMebelEmployee ? {} : {
          manager_id: root.querySelector("#f-manager").value
            ? Number(root.querySelector("#f-manager").value) : null,
        }),
      };
      if (roleVal === "brigadier") {
        body.led_department_ids = Array.from(root.querySelectorAll(".f-led:checked")).map((el) => Number(el.value));
      }
      await api(`/admin/employees/${employeeId}`, { method: "POST", body: JSON.stringify(body) });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenAddEmployee() {
  // Bo'lim ro'yxati ilgari ikkala modul ("Fasad seh" va "Nazorat
  // Trello") bo'limlarini aralashtirib ko'rsatardi — yangi xodim
  // joriy modulga tegishli BO'LMAGAN bo'limga tasodifan biriktirilishi
  // mumkin edi. Endi faqat joriy `nav.module`ga tegishli bo'limlar ko'rinadi.
  const departments = (await api("/admin/departments")).filter((d) => d.module === nav.module);
  const roleOptions = rolesForModule()
    .filter((r) => !NEW_EMPLOYEE_EXCLUDED_ROLES.includes(r))
    .filter((r) => state.employee.role === "admin" || STAFF_ADDABLE_ROLES.includes(r))
    .map((r) => `<option value="${r}">${esc(ROLE_LABELS[state.lang][r])}</option>`).join("");

  setScreen(`
    <p class="page-title">${esc(t("addEmployee"))}</p>
    <div class="field"><label>${esc(t("fullName"))}</label><input id="f-name" type="text" /></div>
    <div class="field"><label>${esc(t("phoneNumber"))}</label><input id="f-phone" type="text" inputmode="tel" placeholder="+998901234567" /></div>
    <div class="field"><label>${esc(t("role"))}</label><select id="f-role">${roleOptions}</select></div>
    <div class="field"><label>${esc(t("departmentField"))}</label>
      <select id="f-dept"><option value="">—</option>${departments.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join("")}</select>
    </div>
    <div class="field"><label>${esc(t("trelloUsername"))}</label><input id="f-trello" type="text" /></div>
  `);

  setMainButton(`➕ ${t("create")}`, async () => {
    const fullName = root.querySelector("#f-name").value.trim();
    const phone = root.querySelector("#f-phone").value.trim();
    if (!fullName || !phone) {
      showError(t("fullName") + ", " + t("phoneNumber"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api("/admin/employees", {
        method: "POST",
        body: JSON.stringify({
          full_name: fullName,
          phone_number: phone,
          role: root.querySelector("#f-role").value,
          department_id: root.querySelector("#f-dept").value ? Number(root.querySelector("#f-dept").value) : null,
          trello_username: root.querySelector("#f-trello").value.trim() || null,
        }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

/* Tasdiqlash kartalari IKKI ekranda chiqadi (rahbarning "Tasdiqlash
   kutilmoqda" ro'yxati va nazoratchining bosh ekrani), shu sabab bitta
   joyda. `.js-claim` — bog'lash uchun alohida selektor: `.fin-card` bir
   ekranda boshqa maqsadda ham ishlatilishi mumkin. */
function claimCardsHtml(claims) {
  return claims.map((c, i) => `
    <div class="fin-card js-claim" data-i="${i}">
      <div class="top">
        <span class="task">${esc(c.employee_name || "—")} — ${esc(c.task_title || "")}</span>
        <span class="status-pill warn">${esc(t(CLAIM_ACTION_KEYS[c.action_type]))}</span>
      </div>
      <p class="desc">${esc(formatDt(c.claimed_at))}${c.department ? " · " + esc(c.department) : ""}${c.reason ? " · " + esc(c.reason) : ""}</p>
      <div class="amount-row">
        <button class="btn primary f-approve">${icon("check")} ${esc(t("approveClaimBtn"))}</button>
        <button class="btn danger f-reject">${icon("x")} ${esc(t("rejectClaimBtn"))}</button>
      </div>
    </div>
  `).join("");
}

/* `refresh` — amaldan keyin qaysi ekran qayta chizilishi. `replaceTop`,
   `show` emas: bir xil ekran yangi ma'lumot bilan qayta chiziladi, orqaga
   qaytish steki o'smaydi. */
function bindClaimCards(claims, refresh) {
  root.querySelectorAll(".js-claim").forEach((card) => {
    const item = claims[Number(card.dataset.i)];
    if (!item) return;
    const act = async (path, opts) => {
      try {
        await api(path, opts);
        await replaceTop(refresh);
      } catch (e) {
        showError(e.message);
      }
    };
    const approveBtn = card.querySelector(".f-approve");
    if (approveBtn) approveBtn.onclick = () => act(`/admin/claims/${item.id}/approve`, { method: "POST" });
    const rejectBtn = card.querySelector(".f-reject");
    if (rejectBtn) rejectBtn.onclick = () => act(`/admin/claims/${item.id}/reject`, { method: "POST", body: JSON.stringify({}) });
  });
}

async function screenPendingClaims() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const claims = await api("/admin/pending-claims");
  setScreen(`
    <p class="page-title">${esc(t("pendingClaimsTitle"))}</p>
    ${claims.length ? claimCardsHtml(claims) : `<p class="empty-state">${esc(t("noPendingClaims"))}</p>`}
  `);
  bindClaimCards(claims, screenPendingClaims);
}

/* ══ NAZORATCHI (sex nachalnigi) ekranlari ══════════════════════════════
   TZ 2/3-band: "biriktirilgan yo'nalish boardini boshqarish, muddatlarni
   kuzatish". TZ 6.1-band alohida "Nazorat" doskasini ham ta'riflaydi:
   "barcha yo'nalishlardan KECHIKKAN va STOP'dagi kartalar shu yerda
   jamlanadi" — bosh ekran aynan shu.

   Rahbar (admin) ekranlaridan ataylab farq qiladi: sozlamalar, xodim
   qo'shish, jarima jadvali va zakas yaratish yo'q. Nazoratchi kuzatadi va
   so'rovlarni tasdiqlaydi. */

function orderRowHtml(order, i) {
  const who = order.assignees && order.assignees.length ? order.assignees.join(", ") : null;
  return `
    <button class="task-card ${statusClass(order.status)}" data-i="${i}">
      <p class="t-title">${order.is_urgent ? "🔥 " : ""}${esc(order.title)}</p>
      <p class="t-sub">${esc(order.department || "—")}${who ? " · " + esc(who) : ""}</p>
      <span class="t-status">${taskStatusLine(order)}</span>
    </button>
  `;
}

function bindOrderRows(orders) {
  root.querySelectorAll(".task-card").forEach((el) => {
    const order = orders[Number(el.dataset.i)];
    if (order) el.onclick = () => show(screenSupervisorOrderDetail, order);
  });
}

async function screenSupervisorHome() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const readOnly = state.employee.role === "observer";
  const [dash, claims, orders] = await Promise.all([
    api("/admin/dashboard"), readOnly ? Promise.resolve([]) : api("/admin/pending-claims"), api("/admin/orders"),
  ]);
  const late = orders.filter((o) => o.status === "overdue");
  const stopped = orders.filter((o) => o.status === "stopped");
  const attention = late.concat(stopped);

  setScreen(`
    <p class="page-title">${esc(t("controlBoardTitle"))}</p>
    <div class="hero-row">
      <div class="hero-tile ${late.length ? "critical" : ""}"><span class="num">${late.length}</span><span class="lbl">${esc(t("lateNow"))}</span></div>
      <div class="hero-tile ${stopped.length ? "warn" : ""}"><span class="num">${stopped.length}</span><span class="lbl">${esc(t("stoppedNow"))}</span></div>
    </div>
    <div class="hero-row">
      <div class="hero-tile"><span class="num">${orders.length}</span><span class="lbl">${esc(t("openOrders"))}</span></div>
      <div class="hero-tile ${heroTone(dash.avg_score)}"><span class="num">${scoreSigned(dash.avg_score)}</span><span class="lbl">${esc(t("avgScore"))}</span></div>
    </div>

    ${readOnly ? "" : `<p class="section-lbl">${esc(t("pendingClaimsTitle"))}${claims.length ? ` (${claims.length})` : ""}</p>
    ${claims.length ? claimCardsHtml(claims) : `<p class="empty-state">${esc(t("noPendingClaims"))}</p>`}`}

    ${isMebelModule() ? "" : `<button class="nav-card" id="nav-packing"><span class="ic">${icon("qr")}</span><span class="grow">${esc(t("packingTitle"))}</span><span class="chev">›</span></button>`}
    ${isMebelModule() ? "" : `<button class="nav-card" id="nav-fasad"><span class="ic">${icon("material")}</span><span class="grow">${esc(t("fasadTitle"))}</span><span class="chev">›</span></button>`}

    <p class="section-lbl">${esc(t("needsAttention"))}</p>
    ${attention.length ? attention.map(orderRowHtml).join("") : `<p class="empty-state">${esc(t("allOnTrack"))}</p>`}
  `);
  const packingBtn = root.querySelector("#nav-packing");
  if (packingBtn) packingBtn.onclick = () => show(screenPackingHome);
  const fasadBtn = root.querySelector("#nav-fasad");
  if (fasadBtn) fasadBtn.onclick = () => show(screenFasad);
  bindClaimCards(claims, screenSupervisorHome);
  bindOrderRows(attention);
}

async function screenSupervisorOrders(filter) {
  const active = filter || "all";
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const all = await api("/admin/orders");
  const orders = active === "all" ? all : all.filter((o) => o.status === active);
  const pills = [["all", "filterAll"], ["overdue", "filterLate"], ["stopped", "filterStopped"]];
  setScreen(`
    <p class="page-title">${esc(t("ordersNav"))} (${orders.length})</p>
    <div class="lead-brand-row">
      ${pills.map(([key, lbl]) => `<button class="brand-pill" data-f="${key}" aria-selected="${key === active}">${esc(t(lbl))}</button>`).join("")}
    </div>
    ${orders.length ? orders.map(orderRowHtml).join("") : `<p class="empty-state">${esc(t("noOrders"))}</p>`}
  `);
  root.querySelectorAll(".brand-pill").forEach((el) => {
    el.onclick = () => replaceTop(screenSupervisorOrders, el.dataset.f);
  });
  bindOrderRows(orders);
}

async function screenSupervisorOrderDetail(order) {
  const who = order.assignees && order.assignees.length ? order.assignees.join(", ") : "—";
  setScreen(`
    <p class="page-title">${order.is_urgent ? "🔥 " : ""}${esc(order.title)}</p>
    <p class="page-sub">${esc(order.department || "—")}</p>
    <div class="hero-row">
      <div class="hero-tile"><span class="num" style="font-size:15px;font-family:var(--font)">${taskStatusLine(order)}</span><span class="lbl">${esc(t("statusLbl"))}</span></div>
      <div class="hero-tile"><span class="num" style="font-size:15px">${esc(formatDt(order.deadline))}</span><span class="lbl">${esc(t("deadline"))}</span></div>
    </div>
    <p class="section-lbl">${esc(t("assigneeLbl"))}</p>
    <p class="page-sub">${esc(who)}</p>
    <p class="hint">${esc(t(isMebelModule() ? "supervisorOrderHintMebel" : "supervisorOrderHint"))}</p>
  `);
  hideMainButton();
}

async function screenSupervisorTeam() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  // `/admin/stats` KPI rollarini o'zi filtrlaydi va ballni KAMAYISH
  // tartibida qaytaradi. Nazoratchiga aynan teskarisi kerak: TZ 0-band
  // maqsadi "ishlamayotgan xodimni aniqlash", ya'ni eng past ball birinchi.
  const stats = (await api("/admin/stats")).slice().sort((a, b) => a.total_score - b.total_score);
  setScreen(`
    <p class="page-title">${esc(t("teamTitle"))} (${stats.length})</p>
    ${nav.module === MODULE.NAZORAT_TRELLO ? `<button class="nav-card" id="nav-add-emp"><span class="ic">${icon("plus")}</span><span class="grow">${esc(t("addEmployee"))}</span><span class="chev">›</span></button>` : ""}
    <p class="page-sub">${esc(t("worstFirstHint"))}</p>
    ${stats.length ? stats.map((s, i) => `
      <button class="stat-row tappable" data-i="${i}">
        <span class="rank">${i + 1}</span>
        <span class="nm">${esc(s.full_name)}<div class="completed">${esc(ROLE_LABELS[state.lang][s.role] || s.role)} · ${s.completed_tasks} ${esc(t("completedThisMonth"))} · ${s.penalty_count} ${esc(t("penaltyCountLbl")).toLowerCase()}</div></span>
        <span class="score ${scoreClass(s.total_score)}">${scoreSigned(s.total_score)}</span>
      </button>
    `).join("") : `<p class="empty-state">${esc(t("noStats"))}</p>`}
  `);
  root.querySelectorAll(".stat-row").forEach((el) => {
    const s = stats[Number(el.dataset.i)];
    if (s) el.onclick = () => show(screenSupervisorEmployeeScore, s.employee_id, s.full_name);
  });
  const addEmp = root.querySelector("#nav-add-emp");
  if (addEmp) addEmp.onclick = () => show(screenAddEmployee);
}

async function screenSupervisorEmployeeScore(employeeId, fullName) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const data = await api(`/admin/employees/${employeeId}/score`);
  setScreen(`
    <p class="page-title">${esc(data.full_name || fullName)}</p>
    <div class="chart-box">
      <div class="chart-head"><span>${esc(t("currentMonth"))}</span><span class="big ${scoreClass(data.total)}">${scoreSigned(data.total)}</span></div>
    </div>
    ${data.logs.length ? data.logs.map((l) => `
      <div class="kpi-list-item ${scoreClass(l.score)}">
        <span class="d">${formatDt(l.created_at).slice(0, 5)}</span>
        <span class="why">${esc(l.reason)}</span>
        <span class="amt">${scoreSigned(l.score)}</span>
      </div>
    `).join("") : `<p class="empty-state">${esc(t("noScoreYet"))}</p>`}
  `);
}

function statRowsHtml(stats) {
  return stats.map((s, i) => `
    <div class="stat-row">
      <span class="rank">${i + 1}</span>
      <span class="nm">${esc(s.full_name)}<div class="completed">${esc(t("completedTasksLbl"))}: ${s.completed_tasks} · ${esc(t("penaltyCountLbl"))}: ${s.penalty_count}${s.avg_completion_hours ? ` · ~${hoursText(s.avg_completion_hours)}` : ""}</div></span>
      <span class="score ${scoreClass(s.total_score)}">${scoreSigned(s.total_score)}</span>
    </div>
  `).join("");
}

/* Statistikaga faqat ISHCHI/BRIGADIR kiradi (rahbar/nazoratchi/sotuvchida
   KPI yo'q — backend'ning o'zi shularni chiqarib tashlaydi). Xodimlar
   ekranidagi kabi: avval umumiy (aralash, saralangan) reyting, ustida esa
   rol bo'yicha alohida ro'yxatga o'tish tugmalari. */
async function screenFullStats() {
  // Mebel ("Fasad seh"): "Kunlik norma (sig'im)" TZ'da Nazorat Trello
  // "Nazorat Trello" uchun mo'ljallangan — "Fasad seh" kontekstida bu
  // nav-card ko'rsatilmaydi, "Nazorat Trello"da to'liq qoladi.
  const mebelOnly = isMebelModule();
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const stats = await api(`/admin/stats?${periodQuery()}`);
  if (!stats.length) {
    setScreen(`<p class="page-title">${esc(t("fullStatsTitle"))}</p><p class="empty-state">${esc(t("noStats"))}</p>`);
    return;
  }
  const roles = Object.keys(ROLE_LABELS[state.lang]).filter((r) => stats.some((s) => s.role === r));
  setScreen(`
    <p class="page-title">${esc(t("fullStatsTitle"))}</p>
    ${periodPickerHtml()}
    ${roles.length > 1 ? roles.map((r) => `
        <button class="nav-card" data-role="${r}">
          <span class="ic">${icon(ROLE_ICONS[r])}</span><span class="grow">${esc(ROLE_LABELS[state.lang][r])}</span><span class="badge">${stats.filter((s) => s.role === r).length}</span><span class="chev">›</span>
        </button>
      `).join("") : ""}
    ${mebelOnly ? "" : `<button class="nav-card" id="nav-capacity"><span class="ic">${icon("ruler")}</span><span class="grow">${esc(t("capacityStatsNav"))}</span><span class="chev">›</span></button>`}
    ${mebelOnly ? "" : `
      <button class="nav-card" id="nav-funnel"><span class="ic">${icon("factory")}</span><span class="grow">${esc(t("funnelNav"))}</span><span class="chev">›</span></button>
      <button class="nav-card" id="nav-bottleneck"><span class="ic">${icon("clock")}</span><span class="grow">${esc(t("bottleneckNav"))}</span><span class="chev">›</span></button>
      <button class="nav-card" id="nav-stopstats"><span class="ic">${icon("stop")}</span><span class="grow">${esc(t("stopStatsNav"))}</span><span class="chev">›</span></button>
      <button class="nav-card" id="nav-stopped-orders"><span class="ic">${icon("inbox")}</span><span class="grow">${esc(t("stoppedOrdersNav"))}</span><span class="chev">›</span></button>
    `}
    <button class="nav-card" id="nav-export"><span class="ic">${icon("inbox")}</span><span class="grow">${esc(t("exportCsv"))}</span><span class="chev">›</span></button>
    <p class="section-lbl">${esc(t("overallRanking"))}</p>
    ${statRowsHtml(stats)}
  `);
  root.querySelectorAll(".nav-card[data-role]").forEach((el) => {
    el.onclick = () => show(screenStatsByRole, el.dataset.role);
  });
  // SPEC.md §11: CSV chatga hujjat sifatida yuboriladi (WebView'da yuklab
  // olish ishonchsiz) — ekran o'zgarmaydi, faqat tasdiq ko'rsatiladi.
  root.querySelector("#nav-export").onclick = async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      await api("/admin/stats/export", { method: "POST" });
      tg().HapticFeedback && tg().HapticFeedback.notificationOccurred("success");
      tg().showAlert ? tg().showAlert(t("exportSentMsg")) : showError(t("exportSentMsg"));
    } catch (e) {
      showError(e.message);
    } finally {
      btn.disabled = false;
    }
  };
  const capacityBtn = root.querySelector("#nav-capacity");
  if (capacityBtn) capacityBtn.onclick = () => show(screenCapacityDepartmentPicker);
  const funnelBtn = root.querySelector("#nav-funnel");
  if (funnelBtn) funnelBtn.onclick = () => show(screenFunnel);
  const bottleneckBtn = root.querySelector("#nav-bottleneck");
  if (bottleneckBtn) bottleneckBtn.onclick = () => show(screenBottlenecks);
  const stopStatsBtn = root.querySelector("#nav-stopstats");
  if (stopStatsBtn) stopStatsBtn.onclick = () => show(screenStopStats);
  const stoppedOrdersBtn = root.querySelector("#nav-stopped-orders");
  if (stoppedOrdersBtn) stoppedOrdersBtn.onclick = () => show(screenStoppedOrders);
  bindPeriodPicker(() => replaceTop(screenFullStats));
}

/* ---------- SPEC.md §11: davr bo'yicha filtr ----------
   Uchta tayyor oraliq yetarli (kalendar tanlagich emas) — rahbar amalda
   "shu oy / oxirgi hafta / oxirgi oy" kesimida qaraydi. Tanlov `nav`da
   emas, alohida holatda: ekranlar orasida saqlanadi, lekin back-stack'ga
   ta'sir qilmaydi. */

const STATS_PERIODS = {
  month: () => {
    const now = new Date();
    return [new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), new Date()];
  },
  week: () => [new Date(Date.now() - 7 * 864e5), new Date()],
  days30: () => [new Date(Date.now() - 30 * 864e5), new Date()],
};
let statsPeriod = "month";

function periodQuery() {
  const [since, until] = STATS_PERIODS[statsPeriod]();
  return `since=${encodeURIComponent(since.toISOString())}&until=${encodeURIComponent(until.toISOString())}`;
}

function periodPickerHtml() {
  return `<div class="segmented" id="period-picker">${Object.keys(STATS_PERIODS).map((k) => `
    <button data-period="${k}" aria-selected="${k === statsPeriod}">${esc(t("period_" + k))}</button>
  `).join("")}</div>`;
}

function bindPeriodPicker(rerender) {
  const picker = root.querySelector("#period-picker");
  if (!picker) return;
  picker.querySelectorAll("button").forEach((el) => {
    el.onclick = () => {
      statsPeriod = el.dataset.period;
      rerender();
    };
  });
}

/* ---------- SPEC.md §11: voronka / bottleneck / STOP statistikasi ----------
   Uchalasi ham mavjud `.settings-row` (chapda nom, o'ngda qiymat) va
   `.hero-tile` naqshlaridan foydalanadi — yangi CSS qo'shilmaydi. */

async function screenFunnel() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const stages = await api(`/admin/stats/funnel?module=${encodeURIComponent(nav.module)}`);
  setScreen(`
    <p class="page-title">${esc(t("funnelTitle"))}</p>
    ${stages.length ? stages.map((s) => `
      <div class="settings-row">
        <span class="lbl">${esc(s.department)}
          <div class="hint">${esc(t("statusPendingSetup"))} ${s.pending_setup} · ${esc(t("statusActive"))} ${s.active} · ${esc(t("statusStopped"))} ${s.stopped} · ${esc(t("statusOverdue"))} ${s.overdue}</div>
        </span>
        <span class="badge${s.overdue ? " warn" : ""}">${s.total}</span>
      </div>
    `).join("") : `<p class="empty-state">${esc(t("noStats"))}</p>`}
  `);
}

async function screenBottlenecks() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const stages = await api(`/admin/stats/bottlenecks?module=${encodeURIComponent(nav.module)}&${periodQuery()}`);
  setScreen(`
    <p class="page-title">${esc(t("bottleneckTitle"))}</p>
    ${periodPickerHtml()}
    <p class="hint">${esc(t("bottleneckHint"))}</p>
    ${stages.length ? stages.map((s) => {
      // Reja belgilanmagan bo'lsa taqqoslash umuman ko'rsatilmaydi — soxta
      // "muddatida/kechikdi" xulosasi chiqmasligi uchun.
      const over = s.planned_hours != null && s.avg_hours > s.planned_hours;
      const plan = s.planned_hours != null ? ` / ${t("planLabel")} ${hoursText(s.planned_hours)}` : "";
      return `
        <div class="stat-row">
          <span class="rank">${icon("clock")}</span>
          <span class="nm">${esc(s.department)}<div class="completed">${s.completed_tasks} ${esc(t("taskCountShort"))}</div></span>
          <span class="score ${over ? "neg" : ""}">${esc(hoursText(s.avg_hours))}${esc(plan)}</span>
        </div>`;
    }).join("") : `<p class="empty-state">${esc(t("noStats"))}</p>`}
  `);
  bindPeriodPicker(() => replaceTop(screenBottlenecks));
}

async function screenStopStats() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const s = await api(`/admin/stats/stops?module=${encodeURIComponent(nav.module)}&${periodQuery()}`);
  setScreen(`
    <p class="page-title">${esc(t("stopStatsTitle"))}</p>
    ${periodPickerHtml()}
    <div class="hero-row">
      <div class="hero-tile"><span class="num">${s.task_count}</span><span class="lbl">${esc(t("stopTaskCountLabel"))}</span></div>
      <div class="hero-tile"><span class="num">${esc(String(s.total_hours).replace(".", ","))}</span><span class="lbl">${esc(t("stopHoursLabel"))}</span></div>
    </div>
    <p class="section-lbl">${esc(t("stopReasonsLabel"))} (${s.stop_count})</p>
    ${s.reasons.length ? s.reasons.map((r) => `
      <div class="settings-row"><span class="lbl">${esc(r.reason)}</span><span class="val">${r.count}</span></div>
    `).join("") : `<p class="empty-state">${esc(t("noStats"))}</p>`}
  `);
  bindPeriodPicker(() => replaceTop(screenStopStats));
}

/* SPEC.md §6: "STOP bosilgan zakazlar" — alohida ro'yxat. */
async function screenStoppedOrders() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const orders = await api(`/admin/stopped-orders?module=${encodeURIComponent(nav.module)}`);
  setScreen(`
    <p class="page-title">${esc(t("stoppedOrdersTitle"))}</p>
    ${orders.length ? orders.map((o) => `
      <div class="stat-row">
        <span class="rank">${icon("stop")}</span>
        <span class="nm">${esc(o.title)}<div class="completed">${esc([o.department || "—", o.reason].filter(Boolean).join(" · "))}</div></span>
        <span class="score neg">${esc(hoursText(o.stopped_hours))}</span>
      </div>
    `).join("") : `<p class="empty-state">${esc(t("noStoppedOrders"))}</p>`}
  `);
}

async function screenStatsByRole(role) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const stats = (await api(`/admin/stats?${periodQuery()}`)).filter((s) => s.role === role);
  setScreen(`
    <p class="page-title">${esc(ROLE_LABELS[state.lang][role])} (${stats.length})</p>
    ${stats.length ? statRowsHtml(stats) : `<p class="empty-state">${esc(t("noStats"))}</p>`}
  `);
}

async function screenCapacityDepartmentPicker() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const departments = await api("/admin/departments");
  setScreen(`
    <p class="page-title">${esc(t("capacityStatsTitle"))}</p>
    <p class="page-sub">${esc(t("capacityPickDepartment"))}</p>
    ${departments.map((d, i) => `
      <button class="nav-card" data-i="${i}"><span class="ic">${icon("factory")}</span><span class="grow">${esc(d.name)}</span><span class="chev">›</span></button>
    `).join("")}
  `);
  root.querySelectorAll(".nav-card").forEach((el) => {
    const dept = departments[Number(el.dataset.i)];
    el.onclick = () => show(screenCapacityStats, dept.id, dept.name);
  });
}

async function screenCapacityStats(departmentId, departmentName) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const cap = await api(`/admin/stats/capacity?department_id=${departmentId}`);
  setScreen(`
    <p class="page-title">${esc(departmentName)}</p>
    <div class="hero-row">
      <div class="hero-tile"><span class="num">${cap.worker_count}</span><span class="lbl">${esc(t("workerCountLabel"))}</span></div>
      <div class="hero-tile"><span class="num">${cap.planned_points}</span><span class="lbl">${esc(t("plannedPointsLabel"))}</span></div>
    </div>
    <div class="hero-row">
      <div class="hero-tile"><span class="num">${cap.actual_points}</span><span class="lbl">${esc(t("actualPointsLabel"))}</span></div>
    </div>
    <p class="page-sub">${esc(t("capacityActualCaption"))}</p>
  `);
}

/* ---------- Sozlamalar (16-band) ---------- */

const SETTING_FIELDS = [
  "default_penalty_multiplier", "brigade_share_ratio", "balls_per_day_shift",
  "plus_ball_per_day", "plus_ball_max_days", "report_time", "order_topics_time",
  "lead_follow_up_threshold_days", "daily_quota_points_per_worker",
  // SPEC.md §5.4
  "deadline_warning_hours", "overdue_repeat_hours",
];

// SPEC.md §7: mantiqiy (ha/yo'q) sozlamalar — matn maydoni emas, belgi
// sifatida chiziladi va bosilgan zahoti saqlanadi (alohida ekran ochilmaydi).
const BOOLEAN_SETTING_FIELDS = ["penalize_all_assignees"];

async function screenSettings() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const snapshot = await api("/admin/settings");
  setScreen(`
    <p class="page-title">${esc(t("settingsTitle"))}</p>
    ${SETTING_FIELDS.map((field) => `
      <button class="settings-row" data-field="${field}">
        <span class="lbl">${esc(t("setting_" + field))}</span><span class="val">${esc(snapshot[field] ?? "—")}</span>
      </button>
    `).join("")}
    ${BOOLEAN_SETTING_FIELDS.map((field) => `
      <label class="check-row"><input type="checkbox" class="f-bool-setting" data-field="${field}" ${snapshot[field] ? "checked" : ""} />${esc(t("setting_" + field))}</label>
    `).join("")}
    <p class="section-lbl">${esc(t("management"))}</p>
    <button class="nav-card" id="nav-chain"><span class="ic">${icon("link")}</span><span class="grow">${esc(t("departmentChainNav"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="nav-autoreassign"><span class="ic">${icon("repeat")}</span><span class="grow">${esc(t("autoreassignNav"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="nav-reminders"><span class="ic">${icon("clock")}</span><span class="grow">${esc(t("remindersNav"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="nav-departments"><span class="ic">${icon("factory")}</span><span class="grow">${esc(t("departmentsNav"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="nav-penalty-rules"><span class="ic">${icon("chart")}</span><span class="grow">${esc(t("penaltyRulesNav"))}</span><span class="chev">›</span></button>
  `);
  root.querySelectorAll(".settings-row").forEach((el) => {
    el.onclick = () => show(screenEditSetting, el.dataset.field, snapshot[el.dataset.field]);
  });
  root.querySelectorAll(".f-bool-setting").forEach((el) => {
    el.onchange = async () => {
      try {
        await api("/admin/settings", { method: "POST", body: JSON.stringify({ [el.dataset.field]: el.checked }) });
      } catch (e) {
        el.checked = !el.checked;  // saqlanmadi — belgini eski holatiga qaytaramiz
        showError(e.message);
      }
    };
  });
  root.querySelector("#nav-chain").onclick = () => show(screenDepartmentChain);
  root.querySelector("#nav-autoreassign").onclick = () => show(screenAutoreassign);
  root.querySelector("#nav-reminders").onclick = () => show(screenReminders);
  root.querySelector("#nav-departments").onclick = () => show(screenDepartments);
  root.querySelector("#nav-penalty-rules").onclick = () => show(screenPenaltyRules);
}

/* TZ 1.3/8.2-band: "har bosqichga jarima balli biriktiriladi" + "hammasi
   admin paneldan o'zgartiriladi". `penalty_rules` shu paytgacha faqat
   to'g'ridan-to'g'ri SQL orqali tahrirlanardi. Bo'limi yo'q qator — GLOBAL
   (zaxira) qoida, bo'limga xos qator undan ustun turadi. */
async function screenPenaltyRules() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [rules, departments] = await Promise.all([
    api("/admin/penalty-rules"), api("/admin/departments"),
  ]);
  setScreen(`
    <p class="page-title">${esc(t("penaltyRulesTitle"))}</p>
    <p class="page-sub">${esc(t("penaltyRulesHint"))}</p>
    ${rules.length ? rules.map((r, i) => `
      <button class="fin-card" data-i="${i}" style="cursor:pointer;text-align:left;font:inherit;color:inherit;">
        <div class="top">
          <span class="task">${esc(penaltyRuleRange(r))}</span>
          <span class="score ${scoreClass(r.score)}">${scoreSigned(r.score)}</span>
        </div>
        <div class="amount-row">
          <span class="status-pill neutral">${esc(r.department_name || t("penaltyRuleGlobal"))}</span>
        </div>
      </button>
    `).join("") : `<p class="empty-state">${esc(t("noPenaltyRules"))}</p>`}
  `);
  root.querySelectorAll(".fin-card").forEach((el) => {
    el.onclick = () => show(screenPenaltyRuleForm, rules[Number(el.dataset.i)], departments);
  });
  setMainButton(`➕ ${t("addPenaltyRule")}`, () => show(screenPenaltyRuleForm, null, departments), "#4f3ff0");
}

function penaltyRuleRange(rule) {
  const max = rule.max_hours_late === null ? "∞" : rule.max_hours_late;
  return `${rule.min_hours_late}–${max} ${t("hourUnitShort")}`;
}

async function screenPenaltyRuleForm(rule, departments) {
  const editing = Boolean(rule);
  setScreen(`
    <p class="page-title">${esc(editing ? t("editPenaltyRule") : t("addPenaltyRule"))}</p>
    <div class="field"><label>${esc(t("penaltyRuleDepartment"))}</label>
      <select id="f-dept">
        <option value="">${esc(t("penaltyRuleGlobal"))}</option>
        ${departments.map((d) => `<option value="${d.id}" ${rule && rule.department_id === d.id ? "selected" : ""}>${esc(d.name)}</option>`).join("")}
      </select>
    </div>
    <div class="field"><label>${esc(t("penaltyRuleMin"))}</label><input id="f-min" type="number" min="0" value="${rule ? rule.min_hours_late : ""}" /></div>
    <div class="field"><label>${esc(t("penaltyRuleMax"))}</label><input id="f-max" type="number" min="1" value="${rule && rule.max_hours_late !== null ? rule.max_hours_late : ""}" /><p class="hint">${esc(t("penaltyRuleMaxHint"))}</p></div>
    <div class="field"><label>${esc(t("penaltyRuleScore"))}</label><input id="f-score" type="number" value="${rule ? rule.score : ""}" /><p class="hint">${esc(t("penaltyRuleScoreHint"))}</p></div>
    ${editing ? `<button class="btn danger" id="btn-delete">${esc(t("deletePenaltyRule"))}</button>` : ""}
  `);

  const deleteBtn = root.querySelector("#btn-delete");
  if (deleteBtn) {
    deleteBtn.onclick = async () => {
      const app = tg();
      const confirmed = await new Promise((resolve) => {
        if (app.showConfirm) app.showConfirm(t("deletePenaltyRuleConfirm"), resolve);
        else resolve(window.confirm(t("deletePenaltyRuleConfirm")));
      });
      if (!confirmed) return;
      try {
        await api(`/admin/penalty-rules/${rule.id}`, { method: "DELETE" });
        app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
        await goBack();
      } catch (e) {
        showError(e.message);
      }
    };
  }

  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const min = root.querySelector("#f-min").value.trim();
    const score = root.querySelector("#f-score").value.trim();
    if (min === "" || score === "") {
      showError(`${t("penaltyRuleMin")}, ${t("penaltyRuleScore")}`);
      return;
    }
    const maxRaw = root.querySelector("#f-max").value.trim();
    const deptRaw = root.querySelector("#f-dept").value;
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(editing ? `/admin/penalty-rules/${rule.id}` : "/admin/penalty-rules", {
        method: "POST",
        body: JSON.stringify({
          department_id: deptRaw ? Number(deptRaw) : null,
          min_hours_late: Number(min),
          max_hours_late: maxRaw === "" ? null : Number(maxRaw),
          score: Number(score),
        }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenEditSetting(field, currentValue) {
  setScreen(`
    <p class="page-title">${esc(t("setting_" + field))}</p>
    <div class="field"><input id="f-value" type="text" value="${esc(currentValue)}" /></div>
  `);
  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api("/admin/settings", { method: "POST", body: JSON.stringify({ [field]: root.querySelector("#f-value").value.trim() }) });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenDepartmentChain() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const departments = await api("/admin/departments");
  setScreen(`
    <p class="page-title">${esc(t("departmentChainTitle"))}</p>
    <p class="page-sub">${esc(t("departmentChainPick"))}</p>
    ${departments.map((d, i) => {
      const next = departments.find((x) => x.id === d.next_department_id);
      return `
        <button class="settings-row" data-i="${i}">
          <span class="lbl">${esc(d.name)}</span><span class="val">${esc(next ? t("nextDeptArrow", next.name) : t("noNextDepartment"))}</span>
        </button>
      `;
    }).join("")}
  `);
  root.querySelectorAll(".settings-row").forEach((el) => {
    const dept = departments[Number(el.dataset.i)];
    el.onclick = () => show(screenDepartmentChainEdit, dept, departments);
  });
}

async function screenDepartmentChainEdit(department, departments) {
  const options = departments.filter((d) => d.id !== department.id);
  setScreen(`
    <p class="page-title">${esc(department.name)}</p>
    <p class="page-sub">${esc(t("nextDepartmentPick"))}</p>
    <button class="radio-row" data-id="" aria-selected="${department.next_department_id === null}">${esc(t("noNextDepartment"))}</button>
    ${options.map((d) => `<button class="radio-row" data-id="${d.id}" aria-selected="${d.id === department.next_department_id}">${esc(d.name)}</button>`).join("")}
  `);
  root.querySelectorAll(".radio-row").forEach((el) => {
    el.onclick = async () => {
      try {
        await api(`/admin/departments/${department.id}/chain`, {
          method: "POST",
          body: JSON.stringify({ next_department_id: el.dataset.id ? Number(el.dataset.id) : null }),
        });
        await goBack();
      } catch (e) {
        showError(e.message);
      }
    };
  });
}

async function screenAutoreassign() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const departments = await api("/admin/departments");
  setScreen(`
    <p class="page-title">${esc(t("autoreassignNav"))}</p>
    ${departments.map((d, i) => `
      <button class="toggle-row" data-i="${i}">
        <span>${esc(d.name)}</span>
        <span class="toggle-pill ${d.auto_reassign_after_48h ? "on" : ""}">${esc(t(d.auto_reassign_after_48h ? "stateOn" : "stateOff"))}</span>
      </button>
    `).join("")}
  `);
  root.querySelectorAll(".toggle-row").forEach((el) => {
    const dept = departments[Number(el.dataset.i)];
    el.onclick = async () => {
      try {
        await api(`/admin/departments/${dept.id}/autoreassign`, { method: "POST" });
        await replaceTop(screenAutoreassign);
      } catch (e) {
        showError(e.message);
      }
    };
  });
}

/* ---------- Fasad sex TZ: Bo'limlar CRUD (Phase 2 infratuzilma) ---------- */

async function screenDepartments() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const departments = await api("/admin/departments");
  setScreen(`
    <p class="page-title">${esc(t("departmentsNav"))}</p>
    <button class="nav-card accent" id="nav-material-template"><span class="ic">${icon("material")}</span><span class="grow">${esc(t("addMaterialTemplateNav"))}</span><span class="chev">›</span></button>
    ${departments.length ? departments.map((d, i) => `
      <button class="fin-card" data-i="${i}" style="cursor:pointer;text-align:left;font:inherit;color:inherit;">
        <div class="top"><span class="task">${esc(d.name)}</span><span class="chev">›</span></div>
        <div class="amount-row">
          <span class="status-pill ${d.auto_reassign_after_48h ? "positive" : "neutral"}">${esc(t("autoreassignNav"))}: ${esc(t(d.auto_reassign_after_48h ? "stateOn" : "stateOff"))}</span>
          <span class="status-pill ${d.starts_stopped ? "positive" : "neutral"}">${esc(t("startsStoppedField"))}: ${esc(t(d.starts_stopped ? "stateOn" : "stateOff"))}</span>
        </div>
      </button>
    `).join("") : `<p class="empty-state">${esc(t("noDepartments"))}</p>`}
  `);
  root.querySelector("#nav-material-template").onclick = () => show(screenAddMaterialTemplate);
  root.querySelectorAll(".fin-card").forEach((el) => {
    const dept = departments[Number(el.dataset.i)];
    el.onclick = () => show(screenDepartmentEdit, dept, departments);
  });
  setMainButton(`➕ ${t("addDepartmentBtn")}`, () => show(screenAddDepartment), "#4f3ff0");
}

async function screenDepartmentEdit(department, allDepartments) {
  // Mebel ("Fasad seh") MUZLATILGAN: SPEC.md kiritgan sozlamalar (SLA,
  // navbat, blok, sex guruhi) unga umuman qo'llanmaydi — backend ularni
  // baribir e'tiborsiz qoldiradi, shuning uchun maydonlarni ko'rsatish
  // faqat chalg'itardi.
  const specFields = department.module !== MODULE.MEBEL;
  setScreen(`
    <p class="page-title">${esc(department.name)}</p>
    <div class="field"><label>${esc(t("departmentNameField"))}</label><input id="f-name" type="text" value="${esc(department.name)}" /></div>
    <div class="field"><label>${esc(t("trelloListIdField"))}</label><input id="f-trello-list" type="text" value="${esc(department.trello_list_id || "")}" /></div>
    ${specFields ? `
    <div class="field"><label>${esc(t("defaultSlaHoursField"))}</label><input id="f-sla" type="number" min="1" value="${department.default_sla_hours ?? ""}" /><p class="hint">${esc(t("defaultSlaHoursHint"))}</p></div>
    <div class="field"><label>${esc(t("slaUrgentHoursField"))}</label><input id="f-sla-urgent" type="number" min="1" value="${department.sla_urgent_hours ?? ""}" /></div>
    <div class="field"><label>${esc(t("dailyQuotaOrdersField"))}</label><input id="f-quota" type="number" min="1" value="${department.daily_quota_orders ?? ""}" /></div>
    <div class="field"><label>${esc(t("slaOverQuotaHoursField"))}</label><input id="f-sla-over" type="number" min="1" value="${department.sla_over_quota_hours ?? ""}" /><p class="hint">${esc(t("slaQuotaHint"))}</p></div>
    <div class="field"><label>${esc(t("slaBlockIdField"))}</label><input id="f-sla-block" type="text" value="${esc(department.sla_block_id || "")}" /><p class="hint">${esc(t("slaBlockIdHint"))}</p></div>
    <div class="field"><label>${esc(t("telegramChatIdField"))}</label><input id="f-chat-id" type="text" value="${esc(department.telegram_chat_id || "")}" /><p class="hint">${esc(t("telegramChatIdHint"))}</p></div>
    ` : ""}
    <label class="check-row"><input type="checkbox" id="f-autoreassign" ${department.auto_reassign_after_48h ? "checked" : ""} />${esc(t("autoreassignNav"))}</label>
    <label class="check-row"><input type="checkbox" id="f-starts-stopped" ${department.starts_stopped ? "checked" : ""} />${esc(t("startsStoppedField"))}</label>
    <div class="field"><label>${esc(t("autoResumeHoursField"))}</label><input id="f-auto-resume" type="number" min="1" value="${department.stopped_auto_resume_after_hours ?? ""}" /></div>
    <label class="check-row"><input type="checkbox" id="f-requires-join" ${department.requires_join ? "checked" : ""} />${esc(t("requiresJoinField"))}</label>
    <div class="field"><label>${esc(t("factoryNameField"))}</label><input id="f-factory" type="text" value="${esc(department.factory_name || "")}" /></div>
    <div class="field"><label>${esc(t("stopTargetListField"))}</label><input id="f-stop-target" type="text" value="${esc(department.stop_target_list_id || "")}" /></div>
    <p class="section-lbl">${esc(t("departmentAdvancedSection"))}</p>
    <button class="nav-card" id="nav-dept-chain"><span class="ic">${icon("link")}</span><span class="grow">${esc(t("departmentChainNav"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="nav-dept-fork"><span class="ic">${icon("branch")}</span><span class="grow">${esc(t("forkTargetsNav"))}</span><span class="chev">›</span></button>
    ${specFields ? `<button class="btn danger" id="btn-dept-delete">${esc(t("deleteDepartment"))}</button>` : ""}
  `);
  // SPEC.md §10 "Sexlarni yaratish/o'chirish". Backend faqat BO'SH bo'limni
  // o'chiradi (vazifa/xodim/brigada/zanjir bo'lsa 409 + sabab) — bu yerda
  // qo'shimcha tekshiruv takrorlanmaydi, xato matni to'g'ridan-to'g'ri
  // ko'rsatiladi. Mebelda tugma umuman yo'q (`specFields`).
  const deleteBtn = root.querySelector("#btn-dept-delete");
  if (deleteBtn) {
    deleteBtn.onclick = async () => {
      const app = tg();
      const confirmed = await new Promise((resolve) => {
        if (app.showConfirm) app.showConfirm(t("deleteDepartmentConfirm"), resolve);
        else resolve(window.confirm(t("deleteDepartmentConfirm")));
      });
      if (!confirmed) return;
      try {
        await api(`/admin/departments/${department.id}`, { method: "DELETE" });
        app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
        await goBack();
      } catch (e) {
        showError(e.message);
      }
    };
  }
  root.querySelector("#nav-dept-chain").onclick = () => show(screenDepartmentChainEdit, department, allDepartments);
  root.querySelector("#nav-dept-fork").onclick = () => show(screenDepartmentForkTargets, department, allDepartments);

  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const name = root.querySelector("#f-name").value.trim();
    if (!name) {
      showError(t("departmentNameField"));
      return;
    }
    const autoResumeRaw = root.querySelector("#f-auto-resume").value.trim();
    const num = (sel) => {
      const el = root.querySelector(sel);
      const raw = el ? el.value.trim() : "";
      return raw ? Number(raw) : null;
    };
    const txt = (sel) => {
      const el = root.querySelector(sel);
      return el ? el.value.trim() || null : null;
    };
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/admin/departments/${department.id}`, {
        method: "POST",
        body: JSON.stringify({
          name,
          trello_list_id: root.querySelector("#f-trello-list").value.trim() || null,
          ...(specFields ? {
            default_sla_hours: num("#f-sla"),
            sla_urgent_hours: num("#f-sla-urgent"),
            daily_quota_orders: num("#f-quota"),
            sla_over_quota_hours: num("#f-sla-over"),
            sla_block_id: txt("#f-sla-block"),
            telegram_chat_id: txt("#f-chat-id"),
          } : {}),
          auto_reassign_after_48h: root.querySelector("#f-autoreassign").checked,
          starts_stopped: root.querySelector("#f-starts-stopped").checked,
          stopped_auto_resume_after_hours: autoResumeRaw ? Number(autoResumeRaw) : null,
          requires_join: root.querySelector("#f-requires-join").checked,
          factory_name: root.querySelector("#f-factory").value.trim() || null,
          stop_target_list_id: root.querySelector("#f-stop-target").value.trim() || null,
        }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenDepartmentForkTargets(department, allDepartments) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const current = await api(`/admin/departments/${department.id}/fork-targets`);
  const selectedIds = new Set(current.map((c) => c.target_department_id));
  const options = allDepartments.filter((d) => d.id !== department.id);
  setScreen(`
    <p class="page-title">${esc(department.name)}</p>
    <p class="page-sub">${esc(t("forkTargetsPick"))}</p>
    ${options.length ? options.map((d) => `
      <label class="check-row"><input type="checkbox" value="${d.id}" class="f-target" ${selectedIds.has(d.id) ? "checked" : ""} />${esc(d.name)}</label>
    `).join("") : `<p class="empty-state">${esc(t("noDepartments"))}</p>`}
  `);
  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const targetIds = Array.from(root.querySelectorAll(".f-target:checked")).map((el) => Number(el.value));
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/admin/departments/${department.id}/fork-targets`, {
        method: "POST",
        body: JSON.stringify({ target_department_ids: targetIds }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenAddDepartment() {
  setScreen(`
    <p class="page-title">${esc(t("addDepartmentBtn"))}</p>
    <div class="field"><label>${esc(t("departmentNameField"))}</label><input id="f-name" type="text" /></div>
    <div class="field"><label>${esc(t("trelloListIdField"))}</label><input id="f-trello-list" type="text" /></div>
    <label class="check-row"><input type="checkbox" id="f-autoreassign" />${esc(t("autoreassignNav"))}</label>
    <label class="check-row"><input type="checkbox" id="f-starts-stopped" />${esc(t("startsStoppedField"))}</label>
  `);
  setMainButton(`💾 ${t("create")}`, async () => {
    const name = root.querySelector("#f-name").value.trim();
    if (!name) {
      showError(t("departmentNameField"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api("/admin/departments", {
        method: "POST",
        body: JSON.stringify({
          name,
          // `module` yuborilmasa backend MEBEL ("Fasad seh") qo'yadi (`admin.py`
          // `create_department`) — ya'ni Nazorat Trello ichida qo'shilgan
          // yangi bosqich MUZLATILGAN mebel moduliga tushib ketardi va o'z
          // ro'yxatida umuman ko'rinmasdi.
          module: nav.module,
          trello_list_id: root.querySelector("#f-trello-list").value.trim() || null,
          auto_reassign_after_48h: root.querySelector("#f-autoreassign").checked,
          starts_stopped: root.querySelector("#f-starts-stopped").checked,
        }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenAddMaterialTemplate() {
  setScreen(`
    <p class="page-title">${esc(t("materialTemplateTitle"))}</p>
    <div class="field"><label>${esc(t("materialNameLabel"))}</label><input id="f-material" type="text" /></div>
    <p class="hint">${esc(t("materialTemplateHint"))}</p>
  `);
  setMainButton(`💾 ${t("create")}`, async () => {
    const material = root.querySelector("#f-material").value.trim();
    if (!material) {
      showError(t("materialNameLabel"));
      return;
    }
    const stageNames = [
      `${material} fayl tashaldi`,
      `${material} ishlab chiqarishda tasdiqlandi`,
      `${material} 100% tayyor`,
    ];
    const app = tg();
    app.MainButton.showProgress();
    let done = 0;
    try {
      const created = [];
      for (const name of stageNames) {
        created.push(await api("/admin/departments", { method: "POST", body: JSON.stringify({ name, module: nav.module }) }));
        done++;
      }
      for (let i = 0; i < created.length - 1; i++) {
        await api(`/admin/departments/${created[i].id}/chain`, {
          method: "POST",
          body: JSON.stringify({ next_department_id: created[i + 1].id }),
        });
        done++;
      }
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(t("materialTemplateFailed", done, stageNames.length + 2, e.message));
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenReminders() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const schedule = await api("/admin/reminders");
  setScreen(`
    <p class="page-title">${esc(t("remindersTitle"))}</p>
    ${schedule.map((entry, i) => `
      <div class="fin-card" data-i="${i}">
        <div class="top"><span class="task">${icon("clock")} ${esc(entry.time)}</span><span class="status-pill warn">${esc(t("urgency_" + entry.urgency))}</span></div>
        <div class="amount-row">
          <button class="btn f-edit">${esc(t("edit"))}</button>
          <button class="btn danger f-delete">${esc(t("deleteBtn"))}</button>
        </div>
      </div>
    `).join("")}
  `);
  root.querySelectorAll(".fin-card").forEach((card) => {
    const entry = schedule[Number(card.dataset.i)];
    const idx = Number(card.dataset.i);
    card.querySelector(".f-edit").onclick = () => show(screenReminderForm, "edit", idx, entry);
    card.querySelector(".f-delete").onclick = async () => {
      try {
        await api(`/admin/reminders/${idx}`, { method: "DELETE" });
        await replaceTop(screenReminders);
      } catch (e) {
        showError(e.message);
      }
    };
  });
  setMainButton(t("addReminderBtn"), () => show(screenReminderForm, "add", null, null), "#4f3ff0");
}

async function screenReminderForm(mode, index, entry) {
  const urgencies = ["info", "warning", "urgent"];
  let urgency = (entry && entry.urgency) || "info";
  setScreen(`
    <p class="page-title">${esc(t("addReminderBtn"))}</p>
    <div class="field"><label>${esc(t("reminderTime"))}</label><input id="f-time" type="text" placeholder="15:00" value="${esc(entry ? entry.time : "")}" /></div>
    <p class="section-lbl">${esc(t("urgencyLevel"))}</p>
    <div class="segmented" id="urgency-toggle">
      ${urgencies.map((u) => `<button data-u="${u}" aria-selected="${u === urgency}">${esc(t("urgency_" + u))}</button>`).join("")}
    </div>
  `);
  root.querySelectorAll("#urgency-toggle button").forEach((btn) => {
    btn.onclick = () => {
      urgency = btn.dataset.u;
      root.querySelectorAll("#urgency-toggle button").forEach((b) => b.setAttribute("aria-selected", b === btn));
    };
  });

  setMainButton(`💾 ${t("saveChanges")}`, async () => {
    const time = root.querySelector("#f-time").value.trim();
    if (!time) {
      showError(t("reminderTime"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      if (mode === "add") {
        await api("/admin/reminders", { method: "POST", body: JSON.stringify({ time, urgency }) });
      } else {
        await api(`/admin/reminders/${index}`, { method: "PUT", body: JSON.stringify({ time, urgency }) });
      }
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

/* ---------- 6.1/7.4-band: Sozlash kutilayotgan bosqichlar ---------- */

async function screenPendingSetup() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const items = await api("/admin/pending-setup");
  if (!items.length) {
    setScreen(`<p class="page-title">${esc(t("pendingSetupTitle"))}</p><p class="empty-state">${esc(t("noPendingSetup"))}</p>`);
    return;
  }
  setScreen(`
    <p class="page-title">${esc(t("pendingSetupTitle"))}</p>
    ${items.map((task, i) => `
      <button class="nav-card" data-i="${i}"><span class="ic">${icon("clock")}</span><span class="grow">${esc(task.title)}<div class="t-sub">${esc(task.department || "")}</div></span><span class="chev">›</span></button>
    `).join("")}
  `);
  root.querySelectorAll(".nav-card").forEach((el) => {
    const task = items[Number(el.dataset.i)];
    el.onclick = () => show(screenActivateStage, task);
  });
}

async function screenActivateStage(task) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const brigadiers = task.department_id ? await api(`/admin/departments/${task.department_id}/brigadiers`) : [];
  let selectedBrigadierId = null;
  // SPEC.md §5.1: bo'limda standart SLA bo'lsa, muddat bosqich ochilgan
  // paytda allaqachon hisoblangan — shuni oldindan ko'rsatamiz (nazoratchi
  // xohlasa o'zgartiradi). `datetime-local` mahalliy vaqtni kutadi, shuning
  // uchun UTC ofseti ayriladi.
  const preset = task.deadline
    ? new Date(new Date(task.deadline).getTime() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
  setScreen(`
    <p class="page-title">${esc(task.title)}</p>
    <div class="field"><label>${esc(t("deadline"))}</label><input id="f-deadline" type="datetime-local" value="${preset}" /></div>
    <label class="check-row"><input type="checkbox" id="f-urgent" ${task.is_urgent ? "checked" : ""} />${esc(t("isUrgentField"))}</label>
    <p class="hint">${esc(t("urgentToggleHint"))}</p>
    <p class="section-lbl">${esc(t("brigadierField"))}</p>
    ${brigadiers.length ? brigadiers.map((b, i) => `
      <button class="radio-row" data-i="${i}">${esc(b.brigadier_name)} <span class="hint">(${esc(b.brigade_name)})</span></button>
    `).join("") : `<p class="empty-state">${esc(t("noBrigadierInDept"))}</p>`}
  `);
  root.querySelectorAll(".radio-row").forEach((el) => {
    const b = brigadiers[Number(el.dataset.i)];
    el.onclick = () => {
      selectedBrigadierId = b.brigadier_id;
      root.querySelectorAll(".radio-row").forEach((r) => r.setAttribute("aria-selected", r === el));
    };
  });
  setMainButton(t("activateStageBtn"), async () => {
    const deadlineRaw = root.querySelector("#f-deadline").value;
    if (!deadlineRaw || !selectedBrigadierId) {
      showError(`${t("deadline")}, ${t("brigadierField")}`);
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/admin/tasks/${task.id}/activate`, {
        method: "POST",
        body: JSON.stringify({ deadline: new Date(deadlineRaw).toISOString(), brigadier_id: selectedBrigadierId }),
      });
      // TZ 2.6: srochnost belgisi o'zgargan bo'lsa — faollashtirishdan KEYIN,
      // chunki backend belgi qo'yilganda muddatni bo'limning srochniy
      // SLA'sidan qayta hisoblaydi (yuqoridagi qo'lda kiritilgan muddat
      // ustidan yozadi, TZ aynan shuni talab qiladi).
      const isUrgent = root.querySelector("#f-urgent").checked;
      if (isUrgent !== Boolean(task.is_urgent)) {
        await api(`/admin/tasks/${task.id}/urgent`, {
          method: "POST",
          body: JSON.stringify({ is_urgent: isUrgent }),
        });
      }
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

/* ---------- 8.3-band: brigadaga o'tkazishni ko'rib chiqish ---------- */

async function screenReassignList() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const items = await api("/admin/reassign-candidates");
  if (!items.length) {
    setScreen(`<p class="page-title">${esc(t("reassignTitle"))}</p><p class="empty-state">${esc(t("noReassignCandidates"))}</p>`);
    return;
  }
  setScreen(`
    <p class="page-title">${esc(t("reassignTitle"))}</p>
    ${items.map((task, i) => `
      <button class="nav-card" data-i="${i}"><span class="ic">${icon("repeat")}</span><span class="grow">${esc(task.title)}<div class="t-sub">${esc(task.department || "")}</div></span><span class="chev">›</span></button>
    `).join("")}
  `);
  root.querySelectorAll(".nav-card").forEach((el) => {
    const task = items[Number(el.dataset.i)];
    el.onclick = () => show(screenReassignForm, task);
  });
}

async function screenReassignForm(task) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const brigades = await api(`/admin/tasks/${task.id}/reassign-brigades`);
  if (!brigades.length) {
    setScreen(`<p class="page-title">${esc(task.title)}</p><p class="empty-state">${esc(t("noBrigadeOptions"))}</p>`);
    return;
  }
  setScreen(`
    <p class="page-title">${esc(task.title)}</p>
    <p class="page-sub">${esc(t("selectBrigadeTitle"))}</p>
    ${brigades.map((b, i) => `<button class="radio-row" data-i="${i}">${esc(b.name)}</button>`).join("")}
  `);
  root.querySelectorAll(".radio-row").forEach((el) => {
    const brigade = brigades[Number(el.dataset.i)];
    el.onclick = async () => {
      try {
        await api(`/admin/tasks/${task.id}/reassign`, { method: "POST", body: JSON.stringify({ brigade_id: brigade.id }) });
        await goBack();
      } catch (e) {
        showError(e.message);
      }
    };
  });
}

/* ---------- Brigadir ekranlari ---------- */

async function screenBrigadierHome(brigadeId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  let brigade;
  try {
    brigade = await api(`/brigadier/brigade${brigadeId ? `?brigade_id=${brigadeId}` : ""}`);
  } catch (e) {
    if (e.stale) throw e;
    setScreen(`<p class="empty-state">${esc(t("noBrigade"))}</p>`);
    return;
  }
  const pendingWork = await api("/brigadier/pending-delegation");
  // Bitta brigadir bir nechta bo'limga rahbarlik qilishi mumkin (masalan
  // Kraska + Shkurka) — tanlov shu yerda, sotuvchining brend tanlovi bilan
  // bir xil ko'rinishda. Bitta brigadasi bo'lsa hech narsa ko'rinmaydi.
  const myBrigades = brigade.brigades || [];
  // Ball brigadadan MUSTAQIL (backend `own_score`ni o'zi hisoblaydi) — aks
  // holda ikkinchi brigada ekranida o'z bali "—" bo'lib qolar edi.
  const workers = brigade.members.filter((m) => m.employee_id !== state.employee.id);
  setScreen(`
    <p class="page-title">${esc(t("brigade_title"))}: ${esc(brigade.name)}</p>
    ${myBrigades.length > 1 ? `<div class="lead-brand-row">${myBrigades.map((b) => `
      <button class="brand-pill" data-bid="${b.id}" aria-selected="${b.id === brigade.id}">${esc(b.name.split(" — ")[0])}</button>
    `).join("")}</div>` : ""}
    <div class="hero-tile ${heroTone(brigade.own_score)}">
      <span class="num">${scoreSigned(brigade.own_score)}</span>
      <span class="lbl">${esc(t("currentMonthScore"))}</span>
    </div>
    ${pendingWork.length ? `<button class="alert-card" id="nav-new-work"><span class="ic">${icon("inbox")}</span><span class="grow">${esc(t("newWorkAlert", pendingWork.length))}</span><span class="chev">›</span></button>` : ""}
    ${workers.length ? workers.map((m, i) => `
      <div class="member-card ${m.total_score < 0 ? "low" : m.total_score > 0 ? "high" : ""}" data-i="${i}">
        <div class="member-top"><span class="nm">${esc(m.full_name)}</span><span class="score ${scoreClass(m.total_score)}">${scoreSigned(m.total_score)} ${state.lang === "ru" ? "б." : "ball"}</span></div>
        <div class="member-actions"><button class="btn-report">${icon("calendar")} ${esc(t("weeklyReport"))}</button><button class="btn-tasks">${icon("list")} ${esc(t("currentTasks"))}</button></div>
      </div>
    `).join("") : `<p class="empty-state">${esc(t("noBrigadeMembers"))}</p>`}
    ${brigade.can_add_members ? `<button class="btn" id="btn-add-worker">${icon("plus")} ${esc(t("addWorker"))}</button>` : ""}
  `);
  const addWorkerBtn = root.querySelector("#btn-add-worker");
  if (addWorkerBtn) addWorkerBtn.onclick = () => show(screenAddBrigadeMember, brigade.id);
  root.querySelectorAll(".brand-pill").forEach((btn) => {
    btn.onclick = () => replaceTop(screenBrigadierHome, Number(btn.dataset.bid));
  });
  root.querySelectorAll(".member-card").forEach((card) => {
    const member = workers[Number(card.dataset.i)];
    card.querySelector(".btn-report").onclick = async (ev) => {
      ev.stopPropagation();
      const r = await api(`/brigadier/members/${member.employee_id}/report`);
      const app = tg();
      const msg = `${t("completedTasksLbl")}: ${r.completed_tasks}\n${t("totalScoreLbl")}: ${scoreSigned(r.total_score)}\n${t("penaltyCountLbl")}: ${r.penalty_count}`;
      if (app && app.showPopup) app.showPopup({ title: r.full_name, message: msg, buttons: [{ type: "close" }] });
      else window.alert(`${r.full_name}\n${msg}`);
    };
    card.querySelector(".btn-tasks").onclick = (ev) => {
      ev.stopPropagation();
      show(screenMemberTasks, member.employee_id, member.full_name);
    };
  });
  const newWorkBtn = root.querySelector("#nav-new-work");
  if (newWorkBtn) newWorkBtn.onclick = () => show(screenNewWork);
}

async function screenNewWork() {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const items = await api("/brigadier/pending-delegation");
  if (!items.length) {
    setScreen(`<p class="page-title">${esc(t("newWorkTitle"))}</p><p class="empty-state">${esc(t("noNewWork"))}</p>`);
    return;
  }
  // Raspil (label) zakazi — ishchini shu yerda belgilaydi; qolganlari Trello'da.
  setScreen(`
    <p class="page-title">${esc(t("newWorkTitle"))}</p>
    ${items.map((tsk, i) => tsk.delegable ? `
      <button class="nav-card js-delegate" data-i="${i}"><span class="ic">${icon("inbox")}</span><span class="grow">${esc(tsk.title)}<div class="t-sub">${esc(t("deadline"))}: ${esc(formatDt(tsk.deadline))}</div><div class="t-sub">${esc(t("pickWorkersHint"))}</div></span><span class="chev">›</span></button>
    ` : `
      <div class="nav-card"><span class="ic">${icon("inbox")}</span><span class="grow">${esc(tsk.title)}<div class="t-sub">${esc(t("deadline"))}: ${esc(formatDt(tsk.deadline))}</div><div class="t-sub">${esc(t("assignViaTrelloHint"))}</div></span></div>
    `).join("")}
  `);
  root.querySelectorAll(".js-delegate").forEach((el) => {
    el.onclick = () => show(screenDelegate, items[Number(el.dataset.i)]);
  });
}

async function screenDelegate(tsk) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const members = (await api("/brigadier/brigade-members")).filter((m) => m.id !== state.employee.id);
  setScreen(`
    <p class="page-title">${esc(tsk.title)}</p>
    <p class="t-sub" style="margin-top:-8px">${esc(t("deadline"))}: ${esc(formatDt(tsk.deadline))}</p>
    <p class="section-lbl">${esc(t("pickWorkers"))}</p>
    ${members.length ? members.map((m) => `
      <label class="check-row"><input type="checkbox" value="${m.id}" class="f-worker" />${esc(m.full_name)}</label>
    `).join("") : `<p class="empty-state">${esc(t("noBrigadeMembers"))}</p>`}
  `);
  if (!members.length) return;
  setMainButton(`📤 ${t("sendToWorkers")}`, async () => {
    const ids = Array.from(root.querySelectorAll(".f-worker:checked")).map((el) => Number(el.value));
    if (!ids.length) {
      showError(t("pickWorkers"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/brigadier/tasks/${tsk.id}/delegate`, { method: "POST", body: JSON.stringify({ employee_ids: ids }) });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

/* Raspil brigadiri o'z brigadasiga ishchi qo'shadi (ism + telefon) — u keyin
   botga /start bosib, raqamini ulashib kiradi. */
async function screenAddBrigadeMember(brigadeId) {
  setScreen(`
    <p class="page-title">${esc(t("addWorker"))}</p>
    <div class="field"><label>${esc(t("fullName"))}</label><input id="f-name" type="text" /></div>
    <div class="field"><label>${esc(t("phoneNumber"))}</label><input id="f-phone" type="text" inputmode="tel" placeholder="+998901234567" /></div>
    <p class="t-sub">${esc(t("addWorkerHint"))}</p>
  `);
  setMainButton(`➕ ${t("create")}`, async () => {
    const fullName = root.querySelector("#f-name").value.trim();
    const phone = root.querySelector("#f-phone").value.trim();
    if (!fullName || !phone) {
      showError(t("fullName") + ", " + t("phoneNumber"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/brigadier/members${brigadeId ? `?brigade_id=${brigadeId}` : ""}`, {
        method: "POST",
        body: JSON.stringify({ full_name: fullName, phone_number: phone }),
      });
      app.HapticFeedback && app.HapticFeedback.notificationOccurred("success");
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

async function screenMemberTasks(employeeId, fullName) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const tasks = await api(`/brigadier/members/${employeeId}/tasks`);
  setScreen(`
    <p class="page-title">${esc(fullName)}</p>
    ${tasks.length ? tasks.map((tsk, i) => `
      <button class="task-card ${statusClass(tsk.status)}" data-i="${i}">
        <p class="t-title">${esc(tsk.title)}</p>
        <span class="t-status">${taskStatusLine(tsk)}</span>
      </button>
    `).join("") : `<p class="empty-state">${esc(t("noTasks"))}</p>`}
  `);
  root.querySelectorAll(".task-card").forEach((el) => {
    const tsk = tasks[Number(el.dataset.i)];
    el.onclick = () => show(screenMemberTaskDetail, employeeId, fullName, tsk.id);
  });
}

/* Brigadir o'z brigadasidagi bitta ishchining bitta vazifasini ko'radi —
   mebel uchun bu yerda Pauza/Yakunlash (claim) tugmalari bor, chunki ishchi
   profilida ular endi umuman yo'q (`screenTaskDetail`ga qarang). Fasad sex
   uchun bu ekran faqat ma'lumot — amal ishchining o'z profilida qoladi
   (u yerda odatdagidek ishchi o'zi boshqaradi). */
async function screenMemberTaskDetail(employeeId, fullName, taskId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const tsk = await api(`/brigadier/members/${employeeId}/tasks/${taskId}`);
  const isMebel = tsk.module === MODULE.MEBEL;
  // STOPPED ham tekshiriladi: davom ettirish endi darhol emas, rahbar
  // tasdig'ini kutadigan so'rov (Pauza/Yakunlash bilan bir xil qoida).
  const isOpen = tsk.status === "active" || tsk.status === "overdue" || tsk.status === "stopped";
  const pending = isMebel && isOpen
    ? (await api(`/brigadier/members/${employeeId}/tasks/${taskId}/claim-status`)).pending_claim
    : null;
  const pillClass = tsk.status === "overdue" ? "critical" : tsk.status === "stopped" ? "neutral" : "positive";

  setScreen(`
    <p class="page-title">${esc(fullName)}</p>
    <p class="t-sub" style="margin-top:-8px">${esc(tsk.title)}</p>
    <span class="status-pill ${pillClass}">${esc(statusLabel(tsk.status))}</span>
    <div class="panel">
      <div class="kv-row"><span class="k">${esc(t("deadline"))}</span><span class="v">${esc(formatDt(tsk.deadline))}</span></div>
      ${tsk.status === "overdue" && tsk.deadline ? `<div class="kv-row"><span class="k">${esc(t("lateness"))}</span><span class="v">${esc(t("daysLate", daysLate(tsk.deadline)))}</span></div>` : ""}
      <div class="kv-row"><span class="k">${esc(t("department"))}</span><span class="v">${esc(tsk.department || "—")}</span></div>
    </div>
    ${pending ? `
      <div class="alert-card"><span class="ic">${icon("clock")}</span><span class="grow">${esc(t(CLAIM_PENDING_KEYS[pending.action_type]))}</span></div>
    ` : isMebel && (tsk.status === "active" || tsk.status === "overdue") ? `<button class="btn" id="btn-stop">${icon("stop")} ${esc(t("stop"))}</button>` : ""}
  `);

  if (!isMebel || pending) return;

  const stopBtn = root.querySelector("#btn-stop");
  if (stopBtn) stopBtn.onclick = () => show(screenMemberPauseClaim, employeeId, fullName, taskId);

  if (tsk.status === "active" || tsk.status === "overdue") {
    setMainButton(`✅ ${t("finish")}`, async () => {
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api(`/brigadier/members/${employeeId}/tasks/${taskId}/finish-claim`, { method: "POST" });
        await replaceTop(screenMemberTaskDetail, employeeId, fullName, taskId);
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    }, "#158f5c");
  } else if (tsk.status === "stopped") {
    setMainButton(`▶️ ${t("resume")}`, async () => {
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api(`/brigadier/members/${employeeId}/tasks/${taskId}/resume-claim`, { method: "POST" });
        await replaceTop(screenMemberTaskDetail, employeeId, fullName, taskId);
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    });
  }
}

async function screenMemberPauseClaim(employeeId, fullName, taskId) {
  setScreen(`
    <p class="page-title">${esc(t("stopReasonPrompt"))}</p>
    <div class="field"><textarea id="reason" placeholder="${esc(t("stopReasonPlaceholder"))}"></textarea></div>
  `);
  setMainButton(`🛑 ${t("stop")}`, async () => {
    const reason = root.querySelector("#reason").value.trim();
    if (!reason) {
      showError(t("stopReasonPlaceholder"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/brigadier/members/${employeeId}/tasks/${taskId}/pause-claim`, { method: "POST", body: JSON.stringify({ reason }) });
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#d63356");
}

/* ---------- Sotuvchi ekranlari ---------- */

async function screenSellerHome(brand) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const brands = await api("/seller/brands");
  const activeBrand = brand || brands[0];
  const leads = await api(`/seller/leads?brand=${encodeURIComponent(activeBrand)}`);

  const stageOrder = ["new_lead", "contacted", "offer_sent", "agreed"];
  const groups = stageOrder.map((stage) => ({ stage, leads: leads.filter((l) => l.stage === stage) })).filter((g) => g.leads.length);

  setScreen(`
    <p class="page-title">${esc(t("myLeads"))}</p>
    <div class="lead-brand-row">${brands.map((b) => `<button class="brand-pill" data-brand="${b}" aria-selected="${b === activeBrand}">${esc(b[0].toUpperCase() + b.slice(1))}</button>`).join("")}</div>
    ${groups.length ? groups.map((g) => `
      <p class="stage-lbl">${esc(t("stage_" + g.stage))} <span class="cnt">(${g.leads.length})</span></p>
      ${g.leads.map((l, i) => `<button class="lead-card" data-id="${l.id}"><div class="n">${esc(l.client_name)}</div><div class="p">${esc(l.client_phone || "")}</div></button>`).join("")}
    `).join("<hr class=\"thin-rule\" />") : `<p class="empty-state">${esc(t("noLeads"))}</p>`}
  `);
  root.querySelectorAll(".brand-pill").forEach((btn) => {
    btn.onclick = () => replaceTop(screenSellerHome, btn.dataset.brand);
  });
  root.querySelectorAll(".lead-card").forEach((btn) => {
    btn.onclick = () => show(screenLeadDetail, Number(btn.dataset.id));
  });
}

async function screenLeadDetail(leadId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const lead = await api(`/seller/leads/${leadId}`);
  const isOpen = lead.stage !== "closed_won" && lead.stage !== "closed_lost";
  const canAdvance = ["new_lead", "contacted", "offer_sent"].includes(lead.stage);

  setScreen(`
    <p class="page-title">${esc(lead.client_name)}</p>
    <span class="status-pill positive">${esc(t("stage_" + lead.stage))}</span>
    <div class="panel">
      <div class="kv-row"><span class="k">${esc(t("phone"))}</span><span class="v">${esc(lead.client_phone || "—")}</span></div>
      <div class="kv-row"><span class="k">${esc(t("lastContact"))}</span><span class="v">${lead.last_contacted_at ? esc(t("daysAgo", daysLate(lead.last_contacted_at))) : "—"}</span></div>
    </div>
    <button class="btn" id="btn-call">${icon("phone")} ${esc(t("addCall"))}</button>
    ${isOpen ? `<button class="btn danger" id="btn-close-lost">${icon("x")} ${esc(t("closeLost"))}</button><button class="btn primary" id="btn-close-won">${icon("check")} ${esc(t("closeWon"))}</button>` : ""}
  `);
  root.querySelector("#btn-call").onclick = () => show(screenAddCall, leadId);
  if (isOpen) {
    root.querySelector("#btn-close-won").onclick = () => closeLead(leadId, true);
    root.querySelector("#btn-close-lost").onclick = () => closeLead(leadId, false);
  }

  if (canAdvance) {
    setMainButton(`➡️ ${t("nextStage")}`, async () => {
      const app = tg();
      app.MainButton.showProgress();
      try {
        await api(`/seller/leads/${leadId}/advance`, { method: "POST" });
        await replaceTop(screenLeadDetail, leadId);
      } catch (e) {
        showError(e.message);
      } finally {
        app.MainButton.hideProgress();
      }
    });
  }
}

async function closeLead(leadId, won) {
  try {
    await api(`/seller/leads/${leadId}/close`, { method: "POST", body: JSON.stringify({ won }) });
    await replaceTop(screenLeadDetail, leadId);
  } catch (e) {
    showError(e.message);
  }
}

async function screenAddCall(leadId) {
  setScreen(`
    <p class="page-title">${esc(t("addCall"))}</p>
    <div class="field"><textarea id="f-content" placeholder="${esc(t("callPlaceholder"))}"></textarea></div>
  `);
  setMainButton(`📞 ${t("save")}`, async () => {
    const content = root.querySelector("#f-content").value.trim();
    if (!content) {
      showError(t("callPlaceholder"));
      return;
    }
    const app = tg();
    app.MainButton.showProgress();
    try {
      await api(`/seller/leads/${leadId}/calls`, { method: "POST", body: JSON.stringify({ content }) });
      await goBack();
    } catch (e) {
      showError(e.message);
    } finally {
      app.MainButton.hideProgress();
    }
  }, "#4f3ff0");
}

/* ---------- Upakovka yordamchilari (QR skaner, 2026-12-02) ----------
   Ro'yxat Bazis faylidan, birkadagi QR (AA2239_07.005) skanerlanadi —
   server (`/packing/*`) detalni topib belgilaydi. */

/* Skaner natijasi -> xabar. Kalitlar literal (i18n paritet testi tekshiradi). */
const PACKING_SCAN_ERRORS = {
  unknown_code: "packingErrUnknown",
  other_order: "packingErrOtherOrder",
  not_in_list: "packingErrNotInList",
  all_scanned: "packingErrAllScanned",
  packed: "packingErrPacked",
};

/* Belgilangandan keyin pastda 6 s: nima belgilandi + «Bekor» — xato bosish shu yerda tuzatiladi. */
let packingToastTimer = null;
function showPackingToast(text, scanId, onUndo, sub) {
  const old = root.querySelector(".pk-toast");
  if (old) old.remove();
  clearTimeout(packingToastTimer);
  const el = document.createElement("div");
  el.className = "pk-toast";
  el.innerHTML = `<span class="grow">${sub ? `<b>${esc(text)}</b><small>${esc(sub)}</small>` : esc(text)}</span>${scanId ? `<button class="btn">${esc(t("packingUndo"))}</button>` : ""}`;
  root.appendChild(el);
  const btn = el.querySelector("button");
  if (btn) {
    btn.onclick = async () => {
      el.remove();
      try {
        await api(`/packing/scans/${scanId}`, { method: "DELETE" });
      } catch (e) {
        showError(e.message);
      }
      await onUndo();
    };
  }
  packingToastTimer = setTimeout(() => el.remove(), 6000);
}

function packingDims(p) {
  const dims = [p.length, p.width, p.thickness].filter((v) => v !== null && v !== undefined);
  return dims.length ? dims.map((v) => String(v).replace(".", ",")).join("×") : "";
}

function askConfirm(text) {
  const app = tg();
  if (app && app.showConfirm) return new Promise((resolve) => app.showConfirm(text, resolve));
  return Promise.resolve(window.confirm(text));
}

// --- Fasad qayerda (3-modul, 2026-12-02): Trello'dagi FASAD kartalari ro'yxat bo'yicha, faqat ko'rish ---
// Fasad upakovkasi holati (packing_service.fasad_progress): ro'yxat kelmagan / N tadan M ta / qadoqlandi
function fasadPackingText(p) {
  if (p.state === "packed") return t("fasadPacked");
  if (p.state === "nolist") return t("fasadPackNoList");
  return t("fasadPacking", p.done, p.total);
}

async function screenFasad(groupName) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const data = await api("/admin/fasad");
  const groups = data.groups || [];
  const group = groupName ? groups.find((g) => g.name === groupName) : null;
  if (groupName && group) {
    setScreen(`
      <p class="page-title">${esc(group.name)}</p>
      <p class="page-sub">${esc(t("fasadCount", group.cards.length))}</p>
      ${group.cards.map((c) => `
        <div class="task-card ${c.overdue ? "st-overdue" : ""}">
          <p class="t-title">${esc(c.name)}</p>
          <p class="t-sub">${esc(t(c.days_plus ? "fasadDaysPlus" : "fasadDays", c.days))}</p>
          ${c.packing ? `<p class="t-sub">${esc(fasadPackingText(c.packing))}</p>` : ""}
          ${c.due ? `<span class="t-status">${esc(t("fasadDue", c.due.split("-").reverse().slice(0, 2).join(".")))}${c.overdue ? " · " + esc(t("fasadLate")) : ""}</span>` : ""}
        </div>`).join("")}
    `);
    return;
  }
  setScreen(`
    <p class="page-title">${esc(t("fasadTitle"))}</p>
    <p class="page-sub">${esc(t("fasadSub", data.total || 0, formatDt(data.updated_at)))}</p>
    ${groups.length ? groups.map((g, i) => {
      const late = g.cards.filter((c) => c.overdue).length;
      return `<button class="nav-card" data-i="${i}"><span class="grow">${esc(g.name)}${late ? `<br><small class="neg">${esc(t("fasadLateN", late))}</small>` : ""}</span><span class="badge">${g.cards.length}</span><span class="chev">›</span></button>`;
    }).join("") : `<p class="empty-state">${esc(t("fasadNone"))}</p>`}
  `);
  root.querySelectorAll(".nav-card[data-i]").forEach((el) => {
    el.onclick = () => show(screenFasad, groups[Number(el.dataset.i)].name);
  });
}

/* ---------- Ta'minot zakazlari (F1, services/supply_service.py) ----------
   Zakaz Trello'dan, raqam bo'yicha bitta. Sotuvchi faqat o'zinikini ko'radi (server tekshiradi). */

const SUPPLY_STAGES = { KONTROL: "Kontrol", KROY: "Kroy", RASPIL: "Raspil", SEH: "Seh", SKLAD: "Sklad", UST: "Ustanovka" };

async function screenSupplyOrders(stateKey = "open") {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const data = await api(`/supply/orders?state=${stateKey}`);
  const orders = data.orders || [];
  setScreen(`
    <p class="page-title">${esc(t("supplyOrders"))}</p>
    <div class="segmented" id="supply-state">
      <button data-state="open" aria-selected="${stateKey === "open"}">${esc(t("supplyOpen"))}</button>
      <button data-state="done" aria-selected="${stateKey === "done"}">${esc(t("supplyDone"))}</button>
    </div>
    ${orders.length ? orders.map((o) => `
      <button class="task-card" data-id="${o.id}">
        <p class="t-title">№${esc(o.number)} · ${esc(o.client || o.title || "")}</p>
        <p class="t-sub">${esc(SUPPLY_STAGES[o.stage] || o.stage || "—")} · ${esc(o.seller || o.seller_name || t("supplyNoSeller"))}</p>
      </button>`).join("") : `<p class="empty-state">${esc(t("supplyNone"))}</p>`}
  `);
  root.querySelectorAll("#supply-state button").forEach((btn) => {
    btn.onclick = () => replaceTop(screenSupplyOrders, btn.dataset.state);
  });
  root.querySelectorAll(".task-card[data-id]").forEach((el) => {
    el.onclick = () => show(screenSupplyOrder, Number(el.dataset.id));
  });
}

async function screenSupplyOrder(orderId) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  let o;
  try {
    o = await api(`/supply/orders/${orderId}`);
  } catch (e) {
    setScreen(`<p class="empty-state">${esc(t("supplyNotFound"))}</p>`);
    return;
  }
  setScreen(`
    <p class="page-title">№${esc(o.number)}</p>
    <p class="page-sub">${esc(o.title || "")}</p>
    <div class="panel">
    <div class="kv-row"><span class="k">${esc(t("supplyClient"))}</span><span class="v">${esc(o.client || "—")}</span></div>
    <div class="kv-row"><span class="k">${esc(t("supplySeller"))}</span><span class="v">${esc(o.seller || o.seller_name || t("supplyNoSeller"))}</span></div>
    <div class="kv-row"><span class="k">${esc(t("supplyStage"))}</span><span class="v">${esc(SUPPLY_STAGES[o.stage] || o.stage || "—")}</span></div>
    <div class="kv-row"><span class="k">${esc(t("supplyCards"))}</span><span class="v">${o.card_ids.length}</span></div>
    ${o.finished_at ? `<div class="kv-row"><span class="k">${esc(t("supplyFinished"))}</span><span class="v">${esc(formatDt(o.finished_at))}</span></div>` : ""}
    </div>
  `);
}

/* ---------- Upakovka: Fasad va Korpus (TZ 2026-12-12, Upakovka_modul_TZ.md) ----------
   Zakazlar Trello'dan (karta upakovka listiga tushganda), detallar Bazis faylidan. Upakovkachi
   belgilaydi, oxirida «Tayyor» (korpus) / «100% o'raldi» (fasad) — pul yoziladi, karta Trello'da
   keyingi listga o'tadi. Narx/muddat qoidalari va sifat nazorati matni — `/packing/settings`. */

const PACKING_FINISH_ERRORS = {
  incomplete: "packingErrIncomplete",
  no_list: "packingErrNoList",
  no_mode: "packingErrNoMode",
  packed: "packingErrPacked",
};
const PACKING_MODE_KEYS = { sized: "packingModeSized", block_qr: "packingModeBlockQr", block_check: "packingModeBlockCheck" };
const PACKING_ZONE_KEYS = { bonus: "packingZoneBonusDone", standard: "packingZoneStandardDone", penalty: "packingZonePenaltyDone" };
const PACKING_RATING_KEYS = { bonus: "packingRatingBonus", norm: "packingRatingNorm", bad: "packingRatingBad" };

function packingKindTitle(kind) {
  return t(kind === "fasad" ? "packingFasadTitle" : "packingKorpusTitle");
}

function som(n) {
  return `${Math.round(n).toLocaleString("ru-RU").replace(/,/g, " ")} ${t("som")}`;
}

function somSigned(n) {
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${som(Math.abs(n))}`;
}

/* Hozir qaysi narx oynasida: 24 soatgacha bonus, 72 gacha standart, keyin kamayadi (sozlamadan). */
function packingZone(o, s) {
  if (!o.arrived_at || !s) return null;
  const h = (Date.now() - new Date(o.arrived_at).getTime()) / 36e5;
  if (h <= s.fast_hours) return { zone: "bonus", tone: "positive", text: t("packingZoneBonus", Math.max(1, Math.ceil(s.fast_hours - h))) };
  if (h <= s.slow_hours) return { zone: "standard", tone: "warn", text: t("packingZoneStandard", Math.max(1, Math.ceil(s.slow_hours - h))) };
  return { zone: "penalty", tone: "critical", text: t("packingZoneLate") };
}

/* Hozir tugatsa taxminan qancha (packing_money.order_amount bilan bir xil qoida). */
function packingEstimate(o, s, zone) {
  if (!s || !zone) return null;
  const rate = o.kind === "fasad" ? s.base_price
    : ({ sized: s.price_sized, block_qr: s.price_block_qr, block_check: s.price_block_check })[o.corpus_mode || "sized"];
  const adj = zone === "bonus" ? s.fast_bonus : zone === "penalty" ? -s.slow_penalty : 0;
  const units = s.unit === "order" ? 1 : s.unit === "piece" ? o.total : o.area_m2;
  if (!units) return null;
  return Math.max(0, Math.round((rate + adj) * units));
}

function packingChecklistHtml(s, compact) {
  const lines = (s && s.checklist) || [];
  if (!lines.length) return "";
  return `<div class="pk-check ${compact ? "compact" : ""}">
    <p class="pk-check-head">${esc(t("packingChecklist"))}</p>
    <ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
  </div>`;
}

function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

async function screenPackingHome() {
  setScreen(`
    <p class="page-title">${esc(t("packingTitle"))}</p>
    <button class="nav-card" data-k="fasad"><span class="ic">${icon("qr")}</span><span class="grow">${esc(t("packingFasadTitle"))}</span><span class="chev">›</span></button>
    <button class="nav-card" data-k="korpus"><span class="ic">${icon("qr")}</span><span class="grow">${esc(t("packingKorpusTitle"))}</span><span class="chev">›</span></button>
    <button class="nav-card" id="pk-report"><span class="ic">${icon("list")}</span><span class="grow">${esc(t("packingReport"))}</span><span class="chev">›</span></button>
  `);
  root.querySelectorAll(".nav-card[data-k]").forEach((el) => { el.onclick = () => show(screenPacking, el.dataset.k); });
  root.querySelector("#pk-report").onclick = () => show(screenPackingReport, currentMonth());
}

async function screenPacking(kind, filter) {
  const active = filter || "open";
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [orders, settings] = await Promise.all([
    api(`/packing/orders?state=${active}${kind ? `&kind=${kind}` : ""}`), api("/packing/settings")]);
  const pills = [["open", "packingOpen"], ["packed", "packingPacked"]];
  const s = kind ? settings[kind] : null;
  setScreen(`
    <p class="page-title">${esc(kind ? packingKindTitle(kind) : t("packingTitle"))}</p>
    ${packingChecklistHtml(s, false)}
    <div class="lead-brand-row">
      ${pills.map(([key, lbl]) => `<button class="brand-pill" data-f="${key}" aria-selected="${key === active}">${esc(t(lbl))}</button>`).join("")}
    </div>
    ${orders.length ? orders.map((o, i) => {
      const os = settings[o.kind];
      const z = o.packed_at ? null : packingZone(o, os);
      const est = z ? packingEstimate(o, os, z.zone) : null;
      const tone = o.packed_at ? "" : z ? { positive: "st-active", warn: "st-stopped", critical: "st-overdue" }[z.tone] : "";
      const when = o.packed_at ? t("packingPackedAt", formatDt(o.packed_at)) : z ? z.text : t("packingNotArrived");
      return `
        <button class="task-card ${tone}" data-i="${i}">
          <p class="t-title">${kind ? "" : `<span class="badge">${esc(t(o.kind === "fasad" ? "packingKindFasad" : "packingKindKorpus"))}</span> `}${esc(o.card_name || t("packingOrderN", o.order_number))}</p>
          <p class="t-sub">${o.has_list ? esc(t("packingPieces", o.done, o.total)) : esc(t("packingNoList"))}${o.area_m2 ? ` · ${esc(t("packingArea", String(o.area_m2).replace(".", ",")))}` : ""}</p>
          ${o.assignees && o.assignees.length ? `<p class="t-sub">👤 ${esc(t("packingAssigned", o.assignees.map((a) => a.name).join(", ")))}</p>` : ""}
          ${est !== null ? `<p class="t-sub">💰 ${esc(t("packingEstimate", som(est)))}</p>` : ""}
          ${o.money ? `<p class="t-sub">💰 ${esc(som(o.money.total))}</p>` : ""}
          <span class="t-status">${esc(when)}</span>
        </button>`;
    }).join("") : `<p class="empty-state">${esc(t("packingNoOrders"))}</p>`}
    <p class="section-lbl">${esc(t("packingMoney"))}</p>
    <button class="nav-card" id="pk-report"><span class="ic">${icon("list")}</span><span class="grow">${esc(t("packingReport"))}</span><span class="chev">›</span></button>
  `);
  root.querySelectorAll(".brand-pill").forEach((el) => {
    el.onclick = () => replaceTop(screenPacking, kind, el.dataset.f);
  });
  root.querySelectorAll(".task-card").forEach((el) => {
    el.onclick = () => show(screenPackingOrder, orders[Number(el.dataset.i)].id);
  });
  root.querySelector("#pk-report").onclick = () => show(screenPackingReport, currentMonth(), null, kind);
}

/* Zakaz ekrani. Korpus: avval «Blokli yoki razmerli?», blokli bo'lsa «QR kodli yoki ptichkali?» (narxi shundan).
   view: "qr" — skaner (MainButton) + ro'yxat; "manual" — detal qatori bosilsa DARHOL belgilanadi (tasdiqsiz —
   xato bo'lsa pastda "Bekor"); kuzatuvchi, qadoqlangan yoki ro'yxatsiz zakaz — faqat ko'rish. Hammasi
   belgilangach MainButton = «Tayyor» / «100% o'raldi»; har zakaz — paket videosi bilan (chatda), QR bilan skanerlangani ham. */
async function screenPackingOrder(orderId, query, view, step) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const [o, settings] = await Promise.all([api(`/packing/orders/${orderId}`), api("/packing/settings")]);
  const s = settings[o.kind];
  const canAct = !o.read_only && !o.packed_at;
  const hasQr = o.parts.some((p) => p.qr);
  const title = o.card_name || t("packingOrderN", o.order_number);
  if (canAct && o.kind === "korpus" && !o.corpus_mode) {
    const opts = step === "block"
      ? [["block_qr", "qr", "packingModeBlockQr", "packingModeBlockQrHint"], ["block_check", "list", "packingModeBlockCheck", "packingModeBlockCheckHint"]]
      : [["sized", "list", "packingModeSized", "packingModeSizedHint"], ["block", "qr", "packingModeBlock", "packingModeBlockHint"]];
    setScreen(`
      <p class="page-title">${esc(title)}</p>
      <p class="page-sub">${esc(t("packingKindKorpus"))} · ${esc(t("packingPieces", o.done, o.total))}</p>
      <p class="hint">${esc(t(step === "block" ? "packingAskBlock" : "packingAskSize"))}</p>
      ${opts.map(([m, ic, lbl, hint]) => `<button class="nav-card" data-m="${m}"><span class="ic">${icon(ic)}</span><span class="grow">${esc(t(lbl))}<br><small class="pk-sub">${esc(t(hint))}</small></span><span class="chev">›</span></button>`).join("")}
    `);
    root.querySelectorAll(".nav-card[data-m]").forEach((el) => {
      el.onclick = async () => {
        if (el.dataset.m === "block") return replaceTop(screenPackingOrder, orderId, "", null, "block");
        try {
          await api(`/packing/orders/${orderId}/mode`, { method: "POST", body: JSON.stringify({ mode: el.dataset.m }) });
        } catch (e) {
          showError(e.message);
        }
        await replaceTop(screenPackingOrder, orderId, "", el.dataset.m === "block_qr" && hasQr ? "qr" : "manual");
        if (el.dataset.m === "block_qr" && hasQr) startPackingScanner(orderId);
      };
    });
    return;
  }
  const marking = canAct && o.parts.length > 0;
  if (!marking) view = "view";
  else if (!view) view = hasQr && (o.kind !== "korpus" || o.corpus_mode === "block_qr") ? "qr" : "manual";
  if (!hasQr && view === "qr") view = "manual";
  const manual = view === "manual";
  const z = o.packed_at ? null : packingZone(o, s);
  const est = z ? packingEstimate(o, s, z.zone) : null;
  const bigDims = (p) => packingDims(p).split("×").join(" × ");
  const searchKey = (p) => [p.code, p.name, packingDims(p), p.material].filter(Boolean).join(" ").toLowerCase();
  const countText = (p) => `${p.scanned >= p.quantity ? "✓ " : ""}${p.scanned}/${p.quantity}`;
  // Qo'lda ishchi detalni o'lchami bo'yicha taniydi — o'lcham yirik, nomi ostida.
  const rowBody = (p) => manual ? `
        <div class="grow">
          <p class="pk-big">${esc(bigDims(p) || p.name)}</p>
          <p class="pk-sub">${esc(bigDims(p) ? p.name : p.code)}</p>
        </div>
        <span class="pk-count">${countText(p)}</span>` : `
        <div class="grow">
          <p class="pk-name"><span class="pk-code">${esc(p.code)}</span> ${esc(p.name)}</p>
          <p class="pk-sub">${esc([packingDims(p), p.material].filter(Boolean).join(" · "))}</p>
        </div>
        <span class="pk-count">${countText(p)}</span>`;
  const row = (p) => manual && p.scanned < p.quantity
    ? `<button class="pk-row pk-tap" data-id="${p.id}" data-q="${esc(searchKey(p))}">${rowBody(p)}</button>`
    : `<div class="pk-row ${p.scanned >= p.quantity ? "pk-done" : ""}" data-q="${esc(searchKey(p))}">${rowBody(p)}</div>`;
  // Qo'lda: guruhlab — blokli-ptichkali — blok bo'yicha, qolgani — material bo'yicha; har guruhda tugamaganlar tepada.
  const byBlock = o.corpus_mode === "block_check";
  const groups = [];
  if (manual) {
    const map = new Map();
    o.parts.forEach((p) => {
      const key = byBlock && p.qr ? t("packingBlockN", p.code.split("-")[0]) : (p.material || "");
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    });
    map.forEach((ps, name) => groups.push({ name, ps }));
  }
  const groupCount = (ps) => `${ps.reduce((n, p) => n + p.scanned, 0)}/${ps.reduce((n, p) => n + p.quantity, 0)}`;
  const listHtml = manual ? groups.map((g, gi) => `
      <div class="pk-group" data-g="${gi}">
        <p class="pk-group-head"><span class="grow">${esc(g.name || t("packingNoMaterial"))}</span><span class="pk-count" data-gc>${groupCount(g.ps)}</span></p>
        ${[...g.ps.filter((p) => p.scanned < p.quantity), ...g.ps.filter((p) => p.scanned >= p.quantity)].map(row).join("")}
      </div>`).join("") : o.parts.map(row).join("");
  const allDone = o.total > 0 && o.done >= o.total;
  const canFinish = canAct && (allDone || (o.total === 0 && s && s.unit !== "m2"));
  const money = o.money;
  setScreen(`
    <p class="page-title">${esc(title)}</p>
    <p class="page-sub">${esc([packingKindTitle(o.kind), o.corpus_mode ? t(PACKING_MODE_KEYS[o.corpus_mode]) : "", o.list_file_name].filter(Boolean).join(" · "))}</p>
    <div class="hero-row">
      <div class="hero-tile ${o.packed_at || allDone ? "positive" : ""}"><span class="num" id="pk-done">${o.done}/${o.total}</span><span class="lbl">${esc(t("packingProgressLbl"))}</span></div>
      ${o.packed_at
        ? `<div class="hero-tile positive"><span class="num" style="font-size:15px">${esc(money ? som(money.total) : formatDt(o.packed_at))}</span><span class="lbl">${esc(money && money.zone ? t(PACKING_ZONE_KEYS[money.zone]) : t("packingPackedLbl"))}</span></div>`
        : `<div class="hero-tile ${z ? z.tone : ""}"><span class="num" style="font-size:14px">${esc(z ? z.text : t("packingNotArrived"))}</span><span class="lbl">${esc(est !== null ? t("packingEstimate", som(est)) : t("packingZoneLbl"))}</span></div>`}
    </div>
    ${canAct ? packingChecklistHtml(s, true) : ""}
    ${money ? `<div class="panel">
      ${money.people.map((p) => `<div class="kv-row"><span class="k">${esc(p.name)}</span><span class="v">${esc(som(p.amount))}</span></div>`).join("")}
      <div class="kv-row"><span class="k">${esc(t("packingRatingLbl"))}</span><span class="v">${esc(money.rating ? `${t(PACKING_RATING_KEYS[money.rating.rating])} · ${somSigned(money.rating.amount)}` : t("packingNotRated"))}</span></div>
    </div>` : ""}
    ${o.has_list ? "" : `<p class="error-banner">${esc(t(canFinish ? "packingNoListVideo" : "packingNoListLong"))}</p>`}
    ${marking && hasQr ? `<div class="segmented" role="tablist">
      <button data-m="qr" aria-selected="${!manual}">📷 ${esc(t("packingModeQrShort"))}</button>
      <button data-m="manual" aria-selected="${manual}">✍️ ${esc(t("packingModeManualShort"))}</button>
    </div>` : ""}
    ${canFinish ? `<p class="hint">${esc(t("packingFinishVideoHint"))}</p>`
      : manual ? `<p class="hint">${esc(t("packingManualHint"))}</p>` : ""}
    ${o.manual_count ? `<p class="hint">${esc(t("packingManualCount", o.manual_count))}</p>` : ""}
    ${o.parts.length ? `<div class="field"><input id="pk-search" type="search" placeholder="${esc(t("packingSearch"))}" value="${esc(query || "")}" /></div>` : ""}
    ${listHtml}
    <p class="empty-state" id="pk-nothing" hidden>${esc(t("packingNothingFound"))}</p>
    ${o.scans.length ? `<p class="section-lbl">${esc(t("packingRecent"))}</p>` : ""}
    ${o.scans.slice(0, 20).map((sc) => `
      <div class="pk-row">
        <div class="grow">
          <p class="pk-name"><span class="pk-code">${esc(sc.code)}</span> ${esc(sc.name)}${sc.manual ? ` <span class="badge warn">${esc(t("packingManualBadge"))}</span>` : ""}</p>
          <p class="pk-sub">${esc(sc.employee)} · ${esc(formatDt(sc.at))}</p>
        </div>
        ${sc.can_undo ? `<button class="btn pk-undo" data-id="${sc.id}">${esc(t("packingUndo"))}</button>` : ""}
      </div>
    `).join("")}
  `);
  const search = root.querySelector("#pk-search");
  // Qayta chizishda ro'yxat tepaga sakramasin, qidiruv ham saqlansin.
  const rerender = async () => {
    const scroller = document.scrollingElement;
    const y = scroller.scrollTop;
    await replaceTop(screenPackingOrder, orderId, search ? search.value : query, view);
    scroller.scrollTop = y;
  };
  // Qidiruv yozish bilan darhol ishlaydi (serverga bormaydi): kod, nom, material yoki o'lcham ("596").
  const applyFilter = () => {
    const q = (search ? search.value : "").trim().toLowerCase().replace(".", ",");
    let any = false;
    root.querySelectorAll(".pk-row[data-q]").forEach((el) => {
      el.hidden = !!q && !el.dataset.q.includes(q);
      if (!el.hidden) any = true;
    });
    root.querySelectorAll(".pk-group").forEach((g) => { g.hidden = !g.querySelector(".pk-row[data-q]:not([hidden])"); });
    root.querySelector("#pk-nothing").hidden = any || !q;
  };
  if (search) {
    search.oninput = applyFilter;
    applyFilter();
  }
  root.querySelectorAll(".segmented [data-m]").forEach((el) => {
    el.onclick = async () => {
      if (el.dataset.m === view) return;
      await replaceTop(screenPackingOrder, orderId, search ? search.value : query, el.dataset.m);
      if (el.dataset.m === "qr") startPackingScanner(orderId);
    };
  });
  const byId = Object.fromEntries(o.parts.map((p) => [String(p.id), p]));
  let busy = false;
  root.querySelectorAll(".pk-tap").forEach((el) => {
    el.onclick = async () => {
      if (busy) return; // ketma-ket tez bosish — bittadan
      const p = byId[el.dataset.id];
      const app = tg();
      const haptic = (kind) => app && app.HapticFeedback && app.HapticFeedback.notificationOccurred(kind);
      busy = true;
      el.classList.add("pk-busy");
      try {
        const res = await api(`/packing/orders/${orderId}/parts/${p.id}/mark`, { method: "POST", body: "{}" });
        if (res.result !== "ok") {
          haptic("error");
          showError(t(PACKING_SCAN_ERRORS[res.result] || "error_generic", res.order, res.part && res.part.code));
          await rerender();
          return;
        }
        haptic("success");
        // Ekran qayta yuklanmaydi — faqat shu qator va hisoblar yangilanadi, barmoq ostidagi qator joyida qoladi.
        p.scanned = res.part.scanned;
        o.done = res.progress.done;
        if (o.done >= o.total) {
          await rerender(); // «Tayyor» tugmasi chiqsin
          return;
        }
        el.querySelector(".pk-count").textContent = countText(p);
        if (p.scanned >= p.quantity) {
          el.disabled = true;
          el.classList.remove("pk-tap");
          el.classList.add("pk-done");
        }
        root.querySelector("#pk-done").textContent = `${o.done}/${o.total}`;
        const g = el.closest(".pk-group");
        if (g) g.querySelector("[data-gc]").textContent = groupCount(groups[Number(g.dataset.g)].ps);
        showPackingToast(t("packingMarked", [bigDims(p), p.name].filter(Boolean).join(" · ")), res.scan_id, rerender);
      } catch (e) {
        showError(e.message);
        await rerender();
      } finally {
        busy = false;
        el.classList.remove("pk-busy");
      }
    };
  });
  root.querySelectorAll(".pk-undo").forEach((el) => {
    el.onclick = async () => {
      if (!(await askConfirm(t("packingUndoConfirm")))) return;
      try {
        await api(`/packing/scans/${el.dataset.id}`, { method: "DELETE" });
      } catch (e) {
        showError(e.message);
      }
      await rerender();
    };
  });
  if (canFinish) {
    setMainButton(t(o.kind === "fasad" ? "packingFinishFasad" : "packingFinishKorpus"), async () => {
      const app = tg();
      try {
        const res = await api(`/packing/orders/${orderId}/finish`, { method: "POST", body: "{}" });
        if (res.result === "video_needed") {
          // Bot chatda video so'radi — Mini App yopiladi, xodim o'sha xabarga video yuboradi.
          if (app && app.showAlert) app.showAlert(t("packingVideoSend"), () => app.close());
          else showError(t("packingVideoSend"));
          return;
        }
        if (res.result !== "ok") {
          showError(t(PACKING_FINISH_ERRORS[res.result] || "error_generic"));
          await rerender();
          return;
        }
        showError(t("packingDoneAlert"));
        await rerender();
      } catch (e) {
        showError(e.message);
      }
    });
  } else if (view === "qr") setMainButton(t("packingScanBtn"), () => startPackingScanner(orderId));
}

/* Telegram'ning o'z QR skaneri: bitta birka — bitta skan. Telegram oynasiga yozuv chiqarib bo'lmaydi, shuning uchun
   skan bo'lishi bilan oyna yopiladi va ekranda natija chiqadi (✅ nima skanerlandi, nechtadan nechtasi, «Bekor»);
   keyingisi — «📷 Skaner» yana. Xato bo'lsa ham oyna yopiladi va sabab ko'rsatiladi. */
function startTelegramScanner(orderId) {
  const app = tg();
  if (!app || !app.showScanQrPopup) {
    showError(t("packingScanUnsupported"));
    return;
  }
  let ended = false;
  let busy = false; // kamera bir QR'ni ketma-ket beradi — faqat birinchisi yuboriladi
  const haptic = (kind) => app.HapticFeedback && app.HapticFeedback.notificationOccurred(kind);
  const refresh = () => replaceTop(screenPackingOrder, orderId, "", "qr");
  const end = async (after) => {
    if (ended) return;
    ended = true;
    app.offEvent("scanQrPopupClosed", onClosed);
    try { app.closeScanQrPopup(); } catch (e) { /* allaqachon yopilgan */ }
    await refresh();
    if (after) after();
  };
  const onClosed = () => { if (!busy) end(); };
  app.onEvent("scanQrPopupClosed", onClosed);
  const size = (p) => [p.length, p.width].filter((v) => v !== null && v !== undefined).join(" × ");
  const what = (p) => [p.name, size(p)].filter(Boolean).join(" · ");
  const onCode = (code) => {
    if (ended || busy) return false;
    busy = true;
    api(`/packing/orders/${orderId}/scan`, { method: "POST", body: JSON.stringify({ code }) })
      .then((res) => {
        if (res.result === "ok") {
          haptic("success");
          return end(() => showPackingToast(t("packingScanned", what(res.part)), res.scan_id, refresh, t("packingScannedSub", res.progress.done, res.progress.total)));
        }
        haptic("error");
        return end(() => showError(t(PACKING_SCAN_ERRORS[res.result] || "error_generic", res.order, res.part && res.part.code)));
      })
      .catch((e) => {
        haptic("error");
        return end(() => showError(e.message));
      });
    return false;
  };
  // Telegram matnni 64 belgigacha qabul qiladi, oshsa xato otadi — skaner ochilmay jim qoladi.
  try {
    app.showScanQrPopup({ text: t("packingScanHint").slice(0, 64) }, onCode);
  } catch (e) {
    app.offEvent("scanQrPopupClosed", onClosed);
    showError(`${t("packingScanUnsupported")} (${e.message})`);
  }
}

/* Upakovka skaneri — kamera Mini App ichida, do'kon skaneridek: kamera yoqiq turadi, birkalar ketma-ket o'qiladi,
   har birida ovoz + titrash + rang, pastda nima o'qilgani va nechtasi qolgani. Aniqlik qoidalari:
   - kod birinchi o'qilgan kadrdayoq qabul qilinadi (2026-12-15, foydalanuvchi: "bittada ursin") — QR o'zining
     tekshiruv kodi bilan o'qiladi: chala/qiyshiq kadr noto'g'ri matn bermaydi, umuman o'qilmaydi; kodni server ham tekshiradi;
   - kadrda bir nechta QR bo'lsa — markazga eng yaqini (nishonga olingani);
   - xuddi shu kod qayta sanalishi uchun u kameradan chiqib ketishi (QS_GONE_MS) va QS_SAME_MS o'tishi shart —
     bir birkani ushlab turish ikki marta sanamaydi, bir xil detallarning keyingi birkasi esa sanaladi;
   - begona QR (birka emas), boshqa zakazning birkasi, ro'yxatda yo'q yoki soni to'lgan detal — telefonning o'zida
     darhol xato ovozi + qizil + sababi (serverga yuborilmaydi, `qsPrecheck`); qolgani — ovoz/titrash/yashil o'qilgan
     zahoti (apparat skanerdek, server javobi kutilmaydi); so'rovlar navbat bilan, server baribir rad etsa keyin xato
     ovozi + qizil chiqadi, skaner to'xtamaydi;
     oxirgi skanni kartadagi «Bekor» bilan qaytarish mumkin.
   Telefonning o'z QR o'quvchisi (BarcodeDetector) bo'lsa — u, bo'lmasa jsQR (js/vendor, faqat kerak bo'lsa yuklanadi).
   Kamera ochilmasa — Telegram'ning o'z skaneri (startTelegramScanner). */
const QS_GONE_MS = 500;
const QS_SAME_MS = 900;
let activeScanner = null;
const QS_LABEL = /(\d{3,6})_(\d{1,3})[.\-](\d{1,4})\s*$/; // services/packing_service._LABEL bilan bir xil

/* Serverga yubormasdan aniq bo'ladigan rad: null = serverga yuboriladi. Qaytgani — server javobi shaklida.
   ponytail: `parts` shu skaner ochilgandagi holat (o'zimizning skanlar bilan yangilanadi) — boshqa telefonda
   shu payt «Bekor» bosilsa «hammasi belgilangan» noto'g'ri chiqishi mumkin; skanerni qayta ochish tuzatadi. */
function qsPrecheck(code, orderNumber, parts) {
  const m = QS_LABEL.exec(String(code).trim());
  if (!m) return { result: "unknown_code" };
  const num = String(Number(m[1]));
  if (orderNumber && num !== String(orderNumber)) return { result: "other_order", order: num };
  const block = Number(m[2]), pos = Number(m[3]);
  const key = `${String(block).padStart(2, "0")}-${String(pos).padStart(2, "0")}`;
  const part = block > 0 && parts.find((p) => p.qr && p.code === key);
  if (!part) return { result: "not_in_list" };
  if (part.scanned >= part.quantity) return { result: "all_scanned", part };
  return null;
}
let jsQrLoading = null;

function loadJsQr() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsQrLoading) {
    jsQrLoading = new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = "js/vendor/jsqr.min.js";
      el.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error("jsQR")));
      el.onerror = () => { jsQrLoading = null; reject(new Error("jsQR")); };
      document.head.appendChild(el);
    });
  }
  return jsQrLoading;
}

// video -> kod matni yoki null. Markazdagi kvadrat o'qiladi (nishon shu yerda).
async function makeQrDecoder() {
  if ("BarcodeDetector" in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes("qr_code")) {
        const det = new window.BarcodeDetector({ formats: ["qr_code"] });
        return async (video) => {
          const found = await det.detect(video);
          if (!found.length) return null;
          const cx = video.videoWidth / 2, cy = video.videoHeight / 2;
          const dist = (b) => Math.hypot(b.boundingBox.x + b.boundingBox.width / 2 - cx, b.boundingBox.y + b.boundingBox.height / 2 - cy);
          return found.reduce((a, b) => (dist(b) < dist(a) ? b : a)).rawValue || null;
        };
      }
    } catch (e) { /* jsQR bilan davom etamiz */ }
  }
  const jsQR = await loadJsQr();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return null;
    const side = Math.round(Math.min(vw, vh) * 0.85);
    const n = Math.min(512, side); // kichikroq — tezroq; birka QR'i baribir yetarli piksel oladi
    canvas.width = canvas.height = n;
    ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, n, n);
    const r = jsQR(ctx.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: "dontInvert" });
    return r && r.data ? r.data : null;
  };
}

function makeBeeper() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return { beep() {}, close() {} };
  let ctx = null;
  try { ctx = new Ctx(); } catch (e) { return { beep() {}, close() {} }; }
  return {
    beep(ok) {
      try {
        if (ctx.state === "suspended") ctx.resume();
        const t0 = ctx.currentTime, len = ok ? 0.11 : 0.32;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = ok ? "sine" : "square";
        o.frequency.value = ok ? 2300 : 190;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(ok ? 0.3 : 0.18, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
        o.connect(g).connect(ctx.destination);
        o.start(t0);
        o.stop(t0 + len + 0.02);
      } catch (e) { /* ovozsiz ham ishlaydi */ }
    },
    resume() { try { if (ctx.state === "suspended") ctx.resume(); } catch (e) { /* */ } },
    close() { try { ctx.close(); } catch (e) { /* */ } },
  };
}

async function startPackingScanner(orderId) {
  if (activeScanner) return;
  const media = navigator.mediaDevices;
  if (!media || !media.getUserMedia) return startTelegramScanner(orderId);
  const app = tg();
  const beeper = makeBeeper();
  let stream;
  try {
    stream = await media.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (e) {
    beeper.close();
    return startTelegramScanner(orderId);
  }
  let decode;
  let order;
  try {
    [decode, order] = await Promise.all([makeQrDecoder(), api(`/packing/orders/${orderId}`)]);
  } catch (e) {
    stream.getTracks().forEach((tr) => tr.stop());
    beeper.close();
    if (e && e.message === "jsQR") return startTelegramScanner(orderId);
    showError(e.message);
    return;
  }
  hideMainButton();
  const el = document.createElement("div");
  el.className = "qs";
  el.innerHTML = `
    <video class="qs-video" playsinline muted autoplay></video>
    <div class="qs-aim"><i></i><i></i><i></i><i></i><span class="qs-laser"></span></div>
    <div class="qs-top">
      <button class="qs-btn qs-close" aria-label="${esc(t("packingCamClose"))}">${icon("x")}</button>
      <div class="qs-progress"><b class="qs-count"></b><span class="qs-bar"><span></span></span></div>
      <button class="qs-btn qs-torch" hidden aria-label="${esc(t("packingCamLight"))}"><svg class="ic-svg" viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>
    </div>
    <div class="qs-card" aria-live="polite"><p class="qs-hint">${esc(t("packingCamAim"))}</p></div>`;
  document.body.appendChild(el);
  const video = el.querySelector("video");
  video.srcObject = stream;
  video.play().catch(() => {});
  const card = el.querySelector(".qs-card");
  let done = order.done, total = order.total;
  const parts = order.parts || [];
  const syncPart = (p) => { const lp = p && parts.find((x) => x.id === p.id); if (lp) lp.scanned = p.scanned; };
  const setCount = () => {
    el.querySelector(".qs-count").textContent = `${done} / ${total}`;
    el.querySelector(".qs-bar span").style.transform = `scaleX(${total ? done / total : 0})`;
  };
  setCount();

  const track = stream.getVideoTracks()[0];
  const caps = track && track.getCapabilities ? track.getCapabilities() : {};
  if (caps.focusMode && caps.focusMode.includes("continuous")) {
    track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
  }
  const torchBtn = el.querySelector(".qs-torch");
  let torch = false;
  if (caps.torch) {
    torchBtn.hidden = false;
    torchBtn.onclick = () => {
      torch = !torch;
      track.applyConstraints({ advanced: [{ torch }] }).catch(() => {});
      torchBtn.classList.toggle("is-on", torch);
    };
  }

  let closed = false;
  let flashTimer = null;
  const flash = (kind) => {
    el.classList.remove("is-ok", "is-err");
    void el.offsetWidth; // animatsiya har safar qaytadan
    el.classList.add(kind === "ok" ? "is-ok" : "is-err");
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => el.classList.remove("is-ok", "is-err"), 700);
  };
  const haptic = (kind) => app && app.HapticFeedback && app.HapticFeedback.notificationOccurred(kind);
  const size = (p) => [p.length, p.width].filter((v) => v !== null && v !== undefined).join(" × ");

  const close = async () => {
    if (closed) return;
    closed = true;
    activeScanner = null;
    stream.getTracks().forEach((tr) => tr.stop());
    beeper.close();
    document.removeEventListener("visibilitychange", onHidden);
    el.remove();
    await replaceTop(screenPackingOrder, orderId, "", "qr");
  };
  activeScanner = { close };
  el.querySelector(".qs-close").onclick = close;
  el.addEventListener("pointerdown", () => beeper.resume());
  const onHidden = () => { if (document.hidden) close(); };
  document.addEventListener("visibilitychange", onHidden);

  // Qabul qilingan kod va qayta sanash qoidasi (tepadagi izoh).
  let lastCode = null, lastSeen = 0, lastAt = 0, armed = true;
  let queue = Promise.resolve();

  const showResult = (res, code) => {
    if (closed) return;
    if (res.progress) { done = res.progress.done; total = res.progress.total; setCount(); }
    syncPart(res.part);
    if (res.result === "ok") {
      const p = res.part;
      const left = p.quantity - p.scanned;
      card.innerHTML = `
        <div class="qs-res ok">
          <span class="qs-ic">${icon("check")}</span>
          <span class="grow"><b>${esc([p.name, size(p)].filter(Boolean).join(" · "))}</b>
            <small>${esc(t("packingCamPart", p.scanned, p.quantity))}${left > 0 ? ` · ${esc(t("packingCamSame", left))}` : ""}</small></span>
          ${res.scan_id ? `<button class="qs-undo">${esc(t("packingUndo"))}</button>` : ""}
        </div>`;
      const undo = card.querySelector(".qs-undo");
      if (undo) {
        undo.onclick = async () => {
          undo.disabled = true;
          try {
            await api(`/packing/scans/${res.scan_id}`, { method: "DELETE" });
            done = Math.max(0, done - 1);
            setCount();
            const lp = parts.find((x) => x.id === p.id);
            if (lp) lp.scanned = Math.max(0, lp.scanned - 1);
            if (lastCode === code) armed = true; // qayta skanerlash mumkin
            card.innerHTML = `<p class="qs-hint">${esc(t("packingCamUndone"))}</p>`;
          } catch (e) {
            undo.disabled = false;
            showError(e.message);
          }
        };
      }
      if (total && done >= total) {
        card.innerHTML = `<div class="qs-res ok all"><span class="qs-ic">${icon("check")}</span><span class="grow"><b>${esc(t("packingCamAll"))}</b></span></div>`;
        setTimeout(close, 1300);
      }
      return;
    }
    beeper.beep(false);
    haptic("error");
    flash("err");
    const msg = t(PACKING_SCAN_ERRORS[res.result] || "error_generic", res.order, res.part && res.part.code);
    card.innerHTML = `<div class="qs-res err"><span class="qs-ic">${icon("alert")}</span><span class="grow"><b>${esc(msg)}</b><small>${esc(String(code).slice(0, 120))}</small></span></div>`;
  };

  const send = (code) => {
    const local = qsPrecheck(code, order.order_number, parts);
    if (local) { showResult(local, code); return; }
    beeper.beep(true); // o'qildi — darhol; server rad etsa showResult xato ovozini beradi
    haptic("success");
    flash("ok");
    queue = queue.then(async () => {
      if (closed) return;
      try {
        showResult(await api(`/packing/orders/${orderId}/scan`, { method: "POST", body: JSON.stringify({ code }) }), code);
      } catch (e) {
        if (closed) return;
        beeper.beep(false);
        haptic("error");
        flash("err");
        card.innerHTML = `<div class="qs-res err"><span class="qs-ic">${icon("alert")}</span><span class="grow"><b>${esc(e.message)}</b></span></div>`;
      }
    });
  };

  const onFrame = (text) => {
    const now = performance.now();
    if (lastCode !== null && text === lastCode) {
      if (now - lastSeen >= QS_GONE_MS && now - lastAt >= QS_SAME_MS) armed = true;
      lastSeen = now;
      if (!armed) return;
    }
    if (!text) return;
    lastCode = text;
    lastSeen = lastAt = now;
    armed = false;
    send(text);
  };

  const loop = async () => {
    if (closed) return;
    let text = null;
    try {
      if (video.readyState >= 2) text = await decode(video);
    } catch (e) { /* bitta kadr o'qilmadi — keyingisi */ }
    if (closed) return;
    onFrame(text);
    setTimeout(loop, 20);
  };
  loop();
}

/* Oylik hisobot: topilgan pul, o'ralgan zakazlar (summa, muddat), baholar (asl zakaz va qadoqlangan sana bilan,
   baho qo'yilgan oyda), qo'lidagi o'ralmaganlar. Admin/rahbar — hamma upakovkachi, bosilsa — bittasi. */
async function screenPackingReport(month, employeeId, kind) {
  setScreen(`<p class="loading">${esc(t("loading"))}</p>`);
  const qs = `month=${month}${employeeId ? `&employee_id=${employeeId}` : ""}${kind ? `&kind=${kind}` : ""}`;
  const r = await api(`/packing/report?${qs}`);
  const [y, m] = month.split("-").map(Number);
  const shift = (d) => {
    const dt = new Date(y, m - 1 + d, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
  };
  const monthName = new Date(y, m - 1, 1).toLocaleDateString(state.lang === "ru" ? "ru-RU" : "uz-UZ", { month: "long", year: "numeric" });
  const mine = state.employee.packing && !["admin", "supervisor", "observer"].includes(state.employee.role);
  const person = employeeId ? r.people.find((p) => p.employee_id === employeeId) : mine ? r.people[0] : null;
  const showPeople = !employeeId && !mine;
  setScreen(`
    <p class="page-title">${esc(person ? person.employee : t("packingReport"))}</p>
    <div class="lead-brand-row">
      <button class="brand-pill" data-d="-1">‹</button>
      <span class="grow" style="text-align:center;align-self:center">${esc(monthName)}${kind ? ` · ${esc(packingKindTitle(kind))}` : ""}</span>
      <button class="brand-pill" data-d="1">›</button>
    </div>
    <div class="hero-row">
      <div class="hero-tile ${(person ? person.total : r.total) > 0 ? "positive" : ""}"><span class="num" style="font-size:17px">${esc(som(person ? person.total : r.total))}</span><span class="lbl">${esc(t("packingEarned"))}</span></div>
      <div class="hero-tile"><span class="num">${r.records.length}</span><span class="lbl">${esc(t("packingPackedN"))}</span></div>
    </div>
    ${showPeople ? `${r.people.length ? `<p class="section-lbl">${esc(t("packingPackers"))}</p>` : ""}
      ${r.people.map((p) => `<button class="nav-card" data-e="${p.employee_id}"><span class="grow">${esc(p.employee)}<br><small class="pk-sub">${esc(t("packingPersonLine", p.orders, som(p.packing), somSigned(p.rating)))}</small></span><span class="badge">${esc(som(p.total))}</span><span class="chev">›</span></button>`).join("")}` : ""}
    ${r.unpacked.length ? `<p class="section-lbl">${esc(t("packingUnpacked", r.unpacked.length))}</p>
      ${r.unpacked.map((o) => `<div class="pk-row"><div class="grow"><p class="pk-name">${esc(o.card_name || t("packingOrderN", o.order_number))}</p><p class="pk-sub">${esc(t("packingPieces", o.done, o.total))}</p></div></div>`).join("")}` : ""}
    <p class="section-lbl">${esc(t("packingPackedList"))}</p>
    ${r.records.length ? r.records.map((x) => `
      <div class="pk-row"><div class="grow">
        <p class="pk-name">${esc(x.card_name || t("packingOrderN", x.order_number))}</p>
        <p class="pk-sub">${esc([showPeople ? x.employee : "", formatDt(x.packed_at), x.hours !== null ? t("packingHours", x.hours) : "", t(PACKING_ZONE_KEYS[x.zone])].filter(Boolean).join(" · "))}</p>
      </div><span class="pk-count">${esc(som(x.amount))}</span></div>`).join("") : `<p class="empty-state">${esc(t("packingNoRecords"))}</p>`}
    ${r.ratings.length ? `<p class="section-lbl">${esc(t("packingRatings"))}</p>
      ${r.ratings.map((x) => `
        <div class="pk-row"><div class="grow">
          <p class="pk-name">${esc(x.card_name || t("packingOrderN", x.order_number))}</p>
          <p class="pk-sub">${esc(t("packingRatingLine", formatDt(x.packed_at), formatDt(x.rated_at), x.rated_by || "—", t(PACKING_RATING_KEYS[x.rating])))}${showPeople && x.employee ? ` · ${esc(x.employee)}` : ""}</p>
        </div><span class="pk-count ${x.amount < 0 ? "neg" : ""}">${esc(somSigned(x.amount))}</span></div>`).join("")}` : ""}
  `);
  root.querySelectorAll(".brand-pill[data-d]").forEach((el) => {
    el.onclick = () => replaceTop(screenPackingReport, shift(Number(el.dataset.d)), employeeId, kind);
  });
  root.querySelectorAll(".nav-card[data-e]").forEach((el) => {
    el.onclick = () => show(screenPackingReport, month, Number(el.dataset.e), kind);
  });
}

/* ---------- Profil (barcha rollar) ---------- */

async function screenProfile() {
  const me = state.employee;
  const initials = me.full_name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  setScreen(`
    <p class="page-title">${esc(t("profile"))}</p>
    <div class="profile-head">
      <div class="avatar-circle">${esc(initials)}</div>
      <p class="greet" style="margin:2px 0 0">${esc(me.full_name)}</p>
      <p class="greet-wave" style="margin:0">${esc(me.role_label)}${me.brigade ? " · " + esc(me.brigade) : ""}</p>
    </div>
    <div class="panel">
      <div class="kv-row"><span class="k">${esc(t("phone"))}</span><span class="v">${esc(me.phone_number || "—")}</span></div>
      <div class="kv-row"><span class="k">${esc(t("department"))}</span><span class="v">${esc(me.department || "—")}</span></div>
    </div>
    <p class="section-lbl">${esc(t("language"))}</p>
    <div class="lang-row">
      <button class="lang-pill ${state.lang === "uz" ? "active" : ""}" data-lang="uz">🇺🇿 O'zbekcha</button>
      <button class="lang-pill ${state.lang === "ru" ? "active" : ""}" data-lang="ru">🇷🇺 Русский</button>
    </div>
    ${me.role === "admin" ? `
      <p class="section-lbl">${esc(t("management"))}</p>
      <button class="nav-card" id="nav-settings"><span class="ic">${icon("settings")}</span><span class="grow">${esc(t("settingsNav"))}</span><span class="chev">›</span></button>
    ` : ""}
    ${(me.available_modules || []).length > 1 ? `
      <button class="nav-card" id="nav-switch-module"><span class="ic">${icon("repeat")}</span><span class="grow">${esc(t("switchModuleLabel"))}</span><span class="chev">›</span></button>
    ` : ""}
  `);
  const settingsBtn = root.querySelector("#nav-settings");
  if (settingsBtn) settingsBtn.onclick = () => show(screenSettings);
  const switchModuleBtn = root.querySelector("#nav-switch-module");
  if (switchModuleBtn) {
    switchModuleBtn.onclick = () => {
      localStorage.removeItem(MODULE_STORAGE_KEY);
      nav.module = null;
      resetTo(screenModuleChooser);
    };
  }
  root.querySelectorAll(".lang-pill").forEach((btn) => {
    btn.onclick = async () => {
      const lang = btn.dataset.lang;
      if (lang === state.lang) return;
      state.lang = lang;
      document.documentElement.lang = lang;
      try {
        await api("/me/language", { method: "POST", body: JSON.stringify({ language: lang }) });
      } catch (e) {
        /* jim: interfeys baribir yangi tilda ko'rsatiladi, keyingi safar qayta so'raladi */
      }
      await replaceTop(screenProfile);
    };
  });
}

/* ---------- Modul tanlash (Fasad sex TZ, Phase 0) ---------- */

/* Bir nechta modulga ega foydalanuvchi (masalan ADMIN)
   birini tanlaydi, tanlov localStorage'da saqlanadi (theme'ning saqlanish
   uslubi bilan bir xil kalit nomlash: MODULE_STORAGE_KEY). */
async function screenModuleChooser() {
  setScreen(`
    <p class="page-title">${esc(t("chooseModuleTitle"))}</p>
    <button class="nav-card" data-module="${MODULE.MEBEL}">
      <span class="ic">${icon("chair")}</span>
      <span class="grow">
        <span style="display:block">${esc(t("mebelModuleName"))}</span>
        <span style="display:block;font-size:12px;color:var(--ink-soft)">${esc(t("mebelModulePath"))}</span>
      </span>
      <span class="chev">›</span>
    </button>
    <button class="nav-card" data-module="${MODULE.NAZORAT_TRELLO}">
      <span class="ic">${icon("building")}</span>
      <span class="grow">
        <span style="display:block">${esc(t("fasadModuleName"))}</span>
        <span style="display:block;font-size:12px;color:var(--ink-soft)">${esc(t("fasadModulePath"))}</span>
      </span>
      <span class="chev">›</span>
    </button>
  `);
  root.querySelectorAll("[data-module]").forEach((el) => {
    el.onclick = () => {
      const module = el.dataset.module;
      nav.module = module;
      localStorage.setItem(MODULE_STORAGE_KEY, module);
      const defs = tabDefsForRole(state.employee.role, nav.module);
      nav.section = defs[0].key;
      resetTo(defs[0].screen);
    };
  });
}

/* ---------- Bootstrap ---------- */

function applyTheme(scheme) {
  document.documentElement.setAttribute("data-theme", scheme === "dark" ? "dark" : "light");
}

function routeHome() {
  const defs = tabDefsForRole(state.employee.role, nav.module);
  nav.section = defs[0].key;
  resetTo(defs[0].screen);
}

async function bootstrap() {
  const splash = window.MeloresSplash;
  await Promise.all([_bootstrap(), splash ? splash.ready : Promise.resolve()]);
  if (splash) splash.hide();
}

async function _bootstrap() {
  const app = tg();
  if (app) {
    app.ready();
    app.expand();
    applyTheme(app.colorScheme);
    app.onEvent("themeChanged", () => applyTheme(app.colorScheme));
    app.BackButton.onClick(goBack);
    // /vazifa/ yoki /checklist/ dan "../" bilan qaytilganda ularning tugmalari Telegram'da qolib ketadi.
    app.BackButton.hide();
    app.MainButton.hide();
  } else {
    applyTheme("light");
  }

  try {
    state.employee = await api("/me");
    state.lang = state.employee.language || "uz";
    document.documentElement.lang = state.lang;
  } catch (e) {
    if (e.status === 403) {
      setScreen(`<p class="error-banner">${I18N.uz.not_registered}</p>`);
      return;
    }
    setScreen(`<p class="error-banner">${I18N.uz.error_generic}</p><button class="btn" id="btn-retry">${I18N.uz.retry}</button>`);
    root.querySelector("#btn-retry").onclick = bootstrap;
    return;
  }

  const modules = state.employee.available_modules || [MODULE.MEBEL];
  // Xodimning yagona moduli vaqtincha o'chirilgan (hozir "Fasad seh",
  // server `MEBEL_ENABLED`) — kiradigan joy yo'q.
  nav.packingOnly = false;
  if (modules.length === 0 && state.employee.packing) {
    // Fasad seh (mebel) ishchisiga upakovka topshirilgan: Nazorat Trello zakazi — shu modul bilan, faqat upakovka tabi
    nav.module = MODULE.NAZORAT_TRELLO;
    nav.packingOnly = true;
    routeHome();
    return;
  }
  if (modules.length === 0) {
    // Fasad seh / bo'limsiz xodim: Trello qismi yopiq, lekin vazifa/checklist bo'limlari ishlaydi —
    // ular uchun bu oddiy bosh sahifa, qizil "ishlamayapti" yozuvi emas (2026-12-11).
    const cards = sectionCardsHtml();
    setScreen(cards
      ? `<p class="greet-wave">${esc(t("greeting"))}</p><p class="greet">${esc(state.employee.full_name)} 👋</p>${cards}`
      : `<p class="error-banner">${esc(t("module_disabled"))}</p>`);
    bindSectionCards();
    return;
  }
  if (modules.length === 1) {
    nav.module = modules[0];
    routeHome();
    return;
  }
  const saved = localStorage.getItem(MODULE_STORAGE_KEY);
  if (saved && modules.includes(saved)) {
    nav.module = saved;
    routeHome();
    return;
  }
  nav.module = null;
  nav.section = null;
  resetTo(screenModuleChooser);
}

// iOS Safari/WebView viewport'dagi user-scalable=no'ni ba'zan e'tiborsiz qoldiradi — pinch'ni shu yerda to'xtatamiz.
document.addEventListener("gesturestart", (e) => e.preventDefault());

bootstrap();
