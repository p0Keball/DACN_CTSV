// Đẩy toàn bộ file đính kèm đang lưu local (backend/src/uploads/) lên Supabase Storage
// và cập nhật cột task_attachments.file_url sang public URL để cả nhóm dùng chung.
// Chạy 1 lần: cd backend && node scripts/migrate-to-supabase.js
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const pool = require('../src/config/db');
const storage = require('../src/services/storage.service');

const UPLOAD_DIR = path.join(__dirname, '..', 'src', 'uploads');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isLocalUpload = (url) => String(url || '').includes('/uploads/');
const storedNameOf = (url) => {
  try { return decodeURIComponent(String(url || '').split('/').pop() || ''); }
  catch { return String(url || '').split('/').pop() || ''; }
};

(async () => {
  if (!storage.isStorageConfigured()) {
    throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong backend/.env');
  }
  const bucket = await storage.checkBucket();
  console.log(`Bucket "${bucket.name}" OK (public=${bucket.public})`);

  const { rows } = await pool.query(
    'SELECT id, task_id, file_name, file_url, file_type, file_hash FROM task_attachments ORDER BY id'
  );

  const uploadedByHash = new Map();
  let migrated = 0;
  let alreadyRemote = 0;
  let externalLinks = 0;
  let missing = 0;
  let uniqueUploads = 0;
  let sampleUrl = null;

  for (const r of rows) {
    if (storage.isStorageUrl(r.file_url)) {
      alreadyRemote += 1;
      if (!sampleUrl) sampleUrl = r.file_url;
      continue;
    }
    if (!isLocalUpload(r.file_url)) {
      externalLinks += 1;
      continue;
    }
    const name = storedNameOf(r.file_url);
    const full = name ? path.join(UPLOAD_DIR, name) : '';
    if (!full || !fs.existsSync(full)) {
      missing += 1;
      console.warn(`[THIẾU FILE] id=${r.id} "${r.file_name}" -> ${name}`);
      continue;
    }

    const buffer = fs.readFileSync(full);
    const hash = sha256(buffer);
    let publicUrl = uploadedByHash.get(hash);
    if (!publicUrl) {
      publicUrl = await storage.uploadBuffer({
        buffer,
        fileName: r.file_name || name,
        contentType: r.file_type,
        hash,
      });
      uploadedByHash.set(hash, publicUrl);
      uniqueUploads += 1;
    }

    await pool.query(
      'UPDATE task_attachments SET file_url = $1, file_hash = $2 WHERE id = $3',
      [publicUrl, hash, r.id]
    );
    migrated += 1;
    if (!sampleUrl) sampleUrl = publicUrl;
    console.log(`[OK] id=${r.id} -> ${r.file_name}`);
  }

  console.log('\n=== KẾT QUẢ MIGRATE ===');
  console.log(`Tổng dòng DB     : ${rows.length}`);
  console.log(`Đã chuyển lên    : ${migrated} (${uniqueUploads} file duy nhất theo SHA-256)`);
  console.log(`Đã trên Supabase : ${alreadyRemote}`);
  console.log(`Link ngoài       : ${externalLinks}`);
  console.log(`Thiếu file đĩa   : ${missing}`);

  if (sampleUrl) {
    const probe = await axios.head(sampleUrl, { timeout: 15000 });
    console.log(`Kiểm tra truy cập public URL mẫu: HTTP ${probe.status} (${probe.headers['content-type']})`);
  }

  await pool.end();
  process.exit(missing > 0 ? 1 : 0);
})().catch(async (err) => {
  console.error('Lỗi migrate:', err.message);
  try { await pool.end(); } catch { /* bỏ qua */ }
  process.exit(2);
});
