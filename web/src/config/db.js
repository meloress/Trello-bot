const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Railway proksisi bo'sh ulanishni uzadi — pg buni 'error' qilib chiqaradi; tinglovchisiz jarayon o'ladi.
pool.on('error', (err) => console.error('pg: bo\'sh ulanish uzildi:', err.message));

module.exports = pool;
