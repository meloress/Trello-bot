/**
 * Narx bazasi — alohida Postgres (Railway'dagi `narx-bazasi` xizmati, faqat ichki tarmoqdan ochiladi; 2026-12-26).
 * NARX_DATABASE_URL yo'q bo'lsa null: «Narxlar» sahifasi buni aytadi, panelning qolgani ishlayveradi.
 */
const { Pool } = require('pg');

/**
 * Bo'limlar paneldan qo'shiladi: ilgari to'rtta nom `detal` CHECK'ida qattiq yozilgan edi. Bazaga faqat panel yetadi, shuning uchun
 * bu o'zgarishni o'zi qo'llaydi: bir marta, bitta tranzaksiyada; keyingi safar hech narsa qilmaydi. To'liq sxema — `bazis bot/narx_baza/baza.sql`.
 * kod hech qachon o'zgarmaydi (birinchi to'rttasida — 1C dagi bo'lim nomi), nom — ekrandagisi, uni odam o'zgartiradi.
 */
const SECTIONS = `
  CREATE TABLE IF NOT EXISTS bolim (
    kod    text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    nom    text NOT NULL CHECK (nom <> '' AND nom = btrim(nom)),
    izoh   text,
    tartib serial
  );
  CREATE UNIQUE INDEX IF NOT EXISTS bolim_nom_kichik ON bolim (lower(nom));
  INSERT INTO bolim (kod, nom, izoh) SELECT * FROM (VALUES
    ('Распил', 'Raspil', 'Plita, kesish, kromka, teshik'),
    ('Запчасть BLUM', 'Zapchast BLUM', 'Petlya, tandem, lift'),
    ('Запчасть бозор', 'Zapchast bozor', 'Ruchka, sushilka, oyoq, shrup'),
    ('Фасад цех', 'Fasad sex', 'Kraska va shpon fasad, toj, yubka')) v WHERE NOT EXISTS (SELECT 1 FROM bolim);
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'detal_bolim_fkey') THEN
      ALTER TABLE detal DROP CONSTRAINT IF EXISTS detal_bolim_check, ADD CONSTRAINT detal_bolim_fkey FOREIGN KEY (bolim) REFERENCES bolim (kod);
    END IF;
  END $$`;

const url = process.env.NARX_DATABASE_URL;
const pool = url ? new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 10e3, query_timeout: 30e3, keepAlive: true }) : null;
pool?.on('error', (err) => console.error("narx bazasi: bo'sh ulanish uzildi:", err.message));

let ready;
/** Ulanish. Baza ishga tushishda javob bermagan bo'lsa, keyingi so'rov yana urinadi. */
async function connect() {
  ready ||= pool.query(SECTIONS).catch((err) => { ready = null; throw err; });
  await ready;
  return pool.connect();
}

// Railway jurnalida ko'rinsin: ulanish ishlayaptimi (sahifa faqat kirgandan keyin ochiladi)
if (pool) {
  connect().then((c) => c.query('SELECT (SELECT count(*) FROM detal) AS d, (SELECT count(*) FROM bolim) AS b').finally(() => c.release()))
    .then((r) => console.log(`narx bazasi ulandi: ${r.rows[0].d} ta detal, ${r.rows[0].b} ta bo'lim`))
    .catch((err) => console.error('narx bazasi ulanmadi:', err.message));
}

module.exports = pool && { connect };
