require('dotenv').config({ path: '../.env' });

const path = require('path');
const express = require('express');
const { login, verifyLogin, logout, requireAuth, guard, sessionInfo, setSession } = require('./auth');
const employeesRouter = require('./routes/employees');
const analyticsRouter = require('./routes/analytics');
const manageRouter = require('./routes/manage');
const usersRouter = require('./routes/users');
const settingsRouter = require('./routes/settings');
const vazifaRouter = require('./routes/vazifa');
const checklistRouter = require('./routes/checklist');
const packingRouter = require('./routes/packing');
const supplyRouter = require('./routes/supply');

if (!process.env.WEB_SESSION_SECRET) {
  console.error(
    'WEB_SESSION_SECRET .env faylida sozlanishi shart (root .env, bot/ bilan bir xil).'
  );
  process.exit(1);
}

const app = express();
const PORT = process.env.WEB_PORT || 3000;

// Himoya sarlavhalari (2026-12-07 audit): begona sayt panelni ramkaga ololmaydi, faqat HTTPS,
// skript faqat o'zimizdan (inline yo'q), shrift Google Fonts'dan. Panelga tashqi manba qo'shilsa — shu yerga ham.
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com', "img-src 'self' data: blob:", "connect-src 'self'",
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
const CSV_JSON_PATH = '/api/supply/catalog/import'; // katalog CSV matni (bot 1 MB gacha oladi)
const smallJson = express.json();
app.use((req, res, next) => ([BIG_JSON_PATH, CSV_JSON_PATH].includes(req.path) ? next() : smallJson(req, res, next)));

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
app.post(CSV_JSON_PATH, express.json({ limit: '2mb' }));
app.use('/api', usersRouter); // /api/me*, /api/users*, /api/audit
app.use('/api/employees', employeesRouter);
app.use('/api/a', analyticsRouter);
app.use('/api/manage', manageRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/vazifa', vazifaRouter);
app.use('/api/checklist', checklistRouter);
app.use('/api/packing', packingRouter);
app.use('/api/supply', supplyRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));

// React panel (web/client -> `npm run build` -> web/dist). SPA: noma'lum yo'l -> index.html.
const DIST = path.join(__dirname, '..', 'dist');
app.use(express.static(DIST));
app.get('*', (req, res) => res.sendFile(path.join(DIST, 'index.html')));

// Express 4 async xatoni ushlamaydi: bitta ushlanmagan xato butun panelni o'chirmasin (2026-12-12 audit)
process.on('unhandledRejection', (err) => console.error('ushlanmagan xato:', err));

app.listen(PORT, () => {
  console.log(`Web panel ${PORT}-portda ishga tushdi`);
});
