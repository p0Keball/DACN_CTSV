// Migration hỗ trợ nhiều tài khoản trợ lý CTSV (mỗi tài khoản có công việc & SMTP riêng):
//   cd backend && node scripts/migrate-multi-user.js
// Idempotent: chạy lại nhiều lần an toàn, không mất dữ liệu cũ.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

(async () => {
  try {
    // 1. Cột cấu hình SMTP cá nhân trên bảng users (mật khẩu lưu dạng mã hóa AES-256-GCM)
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS smtp_user VARCHAR(150)`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS smtp_pass_enc TEXT`);
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS smtp_from VARCHAR(200)`);
    console.log('[migrate-multi-user] 1/4 OK: users SMTP columns');

    // 2. Cột created_by trên bảng tasks + gán task cũ cho admin đầu tiên
    await pool.query(`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by INT REFERENCES users(id) ON DELETE SET NULL`);
    await pool.query(`CREATE INDEX IF NOT EXISTS tasks_created_by_idx ON tasks (created_by)`);
    const adminRes = await pool.query(`SELECT id FROM users ORDER BY (role = 'admin') DESC, id ASC LIMIT 1`);
    if (adminRes.rows.length > 0) {
      const defaultOwnerId = adminRes.rows[0].id;
      const upd = await pool.query(`UPDATE tasks SET created_by = $1 WHERE created_by IS NULL`, [defaultOwnerId]);
      console.log(`[migrate-multi-user] 2/4 OK: tasks.created_by (backfilled ${upd.rowCount} rows -> user #${defaultOwnerId})`);
    } else {
      console.log('[migrate-multi-user] 2/4 OK: tasks.created_by (chưa có user nào để backfill)');
    }

    // 3. Gỡ ràng buộc UNIQUE cũ chỉ trên (eoffice_id) nếu có
    const constraints = await pool.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'tasks'::regclass
        AND contype = 'u'
        AND pg_get_constraintdef(oid) = 'UNIQUE (eoffice_id)'
    `);
    for (const row of constraints.rows) {
      await pool.query(`ALTER TABLE tasks DROP CONSTRAINT IF EXISTS "${row.conname}"`);
      console.log(`[migrate-multi-user] Dropped old constraint: ${row.conname}`);
    }
    const indexes = await pool.query(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'tasks'
        AND indexdef ILIKE '%UNIQUE INDEX%'
        AND indexdef ILIKE '%(eoffice_id)%'
        AND indexname != 'tasks_eoffice_user_key'
    `);
    for (const row of indexes.rows) {
      await pool.query(`DROP INDEX IF EXISTS "${row.indexname}"`);
      console.log(`[migrate-multi-user] Dropped old unique index: ${row.indexname}`);
    }
    console.log('[migrate-multi-user] 3/4 OK: cleaned old eoffice_id unique index');

    // 4. Tạo UNIQUE mới theo cặp (eoffice_id, created_by) để mỗi trợ lý tự tạo việc từ cùng 1 văn bản eOffice
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS tasks_eoffice_user_key
      ON tasks (eoffice_id, created_by)
      WHERE eoffice_id IS NOT NULL
    `);
    console.log('[migrate-multi-user] 4/4 OK: created tasks_eoffice_user_key (eoffice_id, created_by)');
  } catch (err) {
    console.error('[migrate-multi-user] LỖI:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
