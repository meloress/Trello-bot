/** "Kim nima qildi" jurnali (web_audit_log). Yozilmasa amal buzilmaydi — faqat log. */
const pool = require('./config/db');

async function log(user, action, target = '', details = {}) {
  try {
    await pool.query(
      'INSERT INTO web_audit_log (user_id, login, action, target, details) VALUES ($1, $2, $3, $4, $5)',
      [user.id || null, String(user.login || '-').slice(0, 32), action, String(target || ''), details]
    );
  } catch (err) {
    console.error('audit yozilmadi:', action, err.message);
  }
}

module.exports = { log };
