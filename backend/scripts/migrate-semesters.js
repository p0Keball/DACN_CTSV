// Migration tạo bảng semesters (Quản lý danh sách Học kỳ dùng cho bộ lọc & trang Soạn):
//   cd backend && node scripts/migrate-semesters.js
// Idempotent: chạy lại nhiều lần an toàn.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

(async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS semesters (
        id SERIAL PRIMARY KEY,
        term VARCHAR(10) NOT NULL,
        academic_year VARCHAR(20) NOT NULL,
        name VARCHAR(40) UNIQUE NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const defaults = [
      { term: 'HK1', academic_year: '2026-2027', name: 'HK1 2026-2027' },
      { term: 'HK2', academic_year: '2026-2027', name: 'HK2 2026-2027' },
    ];

    // Giữ lại các học kỳ hợp lệ đang có trong bảng tasks (nếu khớp HK1/HK2/HK3 YYYY-(YYYY+1))
    const existing = await pool.query(
      `SELECT DISTINCT semester FROM tasks WHERE semester IS NOT NULL AND semester != ''`
    );
    for (const row of existing.rows) {
      const m = String(row.semester || '').trim().match(/^(HK[123])\s+(\d{4})-(\d{4})$/);
      if (m && Number(m[3]) === Number(m[2]) + 1) {
        const academicYear = `${m[2]}-${m[3]}`;
        defaults.push({ term: m[1], academic_year: academicYear, name: `${m[1]} ${academicYear}` });
      }
    }

    for (const s of defaults) {
      await pool.query(
        `INSERT INTO semesters (term, academic_year, name)
         VALUES ($1, $2, $3)
         ON CONFLICT (name) DO NOTHING`,
        [s.term, s.academic_year, s.name]
      );
    }

    const total = await pool.query(`SELECT name FROM semesters ORDER BY academic_year DESC, term ASC`);
    console.log('[migrate-semesters] OK:', total.rows.map(r => r.name));
  } catch (err) {
    console.error('[migrate-semesters] LỖI:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
