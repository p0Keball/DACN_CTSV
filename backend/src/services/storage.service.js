// Lưu trữ tệp đính kèm trên Supabase Storage (dùng chung cho cả nhóm & khi deploy).
// Khi thiếu SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY thì tự rơi về lưu local uploads/.
const path = require('path');
const axios = require('axios');
const { createClient } = require('@supabase/supabase-js');

function normalizeSupabaseUrl(raw) {
  const s = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  try {
    return new URL(s).origin;
  } catch {
    return s.replace(/\/+$/, '');
  }
}

const SUPABASE_URL = normalizeSupabaseUrl(process.env.SUPABASE_URL);
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^["']|["']$/g, '');
const BUCKET = String(process.env.SUPABASE_STORAGE_BUCKET || 'task-attachments').trim() || 'task-attachments';

const isStorageConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY);

let cachedClient = null;
function getClient() {
  if (!isStorageConfigured()) {
    throw new Error('Chưa cấu hình SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY ở backend/.env');
  }
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedClient;
}

const EXT_MIME = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.zip': 'application/zip',
  '.rar': 'application/vnd.rar',
};

function safeExt(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(ext) ? ext : '';
}

function safeContentType(mime, fileName) {
  const ext = safeExt(fileName);
  const raw = String(mime || '').split(';')[0].trim().toLowerCase();
  if (raw && raw !== 'application/octet-stream') return raw;
  return EXT_MIME[ext] || 'application/octet-stream';
}

function isStorageUrl(url) {
  const u = String(url || '').trim();
  if (!u) return false;
  if (SUPABASE_URL && u.startsWith(`${SUPABASE_URL}/storage/v1/object/`)) return true;
  return /^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\//i.test(u);
}

function objectPathFromUrl(url) {
  const u = String(url || '').split('?')[0].trim();
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const idx = u.indexOf(marker);
  if (idx !== -1) return decodeURIComponent(u.slice(idx + marker.length));
  const signMarker = `/storage/v1/object/sign/${BUCKET}/`;
  const sIdx = u.indexOf(signMarker);
  if (sIdx !== -1) return decodeURIComponent(u.slice(sIdx + signMarker.length));
  return null;
}

// Object key chỉ dùng hash + ext ASCII: tránh lỗi ký tự tiếng Việt trên Storage
// và tự nhiên dedupe cùng nội dung thành cùng 1 object.
async function uploadBuffer({ buffer, fileName, contentType, hash }) {
  const client = getClient();
  const ext = safeExt(fileName);
  const objectPath = `files/${hash}${ext}`;
  const mime = safeContentType(contentType, fileName);

  const { error } = await client.storage.from(BUCKET).upload(objectPath, buffer, {
    contentType: mime,
    cacheControl: '3600',
    upsert: true,
  });
  if (error) {
    throw new Error(`Lỗi upload Supabase Storage: ${error.message}`);
  }
  const { data } = client.storage.from(BUCKET).getPublicUrl(objectPath);
  return data.publicUrl;
}

async function downloadBuffer(url) {
  const objectPath = isStorageConfigured() ? objectPathFromUrl(url) : null;
  if (objectPath) {
    const client = getClient();
    const { data, error } = await client.storage.from(BUCKET).download(objectPath);
    if (!error && data) {
      return Buffer.from(await data.arrayBuffer());
    }
  }
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000 });
  return Buffer.from(res.data);
}

async function removeObject(url) {
  if (!isStorageConfigured()) return false;
  const objectPath = objectPathFromUrl(url);
  if (!objectPath) return false;
  const client = getClient();
  const { error } = await client.storage.from(BUCKET).remove([objectPath]);
  return !error;
}

async function checkBucket() {
  const client = getClient();
  const { data, error } = await client.storage.getBucket(BUCKET);
  if (error) throw new Error(`Không truy cập được bucket "${BUCKET}": ${error.message}`);
  return data;
}

module.exports = {
  BUCKET,
  isStorageConfigured,
  isStorageUrl,
  objectPathFromUrl,
  uploadBuffer,
  downloadBuffer,
  removeObject,
  checkBucket,
};
