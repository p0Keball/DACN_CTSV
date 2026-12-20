// Migration thêm cột tích hợp Google Calendar (OAuth 2.0 + đồng bộ sự kiện theo từng tài khoản):
//   cd backend && node scripts/migrate-google-calendar.js
// Idempotent: chạy lại nhiều lần an toàn, không mất dữ liệu cũ.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

(async () => {
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_email VARCHAR(150)`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_refresh_token_enc TEXT`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_calendar_id VARCHAR(255) DEFAULT 'primary'`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_connected_at TIMESTAMP`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_reminder_rules JSONB`);
    console.log('[migrate-google-calendar] 1/2 OK: users Google Calendar columns');

    await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_event_id VARCHAR(255)`);
    console.log('[migrate-google-calendar] 2/2 OK: tasks.google_event_id');
  } catch (err) {
    console.error('[migrate-google-calendar] LỖI:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
