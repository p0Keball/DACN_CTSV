// Kiểm tra "tủ file": đối chiếu bảng task_attachments trong DB với Supabase Storage
// và thư mục backend/src/uploads. Chạy: cd backend && npm run check:uploads
//
// - THIẾU FILE : DB trỏ tới /uploads/... không còn trên đĩa → link tải chắc chắn 404
// - FILE MỒ CÔI: file trên đĩa không dòng DB nào dùng → xoá tay nếu chắc chắn
//
// Exit code 1 nếu có file local bị thiếu (dùng được trong CI/script kiểm tra trước khi báo cáo).
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const storage = require('../src/services/storage.service');

const UPLOAD_DIR = path.join(__dirname, '..', 'src', 'uploads');

const storedNameOf = (url) => {
  try { return decodeURIComponent(String(url || '').split('/').pop() || ''); }
  catch { return String(url || '').split('/').pop() || ''; }
};
const isLocalUpload = (url) => String(url || '').includes('/uploads/');

(async () => {
  const { rows } = await pool.query(
    'SELECT id, task_id, file_name, file_url FROM task_attachments ORDER BY id'
  );

  const disk = fs.existsSync(UPLOAD_DIR)
    ? new Set(
        fs.readdirSync(UPLOAD_DIR, { withFileTypes: true })
          .filter((d) => d.isFile())
          .map((d) => d.name)
      )
    : new Set();

  const used = new Set();
  const missing = [];
  let linkCount = 0;
  let localCount = 0;
  let supabaseCount = 0;

  for (const r of rows) {
    if (storage.isStorageUrl(r.file_url)) { supabaseCount += 1; continue; }
    if (!isLocalUpload(r.file_url)) { linkCount += 1; continue; }
    localCount += 1;
    const name = storedNameOf(r.file_url);
    if (name && disk.has(name)) used.add(name);
    else missing.push({ ...r, name });
  }

  const orphans = [...disk].filter((n) => !used.has(n)).sort();

  console.log('=== KIỂM TRA TỦ FILE ===');
  console.log(`Thư mục      : ${UPLOAD_DIR}`);
  console.log(`DB           : ${rows.length} dòng (Supabase ${supabaseCount}, local ${localCount}, link ngoài ${linkCount})`);
  console.log(`Đĩa local    : ${disk.size} file`);

  if (missing.length) {
    console.log(`\n[THIẾU FILE] ${missing.length} dòng DB trỏ tới file local không có trên đĩa:`);
    for (const m of missing) {
      console.log(`  - id=${m.id} task=${m.task_id} "${m.file_name}" -> ${m.name || m.file_url}`);
    }
  } else {
    console.log('\n[OK] Không có dòng DB nào bị thiếu file.');
  }

  if (orphans.length) {
    console.log(`\n[FILE MỒ CÔI] ${orphans.length} file trên đĩa không dòng DB nào dùng:`);
    for (const o of orphans) console.log(`  - ${o}`);
  }

  await pool.end();
  process.exit(missing.length ? 1 : 0);
})().catch((err) => {
  console.error('Lỗi kiểm tra:', err.message);
  process.exit(2);
});
