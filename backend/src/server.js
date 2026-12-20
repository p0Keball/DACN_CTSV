// backend/src/server.js
const express = require('express');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();
const pool = require('./config/db'); // File kết nối PostgreSQL Supabase
const supaStorage = require('./services/storage.service');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const XLSX = require('xlsx');
const crypto = require('crypto');

const app = express();

// CORS: chỉ cho origin thật của frontend (Vite dev + origin khai báo khi deploy).
// Trước đây cors() mở "*" nên bất kỳ site lạ nào cũng đọc được dữ liệu SV.
const CORS_ORIGINS = String(process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors({
  origin: (origin, cb) => {
    // Không có Origin (curl/Postman/cùng host) → cho qua; có Origin thì phải nằm trong danh sách.
    if (!origin || CORS_ORIGINS.includes(origin)) return cb(null, true);
    return cb(new Error(`Origin không được phép: ${origin}`));
  },
}));
app.use(express.json());

// === ĐĂNG NHẬP ADMIN (Gói 7: 1 tài khoản duy nhất, không đăng ký) ===
// MỌI /api đều cần Bearer token, chỉ riêng POST /auth/login là mở.
const requireAuth = (req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ success: false, message: 'Phiên đăng nhập hết hạn' });
  }
};
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Bạn không có quyền thực hiện thao tác này (chỉ Quản trị viên)' });
  }
  next();
};
const isValidCronSecret = (headerVal) => {
  const expected = String(process.env.CRON_SECRET || '');
  const received = String(Array.isArray(headerVal) ? headerVal[0] : (headerVal || ''));
  if (!expected || !received) return false;
  const bufA = Buffer.from(received, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};
const ALLOWED_ROLES = ['admin', 'staff'];
app.use('/api', (req, res, next) => {
  // Bỏ "/" cuối (vd "/api/auth/login/") để không rơi nhầm vào requireAuth → 401.
  const pathName = req.path.replace(/\/+$/, '') || '/';
  if (req.method === 'POST' && pathName === '/auth/login') return next();
  if (req.method === 'GET' && pathName === '/google-calendar/callback') return next();
  if (req.method === 'POST' && pathName === '/reminders/run' && isValidCronSecret(req.headers['x-cron-secret'])) {
    return next();
  }
  return requireAuth(req, res, next);
});

// Chặn dò mật khẩu: tối đa 8 lần sai / 15 phút cho mỗi cặp IP + tài khoản.
// Đăng nhập thành công thì xóa bộ đếm. Không cần thêm thư viện.
const LOGIN_MAX_ATTEMPTS = Number(process.env.LOGIN_MAX_ATTEMPTS || 8);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginAttempts = new Map();
const loginKey = (req, username) => `${req.ip || 'unknown'}|${String(username || '').trim().toLowerCase()}`;
const getLoginAttempt = (key) => {
  const rec = loginAttempts.get(key);
  if (!rec) return null;
  if (Date.now() - rec.first > LOGIN_WINDOW_MS) { loginAttempts.delete(key); return null; }
  return rec;
};

app.post('/api/auth/login', async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  if (!username || !password) return res.status(400).json({ success: false, message: 'Thiếu tên đăng nhập hoặc mật khẩu' });
  const key = loginKey(req, username);
  const attempt = getLoginAttempt(key);
  if (attempt && attempt.count >= LOGIN_MAX_ATTEMPTS) {
    const mins = Math.max(1, Math.ceil((LOGIN_WINDOW_MS - (Date.now() - attempt.first)) / 60000));
    return res.status(429).json({ success: false, message: `Sai mật khẩu quá nhiều lần — thử lại sau ${mins} phút` });
  }
  try {
    // So khớp không phân biệt hoa/thường để "Admin" / "admin " vẫn đăng nhập được.
    const result = await pool.query('SELECT * FROM users WHERE lower(username) = lower($1) LIMIT 1', [username]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      const rec = attempt || { count: 0, first: Date.now() };
      rec.count += 1;
      loginAttempts.set(key, rec);
      const left = Math.max(0, LOGIN_MAX_ATTEMPTS - rec.count);
      return res.status(401).json({
        success: false,
        message: left > 0
          ? `Sai tên đăng nhập hoặc mật khẩu (còn ${left} lần thử)`
          : 'Sai tên đăng nhập hoặc mật khẩu quá nhiều lần — tạm khóa 15 phút',
      });
    }
    loginAttempts.delete(key);
    const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '12h' });
    res.json({ success: true, data: { token, username: user.username, role: user.role } });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({ success: true, data: { id: req.user.id, username: req.user.username, role: req.user.role } });
});

// Đổi mật khẩu cho chính tài khoản đang đăng nhập
app.post('/api/auth/change-password', async (req, res) => {
  const currentPassword = String(req.body?.currentPassword ?? '');
  const newPassword = String(req.body?.newPassword ?? '');
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
  }
  try {
    const result = await pool.query('SELECT id, password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
    }
    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
    res.json({ success: true, message: 'Đổi mật khẩu thành công' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

const { encryptSecret, decryptSecret, clearTransporterCache } = require('./services/mail.service');
const gcal = require('./services/googleCalendar.service');

// Lấy cấu hình SMTP cá nhân của 1 user (nếu đã cài), ngược lại trả null để dùng .env
async function getUserSmtpConfig(userId) {
  if (!userId) return null;
  const r = await pool.query('SELECT smtp_user, smtp_pass_enc, smtp_from FROM users WHERE id = $1', [userId]);
  const row = r.rows[0];
  if (!row || !row.smtp_user || !row.smtp_pass_enc) return null;
  const pass = decryptSecret(row.smtp_pass_enc);
  if (!pass) return null;
  return { userId, user: row.smtp_user, pass, from: row.smtp_from || '' };
}

// Lấy đồng thời cấu hình Hybrid cho 1 user: ưu tiên Gmail API (HTTPS 443) + dự phòng SMTP Pool
async function getUserMailConfigs(userId) {
  const smtpConfig = await getUserSmtpConfig(userId);
  let gmailConfig = null;
  if (userId && gcal.getConfig().configured) {
    try {
      const creds = await gcal.getUserCalendarCreds(pool, userId);
      if (creds?.refreshToken && creds?.email) {
        gmailConfig = {
          email: creds.email,
          refreshToken: creds.refreshToken,
          from: smtpConfig?.from || '',
        };
      }
    } catch {
      // Bảng chưa có cột Google Calendar hoặc lỗi đọc -> tự rơi về SMTP
    }
  }
  return { smtpConfig, gmailConfig };
}

// Cấu hình SMTP cá nhân & trạng thái Gmail API của chính user đang đăng nhập
app.get('/api/auth/smtp', async (req, res) => {
  try {
    const r = await pool.query('SELECT smtp_user, smtp_pass_enc, smtp_from FROM users WHERE id = $1', [req.user.id]);
    const row = r.rows[0] || {};
    let gmailEmail = '';
    let gmailConnected = false;
    if (gcal.getConfig().configured) {
      try {
        const creds = await gcal.getUserCalendarCreds(pool, req.user.id);
        if (creds?.refreshToken && creds?.email) {
          gmailConnected = true;
          gmailEmail = creds.email;
        }
      } catch { /* bỏ qua */ }
    }
    res.json({
      success: true,
      data: {
        smtp_user: row.smtp_user || '',
        smtp_from: row.smtp_from || '',
        has_smtp_pass: Boolean(row.smtp_pass_enc),
        fallback_email: process.env.SMTP_USER || '',
        gmail_api_connected: gmailConnected,
        gmail_api_email: gmailEmail,
      },
    });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.put('/api/auth/smtp', async (req, res) => {
  const clear = Boolean(req.body?.clear);
  const smtpUser = String(req.body?.smtp_user ?? '').trim();
  const smtpPass = String(req.body?.smtp_pass ?? '').trim();
  const smtpFrom = String(req.body?.smtp_from ?? '').trim();
  try {
    if (clear || !smtpUser) {
      await pool.query(
        'UPDATE users SET smtp_user = NULL, smtp_pass_enc = NULL, smtp_from = NULL WHERE id = $1',
        [req.user.id]
      );
      clearTransporterCache(req.user.id);
      return res.json({ success: true, message: 'Đã xóa cấu hình SMTP cá nhân (dùng lại mặc định của hệ thống)' });
    }
    const cur = await pool.query('SELECT smtp_pass_enc FROM users WHERE id = $1', [req.user.id]);
    const existingEnc = cur.rows[0]?.smtp_pass_enc || null;
    const nextEnc = smtpPass ? encryptSecret(smtpPass) : existingEnc;
    if (!nextEnc) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập Mật khẩu ứng dụng (App Password) cho Gmail cá nhân' });
    }
    await pool.query(
      'UPDATE users SET smtp_user = $1, smtp_pass_enc = $2, smtp_from = $3 WHERE id = $4',
      [smtpUser, nextEnc, smtpFrom || null, req.user.id]
    );
    clearTransporterCache(req.user.id);
    res.json({ success: true, message: 'Đã lưu cấu hình email gửi cá nhân' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Kiểm tra nhanh cấu hình gửi mail đang lưu: ưu tiên Gmail API (HTTPS 443), fallback SMTP
app.post('/api/auth/smtp/test', async (req, res) => {
  try {
    const { verifySmtp, sendMail, DRY_RUN } = require('./services/mail.service');
    const { smtpConfig, gmailConfig } = await getUserMailConfigs(req.user.id);
    const hasDefaultSmtp = !!(process.env.SMTP_USER && process.env.SMTP_PASS);
    if (!gmailConfig && !smtpConfig && !hasDefaultSmtp) {
      return res.status(400).json({
        success: false,
        message: 'Chưa kết nối Google (Gmail API) và cũng chưa cấu hình SMTP. Hãy kết nối Google ở tab "Google (Calendar & Gmail)" hoặc nhập SMTP trước.',
      });
    }
    const to = String(req.body?.to ?? '').trim() || gmailConfig?.email || smtpConfig?.user || process.env.SMTP_USER;
    if (!gmailConfig) {
      await verifySmtp(smtpConfig);
    }
    const senderEmail = gmailConfig?.email || smtpConfig?.user || process.env.SMTP_USER;
    const modeLabel = gmailConfig ? 'Gmail REST API (HTTPS 443)' : 'Gmail SMTP';
    const result = await sendMail({
      to: [to],
      subject: '[CTSV] Kiểm tra cấu hình email gửi',
      html: `<p>Đây là email kiểm tra cấu hình gửi thư của hệ thống Trợ lý CTSV.</p>
             <p>Phương thức gửi: <strong>${modeLabel}</strong></p>
             <p>Tài khoản gửi: <strong>${senderEmail}</strong></p>
             <p>Thời điểm: ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>`,
      smtpConfig,
      gmailConfig,
    });
    res.json({
      success: true,
      message: DRY_RUN
        ? `Kiểm tra OK qua ${modeLabel} (${senderEmail}). Đang bật MAIL_DRY_RUN nên không gửi mail thật.`
        : `Đã gửi mail kiểm tra tới ${to} qua ${modeLabel}. Mở hộp thư để xác nhận.`,
      data: { to, from: senderEmail, transport: result.transport || (gmailConfig ? 'gmail-api' : 'smtp'), dryRun: !!result.dryRun },
    });
  } catch (err) {
    res.status(err.status || 502).json({ success: false, message: err.message });
  }
});

// === TÍCH HỢP GOOGLE CALENDAR & GMAIL API (OAuth 2.0) ===

const syncCalendarSafe = (taskId, userId) => {
  gcal.syncTaskToCalendar(pool, taskId, userId).catch((err) => {
    console.error(`[gcal] đồng bộ task #${taskId} lỗi:`, err.response?.data?.error?.message || err.message);
  });
};

app.get('/api/google-calendar/status', async (req, res) => {
  try {
    const cfg = gcal.getConfig();
    let creds = null;
    let syncedCount = 0;
    let ruleState = { rules: gcal.DEFAULT_REMINDER_RULES, isCustom: false };
    try {
      creds = await gcal.getUserCalendarCreds(pool, req.user.id);
      const cnt = await pool.query(
        `SELECT COUNT(*) AS n FROM tasks WHERE created_by = $1 AND google_event_id IS NOT NULL`,
        [req.user.id]
      );
      syncedCount = Number(cnt.rows[0]?.n || 0);
    } catch {
      // Bảng chưa chạy migration google-calendar vẫn trả trạng thái an toàn
    }
    try {
      ruleState = await gcal.getUserReminderRules(pool, req.user.id);
    } catch {
      // Cột google_reminder_rules chưa chạy migration -> dùng mặc định
    }
    res.json({
      success: true,
      data: {
        configured: cfg.configured,
        connected: Boolean(creds),
        google_email: creds?.email || '',
        connected_at: creds?.connectedAt || null,
        synced_count: syncedCount,
        redirect_uri: cfg.redirectUri,
        reminder_rules: ruleState.rules,
        has_custom_rules: ruleState.isCustom,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/google-calendar/reminder-rules', async (req, res) => {
  try {
    const reset = req.body?.reset === true;
    const saved = await gcal.saveUserReminderRules(pool, req.user.id, reset ? null : req.body?.rules);
    res.json({
      success: true,
      message: reset
        ? 'Đã khôi phục mốc nhắc mặc định'
        : 'Đã lưu cấu hình mốc nhắc Google Calendar',
      data: {
        reminder_rules: saved.rules,
        has_custom_rules: saved.isCustom,
      },
    });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, message: err.message });
  }
});

app.get('/api/google-calendar/auth-url', (req, res) => {
  try {
    const url = gcal.getAuthUrl(req.user.id);
    res.json({ success: true, data: { url } });
  } catch (err) {
    res.status(err.status || 400).json({ success: false, message: err.message });
  }
});

app.get('/api/google-calendar/callback', async (req, res) => {
  const { frontendUrl } = gcal.getConfig();
  const redirectError = (msg) =>
    res.redirect(`${frontendUrl}/cai-dat?tab=calendar&gcal=error&msg=${encodeURIComponent(msg)}`);

  try {
    if (req.query.error) {
      return redirectError(`Google từ chối cấp quyền: ${req.query.error}`);
    }
    const code = String(req.query.code || '');
    const state = gcal.verifySignedState(String(req.query.state || ''));
    if (!code || !state?.userId) {
      return redirectError('Phiên kết nối Google Calendar không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.');
    }
    const tokens = await gcal.exchangeCodeForTokens(code);
    if (!tokens.refresh_token) {
      // Nếu Google không trả refresh_token lần 2, kiểm tra xem user đã lưu sẵn chưa
      const existing = await gcal.getUserCalendarCreds(pool, state.userId);
      if (!existing?.refreshToken) {
        return redirectError('Google chưa cấp refresh_token — hãy gỡ quyền ứng dụng trong Google Account rồi kết nối lại.');
      }
      const email = tokens.access_token ? await gcal.fetchGoogleEmail(tokens.access_token) : existing.email;
      await gcal.saveUserCalendarTokens(pool, state.userId, { email, refreshToken: existing.refreshToken });
    } else {
      const email = tokens.access_token ? await gcal.fetchGoogleEmail(tokens.access_token) : '';
      await gcal.saveUserCalendarTokens(pool, state.userId, { email, refreshToken: tokens.refresh_token });
    }
    return res.redirect(`${frontendUrl}/cai-dat?tab=calendar&gcal=connected`);
  } catch (err) {
    const msg = err.response?.data?.error_description || err.response?.data?.error || err.message || 'Lỗi kết nối Google Calendar';
    return redirectError(String(msg));
  }
});

app.post('/api/google-calendar/sync-all', async (req, res) => {
  try {
    const cfg = gcal.getConfig();
    if (!cfg.configured) {
      return res.status(400).json({ success: false, message: 'Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ở backend (.env)' });
    }
    const creds = await gcal.getUserCalendarCreds(pool, req.user.id);
    if (!creds) {
      return res.status(400).json({ success: false, message: 'Bạn chưa kết nối Google Calendar' });
    }
    await closeExpiredTasks();
    const tasksRes = await pool.query(
      `SELECT id FROM tasks
       WHERE created_by = $1
         AND deadline IS NOT NULL
         AND (status = 'Đã gửi' OR (status = 'Kết thúc' AND google_event_id IS NOT NULL))
       ORDER BY deadline ASC`,
      [req.user.id]
    );
    let synced = 0;
    let skipped = 0;
    const errors = [];
    for (const row of tasksRes.rows) {
      try {
        const r = await gcal.syncTaskToCalendar(pool, row.id, req.user.id);
        if (r.synced) synced += 1;
        else skipped += 1;
      } catch (e) {
        errors.push({ taskId: row.id, message: e.response?.data?.error?.message || e.message });
      }
    }
    res.json({
      success: true,
      message: `Đã đồng bộ ${synced} công việc lên Google Calendar${errors.length ? ` (${errors.length} lỗi)` : ''}`,
      data: { synced, skipped, errors },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/google-calendar/disconnect', async (req, res) => {
  try {
    await gcal.clearUserCalendarTokens(pool, req.user.id);
    res.json({ success: true, message: 'Đã ngắt kết nối Google Calendar' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// === QUẢN LÝ TÀI KHOẢN & PHÂN QUYỀN (CHỈ ADMIN) ===
app.get('/api/users', requireRole('admin'), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, username, role, created_at FROM users ORDER BY id ASC'
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.post('/api/users', requireRole('admin'), async (req, res) => {
  const username = String(req.body?.username ?? '').trim();
  const password = String(req.body?.password ?? '');
  const role = ALLOWED_ROLES.includes(req.body?.role) ? req.body.role : 'staff';
  if (!username || username.length < 3) {
    return res.status(400).json({ success: false, message: 'Tên đăng nhập phải có ít nhất 3 ký tự' });
  }
  if (password.length < 6) {
    return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 6 ký tự' });
  }
  try {
    const dup = await pool.query('SELECT id FROM users WHERE lower(username) = lower($1)', [username]);
    if (dup.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Tên đăng nhập đã tồn tại' });
    }
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role, created_at',
      [username, hash, role]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.put('/api/users/:id', requireRole('admin'), async (req, res) => {
  const targetId = Number(req.params.id);
  const role = req.body?.role !== undefined ? String(req.body.role) : undefined;
  const password = req.body?.password !== undefined ? String(req.body.password) : '';
  if (role !== undefined && !ALLOWED_ROLES.includes(role)) {
    return res.status(400).json({ success: false, message: `Vai trò chỉ nhận: ${ALLOWED_ROLES.join(', ')}` });
  }
  if (password && password.length < 6) {
    return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
  }
  try {
    const cur = await pool.query('SELECT id, role FROM users WHERE id = $1', [targetId]);
    if (cur.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
    if (cur.rows[0].role === 'admin' && role && role !== 'admin') {
      const admins = await pool.query("SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin'");
      if (admins.rows[0].cnt <= 1) {
        return res.status(400).json({ success: false, message: 'Phải giữ lại ít nhất 1 Quản trị viên trong hệ thống' });
      }
    }
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      await pool.query(
        'UPDATE users SET role = COALESCE($1, role), password_hash = $2 WHERE id = $3',
        [role || null, hash, targetId]
      );
    } else if (role) {
      await pool.query('UPDATE users SET role = $1 WHERE id = $2', [role, targetId]);
    }
    const updated = await pool.query('SELECT id, username, role, created_at FROM users WHERE id = $1', [targetId]);
    res.json({ success: true, data: updated.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/users/:id', requireRole('admin'), async (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === Number(req.user.id)) {
    return res.status(400).json({ success: false, message: 'Không thể tự xóa tài khoản đang đăng nhập' });
  }
  try {
    const cur = await pool.query('SELECT id, role FROM users WHERE id = $1', [targetId]);
    if (cur.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
    if (cur.rows[0].role === 'admin') {
      const admins = await pool.query("SELECT COUNT(*)::int AS cnt FROM users WHERE role = 'admin'");
      if (admins.rows[0].cnt <= 1) {
        return res.status(400).json({ success: false, message: 'Không thể xóa Quản trị viên cuối cùng' });
      }
    }
    await pool.query('DELETE FROM users WHERE id = $1', [targetId]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Tạo thư mục 'uploads' nếu chưa tồn tại để chứa file PDF/Word
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Cấu hình Multer để đổi tên file tránh trùng lặp
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Buffer.from(file.originalname, 'latin1').toString('utf8'))
});
// Chặn file quá to / sai loại ngay từ upload (đỡ sập server vì 1 file phim)
const ALLOWED_UPLOAD = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv|jpg|jpeg|png|gif|zip|rar)$/i;
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
  fileFilter: (req, file, cb) => {
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    if (ALLOWED_UPLOAD.test(name)) return cb(null, true);
    cb(new Error('Chỉ nhận file PDF/Office/ảnh/zip dưới 20MB'));
  },
});

// Mở public thư mục uploads để Frontend có thể click vào xem/tải file
app.use('/uploads', express.static(uploadDir));

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
// MIME của .xlsx/.docx/.pptx dài 65–73 ký tự. Cột file_type cũ là VARCHAR(50) nên
// chèn thẳng sẽ lỗi "value too long" (từng làm mất 2 file .xlsx khi tạo từ eOffice).
// Cắt an toàn 50 ký tự để chạy được cả trước khi chạy migration ALTER ... TYPE TEXT.
const safeFileType = (mime, fileName) => {
  const raw = String(mime || '').split(';')[0].trim().toLowerCase();
  const val = raw || String(String(fileName || '').split('.').pop() || 'file').toLowerCase();
  return val.slice(0, 50);
};
// Tên file vật lý từ URL đính kèm (chấp nhận cả raw space lẫn %20)
const storedNameOf = (url) => {
  try { return decodeURIComponent(String(url || '').split('/').pop() || ''); }
  catch { return String(url || '').split('/').pop() || ''; }
};
const isLocalUpload = (url) => String(url || '').includes('/uploads/');
// file_url lưu TƯƠNG ĐỐI (/uploads/...) để đổi domain/port không chết link.
// Chỉ khi đưa vào email mới ghép host hiện tại thành URL tuyệt đối.
const absoluteFileUrl = (req, url) => {
  const u = String(url || '');
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return u.startsWith('/') ? `${req.protocol}://${req.get('host')}${u}` : u;
};
// Xóa file trên Supabase Storage / đĩa nếu không còn dòng task_attachments nào trỏ tới
const unlinkIfOrphan = async (fileUrl, excludeAttachmentId) => {
  if (supaStorage.isStorageUrl(fileUrl)) {
    const res = await pool.query(
      'SELECT COUNT(*) AS n FROM task_attachments WHERE id != $1 AND file_url = $2',
      [excludeAttachmentId, fileUrl]
    );
    if (Number(res.rows[0].n) > 0) return false;
    return supaStorage.removeObject(fileUrl);
  }
  if (!isLocalUpload(fileUrl)) return false;
  const name = storedNameOf(fileUrl);
  if (!name) return false;
  const res = await pool.query(
    `SELECT COUNT(*) AS n FROM task_attachments
     WHERE id != $1 AND (file_url = $2 OR file_url LIKE $3 OR file_url LIKE $4)`,
    [excludeAttachmentId, fileUrl, `%/uploads/${encodeURIComponent(name)}`, `%/uploads/${name}`]
  );
  if (Number(res.rows[0].n) > 0) return false;
  try { fs.unlinkSync(path.join(uploadDir, name)); return true; }
  catch { return false; }
};
// Đánh dấu file còn tồn tại hay không để UI cảnh báo, thay vì để người dùng bấm ra 404.
const withFileHealth = (rows) => rows.map((r) => {
  if (supaStorage.isStorageUrl(r.file_url) || !isLocalUpload(r.file_url)) {
    return { ...r, file_exists: true };
  }
  const name = storedNameOf(r.file_url);
  return { ...r, file_exists: !!name && fs.existsSync(path.join(uploadDir, name)) };
});
// Tìm file cùng nội dung đã lưu (ưu tiên URL Supabase Storage khi Storage đã bật)
const findByHash = async (hash) => {
  if (!hash) return null;
  const res = await pool.query('SELECT file_url FROM task_attachments WHERE file_hash = $1 ORDER BY id', [hash]);
  if (supaStorage.isStorageConfigured()) {
    const remote = res.rows.find((r) => supaStorage.isStorageUrl(r.file_url));
    return remote ? remote.file_url : null;
  }
  return res.rows[0]?.file_url || null;
};
// Lưu buffer file đính kèm (lên Supabase Storage nếu đã cấu hình, không thì lưu local uploads/)
const storeAttachmentBuffer = async ({ buffer, fileName, contentType, hash, localFilename }) => {
  const existingUrl = await findByHash(hash);
  if (existingUrl) {
    return { fileUrl: existingUrl, deduped: true, wroteNewLocal: false };
  }
  if (supaStorage.isStorageConfigured()) {
    const fileUrl = await supaStorage.uploadBuffer({ buffer, fileName, contentType, hash });
    return { fileUrl, deduped: false, wroteNewLocal: false };
  }
  if (localFilename) {
    return { fileUrl: `/uploads/${encodeURIComponent(localFilename)}`, deduped: false, wroteNewLocal: true };
  }
  const safeName = `${Date.now()}-${fileName}`;
  fs.writeFileSync(path.join(uploadDir, safeName), buffer);
  return { fileUrl: `/uploads/${encodeURIComponent(safeName)}`, deduped: false, wroteNewLocal: true };
};
// Đọc Buffer file đính kèm từ local uploads/ hoặc tải từ Supabase Storage (dùng chung cho gửi mail & AI)
const loadAttachmentBuffer = async (att) => {
  if (isLocalUpload(att.file_url)) {
    const name = storedNameOf(att.file_url);
    const full = name ? path.join(uploadDir, name) : '';
    if (full && fs.existsSync(full)) return fs.readFileSync(full);
    return null;
  }
  if (supaStorage.isStorageUrl(att.file_url)) {
    try {
      return await supaStorage.downloadBuffer(att.file_url);
    } catch (e) {
      console.error('[storage] tải file lỗi:', att.file_name, e.message);
      return null;
    }
  }
  return null;
};

// API đồng bộ sinh viên từ DLU Proxy
app.post('/api/students/sync', async (req, res) => {
  const { classId } = req.body;

  if (!classId || classId === 'all') {
    return res.status(400).json({ success: false, message: 'Vui lòng chọn một mã lớp cụ thể.' });
  }

  // 1. In ra Terminal để kiểm tra xem Backend đã đọc được API Key chưa

  try {
    const response = await axios.post(
      'https://quan-ly-dao-tao-api.nguyentronghieu.io.vn/api/v1/LayDanhSachSinhVienTheoLop',
      { Id: classId }, // Payload truyền lên
      {
        headers: {
          'X-API-KEY': process.env.DLU_API_KEY,
          'Content-Type': 'application/json'
        }
      }
    );

    const students = response.data.body || [];

    if (students.length === 0) {
      return res.json({ success: true, message: 'Không có dữ liệu sinh viên cho lớp này.', data: [] });
    }

    await pool.query(
      `INSERT INTO classes (class_code, class_name) VALUES ($1, $2) ON CONFLICT (class_code) DO NOTHING`,
      [classId, `Lớp ${classId}`]
    );

    // CTĐT là dữ liệu học vụ do DLU làm chuẩn: chỉ chuẩn hoá (trim + IN HOA),
    // không chặn mã lạ — chỉ cảnh báo để biết Khoa vừa mở chương trình mới.
    const normalizeProgram = (code) => {
      const value = String(code ?? '').trim().toUpperCase();
      return value || null;
    };
    const knownPrograms = new Set(
      (await pool.query('SELECT DISTINCT study_program_id FROM students WHERE study_program_id IS NOT NULL'))
        .rows.map(row => row.study_program_id)
    );
    const incomingPrograms = new Set(students.map(s => normalizeProgram(s.StudyProgramID)).filter(Boolean));
    const newPrograms = [...incomingPrograms].filter(code => !knownPrograms.has(code));
    if (newPrograms.length > 0) {
      console.warn(`⚠️ Mã CTĐT mới từ DLU (chưa từng có trong DB): ${newPrograms.join(', ')}`);
    }

    const queries = students.map(student => {
      const query = `
        INSERT INTO students (
          student_id, first_name, last_name, class_id, birth_day, gender, 
          role_id, birth_place, permanent_residence, study_program_id, is_in_class
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (student_id) 
        DO UPDATE SET 
          first_name = EXCLUDED.first_name,
          last_name = EXCLUDED.last_name,
          class_id = EXCLUDED.class_id,
          birth_day = EXCLUDED.birth_day,
          gender = EXCLUDED.gender,
          role_id = EXCLUDED.role_id,
          birth_place = EXCLUDED.birth_place,
          permanent_residence = EXCLUDED.permanent_residence,
          -- DLU trả null thì giữ mã cũ, tránh sync xoá mất CTĐT đang có
          study_program_id = COALESCE(EXCLUDED.study_program_id, students.study_program_id),
          is_in_class = EXCLUDED.is_in_class,
          updated_at = CURRENT_TIMESTAMP;
      `;
      const values = [
        student.StudentID,
        student.FirstName,
        student.LastName,
        student.ClassStudentID,
        student.BirthDay,
        student.Gender,
        student.ClassRoleID,
        student.BirthPlace,
        student.PermanentResidence,
        normalizeProgram(student.StudyProgramID),
        student.IsInClass
      ];
      return pool.query(query, values);
    });

    // Chờ tất cả các lệnh INSERT hoàn tất
    await Promise.all(queries);

    console.log(`✅ Đã lưu/cập nhật thành công ${students.length} sinh viên lớp ${classId} vào Database!`);
    res.json({ success: true, data: students });
    
  } catch (err) {
    const errorDetails = err.response?.data || err.message;
    console.error("❌ Lỗi đồng bộ Database:", errorDetails);
    res.status(500).json({ success: false, message: 'Lỗi khi lưu dữ liệu vào hệ thống', details: errorDetails });
  }
});

// Tự đóng công việc đã gửi khi đã quá deadline: Đã gửi → Kết thúc.
// Nháp không bị đóng (chưa gửi thì chưa coi là xong). Idempotent — gọi nhiều lần vô hại.
async function closeExpiredTasks() {
  try {
    await pool.query(
      `UPDATE tasks SET status = 'Kết thúc', updated_at = CURRENT_TIMESTAMP
       WHERE status = 'Đã gửi'
         AND deadline IS NOT NULL
         AND deadline < CURRENT_TIMESTAMP`
    );
  } catch (err) {
    console.error('[auto-close] lỗi:', err.message);
  }
}

// 2. API lấy thống kê tổng quan số lượng công việc (riêng theo tài khoản đang đăng nhập)
// 3 trạng thái: Nháp / Đã gửi / Kết thúc. "Quá hạn" không còn là trạng thái.
app.get('/api/tasks/stats', async (req, res) => {
  try {
    await closeExpiredTasks();
    const query = `
      SELECT
        COUNT(*) FILTER (WHERE status = 'Đã gửi') AS processing,
        COUNT(*) FILTER (
          WHERE status = 'Đã gửi'
            AND deadline IS NOT NULL
            AND deadline >= CURRENT_TIMESTAMP
            AND deadline <= CURRENT_TIMESTAMP + INTERVAL '3 days'
        ) AS pending,
        COUNT(*) FILTER (WHERE status = 'Kết thúc') AS completed
      FROM tasks
      WHERE created_by = $1;
    `;
    const result = await pool.query(query, [req.user.id]);
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 1. API Lấy danh sách sinh viên từ Database (để load khi F5)
app.get('/api/students', async (req, res) => {
  try {
    // Dùng AS để đổi tên cột DB (snake_case) sang định dạng Frontend đang dùng (PascalCase)
    const query = `
      SELECT 
        student_id AS "StudentID", 
        first_name AS "FirstName", 
        last_name AS "LastName", 
        class_id AS "ClassStudentID", 
        birth_day AS "BirthDay", 
        gender AS "Gender", 
        role_id AS "ClassRoleID", 
        birth_place AS "BirthPlace", 
        permanent_residence AS "PermanentResidence", 
        study_program_id AS "StudyProgramID", 
        is_in_class AS "IsInClass",
        email AS "Email", 
        phone AS "Phone"
      FROM students
      ORDER BY class_id, student_id;
    `;
    const result = await pool.query(query);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error("❌ Lỗi lấy danh sách sinh viên:", err.message);
    res.status(500).json({ success: false, message: 'Lỗi server khi lấy dữ liệu sinh viên' });
  }
});

// --- API QUẢN LÝ GIẢNG VIÊN ---
app.get('/api/teachers', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM teachers ORDER BY id DESC');
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/teachers', async (req, res) => {
  const { full_name, email, phone, department } = req.body;
  try {
    // GV từng bị "gỡ khỏi danh bạ" (cùng tên, email đang NULL) → khôi phục lại thay vì tạo trùng
    const restore = await pool.query(
      'SELECT id FROM teachers WHERE lower(full_name) = lower($1) AND email IS NULL LIMIT 1',
      [full_name]
    );
    if (restore.rowCount > 0) {
      await pool.query(
        'UPDATE teachers SET email = $1, phone = COALESCE($2, phone), department = COALESCE($3, department) WHERE id = $4',
        [email, phone || null, department || null, restore.rows[0].id]
      );
      return res.json({ success: true, data: { id: restore.rows[0].id, restored: true } });
    }
    const result = await pool.query(
      `INSERT INTO teachers (full_name, email, phone, department)
       VALUES ($1, $2, $3, COALESCE(NULLIF($4, ''), 'Khoa Công nghệ Thông tin')) RETURNING *`,
      [full_name, email, phone, department || null]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// --- API QUẢN LÝ LỚP & PHÂN CÔNG GVCN ---
app.get('/api/classes', async (req, res) => {
  try {
    const query = `
      SELECT c.class_code, c.class_name, c.teacher_id, c.email,
             t.full_name AS teacher_name, t.email AS teacher_email, t.phone AS teacher_phone
      FROM classes c
      LEFT JOIN teachers t ON c.teacher_id = t.id
      ORDER BY c.class_code
    `;
    const result = await pool.query(query);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.put('/api/classes/:class_code/assign', async (req, res) => {
  const { class_code } = req.params;
  const { teacher_id } = req.body;
  try {
    await pool.query('UPDATE classes SET teacher_id = $1 WHERE class_code = $2', [teacher_id, class_code]);
    res.json({ success: true, message: 'Phân công thành công' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// === CRUD GIẢNG VIÊN ===
app.put('/api/teachers/:id', async (req, res) => {
  try {
    await pool.query(
      'UPDATE teachers SET full_name=$1, email=$2, phone=$3, department=COALESCE(NULLIF($4, \'\'), department) WHERE id=$5',
      [req.body.full_name, req.body.email, req.body.phone, req.body.department || null, req.params.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
app.delete('/api/teachers/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM teachers WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
// "Gỡ khỏi danh bạ" = chỉ xoá hòm thư, giữ nguyên GV + phân công GVCN
app.delete('/api/teachers/:id/email', async (req, res) => {
  try {
    await pool.query('UPDATE teachers SET email = NULL WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === CRUD LỚP HỌC ===
app.post('/api/classes', async (req, res) => {
  try {
    // Upsert: lớp đã tồn tại (vd lớp đồng bộ chưa có mail) thì chỉ cập nhật email, không tạo trùng
    await pool.query(
      `INSERT INTO classes (class_code, class_name, email) VALUES ($1, $2, $3)
       ON CONFLICT (class_code) DO UPDATE SET email = EXCLUDED.email`,
      [req.body.class_code, req.body.class_name || `Lớp ${req.body.class_code}`, req.body.email || null]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
app.put('/api/classes/:class_code', async (req, res) => {
  try {
    // COALESCE để caller cũ (chỉ gửi class_name) không xóa mất email
    await pool.query(
      'UPDATE classes SET class_name = COALESCE($1, class_name), email = COALESCE($2, email) WHERE class_code = $3',
      [req.body.class_name || null, req.body.email || null, req.params.class_code]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
app.delete('/api/classes/:class_code', async (req, res) => {
  try {
    await pool.query('DELETE FROM classes WHERE class_code=$1', [req.params.class_code]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
// "Gỡ khỏi danh bạ" = chỉ xoá hòm thư lớp, giữ nguyên lớp + sinh viên (tránh cascade xoá SV)
app.delete('/api/classes/:class_code/email', async (req, res) => {
  try {
    await pool.query('UPDATE classes SET email = NULL WHERE class_code = $1', [req.params.class_code]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === CRUD SINH VIÊN (Thủ công) ===
app.post('/api/students', async (req, res) => {
  const { StudentID, FirstName, LastName, ClassStudentID, BirthDay, Gender, ClassRoleID, Email, Phone } = req.body;
  try {
    await pool.query(
      `INSERT INTO students (student_id, first_name, last_name, class_id, birth_day, gender, role_id, email, phone) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [StudentID, FirstName, LastName, ClassStudentID, BirthDay, Gender, ClassRoleID || 0, Email || null, Phone || null]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
app.put('/api/students/:id', async (req, res) => {
  // Chỉ sửa dữ liệu website CTSV sở hữu (họ tên, liên hệ...). CTĐT/nơi sinh/thường trú
  // là dữ liệu học vụ — đồng bộ từ DLU, không cho ghi đè ở đây.
  const { FirstName, LastName, ClassStudentID, BirthDay, Gender, ClassRoleID, Email, Phone } = req.body;
  try {
    await pool.query(
      `UPDATE students SET first_name=$1, last_name=$2, class_id=$3, birth_day=$4, gender=$5, role_id=$6, email=$7, phone=$8 WHERE student_id=$9`,
      [FirstName, LastName, ClassStudentID, BirthDay, Gender, ClassRoleID || 0, Email || null, Phone || null, req.params.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
app.delete('/api/students/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM students WHERE student_id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === CRUD CÔNG VIỆC (TASKS) — mỗi tài khoản quản lý danh sách công việc riêng ===
// Mới soạn lên đầu (created_at DESC). Lọc cộng dồn: ?search= (tiêu đề),
// ?month=YYYY-MM (lọc việc Đã gửi & Kết thúc trong tháng), ?task_type=ThongBaoDon|ChienDichPhanCong, ?assigned=1|0, ?status=, ?priority=, ?semester=, ?source=.
app.get('/api/tasks', async (req, res) => {
  try {
    await closeExpiredTasks();
    const { search, month, task_type, assigned, status, priority, semester, source } = req.query;
    const conds = ['t.created_by = $1'];
    const params = [req.user.id];
    if (search) { params.push(`%${search}%`); conds.push(`t.title ILIKE $${params.length}`); }
    if (month) {
      params.push(month);
      conds.push(`t.status IN ('Đã gửi', 'Kết thúc') AND to_char(COALESCE(t.deadline, t.updated_at, t.created_at), 'YYYY-MM') = $${params.length}`);
    }
    if (task_type === 'ChienDichPhanCong') conds.push(`t.task_type = 'ChienDichPhanCong'`);
    else if (task_type === 'ThongBaoDon') conds.push(`(t.task_type = 'ThongBaoDon' OR t.task_type IS NULL)`);
    if (assigned === '1') conds.push(`EXISTS (SELECT 1 FROM task_assignments ta WHERE ta.task_id = t.id)`);
    else if (assigned === '0') conds.push(`NOT EXISTS (SELECT 1 FROM task_assignments ta WHERE ta.task_id = t.id)`);
    if (status) { params.push(status); conds.push(`t.status = $${params.length}`); }
    if (priority) { params.push(priority); conds.push(`t.priority = $${params.length}`); }
    if (semester) { params.push(semester); conds.push(`t.semester = $${params.length}`); }
    if (source) { params.push(source); conds.push(`t.source = $${params.length}`); }
    const result = await pool.query(
      `SELECT t.* FROM tasks t WHERE ${conds.join(' AND ')} ORDER BY t.created_at DESC, t.id DESC`,
      params
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Lấy 1 công việc (chỉ chủ sở hữu)
app.get('/api/tasks/:id', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM tasks WHERE id = $1 AND created_by = $2', [req.params.id, req.user.id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy công việc' });
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.post('/api/tasks', async (req, res) => {
  const { title, content, deadline, priority, status, source, semester, task_type, ref_doc_number, ref_issue_date, remind_before_days } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO tasks (title, content, deadline, priority, status, source, semester, task_type, ref_doc_number, ref_issue_date, remind_before_days, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [title, content, deadline, priority || 'Bình thường', status || 'Nháp', source || 'Thủ công', semester, task_type || 'ThongBaoDon', ref_doc_number || null, ref_issue_date || null, remind_before_days ?? 0, req.user.id]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.put('/api/tasks/:id', async (req, res) => {
  const { title, content, deadline, priority, status, source, semester, task_type, ref_doc_number, ref_issue_date, remind_before_days } = req.body;
  try {
    const upd = await pool.query(
      `UPDATE tasks SET title=$1, content=$2, deadline=$3, priority=$4, status=$5, source=$6, semester=$7,
        task_type=COALESCE($8, task_type), ref_doc_number=$9, ref_issue_date=$10,
        remind_before_days=COALESCE($11, remind_before_days), updated_at=CURRENT_TIMESTAMP WHERE id=$12 AND created_by=$13`,
      [title, content, deadline, priority, status, source, semester, task_type || null, ref_doc_number || null, ref_issue_date || null, remind_before_days ?? null, req.params.id, req.user.id]
    );
    if ((upd.rowCount ?? 0) === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy công việc' });
    syncCalendarSafe(req.params.id, req.user.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Đổi nhanh trạng thái (Kết thúc / Mở lại) — chỉ nhận 3 trạng thái hợp lệ
app.put('/api/tasks/:id/status', async (req, res) => {
  const allowed = ['Nháp', 'Đã gửi', 'Kết thúc'];
  const { status } = req.body;
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ' });
  }
  try {
    const cur = await pool.query('SELECT status FROM tasks WHERE id = $1 AND created_by = $2', [req.params.id, req.user.id]);
    if (cur.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy công việc' });
    if (cur.rows[0].status === 'Nháp' && status === 'Kết thúc') {
      return res.status(400).json({ success: false, message: 'Công việc đang ở trạng thái Nháp (chưa gửi), không thể đánh dấu Kết thúc' });
    }
    await pool.query('UPDATE tasks SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND created_by = $3', [status, req.params.id, req.user.id]);
    syncCalendarSafe(req.params.id, req.user.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/tasks/:id', async (req, res) => {
  try {
    const own = await pool.query('SELECT id, google_event_id FROM tasks WHERE id = $1 AND created_by = $2', [req.params.id, req.user.id]);
    if (own.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy công việc' });
    const gEventId = own.rows[0].google_event_id;
    const atts = await pool.query('SELECT id, file_url FROM task_attachments WHERE task_id = $1', [req.params.id]);
    await pool.query('DELETE FROM tasks WHERE id=$1 AND created_by=$2', [req.params.id, req.user.id]);
    for (const a of atts.rows) await unlinkIfOrphan(a.file_url, a.id); // xóa file đĩa mồ côi theo
    if (gEventId) {
      gcal.deleteCalendarEvent(pool, req.user.id, gEventId).catch((e) => {
        console.error(`[gcal] xóa event #${gEventId} lỗi:`, e.message);
      });
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === QUẢN LÝ TẬP TIN ĐÍNH KÈM (TASK ATTACHMENTS) ===
// 1. Lấy danh sách file đính kèm của 1 công việc
app.get('/api/tasks/:taskId/attachments', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM task_attachments WHERE task_id = $1', [req.params.taskId]);
    res.json({ success: true, data: withFileHealth(result.rows) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 2. Lưu Link Google Docs / Trang tính
// Idempotent: retry sau lỗi mạng không chèn trùng cùng 1 link vào cùng task.
app.post('/api/tasks/:taskId/attachments/link', async (req, res) => {
  const fileUrl = String(req.body.file_url || '').trim();
  if (!fileUrl) return res.status(400).json({ success: false, message: 'Thiếu link tài liệu' });
  try {
    const existing = await pool.query(
      `SELECT * FROM task_attachments
       WHERE task_id = $1 AND file_type = 'link' AND file_url = $2
       ORDER BY id LIMIT 1`,
      [req.params.taskId, fileUrl]
    );
    if (existing.rows[0]) {
      return res.json({ success: true, data: existing.rows[0], existed: true });
    }
    const result = await pool.query(
      'INSERT INTO task_attachments (task_id, file_name, file_url, file_type) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.params.taskId, 'Đường dẫn Tài liệu / Trang tính (Google Drive)', fileUrl, 'link']
    );
    res.json({ success: true, data: result.rows[0], existed: false });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 3. Upload File (PDF, Word, Excel...) lên Supabase Storage (hoặc local khi chưa cấu hình).
// Trùng nội dung (SHA-256) thì tái dùng file cũ; trùng trong cùng task thì trả dòng sẵn có.
app.post('/api/tasks/:taskId/attachments/file', upload.array('files'), async (req, res) => {
  try {
    const taskId = req.params.taskId;
    const attachments = [];
    let deduped = 0;

    for (const file of req.files) {
      const displayName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const buffer = fs.readFileSync(file.path);
      const hash = sha256(buffer);
      let keepLocalTemp = false;

      try {
        const sameTask = await pool.query(
          'SELECT * FROM task_attachments WHERE task_id = $1 AND file_hash = $2 ORDER BY id LIMIT 1',
          [taskId, hash]
        );
        if (sameTask.rows[0]) {
          attachments.push({ ...sameTask.rows[0], file_exists: true });
          deduped += 1;
          continue;
        }

        const stored = await storeAttachmentBuffer({
          buffer,
          fileName: displayName,
          contentType: file.mimetype,
          hash,
          localFilename: file.filename,
        });
        keepLocalTemp = stored.wroteNewLocal;
        if (stored.deduped) deduped += 1;

        const result = await pool.query(
          'INSERT INTO task_attachments (task_id, file_name, file_url, file_size, file_type, file_hash) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
          [taskId, displayName, stored.fileUrl, file.size.toString(), safeFileType(file.mimetype, displayName), hash]
        );
        attachments.push({ ...result.rows[0], file_exists: true });
      } finally {
        if (!keepLocalTemp) {
          try { fs.unlinkSync(file.path); } catch { /* bỏ qua */ }
        }
      }
    }
    res.json({ success: true, data: attachments, deduped });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 4. Xóa file đính kèm (xóa luôn file đĩa nếu thành mồ côi)
app.delete('/api/attachments/:id', async (req, res) => {
  try {
    const cur = await pool.query('SELECT file_url FROM task_attachments WHERE id = $1', [req.params.id]);
    await pool.query('DELETE FROM task_attachments WHERE id = $1', [req.params.id]);
    if (cur.rows[0]) await unlinkIfOrphan(cur.rows[0].file_url, req.params.id);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === NGƯỜI NHẬN EMAIL THẬT (§3.1: khác "Nơi nhận" của eOffice) ===
// task_recipients.kind: 'to' (mặc định) | 'cc' — cụm Cc ban lãnh đạo
app.get('/api/tasks/:taskId/recipients', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM task_recipients WHERE task_id = $1 ORDER BY id', [req.params.taskId]);
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.post('/api/tasks/:taskId/recipients', async (req, res) => {
  const { recipient_email, recipient_name, recipient_group, kind } = req.body;
  if (!recipient_email) return res.status(400).json({ success: false, message: 'Thiếu email người nhận' });
  try {
    const result = await pool.query(
      'INSERT INTO task_recipients (task_id, recipient_email, recipient_name, recipient_group, kind) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [req.params.taskId, recipient_email, recipient_name || null, recipient_group || null, kind === 'cc' ? 'cc' : 'to']
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/recipients/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM task_recipients WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === DANH BẠ CC (ban lãnh đạo — nguồn cụm Cc, sửa trong popup Danh bạ) ===
app.get('/api/cc-contacts', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM cc_contacts ORDER BY id');
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.post('/api/cc-contacts', async (req, res) => {
  const { name, email } = req.body;
  if (!name || !email || !email.includes('@')) return res.status(400).json({ success: false, message: 'Thiếu tên hoặc email hợp lệ' });
  try {
    const result = await pool.query(
      'INSERT INTO cc_contacts (name, email) VALUES ($1, $2) RETURNING *',
      [name, email]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.put('/api/cc-contacts/:id', async (req, res) => {
  try {
    await pool.query(
      'UPDATE cc_contacts SET name = COALESCE($1, name), email = COALESCE($2, email) WHERE id = $3',
      [req.body.name || null, req.body.email || null, req.params.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/cc-contacts/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM cc_contacts WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === LỊCH SỬ GỬI (§3.1 LichSuGui — dùng bảng email_reminders) ===
app.get('/api/tasks/:taskId/history', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM email_reminders WHERE task_id = $1 ORDER BY created_at DESC', [req.params.taskId]);
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Ghi hàng loạt lịch sử gửi/nhắc vào email_reminders bằng 1 câu SQL (UNNEST) thay vì lặp N lượt query
async function bulkInsertEmailReminders(taskId, recipients, subject, bodyContent, sendType) {
  if (!Array.isArray(recipients) || recipients.length === 0) return [];
  const emails = recipients.map((r) => r.recipient_email);
  const types = recipients.map((r) => r.recipient_group || 'GVCN');
  const kinds = recipients.map((r) => r.kind || 'to');
  const result = await pool.query(
    `INSERT INTO email_reminders
       (task_id, recipient_email, recipient_type, subject, body_content, send_type, kind, scheduled_at, sent_at, status)
     SELECT $1, e, t, $2, $3, $4, k, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'Đã gửi'
     FROM UNNEST($5::text[], $6::text[], $7::text[]) AS u(e, t, k)
     RETURNING *`,
    [taskId, subject, bodyContent || '', sendType, emails, types, kinds]
  );
  return result.rows;
}

// Xem trạng thái hàng đợi gửi mail (chỉ kiểm tra nội bộ, cần đăng nhập)
app.get('/api/mail/queue-stats', (req, res) => {
  const { mailQueue } = require('./services/mail.service');
  res.json({ success: true, data: mailQueue.getStats() });
});

// === GỬI EMAIL SMTP (To/Cc tách theo kind, chạy qua MailQueue + SMTP Pool) ===
app.post('/api/tasks/:taskId/send', async (req, res) => {
  try {
    const taskId = req.params.taskId;
    const taskRes = await pool.query('SELECT * FROM tasks WHERE id = $1 AND created_by = $2', [taskId, req.user.id]);
    if (taskRes.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy công việc' });
    const task = taskRes.rows[0];
    if (task.task_type === 'ChienDichPhanCong' && !task.deadline) {
      return res.status(400).json({ success: false, message: 'Chiến dịch phân công bắt buộc phải có hạn chót (deadline) trước khi gửi.' });
    }
    const recipRes = await pool.query('SELECT * FROM task_recipients WHERE task_id = $1', [taskId]);
    if (recipRes.rows.length === 0) return res.status(400).json({ success: false, message: 'Chưa có người nhận nào. Hãy thêm người nhận trước khi gửi.' });

    const sendType = req.body.send_type || 'Gửi lần đầu';
    const includeAssignments = req.body.include_assignments !== false; // mặc định bật
    const toList = recipRes.rows.filter(r => (r.kind || 'to') !== 'cc').map(r => r.recipient_email);
    const ccList = recipRes.rows.filter(r => r.kind === 'cc').map(r => r.recipient_email);

    // Chèn bảng phân công vào TRƯỚC đoạn kết (Kính mong/Kính nhờ/Trân trọng cảm ơn)
    // để bảng không nằm sau lời kết. Không tìm thấy mốc → nối cuối như cũ.
    const insertBeforeClosing = (html, block) => {
      const markers = ['Kính mong', 'Kính nhờ', 'Trân trọng cảm ơn', 'Trân trọng.'];
      for (const marker of markers) {
        let idx = -1;
        let from = 0;
        while (true) {
          const found = html.indexOf(marker, from);
          if (found === -1) break;
          idx = found;
          from = found + marker.length;
        }
        if (idx === -1) continue;
        const pStart = html.lastIndexOf('<p', idx);
        if (pStart !== -1) {
          const tagEnd = html.indexOf('>', pStart);
          const lastClose = html.lastIndexOf('</p>', idx);
          if (tagEnd !== -1 && tagEnd < idx && lastClose < pStart) {
            return html.slice(0, pStart) + block + '\n' + html.slice(pStart);
          }
        }
        return html.slice(0, idx) + block + '\n' + html.slice(idx);
      }
      return html + block;
    };

    const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const attRes = await pool.query('SELECT * FROM task_attachments WHERE task_id = $1 ORDER BY id', [taskId]);
    const assignRows = includeAssignments
      ? (await pool.query(
          `SELECT ta.student_id, s.first_name, s.last_name,
                  COALESCE(NULLIF(ta.class_code, ''), s.class_id) AS class_code
           FROM task_assignments ta
           LEFT JOIN students s ON s.student_id = ta.student_id
           WHERE ta.task_id = $1
           ORDER BY class_code, s.first_name, s.last_name, ta.student_id`,
          [taskId]
        )).rows
      : [];

    const { smtpConfig, gmailConfig } = await getUserMailConfigs(req.user.id);
    const { mailQueue, sendMailNow } = require('./services/mail.service');

    // Đưa bước nạp buffer file + dựng Excel + gửi SMTP vào MailQueue để tại 1 thời điểm
    // chỉ có tối đa MAIL_QUEUE_CONCURRENCY (mặc định 2) yêu cầu giữ file trong RAM.
    let sendSummary;
    try {
      sendSummary = await mailQueue.enqueue(async () => {
        const MAX_ATTACH = 25 * 1024 * 1024; // Gmail chặn email > 25MB (tính cả file Excel phân công)
        const mailAttachments = [];
        const linkItems = [];
        const skippedFiles = [];
        const overflowLinks = [];
        let attachBytes = 0;
        let mailHtml = task.content || '';

        // Bảng phân công SV (checkbox "Kèm bảng phân công" — mặc định bật).
        // ≤ 50 dòng: chỉ chèn bảng; > 50: chèn 50 dòng đầu + "… và N SV khác" + đính kèm Excel đầy đủ.
        if (assignRows.length > 0) {
          const CAP = 50;
          const shown = assignRows.slice(0, CAP);
          const hidden = assignRows.length - shown.length;
          const fullName = (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim();
          const bodyRows = shown
            .map(r => `<tr><td>${escHtml(r.student_id)}</td><td>${escHtml(fullName(r))}</td><td>${escHtml(r.class_code || '')}</td></tr>`)
            .join('');
          const tableHtml = `\n<p><strong>Các sinh viên được phân công (${assignRows.length}):</strong></p>
<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:13px;min-width:360px">
<thead><tr style="background:#f0f0f0"><th align="left">MSSV</th><th align="left">Họ tên</th><th align="left">Lớp</th></tr></thead>
<tbody>${bodyRows}</tbody>
</table>`;
          mailHtml = insertBeforeClosing(mailHtml, tableHtml);
          if (hidden > 0) {
            const note = `\n<p>… và ${hidden} sinh viên khác (xem file Excel đính kèm).</p>`;
            mailHtml = insertBeforeClosing(mailHtml, note);
            const data = assignRows.map(r => ({
              'MSSV': r.student_id,
              'Họ tên': fullName(r),
              'Lớp': r.class_code || '',
            }));
            const ws = XLSX.utils.json_to_sheet(data);
            ws['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 16 }];
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'PhanCong');
            const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
            attachBytes += buf.length;
            mailAttachments.push({ filename: 'phan-cong-sinh-vien.xlsx', content: buf });
          }
        }

        // File đính kèm của công việc: nếu cộng thêm vượt trần 25MB của Gmail thì tự chuyển sang link tải Cloud
        for (const a of attRes.rows) {
          const isStoredFile = isLocalUpload(a.file_url) || supaStorage.isStorageUrl(a.file_url);
          const displayLabel = a.file_name || storedNameOf(a.file_url) || a.file_url || 'attachment';
          if ((a.file_type || '') === 'link' || !isStoredFile) {
            if (a.file_url) linkItems.push(`<li><a href="${escHtml(absoluteFileUrl(req, a.file_url))}">${escHtml(displayLabel)}</a></li>`);
            continue;
          }
          const buf = await loadAttachmentBuffer(a);
          if (!buf) {
            skippedFiles.push(displayLabel);
            continue;
          }
          if (attachBytes + buf.length > MAX_ATTACH) {
            const downloadUrl = absoluteFileUrl(req, a.file_url);
            if (downloadUrl) {
              linkItems.push(`<li><a href="${escHtml(downloadUrl)}">${escHtml(displayLabel)}</a> <em>(link tải do vượt giới hạn 25MB đính kèm Gmail)</em></li>`);
              overflowLinks.push(displayLabel);
              continue;
            }
          }
          attachBytes += buf.length;
          mailAttachments.push({ filename: displayLabel, content: buf });
        }

        if (linkItems.length > 0) {
          mailHtml += `\n<p><strong>Tài liệu tham chiếu:</strong></p><ul>${linkItems.join('')}</ul>`;
        }

        if (attachBytes > MAX_ATTACH) {
          const sizeErr = new Error(`Tổng file đính kèm ${(attachBytes / 1024 / 1024).toFixed(1)}MB vượt giới hạn 25MB của Gmail — gỡ bớt file rồi gửi lại.`);
          sizeErr.status = 400;
          throw sizeErr;
        }

        await sendMailNow({
          to: toList,
          cc: ccList,
          subject: task.title,
          html: mailHtml,
          attachments: mailAttachments,
          smtpConfig,
          gmailConfig,
        });

        return {
          sent: mailAttachments.length,
          links: linkItems.length,
          skipped: skippedFiles,
          overflowLinks,
        };
      });
    } catch (mailErr) {
      return res.status(mailErr.status || 502).json({ success: false, message: mailErr.message });
    }

    const logs = await bulkInsertEmailReminders(taskId, recipRes.rows, task.title, task.content || '', sendType);
    // Thông báo bình thường không có deadline -> gửi xong tự chuyển 'Kết thúc' luôn (không cần theo dõi hạn & không thêm Calendar)
    const finalStatus = task.deadline ? 'Đã gửi' : 'Kết thúc';
    await pool.query(`UPDATE tasks SET status=$1, updated_at=CURRENT_TIMESTAMP WHERE id=$2`, [finalStatus, taskId]);
    syncCalendarSafe(taskId, req.user.id);
    res.json({
      success: true,
      status: finalStatus,
      data: logs,
      attachments: sendSummary,
    });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === JOB NHẮC HẠN TỰ ĐỘNG (Cc không nhận nhắc — chỉ gửi To) ===
// Chỉ nhắc task đang 'Đã gửi' và CHỈ 1 LẦN cho mỗi task, trước deadline.
// Quá deadline → closeExpiredTasks() chuyển 'Kết thúc' nên không còn nhắc.
// Endpoint chạy tay để test: POST /api/reminders/run.
let remindersRunning = false;
async function runReminders() {
  if (remindersRunning) {
    return { reminded: [], skipped: 0, errors: [], skippedRunning: true };
  }
  remindersRunning = true;
  try {
    const { sendMail, reminderHtml } = require('./services/mail.service');
    const out = { reminded: [], skipped: 0, errors: [] };
    await closeExpiredTasks(); // task quá hạn đã thành Kết thúc → không nhắc
    const tasksRes = await pool.query(
      `SELECT * FROM tasks WHERE status = 'Đã gửi' AND deadline IS NOT NULL`
    );
    const now = Date.now();
    for (const task of tasksRes.rows) {
      try {
        const recipRes = await pool.query(
          `SELECT * FROM task_recipients WHERE task_id = $1 AND (kind IS NULL OR kind != 'cc')`,
          [task.id]
        );
        if (recipRes.rows.length === 0) { out.skipped += 1; continue; }
        // Đã nhắc lần nào chưa? Có rồi thì thôi (mỗi task chỉ 1 mail nhắc).
        const sent = await pool.query(
          `SELECT 1 FROM email_reminders WHERE task_id = $1 AND send_type = 'Nhắc tự động' LIMIT 1`,
          [task.id]
        );
        if ((sent.rowCount ?? 0) > 0) { out.skipped += 1; continue; }
        const msLeft = new Date(task.deadline).getTime() - now;
        const remindMs = (Number(task.remind_before_days) || 0) * 24 * 3600 * 1000;
        // Chỉ nhắc khi còn thời gian (chưa quá hạn) và đã vào cửa sổ "nhắc trước N ngày".
        if (remindMs <= 0 || msLeft <= 0 || msLeft > remindMs) { out.skipped += 1; continue; }
        const subject = `[Nhắc hạn] ${task.title}`;
        const { smtpConfig, gmailConfig } = task.created_by ? await getUserMailConfigs(task.created_by) : { smtpConfig: null, gmailConfig: null };
        await sendMail({
          to: recipRes.rows.map(r => r.recipient_email),
          subject,
          html: reminderHtml(task),
          smtpConfig,
          gmailConfig,
        });
        await bulkInsertEmailReminders(task.id, recipRes.rows, subject, task.content || '', 'Nhắc tự động');
        out.reminded.push(task.id);
      } catch (e) {
        out.errors.push({ taskId: task.id, message: e.message });
      }
    }
    return out;
  } finally {
    remindersRunning = false;
  }
}

app.post('/api/reminders/run', async (req, res) => {
  try {
    res.json({ success: true, data: await runReminders() });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

const cron = require('node-cron');
cron.schedule(process.env.REMIND_CRON || '*/30 * * * *', async () => {
  try {
    const out = await runReminders();
    if (out.reminded.length || out.errors.length) {
      console.log('[reminders]', JSON.stringify(out));
    }
  } catch (err) {
    console.error('[reminders] lỗi job:', err.message);
  }
});

// === PHÂN CÔNG SINH VIÊN (tái dùng bảng task_assignments) ===
// Quy ước status: Được phân công (mặc định) → Đã xác nhận → Đã tham gia / Vắng
const PARTICIPANT_STATUSES = ['Được phân công', 'Đã xác nhận', 'Đã tham gia', 'Vắng'];

// Lấy danh sách SV được phân công của 1 công việc (kèm tên/lớp từ bảng students)
app.get('/api/tasks/:taskId/participants', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ta.id, ta.task_id, ta.student_id, ta.class_code, ta.status, ta.note, ta.created_at,
              s.first_name AS "FirstName", s.last_name AS "LastName", s.class_id AS "ClassStudentID",
              s.gender AS "Gender", s.role_id AS "ClassRoleID"
       FROM task_assignments ta
       LEFT JOIN students s ON s.student_id = ta.student_id
       WHERE ta.task_id = $1
       ORDER BY ta.class_code, ta.student_id`,
      [req.params.taskId]
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Thêm hàng loạt SV vào 1 công việc (idempotent nhờ UNIQUE(task_id, student_id))
app.post('/api/tasks/:taskId/participants', async (req, res) => {
  const { student_ids } = req.body;
  if (!Array.isArray(student_ids) || student_ids.length === 0) {
    return res.status(400).json({ success: false, message: 'student_ids phải là mảng MSSV không rỗng' });
  }
  try {
    const taskId = req.params.taskId;
    const ids = [...new Set(student_ids.map(String))];
    // Lấy class_code từ bảng students để khỏi bắt client gửi kèm
    const stRes = await pool.query('SELECT student_id, class_id FROM students WHERE student_id = ANY($1)', [ids]);
    const classById = Object.fromEntries(stRes.rows.map(r => [r.student_id, r.class_id]));
    const rows = [];
    for (const sid of ids) {
      const result = await pool.query(
        `INSERT INTO task_assignments (task_id, student_id, class_code, status)
         VALUES ($1, $2, $3, 'Được phân công')
         ON CONFLICT (task_id, student_id) DO NOTHING
         RETURNING *`,
        [taskId, sid, classById[sid] || null]
      );
      if (result.rows[0]) rows.push(result.rows[0]);
    }
    res.json({ success: true, data: rows, added: rows.length, skipped: ids.length - rows.length });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Cập nhật trạng thái / ghi chú phân công (điểm danh sau sự kiện)
app.patch('/api/participants/:id', async (req, res) => {
  const { status, note } = req.body;
  if (status !== undefined && !PARTICIPANT_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: `status phải thuộc: ${PARTICIPANT_STATUSES.join(', ')}` });
  }
  try {
    const result = await pool.query(
      `UPDATE task_assignments
       SET status = COALESCE($1, status), note = COALESCE($2, note)
       WHERE id = $3 RETURNING *`,
      [status || null, note !== undefined ? note : null, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy phân công' });
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/participants/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM task_assignments WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === CÔNG VIỆC ĐƯỢC PHÂN CÔNG CỦA 1 SINH VIÊN (panel Hồ sơ SV) ===
// Trả mọi task SV được phân công (không lọc trạng thái) để xem lịch sử tham gia.
app.get('/api/students/:id/assignments', async (req, res) => {
  try {
    await closeExpiredTasks();
    const result = await pool.query(
      `SELECT ta.id, ta.task_id, ta.status AS assignment_status, ta.note, ta.class_code,
              t.title, t.deadline, t.status AS task_status, t.semester
       FROM task_assignments ta
       JOIN tasks t ON t.id = ta.task_id
       WHERE ta.student_id = $1
       ORDER BY t.deadline DESC NULLS LAST, t.id DESC`,
      [req.params.id]
    );
    res.json({ success: true, data: { total: result.rows.length, items: result.rows } });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === ĐIỂM DANH 1 SINH VIÊN (panel Hồ sơ SV): chỉ task đã Kết thúc ===
// Mỗi bản ghi task_assignments = 1 đơn vị điểm danh. Có mặt = 'Đã tham gia'.
app.get('/api/students/:id/attendance', async (req, res) => {
  try {
    await closeExpiredTasks(); // task đã gửi mà quá deadline → Kết thúc, hiện trong điểm danh
    const result = await pool.query(
      `SELECT ta.id, ta.task_id, ta.status AS assignment_status, ta.note,
              t.title, t.deadline, t.status AS task_status, t.semester
       FROM task_assignments ta
       JOIN tasks t ON t.id = ta.task_id
       WHERE ta.student_id = $1 AND t.status = 'Kết thúc'
       ORDER BY t.deadline DESC NULLS LAST, t.id DESC`,
      [req.params.id]
    );
    const items = result.rows;
    const total = items.length;
    const attended = items.filter((r) => r.assignment_status === 'Đã tham gia').length;
    const absent = items.filter((r) => r.assignment_status === 'Vắng').length;
    res.json({ success: true, data: { total, attended, absent, items } });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === ĐỒNG BỘ EOFFICE (§3, luồng B tự động qua adapter) ===
// Dedupe bằng tasks.eoffice_id (uuid văn bản gốc) — sync lại không nhân đôi.
const eoffice = require('./services/eoffice.service');

app.get('/api/eoffice/documents', async (req, res) => {
  try {
    const { q, page, pageSize, fromDate, toDate, senderName } = req.query;
    const data = await eoffice.getDocuments({ q, page, pageSize, fromDate, toDate, senderName });
    const docs = Array.isArray(data.data) ? data.data : [];
    const ids = docs.map(d => String(d.id)).filter(Boolean);
    const countMap = new Map();
    if (ids.length > 0) {
      const counts = await pool.query(
        `SELECT eoffice_id, COUNT(*)::int AS cnt
         FROM tasks
         WHERE created_by = $1 AND eoffice_id = ANY($2)
         GROUP BY eoffice_id`,
        [req.user.id, ids]
      );
      for (const row of counts.rows) countMap.set(String(row.eoffice_id), row.cnt);
    }
    const enriched = docs.map(d => ({ ...d, related_task_count: countMap.get(String(d.id)) || 0 }));
    res.json({ success: true, data: enriched, pageInfo: data.pageInfo || null });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message || 'Không lấy được danh sách văn bản eOffice' });
  }
});

app.get('/api/eoffice/documents/:id', async (req, res) => {
  try {
    await closeExpiredTasks();
    const data = await eoffice.getDocumentDetail(req.params.id);
    const related = await pool.query(
      `SELECT id, title, status, deadline, created_at
       FROM tasks
       WHERE created_by = $1 AND eoffice_id = $2
       ORDER BY created_at DESC, id DESC`,
      [req.user.id, String(data.id)]
    );
    res.json({ success: true, data: { ...data, related_tasks: related.rows } });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message || 'Không lấy được chi tiết văn bản' });
  }
});

// Tải các file đính kèm CHƯA CÓ của 1 văn bản eOffice về task.
// Bấm lại "Tạo công việc" trên văn bản đã tạo = đồng bộ file thiếu (file đã có thì bỏ qua).
async function syncEofficeAttachments(taskId, doc, req) {
  const out = { added: 0, existing: 0, skipped: [] };
  const current = await pool.query('SELECT file_name, file_hash FROM task_attachments WHERE task_id = $1', [taskId]);
  const hadNames = new Set(current.rows.map(r => r.file_name));
  const hadHashes = new Set(current.rows.map(r => r.file_hash).filter(Boolean));
  for (const att of doc.attachments || []) {
    if (hadNames.has(att.fileName)) { out.existing += 1; continue; }
    if (!att.available) {
      out.skipped.push({ fileName: att.fileName, reason: 'File gốc không còn trên eOffice' });
      continue;
    }
    let buffer, contentType;
    try {
      const dl = await eoffice.downloadAttachment(doc.id, att.id);
      buffer = dl.buffer;
      contentType = dl.contentType;
    } catch (e) {
      console.error('[eoffice] tải đính kèm lỗi:', att.fileName, e.message);
      out.skipped.push({ fileName: att.fileName, reason: 'Tải file lỗi — bấm "Tạo công việc" lại để thử lại' });
      continue;
    }
    let fileUrl = null;
    let wroteNewLocal = false;
    try {
      const hash = sha256(buffer);
      // Cùng nội dung đã có trong task (kể cả tên file khác) → không thêm dòng trùng
      if (hadHashes.has(hash)) {
        out.existing += 1;
        hadNames.add(att.fileName);
        continue;
      }
      const stored = await storeAttachmentBuffer({
        buffer,
        fileName: att.fileName,
        contentType,
        hash,
      });
      fileUrl = stored.fileUrl;
      wroteNewLocal = stored.wroteNewLocal;
      await pool.query(
        'INSERT INTO task_attachments (task_id, file_name, file_url, file_size, file_type, file_hash) VALUES ($1, $2, $3, $4, $5, $6)',
        [taskId, att.fileName, fileUrl, String(att.sizeBytes ?? buffer.length), safeFileType(contentType, att.fileName), hash]
      );
      out.added += 1;
      hadNames.add(att.fileName);
      hadHashes.add(hash);
    } catch (e) {
      console.error('[eoffice] lưu đính kèm lỗi:', att.fileName, e.message);
      if (wroteNewLocal && fileUrl) {
        try { fs.unlinkSync(path.join(uploadDir, storedNameOf(fileUrl))); } catch { /* bỏ qua */ }
      }
      out.skipped.push({ fileName: att.fileName, reason: 'Lưu file lỗi (xem log server)' });
    }
  }
  return out;
}

// Tạo công việc mới từ 1 văn bản eOffice + tự tải/tái dùng file đính kèm (hỗ trợ 1 văn bản -> nhiều công việc con).
app.post('/api/eoffice/documents/:id/create-task', async (req, res) => {
  try {
    const doc = await eoffice.getDocumentDetail(req.params.id);
    const refNo = doc.outboundNumber || doc.documentNumber || '';
    const title = (doc.summaryText || 'Văn bản eOffice').slice(0, 255);
    const taskRes = await pool.query(
      `INSERT INTO tasks (title, content, priority, status, source, task_type, ref_doc_number, ref_issue_date, eoffice_id, created_by)
       VALUES ($1, $2, 'Bình thường', 'Nháp', 'E-Office', 'ThongBaoDon', $3, $4, $5, $6) RETURNING *`,
      [title, doc.summaryText || '', refNo || null, doc.createdAt ? new Date(doc.createdAt) : null, String(doc.id), req.user.id]
    );
    const task = taskRes.rows[0];
    const attachments = await syncEofficeAttachments(task.id, doc, req);
    res.json({ success: true, existed: false, data: task, attachments });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message || 'Không tạo được công việc từ eOffice' });
  }
});

// === AI SOẠN EMAIL TỪ FILE ĐÍNH KÈM (Phase 1: PDF chữ/DOCX, chưa OCR) ===
// Trích chữ từng file → Gemini viết subject/body → đổ vào editor cho người sửa.
// POST nên đã cần đăng nhập (đốt quota) nhờ guard chung.
const readAttachmentText = async (att) => {
  if (!isLocalUpload(att.file_url) && !supaStorage.isStorageUrl(att.file_url)) {
    return { text: '', skipped: 'Link ngoài — không đọc được nội dung' };
  }
  const buffer = await loadAttachmentBuffer(att);
  if (!buffer) return { text: '', skipped: 'Không tải được file để đọc nội dung' };
  const name = String(att.file_name || '').toLowerCase();
  try {
    if (name.endsWith('.pdf')) {
      const data = await pdfParse(buffer);
      const text = (data.text || '').trim();
      // PDF không chữ (scan/ảnh): gửi thẳng cho AI đọc hình (vision), khỏi OCR cục bộ
      if (!text) return { text: '', visionBuffer: buffer, visionMime: 'application/pdf' };
      return { text };
    }
    if (name.endsWith('.docx')) {
      const r = await mammoth.extractRawText({ buffer });
      const text = (r.value || '').trim();
      if (!text) return { text: '', skipped: 'Không trích được chữ' };
      return { text };
    }
    if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) {
      try {
        const wb = XLSX.read(buffer, { type: 'buffer', codepage: 65001 });
        const text = wb.SheetNames
          .map(sn => `--- SHEET: ${sn} ---\n${XLSX.utils.sheet_to_csv(wb.Sheets[sn])}`)
          .join('\n')
          .trim();
        if (!text) return { text: '', skipped: 'File bảng tính trống' };
        return { text };
      } catch {
        return { text: '', skipped: 'Đọc file bảng tính lỗi' };
      }
    }
    if (name.endsWith('.txt')) {
      return { text: buffer.toString('utf8') };
    }
    if (/\.(jpg|jpeg|png|gif|webp)$/.test(name)) {
      // Ảnh: gửi thẳng cho AI đọc (vision), khỏi OCR cục bộ
      return { text: '', visionBuffer: buffer, visionMime: name.endsWith('.png') ? 'image/png' : name.endsWith('.gif') ? 'image/gif' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg' };
    }
    return { text: '', skipped: 'Định dạng chưa hỗ trợ trích chữ' };
  } catch {
    return { text: '', skipped: 'Đọc file lỗi' };
  }
};

app.post('/api/tasks/:taskId/draft-email', async (req, res) => {
  try {
    const { attachment_ids } = req.body || {};
    let rows;
    if (Array.isArray(attachment_ids) && attachment_ids.length > 0) {
      const r = await pool.query('SELECT * FROM task_attachments WHERE task_id = $1 AND id = ANY($2)', [req.params.taskId, attachment_ids]);
      rows = r.rows;
    } else {
      const r = await pool.query('SELECT * FROM task_attachments WHERE task_id = $1 ORDER BY id', [req.params.taskId]);
      rows = r.rows;
    }
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Công việc chưa có file đính kèm nào' });
    }
    const parts = [];
    const sources = [];
    const visionFiles = [];
    const MAX_VISION_BYTES = 15 * 1024 * 1024; // inline Gemini tối đa ~20MB
    for (const a of rows) {
      const r = await readAttachmentText(a);
      if (r.text) {
        sources.push({ id: a.id, file_name: a.file_name, chars: r.text.length, skipped: null });
        parts.push(`--- FILE: ${a.file_name} ---\n${r.text}`);
      } else if (r.visionBuffer) {
        if (r.visionBuffer.length > MAX_VISION_BYTES) {
          sources.push({ id: a.id, file_name: a.file_name, chars: 0, skipped: 'File ảnh/scan quá lớn (>15MB) — AI không đọc được' });
        } else {
          sources.push({ id: a.id, file_name: a.file_name, chars: 0, skipped: null, via: 'AI đọc hình trực tiếp' });
          visionFiles.push({ fileName: a.file_name, mimeType: r.visionMime, base64: r.visionBuffer.toString('base64') });
        }
      } else {
        sources.push({ id: a.id, file_name: a.file_name, chars: 0, skipped: r.skipped });
      }
    }
    if (parts.length === 0 && visionFiles.length === 0) {
      return res.status(400).json({ success: false, message: 'Không đọc được file nào (link ngoài / file quá lớn / định dạng lạ)', sources });
    }
    let material = parts.join('\n\n');
    const MAX_CHARS = 12000;
    const truncated = material.length > MAX_CHARS;
    if (truncated) material = material.slice(0, MAX_CHARS);
    const draft = await require('./services/ai.service').draftEmail({ text: material, images: visionFiles });
    res.json({ success: true, data: { ...draft, sources, truncated } });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message, detail: err.detail });
  }
});

// === TỦ HỒ SƠ (tab Hồ sơ): gom file theo tháng tạo công việc ===
// File vào task_attachments (upload tay, link Drive, sau này sync eOffice)
// tự hiện ở đây — không cần ghi thêm chỗ nào khác.
// 1. Thư viện nhóm theo tháng (chỉ task của tài khoản đang đăng nhập)
app.get('/api/files/library', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT to_char(date_trunc('month', t.created_at), 'YYYY-MM') AS month,
              t.id, t.title, t.created_at, t.source,
              COUNT(a.id) AS file_count
       FROM tasks t
       JOIN task_attachments a ON a.task_id = t.id
       WHERE t.created_by = $1
       GROUP BY 1, t.id, t.title, t.created_at, t.source
       ORDER BY 1 DESC, t.created_at DESC, t.id DESC`,
      [req.user.id]
    );
    const months = [];
    for (const row of result.rows) {
      let m = months.find(x => x.month === row.month);
      if (!m) { m = { month: row.month, tasks: [] }; months.push(m); }
      m.tasks.push(row);
    }
    res.json({ success: true, data: months });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 2. Tìm file theo tên file / tên công việc (+ lọc loại, nguồn)
app.get('/api/files/search', async (req, res) => {
  const q = `%${req.query.q || ''}%`;
  const { type, source } = req.query;
  try {
    const conds = ['t.created_by = $1', '(a.file_name ILIKE $2 OR t.title ILIKE $2)'];
    const params = [req.user.id, q];
    if (type === 'pdf') conds.push(`(a.file_type ILIKE '%pdf%' OR a.file_name ILIKE '%.pdf')`);
    else if (type === 'word') conds.push(`(a.file_type ILIKE '%word%' OR a.file_name ILIKE '%.doc%')`);
    else if (type === 'excel') conds.push(`(a.file_type ILIKE '%sheet%' OR a.file_name ILIKE '%.xls%')`);
    else if (type === 'image') conds.push(`(a.file_type ILIKE 'image/%')`);
    else if (type === 'link') conds.push(`(a.file_type = 'link')`);
    if (source) { params.push(source); conds.push(`t.source = $${params.length}`); }
    const result = await pool.query(
      `SELECT a.id, a.file_name, a.file_url, a.file_type, a.file_size,
              t.id AS task_id, t.title AS task_title, t.created_at AS task_created, t.source
       FROM task_attachments a
       JOIN tasks t ON t.id = a.task_id
       WHERE ${conds.join(' AND ')}
       ORDER BY t.created_at DESC, a.id DESC
       LIMIT 100`,
      params
    );
    res.json({ success: true, data: withFileHealth(result.rows) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});
// === BÁO CÁO TỔNG HỢP (Gói 6, chỉ đọc) ===
const REPORT_GROUPS = ['day', 'week', 'month', 'quarter', 'year'];

// 1. Công việc theo kỳ: group=day|week|month|quarter|year, from/to ISO (optional), semester=HK1|HK2|<exact> (optional)
app.get('/api/reports/tasks', async (req, res) => {
  const group = REPORT_GROUPS.includes(String(req.query.group)) ? req.query.group : 'month';
  const { from, to, semester } = req.query;
  try {
    await closeExpiredTasks();
    const conds = ['created_by = $1', 'deadline IS NOT NULL'];
    const params = [req.user.id];
    if (from) { params.push(from); conds.push(`deadline::date >= $${params.length}::date`); }
    if (to) { params.push(to); conds.push(`deadline::date <= $${params.length}::date`); }
    const sem = String(semester || '').trim();
    if (sem === 'HK1') {
      conds.push(`(semester ILIKE 'HK1%' OR semester = 'Học kỳ I')`);
    } else if (sem === 'HK2') {
      conds.push(`(semester ILIKE 'HK2%' OR semester = 'Học kỳ II')`);
    } else if (sem) {
      params.push(sem);
      conds.push(`semester = $${params.length}`);
    }
    const result = await pool.query(
      `SELECT to_char(date_trunc('${group}', deadline), 'YYYY-MM-DD') AS period,
              COUNT(*) AS total,
              COUNT(*) FILTER (WHERE status = 'Kết thúc') AS completed,
              COUNT(*) FILTER (WHERE status = 'Đã gửi') AS processing,
              COUNT(*) FILTER (WHERE status = 'Nháp') AS draft,
              COUNT(*) FILTER (WHERE priority = 'Cao') AS high_priority
       FROM tasks
       WHERE ${conds.join(' AND ')}
       GROUP BY 1 ORDER BY 1`,
      params
    );
    res.json({ success: true, data: result.rows, group, semester: sem || null });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// === QUẢN LÝ DANH SÁCH HỌC KỲ (dùng cho bộ lọc Công việc & trang Soạn) ===
const ALLOWED_TERMS = ['HK1', 'HK2', 'HK3'];
function validateSemesterInput(termRaw, yearRaw) {
  const term = String(termRaw ?? '').trim().toUpperCase();
  const academicYear = String(yearRaw ?? '').trim();
  if (!ALLOWED_TERMS.includes(term)) {
    return { error: 'Học kỳ chỉ nhận HK1, HK2 hoặc HK3' };
  }
  const m = academicYear.match(/^(\d{4})-(\d{4})$/);
  if (!m) {
    return { error: 'Nhập lại niên khóa đúng định dạng (vd: 2027-2028)' };
  }
  const y1 = Number(m[1]);
  const y2 = Number(m[2]);
  if (y1 < 2000 || y1 > 2100 || y2 !== y1 + 1) {
    return { error: 'Nhập lại niên khóa (năm sau phải liền kề, vd: 2027-2028)' };
  }
  return { term, academicYear, name: `${term} ${academicYear}` };
}

app.get('/api/semesters', async (_req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, term, academic_year, name, created_at FROM semesters ORDER BY academic_year DESC, term ASC, id ASC'
    );
    res.json({ success: true, data: result.rows });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.post('/api/semesters', async (req, res) => {
  const parsed = validateSemesterInput(req.body?.term, req.body?.academic_year);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
  try {
    const dup = await pool.query('SELECT id FROM semesters WHERE name = $1', [parsed.name]);
    if (dup.rows.length > 0) {
      return res.status(400).json({ success: false, message: `Học kỳ "${parsed.name}" đã tồn tại` });
    }
    const result = await pool.query(
      'INSERT INTO semesters (term, academic_year, name) VALUES ($1, $2, $3) RETURNING id, term, academic_year, name, created_at',
      [parsed.term, parsed.academicYear, parsed.name]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.put('/api/semesters/:id', async (req, res) => {
  const parsed = validateSemesterInput(req.body?.term, req.body?.academic_year);
  if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });
  try {
    const dup = await pool.query('SELECT id FROM semesters WHERE name = $1 AND id != $2', [parsed.name, req.params.id]);
    if (dup.rows.length > 0) {
      return res.status(400).json({ success: false, message: `Học kỳ "${parsed.name}" đã tồn tại` });
    }
    const result = await pool.query(
      'UPDATE semesters SET term = $1, academic_year = $2, name = $3 WHERE id = $4 RETURNING id, term, academic_year, name, created_at',
      [parsed.term, parsed.academicYear, parsed.name, req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ' });
    res.json({ success: true, data: result.rows[0] });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

app.delete('/api/semesters/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM semesters WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 2. Học kỳ đang dùng (cho bộ lọc báo cáo rèn luyện)
app.get('/api/reports/semesters', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT DISTINCT semester FROM tasks WHERE created_by = $1 AND semester IS NOT NULL AND semester != '' ORDER BY semester DESC`,
      [req.user.id]
    );
    res.json({ success: true, data: result.rows.map(r => r.semester) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 3. Thống kê rèn luyện: mỗi SV 1 dòng (join task_assignments + tasks)
// Lọc chung theo from/to (deadline) + semester (optional). Khi có bộ lọc thời gian/học kỳ,
// chỉ trả SV có phân công trong kỳ (HAVING assigned > 0); không lọc thì giữ hành vi cũ (sổ hết).
app.get('/api/reports/participation', async (req, res) => {
  const semester = req.query.semester || null;
  const classCode = req.query.class_code || null;
  const from = req.query.from || null;
  const to = req.query.to || null;
  const hasFilter = !!(semester || from || to);
  try {
    const conds = [];
    const params = [semester, from, to, req.user.id];
    if (classCode) {
      params.push(classCode);
      conds.push(`s.class_id = $${params.length}`);
    }
    const result = await pool.query(
      `SELECT s.student_id AS "StudentID",
              s.first_name AS "FirstName",
              s.last_name AS "LastName",
              s.class_id AS "ClassStudentID",
              COUNT(ta.id) AS assigned,
              COUNT(*) FILTER (WHERE ta.status = 'Đã tham gia') AS participated,
              COUNT(*) FILTER (WHERE ta.status = 'Vắng') AS absent
       FROM students s
       LEFT JOIN task_assignments ta ON ta.student_id = s.student_id
         AND EXISTS (
           SELECT 1 FROM tasks t WHERE t.id = ta.task_id
             AND t.created_by = $4
             AND ($1::text IS NULL OR t.semester = $1)
             AND ($2::date IS NULL OR t.deadline >= $2)
             AND ($3::date IS NULL OR t.deadline <= $3)
         )
       ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
       GROUP BY s.student_id, s.first_name, s.last_name, s.class_id
       ${hasFilter ? 'HAVING COUNT(ta.id) > 0' : ''}
       ORDER BY s.class_id, s.student_id`,
      params
    );
    res.json({ success: true, data: result.rows, semester, from, to });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 4. Thống kê rèn luyện gom theo lớp: mỗi lớp 1 dòng (view chính tab Báo cáo).
// Cùng bộ lọc from/to + semester như mục 3; có lọc thì ẩn lớp assigned = 0.
app.get('/api/reports/participation-by-class', async (req, res) => {
  const semester = req.query.semester || null;
  const from = req.query.from || null;
  const to = req.query.to || null;
  const hasFilter = !!(semester || from || to);
  try {
    const result = await pool.query(
      `SELECT c.class_code AS "ClassCode",
              c.class_name AS "ClassName",
              t.full_name AS "TeacherName",
              COUNT(DISTINCT s.student_id) AS total_students,
              COUNT(ta.id) AS assigned,
              COUNT(*) FILTER (WHERE ta.status = 'Đã tham gia') AS participated,
              COUNT(*) FILTER (WHERE ta.status = 'Vắng') AS absent
       FROM classes c
       LEFT JOIN teachers t ON t.id = c.teacher_id
       LEFT JOIN students s ON s.class_id = c.class_code
       LEFT JOIN task_assignments ta ON ta.student_id = s.student_id
         AND EXISTS (
           SELECT 1 FROM tasks k WHERE k.id = ta.task_id
             AND k.created_by = $4
             AND ($1::text IS NULL OR k.semester = $1)
             AND ($2::date IS NULL OR k.deadline >= $2)
             AND ($3::date IS NULL OR k.deadline <= $3)
         )
       GROUP BY c.class_code, c.class_name, t.full_name
       ${hasFilter ? 'HAVING COUNT(ta.id) > 0' : ''}
       ORDER BY c.class_code`,
      [semester, from, to, req.user.id]
    );
    res.json({ success: true, data: result.rows, semester, from, to });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// 5. Hiệu suất công việc trong khoảng thời gian: mỗi việc 1 dòng kèm điểm.
// Điểm việc i: status 'Kết thúc' thì participated/assigned, ngược lại 0.
// Hiệu suất kỳ = SUM(điểm) / tổng số việc.
app.get('/api/reports/performance', async (req, res) => {
  const from = req.query.from || null;
  const to = req.query.to || null;
  const semester = req.query.semester || null;
  try {
    await closeExpiredTasks();
    const conds = ['t.created_by = $1', 't.deadline IS NOT NULL'];
    const params = [req.user.id];
    if (from) { params.push(from); conds.push(`t.deadline >= $${params.length}`); }
    if (to) { params.push(to); conds.push(`t.deadline <= $${params.length}`); }
    if (semester) { params.push(semester); conds.push(`t.semester = $${params.length}`); }
    const result = await pool.query(
      `SELECT t.id, t.title, t.deadline, t.status, t.semester,
              COUNT(ta.id) AS assigned,
              COUNT(*) FILTER (WHERE ta.status = 'Đã tham gia') AS participated
       FROM tasks t
       LEFT JOIN task_assignments ta ON ta.task_id = t.id
       WHERE ${conds.join(' AND ')}
       GROUP BY t.id, t.title, t.deadline, t.status, t.semester
       ORDER BY t.deadline`,
      params
    );
    const tasks = result.rows.map((r) => {
      const assigned = Number(r.assigned) || 0;
      const participated = Number(r.participated) || 0;
      const score = r.status === 'Kết thúc' && assigned > 0 ? participated / assigned : 0;
      return { ...r, assigned, participated, score: Math.round(score * 1000) / 1000 };
    });
    const total = tasks.length;
    const totalScore = tasks.reduce((s, r) => s + r.score, 0);
    const performance = total === 0 ? 0 : Math.round((totalScore / total) * 1000) / 10;
    res.json({ success: true, data: { tasks, summary: { total, totalScore: Math.round(totalScore * 1000) / 1000, performance } }, from, to, semester });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});



// Module Hoạt động (Khoa, Danh mục, Hoạt động, Đợt, Đăng ký, Minh chứng, Báo cáo, Tổng quan)
app.use('/api', require('./routes/activities'));

// Lỗi upload (sai loại/quá 20MB) trả JSON thay vì HTML mặc định của Express
app.use((err, req, res, next) => {
  if (!err) return next();
  const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File vượt quá 20MB' : (err.message || 'Lỗi upload file');
  res.status(400).json({ success: false, message: msg });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server Backend running on http://localhost:${PORT}`));