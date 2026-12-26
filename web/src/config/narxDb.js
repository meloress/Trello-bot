/**
 * Narx bazasi — alohida Postgres (Railway'dagi `narx-bazasi` xizmati, faqat ichki tarmoqdan ochiladi; 2026-12-26).
 * NARX_DATABASE_URL yo'q bo'lsa null: «Narxlar» sahifasi buni aytadi, panelning qolgani ishlayveradi.
 */
const { Pool } = require('pg');

const url = process.env.NARX_DATABASE_URL;
const pool = url ? new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10e3, query_timeout: 30e3, keepAlive: true }) : null;
pool?.on('error', (err) => console.error("narx bazasi: bo'sh ulanish uzildi:", err.message));
// Railway jurnalida ko'rinsin: ulanish ishlayaptimi (sahifa faqat kirgandan keyin ochiladi)
pool?.query('SELECT count(*)::int AS n FROM detal').then((r) => console.log(`narx bazasi ulandi: ${r.rows[0].n} ta detal`))
  .catch((err) => console.error('narx bazasi ulanmadi:', err.message));

module.exports = pool;
