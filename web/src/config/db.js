const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Muddatsiz kutish yo'q: javobsiz qolgan so'rov sahifani abadiy "yuklanmoqda"da ushlab turardi (2026-12-25)
  connectionTimeoutMillis: 10e3,
  query_timeout: 30e3,
  keepAlive: true,
  idleTimeoutMillis: 60e3, // ochiq sahifa 30 s'da bir so'raydi — har safar yangi ulanish ochilmasin
});

// Railway proksisi bo'sh ulanishni uzadi — pg buni 'error' qilib chiqaradi; tinglovchisiz jarayon o'ladi.
pool.on('error', (err) => console.error('pg: bo\'sh ulanish uzildi:', err.message));

module.exports = pool;
