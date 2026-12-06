require('dotenv').config({ path: '../.env' });

const path = require('path');
const express = require('express');
const { login, logout, requireAuth } = require('./auth');
const employeesRouter = require('./routes/employees');
const controlRouter = require('./routes/control');
const analyticsRouter = require('./routes/analytics');

if (!process.env.WEB_SESSION_SECRET || !process.env.WEB_ADMIN_PASSWORD) {
  console.error(
    'WEB_SESSION_SECRET va WEB_ADMIN_PASSWORD .env faylida sozlanishi shart (root .env, bot/ bilan bir xil).'
  );
  process.exit(1);
}

const app = express();
const PORT = process.env.WEB_PORT || 3000;

app.use(express.json());

app.post('/api/login', login);
app.post('/api/logout', logout);
app.get('/api/session', requireAuth, (req, res) => res.json({ ok: true }));
app.use('/api/employees', employeesRouter);
app.use('/api/control', controlRouter);
app.use('/api/a', analyticsRouter);
app.use('/api', (req, res) => res.status(404).json({ error: 'Topilmadi' }));

// React panel (web/client -> `npm run build` -> web/dist). SPA: noma'lum yo'l -> index.html.
const DIST = path.join(__dirname, '..', 'dist');
app.use(express.static(DIST));
app.get('*', (req, res) => res.sendFile(path.join(DIST, 'index.html')));

app.listen(PORT, () => {
  console.log(`Web panel ${PORT}-portda ishga tushdi`);
});
