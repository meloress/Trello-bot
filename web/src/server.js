require('dotenv').config({ path: '../.env' });

const fs = require('fs');
const path = require('path');
const express = require('express');
const { login, verifyLogin, logout, requireAuth, guard, sessionInfo, setSession, parseCookies, COOKIE_NAME } = require('./auth');
const employeesRouter = require('./routes/employees');
const analyticsRouter = require('./routes/analytics');
const manageRouter = require('./routes/manage');
const usersRouter = require('./routes/users');
const settingsRouter = require('./routes/settings');
const vazifaRouter = require('./routes/vazifa');
const checklistRouter = require('./routes/checklist');
const packingRouter = require('./routes/packing');
const pricesRouter = require('./routes/prices');

if (!process.env.WEB_SESSION_SECRET) {
  console.error(
    'WEB_SESSION_SECRET .env faylida sozlanishi shart (root .env, bot/ bilan bir xil).'
  );
  process.exit(1);
}

const app = express();
const PORT = process.env.WEB_PORT || 3000;

// Himoya sarlavhalari (2026-12-07 audit): begona sayt panelni ramkaga ololmaydi, faqat HTTPS,
// skript va shrift faqat o'zimizdan (inline skript yo'q). Panelga tashqi manba qo'shilsa — shu yerga ham.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "font-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()', // audit L-10
  'X-Robots-Tag': 'noindex, nofollow', // ochiq domen — panel qidiruvda chiqmasin
};
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
});
// Paneldan vazifa fayli (10 MB, base64) — katta tana faqat shu yo'lda va faqat kirgandan keyin o'qiladi
const BIG_JSON_PATH = '/api/vazifa/tasks';
const smallJson = express.json();
app.use((req, res, next) => (req.path === BIG_JSON_PATH ? next() : smallJson(req, res, next)));

app.post('/api/login', login);
app.post('/api/login/verify', verifyLogin); // 2FA: parol to'g'ri bo'lgach Telegram/zaxira kodi
app.post('/api/logout', logout);
app.get('/api/session', requireAuth, async (req, res) => { // har ochilishda muddat yangilanadi — «Chiqish»gacha
  setSession(req, res, req.user.id, req.tv);
  res.json({ ok: true, user: await sessionInfo(req.user) });
});
// Bundan keyingi har /api yo'li: kirgan bo'lishi va ruxsati bo'lishi shart (access.js xaritasi; yo'q yo'l — rad)
app.use('/api', requireAuth, guard);
app.post(BIG_JSON_PATH, express.json({ limit: '15mb' }));
app.use('/api', usersRouter); // /api/me*, /api/users*, /api/audit
app.use('/api/employees', employeesRouter);
app.use('/api/a', analyticsRouter);
app.use('/api/manage', manageRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/vazifa', vazifaRouter);
app.use('/api/checklist', checklistRouter);
app.use('/api/packing', packingRouter);
app.use('/api/prices', pricesRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));

// React panel (web/client -> `npm run build` -> web/dist). SPA: noma'lum yo'l -> index.html.
const DIST = path.join(__dirname, '..', 'dist');
// Fayl nomida mazmunining xeshi bor — o'zgarmaydi: brauzer qayta so'ramaydi, deploydan keyin film boshidan yuklanmaydi.
app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y' }));
app.use('/assets', (req, res) => res.sendStatus(404)); // eski versiya fayli: HTML emas, aniq «yo'q» — sahifa o'zi yangilanadi
app.use(express.static(DIST, { index: false }));
// Sessiya cookie'si yo'q odam aniq kirmagan — `data-guest`: kirish oynasi /api/session javobini kutmay chiziladi (main.jsx).
// no-store: kirgandan keyin brauzer shu eski nusxani tiklab, yana kirish oynasini ko'rsatmasin.
let page; // bir marta o'qiladi: deploy — yangi jarayon
app.get('*', (req, res) => {
  page ||= fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  res.set('Cache-Control', 'no-store').send(parseCookies(req)[COOKIE_NAME] ? page : page.replace('<html', '<html data-guest'));
});

// Buzilgan yoki haddan katta so'rov: Express HTML sahifa qaytarardi, panel esa JSON kutadi
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('server xatosi:', err);
  res.status(status).json({ error: status === 413 ? 'Yuborilgan narsa juda katta' : status < 500 ? "So'rov noto'g'ri yuborildi" : "Xatolik yuz berdi. Qayta urinib ko'ring." });
});

// Express 4 async xatoni ushlamaydi: bitta ushlanmagan xato butun panelni o'chirmasin (2026-12-12 audit)
process.on('unhandledRejection', (err) => console.error('ushlanmagan xato:', err));

app.listen(PORT, () => {
  console.log(`Web panel ${PORT}-portda ishga tushdi`);
});
