// Module "Hoạt động" — quản lý hoạt động, đợt tổ chức, đăng ký, minh chứng,
// xác nhận kết quả và dashboard điều hành (bám sát đề cương DACN).
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../config/db');
const supaStorage = require('../services/storage.service');

const router = express.Router();

const ACTIVITY_STATUSES = ['Nháp', 'Đang mở', 'Đã kết thúc', 'Hủy'];
const SESSION_STATUSES = ['Nháp', 'Mở đăng ký', 'Đóng đăng ký', 'Đang diễn ra', 'Đã kết thúc', 'Hủy'];
const REGISTRATION_STATUSES = ['Đã đăng ký', 'Đã xác nhận', 'Đã tham gia', 'Vắng', 'Từ chối', 'Đã hủy'];
const CONFIRMED_STATUSES = ['Đã xác nhận', 'Đã tham gia', 'Vắng'];

// --- Upload minh chứng (dùng chung cấu hình với module Công việc) ---
const uploadDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Buffer.from(file.originalname, 'latin1').toString('utf8')}`),
});
const ALLOWED_UPLOAD = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv|jpg|jpeg|png|gif|webp|zip|rar)$/i;
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    if (ALLOWED_UPLOAD.test(name)) return cb(null, true);
    cb(new Error('Chỉ nhận file PDF/Office/ảnh/zip dưới 20MB'));
  },
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const nullIfEmpty = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const toIntOrNull = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const ceilInt = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};
const slugify = (s) => String(s || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/Đ/g, 'D')
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '')
  .slice(0, 30);
const storedNameOf = (url) => {
  try { return decodeURIComponent(String(url || '').split('/').pop() || ''); }
  catch { return String(url || '').split('/').pop() || ''; }
};
const isLocalUpload = (url) => String(url || '').includes('/uploads/');
const withFileHealth = (rows) => rows.map((r) => {
  if (supaStorage.isStorageUrl(r.file_url) || !isLocalUpload(r.file_url)) {
    return { ...r, file_exists: true };
  }
  const name = storedNameOf(r.file_url);
  return { ...r, file_exists: !!name && fs.existsSync(path.join(uploadDir, name)) };
});

// Chỉ xoá file vật lý khi không còn dòng nào (minh chứng hoặc file công việc) trỏ tới.
const removeEvidenceFileIfUnreferenced = async (fileUrl) => {
  if (!fileUrl) return false;
  const refs = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM activity_evidence WHERE file_url = $1) AS evidence_refs,
       (SELECT COUNT(*) FROM task_attachments WHERE file_url = $1) AS task_refs`,
    [fileUrl]
  );
  const { evidence_refs: evidenceRefs, task_refs: taskRefs } = refs.rows[0] || {};
  if (Number(evidenceRefs) > 0 || Number(taskRefs) > 0) return false;

  if (supaStorage.isStorageUrl(fileUrl)) {
    try { return await supaStorage.removeObject(fileUrl); } catch { return false; }
  }
  if (!isLocalUpload(fileUrl)) return false;
  const name = storedNameOf(fileUrl);
  if (!name) return false;
  try { fs.unlinkSync(path.join(uploadDir, name)); return true; } catch { return false; }
};

const ok = (res, data, extra = {}) => res.json({ success: true, data, ...extra });
const fail = (res, code, message) => res.status(code).json({ success: false, message });

// ============================================================
// KHOA
// ============================================================
router.get('/faculties', async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT f.*,
        (SELECT COUNT(*)::int FROM classes c WHERE c.faculty_id = f.id) AS class_count,
        (SELECT COUNT(*)::int FROM students s
          JOIN classes c ON c.class_code = s.class_id
          WHERE c.faculty_id = f.id) AS student_count
      FROM faculties f
      ORDER BY f.name
    `);
    ok(res, result.rows);
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/faculties', async (req, res) => {
  const code = nullIfEmpty(req.body.code);
  const name = nullIfEmpty(req.body.name);
  if (!code || !name) return fail(res, 400, 'Thiếu mã hoặc tên khoa');
  try {
    const result = await pool.query(
      'INSERT INTO faculties (code, name, description) VALUES ($1, $2, $3) RETURNING *',
      [code.toUpperCase(), name, nullIfEmpty(req.body.description)]
    );
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.put('/faculties/:id', async (req, res) => {
  const code = nullIfEmpty(req.body.code);
  const name = nullIfEmpty(req.body.name);
  if (!code || !name) return fail(res, 400, 'Thiếu mã hoặc tên khoa');
  try {
    const result = await pool.query(
      'UPDATE faculties SET code = $1, name = $2, description = $3 WHERE id = $4 RETURNING *',
      [code.toUpperCase(), name, nullIfEmpty(req.body.description), req.params.id]
    );
    if (result.rows.length === 0) return fail(res, 404, 'Không tìm thấy khoa');
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/faculties/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM faculties WHERE id = $1', [req.params.id]);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// DANH MỤC HOẠT ĐỘNG
// ============================================================
router.get('/activity-categories', async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.*,
        (SELECT COUNT(*)::int FROM activities a WHERE a.category_id = c.id) AS activity_count
      FROM activity_categories c
      ORDER BY c.name
    `);
    ok(res, result.rows);
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/activity-categories', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên danh mục');
  const code = nullIfEmpty(req.body.code) || slugify(name) || `CAT_${Date.now()}`;
  try {
    const result = await pool.query(
      `INSERT INTO activity_categories (code, name, description, color, is_active)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [code, name, nullIfEmpty(req.body.description), nullIfEmpty(req.body.color) || '#237804', req.body.is_active !== false]
    );
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.put('/activity-categories/:id', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên danh mục');
  const code = nullIfEmpty(req.body.code) || slugify(name) || `CAT_${Date.now()}`;
  try {
    const result = await pool.query(
      `UPDATE activity_categories
       SET code = $1, name = $2, description = $3, color = $4, is_active = $5
       WHERE id = $6 RETURNING *`,
      [code, name, nullIfEmpty(req.body.description), nullIfEmpty(req.body.color) || '#237804', req.body.is_active !== false, req.params.id]
    );
    if (result.rows.length === 0) return fail(res, 404, 'Không tìm thấy danh mục');
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/activity-categories/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM activity_categories WHERE id = $1', [req.params.id]);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// HOẠT ĐỘNG
// ============================================================
router.get('/activities', async (req, res) => {
  const conds = [];
  const params = [];
  const add = (sql, value) => { params.push(value); conds.push(sql.replace('?', `$${params.length}`)); };

  if (req.query.search) {
    const p = `%${String(req.query.search).trim()}%`;
    params.push(p, p, p);
    conds.push(`(a.name ILIKE $${params.length - 2} OR a.code ILIKE $${params.length - 1} OR a.organizer ILIKE $${params.length})`);
  }
  if (req.query.category_id) add('a.category_id = ?', toIntOrNull(req.query.category_id));
  if (req.query.faculty_id) add('a.faculty_id = ?', toIntOrNull(req.query.faculty_id));
  if (req.query.status) add('a.status = ?', req.query.status);
  if (req.query.semester) add('a.semester = ?', req.query.semester);
  if (req.query.from) add('a.start_date >= ?::date', req.query.from);
  if (req.query.to) add('a.start_date <= ?::date', req.query.to);

  try {
    const result = await pool.query(`
      SELECT a.*, c.name AS category_name, c.color AS category_color, f.name AS faculty_name,
        (SELECT COUNT(*)::int FROM activity_sessions s WHERE s.activity_id = a.id) AS session_count,
        (SELECT COUNT(*)::int FROM activity_registrations r
          JOIN activity_sessions s ON s.id = r.session_id
          WHERE s.activity_id = a.id) AS registration_count,
        (SELECT COUNT(*)::int FROM activity_registrations r
          JOIN activity_sessions s ON s.id = r.session_id
          WHERE s.activity_id = a.id AND r.status = 'Đã tham gia') AS participated_count,
        (SELECT MIN(s.start_time) FROM activity_sessions s WHERE s.activity_id = a.id) AS first_start_time
      FROM activities a
      LEFT JOIN activity_categories c ON c.id = a.category_id
      LEFT JOIN faculties f ON f.id = a.faculty_id
      ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
      ORDER BY COALESCE(a.start_date, a.created_at::date) DESC, a.id DESC
    `, params);
    ok(res, result.rows);
  } catch (err) { fail(res, 500, err.message); }
});

router.get('/activities/:id', async (req, res) => {
  try {
    const activityRes = await pool.query(`
      SELECT a.*, c.name AS category_name, c.color AS category_color, f.name AS faculty_name
      FROM activities a
      LEFT JOIN activity_categories c ON c.id = a.category_id
      LEFT JOIN faculties f ON f.id = a.faculty_id
      WHERE a.id = $1
    `, [req.params.id]);
    if (activityRes.rows.length === 0) return fail(res, 404, 'Không tìm thấy hoạt động');

    const sessionsRes = await pool.query(`
      SELECT s.*,
        (SELECT COUNT(*)::int FROM activity_registrations r WHERE r.session_id = s.id) AS registration_count,
        (SELECT COUNT(*)::int FROM activity_registrations r WHERE r.session_id = s.id AND r.status = 'Đã xác nhận') AS confirmed_count,
        (SELECT COUNT(*)::int FROM activity_registrations r WHERE r.session_id = s.id AND r.status = 'Đã tham gia') AS participated_count,
        (SELECT COUNT(*)::int FROM activity_registrations r WHERE r.session_id = s.id AND r.status = 'Vắng') AS absent_count
      FROM activity_sessions s
      WHERE s.activity_id = $1
      ORDER BY COALESCE(s.start_time, s.registration_start) ASC NULLS LAST, s.id
    `, [req.params.id]);

    ok(res, { ...activityRes.rows[0], sessions: sessionsRes.rows });
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/activities', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên hoạt động');
  const status = req.body.status && ACTIVITY_STATUSES.includes(req.body.status) ? req.body.status : 'Nháp';
  try {
    const result = await pool.query(`
      INSERT INTO activities
        (code, name, description, category_id, faculty_id, organizer, location, start_date, end_date, semester, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING *
    `, [
      nullIfEmpty(req.body.code), name, nullIfEmpty(req.body.description),
      toIntOrNull(req.body.category_id), toIntOrNull(req.body.faculty_id),
      nullIfEmpty(req.body.organizer), nullIfEmpty(req.body.location),
      nullIfEmpty(req.body.start_date), nullIfEmpty(req.body.end_date),
      nullIfEmpty(req.body.semester), status,
    ]);
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.put('/activities/:id', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên hoạt động');
  const status = req.body.status && ACTIVITY_STATUSES.includes(req.body.status) ? req.body.status : 'Nháp';
  try {
    const result = await pool.query(`
      UPDATE activities SET
        code = $1, name = $2, description = $3, category_id = $4, faculty_id = $5,
        organizer = $6, location = $7, start_date = $8, end_date = $9, semester = $10,
        status = $11, updated_at = CURRENT_TIMESTAMP
      WHERE id = $12 RETURNING *
    `, [
      nullIfEmpty(req.body.code), name, nullIfEmpty(req.body.description),
      toIntOrNull(req.body.category_id), toIntOrNull(req.body.faculty_id),
      nullIfEmpty(req.body.organizer), nullIfEmpty(req.body.location),
      nullIfEmpty(req.body.start_date), nullIfEmpty(req.body.end_date),
      nullIfEmpty(req.body.semester), status, req.params.id,
    ]);
    if (result.rows.length === 0) return fail(res, 404, 'Không tìm thấy hoạt động');
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/activities/:id', async (req, res) => {
  try {
    const evidence = await pool.query(`
      SELECT e.file_url FROM activity_evidence e
      JOIN activity_registrations r ON r.id = e.registration_id
      JOIN activity_sessions s ON s.id = r.session_id
      WHERE s.activity_id = $1
    `, [req.params.id]);
    await pool.query('DELETE FROM activities WHERE id = $1', [req.params.id]);
    for (const row of evidence.rows) await removeEvidenceFileIfUnreferenced(row.file_url);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// ĐỢT TỔ CHỨC
// ============================================================
router.post('/activities/:id/sessions', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên đợt tổ chức');
  const status = req.body.status && SESSION_STATUSES.includes(req.body.status) ? req.body.status : 'Nháp';
  try {
    const exists = await pool.query('SELECT id FROM activities WHERE id = $1', [req.params.id]);
    if (exists.rows.length === 0) return fail(res, 404, 'Không tìm thấy hoạt động');
    const result = await pool.query(`
      INSERT INTO activity_sessions
        (activity_id, name, description, registration_start, registration_end, start_time, end_time, capacity, credit_points, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `, [
      req.params.id, name, nullIfEmpty(req.body.description),
      nullIfEmpty(req.body.registration_start), nullIfEmpty(req.body.registration_end),
      nullIfEmpty(req.body.start_time), nullIfEmpty(req.body.end_time),
      ceilInt(req.body.capacity), ceilInt(req.body.credit_points) ?? 0, status,
    ]);
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.put('/activity-sessions/:id', async (req, res) => {
  const name = nullIfEmpty(req.body.name);
  if (!name) return fail(res, 400, 'Thiếu tên đợt tổ chức');
  const status = req.body.status && SESSION_STATUSES.includes(req.body.status) ? req.body.status : 'Nháp';
  try {
    const result = await pool.query(`
      UPDATE activity_sessions SET
        name = $1, description = $2, registration_start = $3, registration_end = $4,
        start_time = $5, end_time = $6, capacity = $7, credit_points = $8,
        status = $9, updated_at = CURRENT_TIMESTAMP
      WHERE id = $10 RETURNING *
    `, [
      name, nullIfEmpty(req.body.description),
      nullIfEmpty(req.body.registration_start), nullIfEmpty(req.body.registration_end),
      nullIfEmpty(req.body.start_time), nullIfEmpty(req.body.end_time),
      ceilInt(req.body.capacity), ceilInt(req.body.credit_points) ?? 0, status, req.params.id,
    ]);
    if (result.rows.length === 0) return fail(res, 404, 'Không tìm thấy đợt tổ chức');
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/activity-sessions/:id', async (req, res) => {
  try {
    const evidence = await pool.query(`
      SELECT e.file_url FROM activity_evidence e
      JOIN activity_registrations r ON r.id = e.registration_id
      WHERE r.session_id = $1
    `, [req.params.id]);
    await pool.query('DELETE FROM activity_sessions WHERE id = $1', [req.params.id]);
    for (const row of evidence.rows) await removeEvidenceFileIfUnreferenced(row.file_url);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

router.get('/activity-sessions/:id', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT s.*, a.name AS activity_name, a.code AS activity_code, a.id AS activity_id
      FROM activity_sessions s
      JOIN activities a ON a.id = s.activity_id
      WHERE s.id = $1
    `, [req.params.id]);
    if (result.rows.length === 0) return fail(res, 404, 'Không tìm thấy đợt tổ chức');
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// ĐĂNG KÝ / XÁC NHẬN / MINH CHỨNG
// ============================================================
router.get('/activity-sessions/:id/registrations', async (req, res) => {
  const conds = ['r.session_id = $1'];
  const params = [req.params.id];
  if (req.query.status) { params.push(req.query.status); conds.push(`r.status = $${params.length}`); }
  if (req.query.class_code) { params.push(req.query.class_code); conds.push(`r.class_code = $${params.length}`); }
  if (req.query.search) {
    params.push(`%${String(req.query.search).trim()}%`);
    conds.push(`(r.student_id ILIKE $${params.length} OR s.first_name ILIKE $${params.length} OR s.last_name ILIKE $${params.length})`);
  }
  try {
    const result = await pool.query(`
      SELECT r.*, s.first_name AS "FirstName", s.last_name AS "LastName",
        s.class_id AS "ClassStudentID", s.gender AS "Gender",
        (SELECT COUNT(*)::int FROM activity_evidence e WHERE e.registration_id = r.id) AS evidence_count
      FROM activity_registrations r
      LEFT JOIN students s ON s.student_id = r.student_id
      WHERE ${conds.join(' AND ')}
      ORDER BY r.class_code, r.student_id
    `, params);
    ok(res, result.rows);
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/activity-sessions/:id/registrations', async (req, res) => {
  const studentIds = Array.isArray(req.body.student_ids) ? req.body.student_ids.map(String) : [];
  const classCodes = Array.isArray(req.body.class_codes) ? req.body.class_codes.map(String) : [];
  if (studentIds.length === 0 && classCodes.length === 0) {
    return fail(res, 400, 'Chọn ít nhất một sinh viên hoặc một lớp');
  }
  try {
    const sessionRes = await pool.query(`
      SELECT s.*, (SELECT COUNT(*)::int FROM activity_registrations r
        WHERE r.session_id = s.id AND r.status NOT IN ('Đã hủy', 'Từ chối')) AS active_count
      FROM activity_sessions s WHERE s.id = $1
    `, [req.params.id]);
    if (sessionRes.rows.length === 0) return fail(res, 404, 'Không tìm thấy đợt tổ chức');
    const session = sessionRes.rows[0];

    let ids = studentIds;
    if (classCodes.length > 0) {
      const byClass = await pool.query(
        'SELECT student_id FROM students WHERE class_id = ANY($1) AND COALESCE(is_in_class, TRUE) = TRUE',
        [classCodes]
      );
      ids = [...new Set([...ids, ...byClass.rows.map((r) => r.student_id)])];
    }
    if (ids.length === 0) return fail(res, 400, 'Các lớp đã chọn không có sinh viên đang học');

    if (session.capacity && Number(session.capacity) > 0) {
      const room = Number(session.capacity) - Number(session.active_count || 0);
      if (ids.length > room) {
        return fail(res, 400, `Vượt chỉ tiêu: đợt này còn ${Math.max(0, room)} chỗ, đang chọn ${ids.length} sinh viên`);
      }
    }

    const stRes = await pool.query('SELECT student_id, class_id FROM students WHERE student_id = ANY($1)', [ids]);
    const classById = Object.fromEntries(stRes.rows.map((r) => [r.student_id, r.class_id]));

    const added = [];
    for (const sid of ids) {
      const inserted = await pool.query(`
        INSERT INTO activity_registrations (session_id, student_id, class_code, status)
        VALUES ($1, $2, $3, 'Đã đăng ký')
        ON CONFLICT (session_id, student_id) DO NOTHING
        RETURNING *
      `, [req.params.id, sid, classById[sid] || null]);
      if (inserted.rows[0]) {
        added.push(inserted.rows[0]);
        await pool.query(`
          INSERT INTO activity_registration_logs (registration_id, old_status, new_status, note, changed_by)
          VALUES ($1, NULL, 'Đã đăng ký', $2, $3)
        `, [inserted.rows[0].id, 'Thêm sinh viên vào đợt', req.user?.username || 'admin']);
      }
    }
    ok(res, added, { added: added.length, skipped: ids.length - added.length });
  } catch (err) { fail(res, 500, err.message); }
});

router.patch('/activity-registrations/:id', async (req, res) => {
  const { status, note, result_note } = req.body;
  if (status !== undefined && !REGISTRATION_STATUSES.includes(status)) {
    return fail(res, 400, `status phải thuộc: ${REGISTRATION_STATUSES.join(', ')}`);
  }
  try {
    const currentRes = await pool.query('SELECT * FROM activity_registrations WHERE id = $1', [req.params.id]);
    if (currentRes.rows.length === 0) return fail(res, 404, 'Không tìm thấy đăng ký');
    const current = currentRes.rows[0];
    const nextStatus = status === undefined ? current.status : status;
    const shouldStamp = CONFIRMED_STATUSES.includes(nextStatus);

    const result = await pool.query(`
      UPDATE activity_registrations SET
        status = $1,
        note = COALESCE($2, note),
        result_note = COALESCE($3, result_note),
        confirmed_at = CASE WHEN $4 THEN COALESCE(confirmed_at, CURRENT_TIMESTAMP) ELSE confirmed_at END,
        confirmed_by = CASE WHEN $4 THEN COALESCE(confirmed_by, $5) ELSE confirmed_by END,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $6 RETURNING *
    `, [
      nextStatus,
      note === undefined ? null : note,
      result_note === undefined ? null : result_note,
      shouldStamp,
      req.user?.username || 'admin',
      req.params.id,
    ]);

    if (nextStatus !== current.status) {
      await pool.query(`
        INSERT INTO activity_registration_logs (registration_id, old_status, new_status, note, changed_by)
        VALUES ($1, $2, $3, $4, $5)
      `, [req.params.id, current.status, nextStatus, nullIfEmpty(note) || nullIfEmpty(result_note), req.user?.username || 'admin']);
    }
    ok(res, result.rows[0]);
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/activity-registrations/:id', async (req, res) => {
  try {
    const evidence = await pool.query('SELECT file_url FROM activity_evidence WHERE registration_id = $1', [req.params.id]);
    await pool.query('DELETE FROM activity_registrations WHERE id = $1', [req.params.id]);
    for (const row of evidence.rows) await removeEvidenceFileIfUnreferenced(row.file_url);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

router.get('/activity-registrations/:id/evidence', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM activity_evidence WHERE registration_id = $1 ORDER BY uploaded_at DESC, id DESC',
      [req.params.id]
    );
    ok(res, withFileHealth(result.rows));
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/activity-registrations/:id/evidence/file', upload.array('files', 10), async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) return fail(res, 400, 'Chưa chọn file minh chứng');
  try {
    const reg = await pool.query('SELECT id FROM activity_registrations WHERE id = $1', [req.params.id]);
    if (reg.rows.length === 0) return fail(res, 404, 'Không tìm thấy đăng ký');

    const inserted = [];
    for (const file of files) {
      const originalName = file.originalname;
      const buffer = fs.readFileSync(file.path);
      const hash = sha256(buffer);
      let fileUrl;
      if (supaStorage.isStorageConfigured()) {
        fileUrl = await supaStorage.uploadBuffer({
          buffer,
          fileName: originalName,
          contentType: file.mimetype,
          hash,
        });
        try { fs.unlinkSync(file.path); } catch { /* ignore */ }
      } else {
        fileUrl = `/uploads/${encodeURIComponent(file.filename)}`;
      }
      const row = await pool.query(`
        INSERT INTO activity_evidence
          (registration_id, file_name, file_url, file_type, file_size, file_hash)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
      `, [req.params.id, originalName, fileUrl, file.mimetype || null, String(file.size || ''), hash]);
      inserted.push(row.rows[0]);
    }
    ok(res, withFileHealth(inserted));
  } catch (err) { fail(res, 500, err.message); }
});

router.post('/activity-registrations/:id/evidence/link', async (req, res) => {
  const fileUrl = nullIfEmpty(req.body.file_url);
  if (!fileUrl) return fail(res, 400, 'Thiếu link minh chứng');
  const fileName = nullIfEmpty(req.body.file_name) || fileUrl.split('/').pop() || 'Minh chứng';
  try {
    const reg = await pool.query('SELECT id FROM activity_registrations WHERE id = $1', [req.params.id]);
    if (reg.rows.length === 0) return fail(res, 404, 'Không tìm thấy đăng ký');
    const result = await pool.query(`
      INSERT INTO activity_evidence (registration_id, file_name, file_url, file_type, note)
      VALUES ($1, $2, $3, 'link', $4) RETURNING *
    `, [req.params.id, fileName, fileUrl, nullIfEmpty(req.body.note)]);
    ok(res, withFileHealth(result.rows));
  } catch (err) { fail(res, 500, err.message); }
});

router.delete('/activity-evidence/:id', async (req, res) => {
  try {
    const row = await pool.query('SELECT * FROM activity_evidence WHERE id = $1', [req.params.id]);
    if (row.rows.length === 0) return fail(res, 404, 'Không tìm thấy minh chứng');
    await pool.query('DELETE FROM activity_evidence WHERE id = $1', [req.params.id]);
    await removeEvidenceFileIfUnreferenced(row.rows[0].file_url);
    ok(res, { id: Number(req.params.id) });
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// BÁO CÁO HOẠT ĐỘNG
// ============================================================
router.get('/reports/activities', async (req, res) => {
  const from = nullIfEmpty(req.query.from);
  const to = nullIfEmpty(req.query.to);
  const facultyId = toIntOrNull(req.query.faculty_id);
  const categoryId = toIntOrNull(req.query.category_id);
  const semester = nullIfEmpty(req.query.semester);
  const status = nullIfEmpty(req.query.status);
  try {
    const result = await pool.query(`
      SELECT a.id, a.code, a.name, a.start_date, a.end_date, a.semester, a.status,
        c.name AS category_name, f.name AS faculty_name,
        COUNT(DISTINCT s.id)::int AS session_count,
        COUNT(r.id)::int AS registered,
        COUNT(r.id) FILTER (WHERE r.status = 'Đã xác nhận')::int AS confirmed,
        COUNT(r.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated,
        COUNT(r.id) FILTER (WHERE r.status = 'Vắng')::int AS absent
      FROM activities a
      LEFT JOIN activity_categories c ON c.id = a.category_id
      LEFT JOIN faculties f ON f.id = a.faculty_id
      LEFT JOIN activity_sessions s ON s.activity_id = a.id
        AND ($1::date IS NULL OR s.start_time::date >= $1::date)
        AND ($2::date IS NULL OR s.start_time::date <= $2::date)
      LEFT JOIN activity_registrations r ON r.session_id = s.id
      WHERE ($3::int IS NULL OR a.faculty_id = $3)
        AND ($4::int IS NULL OR a.category_id = $4)
        AND ($5::text IS NULL OR a.semester = $5)
        AND ($6::text IS NULL OR a.status = $6)
      GROUP BY a.id, a.code, a.name, a.start_date, a.end_date, a.semester, a.status,
        c.name, f.name
      ORDER BY COALESCE(a.start_date, a.created_at::date) DESC, a.id DESC
    `, [from, to, facultyId, categoryId, semester, status]);
    ok(res, result.rows, { from, to });
  } catch (err) { fail(res, 500, err.message); }
});

router.get('/reports/activity-participation', async (req, res) => {
  const from = nullIfEmpty(req.query.from);
  const to = nullIfEmpty(req.query.to);
  const facultyId = toIntOrNull(req.query.faculty_id);
  const categoryId = toIntOrNull(req.query.category_id);
  const semester = nullIfEmpty(req.query.semester);
  const classCode = nullIfEmpty(req.query.class_code);
  const hasFilter = !!(from || to || facultyId || categoryId || semester);
  try {
    const result = await pool.query(`
      SELECT st.student_id AS "StudentID", st.first_name AS "FirstName", st.last_name AS "LastName",
        st.class_id AS "ClassStudentID",
        COUNT(s.id)::int AS registered,
        COUNT(s.id) FILTER (WHERE r.status = 'Đã xác nhận')::int AS confirmed,
        COUNT(s.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated,
        COUNT(s.id) FILTER (WHERE r.status = 'Vắng')::int AS absent,
        COALESCE(SUM(CASE WHEN r.status = 'Đã tham gia' THEN s.credit_points ELSE 0 END), 0)::int AS points
      FROM students st
      LEFT JOIN activity_registrations r ON r.student_id = st.student_id
      LEFT JOIN activity_sessions s ON s.id = r.session_id
        AND ($1::date IS NULL OR s.start_time::date >= $1::date)
        AND ($2::date IS NULL OR s.start_time::date <= $2::date)
      LEFT JOIN activities a ON a.id = s.activity_id
        AND ($3::int IS NULL OR a.faculty_id = $3)
        AND ($4::int IS NULL OR a.category_id = $4)
        AND ($5::text IS NULL OR a.semester = $5)
      WHERE ($6::text IS NULL OR st.class_id = $6)
      GROUP BY st.student_id, st.first_name, st.last_name, st.class_id
      ${hasFilter ? 'HAVING COUNT(s.id) > 0' : ''}
      ORDER BY st.class_id, st.student_id
    `, [from, to, facultyId, categoryId, semester, classCode]);
    ok(res, result.rows, { from, to });
  } catch (err) { fail(res, 500, err.message); }
});

router.get('/reports/activity-participation-by-class', async (req, res) => {
  const from = nullIfEmpty(req.query.from);
  const to = nullIfEmpty(req.query.to);
  const facultyId = toIntOrNull(req.query.faculty_id);
  const categoryId = toIntOrNull(req.query.category_id);
  const semester = nullIfEmpty(req.query.semester);
  const hasFilter = !!(from || to || facultyId || categoryId || semester);
  try {
    const result = await pool.query(`
      SELECT c.class_code AS "ClassCode", c.class_name AS "ClassName", f.name AS "FacultyName",
        COUNT(DISTINCT st.student_id)::int AS total_students,
        COUNT(s.id)::int AS registered,
        COUNT(s.id) FILTER (WHERE r.status = 'Đã xác nhận')::int AS confirmed,
        COUNT(s.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated,
        COUNT(s.id) FILTER (WHERE r.status = 'Vắng')::int AS absent
      FROM classes c
      LEFT JOIN faculties f ON f.id = c.faculty_id
      LEFT JOIN students st ON st.class_id = c.class_code
      LEFT JOIN activity_registrations r ON r.student_id = st.student_id
      LEFT JOIN activity_sessions s ON s.id = r.session_id
        AND ($1::date IS NULL OR s.start_time::date >= $1::date)
        AND ($2::date IS NULL OR s.start_time::date <= $2::date)
      LEFT JOIN activities a ON a.id = s.activity_id
        AND ($3::int IS NULL OR a.faculty_id = $3)
        AND ($4::int IS NULL OR a.category_id = $4)
        AND ($5::text IS NULL OR a.semester = $5)
      WHERE ($6::int IS NULL OR c.faculty_id = $6)
      GROUP BY c.class_code, c.class_name, f.name
      ${hasFilter || facultyId ? 'HAVING COUNT(s.id) > 0' : ''}
      ORDER BY c.class_code
    `, [from, to, facultyId, categoryId, semester, facultyId]);
    ok(res, result.rows, { from, to });
  } catch (err) { fail(res, 500, err.message); }
});

// ============================================================
// DASHBOARD ĐIỀU HÀNH
// ============================================================
router.get('/dashboard/overview', async (_req, res) => {
  try {
    const [totalsRes, categoryRes, monthlyRes, topRes, upcomingRes] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM students WHERE COALESCE(is_in_class, TRUE)) AS total_students,
          (SELECT COUNT(*)::int FROM activities WHERE status <> 'Hủy') AS total_activities,
          (SELECT COUNT(*)::int FROM activities WHERE status = 'Đã kết thúc') AS completed_activities,
          (SELECT COUNT(*)::int FROM activity_sessions WHERE status IN ('Mở đăng ký', 'Đang diễn ra')) AS active_sessions,
          (SELECT COUNT(*)::int FROM activity_registrations) AS total_registrations,
          (SELECT COUNT(*)::int FROM activity_registrations WHERE status = 'Đã tham gia') AS total_participated,
          (SELECT COUNT(*)::int FROM activity_registrations WHERE status = 'Vắng') AS total_absent,
          (SELECT COUNT(*)::int FROM activity_registrations WHERE status IN ('Đã hủy', 'Từ chối')) AS total_cancelled,
          (SELECT COUNT(DISTINCT r.student_id)::int FROM activity_registrations r WHERE r.status = 'Đã tham gia') AS participating_students
      `),
      pool.query(`
        SELECT c.id, c.name, c.color,
          COUNT(DISTINCT a.id)::int AS activities,
          COUNT(r.id)::int AS registered,
          COUNT(r.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated
        FROM activity_categories c
        LEFT JOIN activities a ON a.category_id = c.id
        LEFT JOIN activity_sessions s ON s.activity_id = a.id
        LEFT JOIN activity_registrations r ON r.session_id = s.id
        GROUP BY c.id, c.name, c.color
        ORDER BY activities DESC, c.name
      `),
      pool.query(`
        SELECT to_char(date_trunc('month', s.start_time), 'YYYY-MM') AS month,
          COUNT(r.id)::int AS registered,
          COUNT(r.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated
        FROM activity_sessions s
        LEFT JOIN activity_registrations r ON r.session_id = s.id
        WHERE s.start_time IS NOT NULL
        GROUP BY 1 ORDER BY 1
      `),
      pool.query(`
        SELECT a.id, a.name, c.name AS category_name,
          COUNT(r.id)::int AS registered,
          COUNT(r.id) FILTER (WHERE r.status = 'Đã tham gia')::int AS participated
        FROM activities a
        LEFT JOIN activity_categories c ON c.id = a.category_id
        LEFT JOIN activity_sessions s ON s.activity_id = a.id
        LEFT JOIN activity_registrations r ON r.session_id = s.id
        GROUP BY a.id, a.name, c.name
        ORDER BY participated DESC, registered DESC
        LIMIT 5
      `),
      pool.query(`
        SELECT s.id, s.name, s.start_time, s.registration_start, s.registration_end, s.status,
          a.id AS activity_id, a.name AS activity_name
        FROM activity_sessions s
        JOIN activities a ON a.id = s.activity_id
        WHERE COALESCE(s.start_time, s.registration_end) >= now()
        ORDER BY COALESCE(s.start_time, s.registration_end) ASC
        LIMIT 5
      `),
    ]);

    const totals = totalsRes.rows[0] || {};
    const eligible = Number(totals.total_registrations || 0) - Number(totals.total_cancelled || 0);
    const completionRate = eligible > 0
      ? Math.round((Number(totals.total_participated || 0) / eligible) * 1000) / 10
      : 0;

    ok(res, {
      totals: { ...totals, completion_rate: completionRate, eligible: Math.max(0, eligible) },
      by_category: categoryRes.rows,
      monthly: monthlyRes.rows,
      top_activities: topRes.rows,
      upcoming_sessions: upcomingRes.rows,
    });
  } catch (err) { fail(res, 500, err.message); }
});

module.exports = router;
