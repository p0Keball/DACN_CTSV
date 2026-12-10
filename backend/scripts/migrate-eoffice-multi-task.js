// Migration cho phép 1 văn bản eOffice tạo nhiều công việc liên quan (1-N):
//   cd backend && node scripts/migrate-eoffice-multi-task.js
// Idempotent: chạy lại nhiều lần an toàn.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

(async () => {
  try {
    // 1. Gỡ mọi UNIQUE constraint / UNIQUE index cũ liên quan đến eoffice_id
    const constraints = await pool.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'tasks'::regclass
        AND contype = 'u'
        AND pg_get_constraintdef(oid) ILIKE '%eoffice_id%'
    `);
    for (const row of constraints.rows) {
      await pool.query(`ALTER TABLE tasks DROP CONSTRAINT IF EXISTS "${row.conname}"`);
      console.log(`[migrate-eoffice-multi-task] Dropped unique constraint: ${row.conname}`);
    }

    const indexes = await pool.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'tasks'
        AND indexdef ILIKE '%UNIQUE INDEX%'
        AND indexdef ILIKE '%eoffice_id%'
    `);
    for (const row of indexes.rows) {
      await pool.query(`DROP INDEX IF EXISTS "${row.indexname}"`);
      console.log(`[migrate-eoffice-multi-task] Dropped unique index: ${row.indexname}`);
    }

    // 2. Tạo non-unique index để truy vấn danh sách / đếm công việc liên quan cực nhanh
    await pool.query(`
      CREATE INDEX IF NOT EXISTS tasks_eoffice_user_idx
      ON tasks (eoffice_id, created_by)
      WHERE eoffice_id IS NOT NULL
    `);
    console.log('[migrate-eoffice-multi-task] OK: tasks_eoffice_user_idx (non-unique, 1-N)');
  } catch (err) {
    console.error('[migrate-eoffice-multi-task] LỖI:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
