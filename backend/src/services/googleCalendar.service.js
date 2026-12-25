// Tích hợp Google Calendar API v3 qua OAuth 2.0 (dùng trực tiếp axios, không cần cài googleapis).
// - Refresh token của từng tài khoản lưu mã hóa AES-256-GCM trong bảng users (dùng chung encryptSecret/decryptSecret).
// - Tự động tạo / cập nhật / đánh dấu [Đã xong] / xóa sự kiện trên lịch điện thoại của trợ lý.
const crypto = require('crypto');
const axios = require('axios');
const { encryptSecret, decryptSecret } = require('./mail.service');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

const PRIORITIES = ['Cao', 'Bình thường', 'Thấp'];
const MAX_REMINDERS_PER_PRIORITY = 5; // giới hạn cứng của Google Calendar API
const MAX_REMINDER_MINUTES = 28 * 24 * 60; // 40320 phút = 28 ngày = 672 giờ

const DEFAULT_REMINDER_RULES = {
  'Cao': [
    { value: 3, unit: 'days' },
    { value: 1, unit: 'days' },
    { value: 2, unit: 'hours' },
  ],
  'Bình thường': [
    { value: 1, unit: 'days' },
    { value: 2, unit: 'hours' },
  ],
  'Thấp': [
    { value: 1, unit: 'days' },
  ],
};

function cloneDefaultReminderRules() {
  return {
    'Cao': DEFAULT_REMINDER_RULES['Cao'].map((x) => ({ ...x })),
    'Bình thường': DEFAULT_REMINDER_RULES['Bình thường'].map((x) => ({ ...x })),
    'Thấp': DEFAULT_REMINDER_RULES['Thấp'].map((x) => ({ ...x })),
  };
}

function itemToMinutes(item) {
  if (!item || typeof item !== 'object') return NaN;
  const val = Number(item.value);
  if (!Number.isInteger(val) || val < 1) return NaN;
  if (item.unit === 'days') return val * 1440;
  if (item.unit === 'hours') return val * 60;
  return NaN;
}

function validateAndNormalizeReminderRules(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const err = new Error('Cấu hình mốc nhắc không hợp lệ');
    err.status = 400;
    throw err;
  }
  const out = {};
  for (const p of PRIORITIES) {
    const rawList = input[p] === undefined ? DEFAULT_REMINDER_RULES[p] : input[p];
    if (!Array.isArray(rawList)) {
      const err = new Error(`Danh sách mốc nhắc cho mức "${p}" phải là mảng`);
      err.status = 400;
      throw err;
    }
    if (rawList.length > MAX_REMINDERS_PER_PRIORITY) {
      const err = new Error(`Mức "${p}" chỉ hỗ trợ tối đa ${MAX_REMINDERS_PER_PRIORITY} lần nhắc (giới hạn của Google Calendar)`);
      err.status = 400;
      throw err;
    }
    const seen = new Set();
    const normalized = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object' || (item.unit !== 'days' && item.unit !== 'hours')) {
        const err = new Error(`Đơn vị nhắc của mức "${p}" phải là "days" (ngày) hoặc "hours" (giờ)`);
        err.status = 400;
        throw err;
      }
      const value = Number(item.value);
      if (!Number.isInteger(value) || value < 1) {
        const err = new Error(`Giá trị nhắc trước của mức "${p}" phải là số nguyên dương`);
        err.status = 400;
        throw err;
      }
      const minutes = itemToMinutes({ value, unit: item.unit });
      if (minutes < 1 || minutes > MAX_REMINDER_MINUTES) {
        const maxLabel = item.unit === 'days' ? '28 ngày' : '672 giờ';
        const err = new Error(`Mốc nhắc của mức "${p}" không được vượt quá ${maxLabel} (giới hạn của Google Calendar)`);
        err.status = 400;
        throw err;
      }
      if (!seen.has(minutes)) {
        seen.add(minutes);
        normalized.push({ value, unit: item.unit, _minutes: minutes });
      }
    }
    normalized.sort((a, b) => b._minutes - a._minutes);
    out[p] = normalized.map(({ value, unit }) => ({ value, unit }));
  }
  return out;
}

function normalizeReminderRules(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return cloneDefaultReminderRules();
  }
  const out = {};
  for (const p of PRIORITIES) {
    const rawList = raw[p];
    if (!Array.isArray(rawList)) {
      out[p] = DEFAULT_REMINDER_RULES[p].map((x) => ({ ...x }));
      continue;
    }
    const seen = new Set();
    const items = [];
    for (const item of rawList) {
      const minutes = itemToMinutes(item);
      if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_REMINDER_MINUTES) continue;
      if (seen.has(minutes)) continue;
      seen.add(minutes);
      items.push({ value: Number(item.value), unit: item.unit, _minutes: minutes });
    }
    items.sort((a, b) => b._minutes - a._minutes);
    out[p] = items.slice(0, MAX_REMINDERS_PER_PRIORITY).map(({ value, unit }) => ({ value, unit }));
  }
  return out;
}

function rulesToOverrides(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const seen = new Set();
  const minutesList = [];
  for (const item of entries) {
    const minutes = itemToMinutes(item);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_REMINDER_MINUTES) continue;
    if (seen.has(minutes)) continue;
    seen.add(minutes);
    minutesList.push(minutes);
  }
  return minutesList
    .sort((a, b) => b - a)
    .slice(0, MAX_REMINDERS_PER_PRIORITY)
    .map((minutes) => ({ method: 'popup', minutes }));
}

function normalizeOriginUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(s)) return '';
  return s;
}

function isLocalhostUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(String(url || '').trim());
}

// Ưu tiên URL công khai (Vercel) để link trong Google Calendar mở được trên điện thoại:
// 1. FRONTEND_URL nếu là domain công khai (không phải localhost)
// 2. Origin thực tế của trình duyệt đang gọi API nếu là domain công khai
// 3. Domain công khai đầu tiên trong CORS_ORIGIN
// 4. Fallback về FRONTEND_URL / CORS_ORIGIN đầu tiên / localhost (môi trường dev thuần)
function resolveFrontendUrl(requestOrigin = '') {
  const envFrontend = normalizeOriginUrl(process.env.FRONTEND_URL);
  const reqOrigin = normalizeOriginUrl(requestOrigin);
  const corsList = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map(normalizeOriginUrl)
    .filter(Boolean);

  if (envFrontend && !isLocalhostUrl(envFrontend)) return envFrontend;
  if (reqOrigin && !isLocalhostUrl(reqOrigin)) return reqOrigin;
  const publicCors = corsList.find((u) => !isLocalhostUrl(u));
  if (publicCors) return publicCors;

  return envFrontend || reqOrigin || corsList[0] || 'http://localhost:5173';
}

const getConfig = (requestOrigin = '') => {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const port = process.env.PORT || 5000;
  const redirectUri = String(
    process.env.GOOGLE_REDIRECT_URI || `http://localhost:${port}/api/google-calendar/callback`
  ).trim();
  const frontendUrl = resolveFrontendUrl(requestOrigin);
  return {
    clientId,
    clientSecret,
    redirectUri,
    frontendUrl,
    configured: Boolean(clientId && clientSecret),
  };
};

const stateSecret = () => String(process.env.JWT_SECRET || 'dev-secret-change-me');

function createSignedState(userId, ttlMs = 10 * 60 * 1000, frontendUrl = '') {
  const cleanFront = normalizeOriginUrl(frontendUrl);
  const obj = { userId, exp: Date.now() + ttlMs };
  if (cleanFront) obj.frontendUrl = cleanFront;
  const payload = Buffer.from(JSON.stringify(obj)).toString('base64url');
  const sig = crypto.createHmac('sha256', stateSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedState(state) {
  if (!state || typeof state !== 'string' || !state.includes('.')) return null;
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', stateSecret()).update(payload).digest('base64url');
  const bufA = Buffer.from(sig, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.userId || !data.exp || Date.now() > Number(data.exp)) return null;
    return data;
  } catch {
    return null;
  }
}

function getAuthUrl(userId, requestOrigin = '') {
  const cfg = getConfig(requestOrigin);
  if (!cfg.configured) {
    const err = new Error('Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ở backend (.env)');
    err.status = 400;
    throw err;
  }
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: createSignedState(userId, 10 * 60 * 1000, cfg.frontendUrl),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

async function exchangeCodeForTokens(code) {
  const cfg = getConfig();
  const body = new URLSearchParams({
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await axios.post(GOOGLE_TOKEN_URL, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 15_000,
  });
  return res.data;
}

async function getAccessTokenFromRefresh(refreshToken) {
  const cfg = getConfig();
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await axios.post(GOOGLE_TOKEN_URL, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 15_000,
  });
  return res.data.access_token;
}

async function fetchGoogleEmail(accessToken) {
  const res = await axios.get(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: 10_000,
  });
  return res.data?.email || '';
}

async function revokeRefreshToken(refreshToken) {
  if (!refreshToken) return;
  try {
    await axios.post(
      GOOGLE_REVOKE_URL,
      new URLSearchParams({ token: refreshToken }).toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10_000 }
    );
  } catch {
    // Token có thể đã hết hạn hoặc bị user thu hồi trước đó — bỏ qua lỗi
  }
}

// Dựng payload sự kiện Google Calendar theo quy tắc nghiệp vụ CTSV:
// - Chỉ đồng bộ 'Đã gửi' có deadline (và cập nhật '[Đã xong]' nếu 'Kết thúc' đã có google_event_id).
// - Nháp hoặc không có deadline -> trả null (không tạo sự kiện gây rác lịch điện thoại).
function buildCalendarEvent(task, { frontendUrl = '', studentCount = 0, recipientCount = 0, reminderRules = null } = {}) {
  if (!task || !task.deadline) return null;
  if (task.status === 'Nháp') return null;
  if (task.status === 'Kết thúc' && !task.google_event_id) return null;

  const endDate = new Date(task.deadline);
  if (Number.isNaN(endDate.getTime())) return null;
  const startDate = new Date(endDate.getTime() - 30 * 60 * 1000); // 30 phút kết thúc đúng deadline

  const isDone = task.status === 'Kết thúc';
  const priority = task.priority || 'Bình thường';
  const isCampaign = task.task_type === 'ChienDichPhanCong';

  let prefix = '[CTSV]';
  if (isDone) prefix = '[Đã xong]';
  else if (priority === 'Cao') prefix = '[CTSV - Cao]';
  else if (isCampaign) prefix = '[CTSV - Chiến dịch]';

  // Google Calendar colorId: '11'=Tomato(Đỏ), '10'=Basil(Xanh lá), '8'=Graphite(Xám)
  let colorId = '10';
  if (isDone || priority === 'Thấp') colorId = '8';
  else if (priority === 'Cao') colorId = '11';

  // Mốc nhắc trên điện thoại (phút trước sự kiện)
  let overrides = [];
  if (!isDone) {
    if (reminderRules !== null && reminderRules !== undefined) {
      const rules = normalizeReminderRules(reminderRules);
      overrides = rulesToOverrides(rules[priority] || rules['Bình thường']);
    } else if (priority === 'Cao') {
      overrides = [
        { method: 'popup', minutes: 3 * 24 * 60 }, // 3 ngày
        { method: 'popup', minutes: 24 * 60 },     // 1 ngày
        { method: 'popup', minutes: 120 },         // 2 giờ
      ];
    } else if (priority === 'Thấp') {
      overrides = [{ method: 'popup', minutes: 24 * 60 }]; // 1 ngày
    } else {
      const remindDays = Math.max(1, Number(task.remind_before_days) || 1);
      const mins = new Set([remindDays * 24 * 60, 120]);
      overrides = [...mins]
        .sort((a, b) => b - a)
        .map((minutes) => ({ method: 'popup', minutes }));
    }
  }

  const lines = [
    `Trạng thái: ${task.status}`,
    `Mức độ ưu tiên: ${priority}`,
    `Loại công việc: ${isCampaign ? 'Chiến dịch phân công SV' : 'Thông báo đơn'}`,
  ];
  if (task.semester) lines.push(`Học kỳ: ${task.semester}`);
  if (recipientCount > 0) lines.push(`Số người nhận email: ${recipientCount}`);
  if (studentCount > 0) lines.push(`Số sinh viên phân công: ${studentCount}`);
  if (frontendUrl && task.id) {
    lines.push('', `Mở công việc trên Web CTSV: ${frontendUrl}/cong-viec?taskId=${task.id}`);
  }

  return {
    summary: `${prefix} ${String(task.title || 'Công việc CTSV').trim()}`.slice(0, 240),
    description: lines.join('\n'),
    colorId,
    start: { dateTime: startDate.toISOString(), timeZone: 'Asia/Ho_Chi_Minh' },
    end: { dateTime: endDate.toISOString(), timeZone: 'Asia/Ho_Chi_Minh' },
    reminders: {
      useDefault: false,
      overrides,
    },
  };
}

async function getUserCalendarCreds(pool, userId) {
  if (!userId) return null;
  let r;
  try {
    r = await pool.query(
      `SELECT google_email, google_refresh_token_enc, google_calendar_id, google_connected_at, google_reminder_rules
       FROM users WHERE id = $1`,
      [userId]
    );
  } catch {
    r = await pool.query(
      `SELECT google_email, google_refresh_token_enc, google_calendar_id, google_connected_at
       FROM users WHERE id = $1`,
      [userId]
    );
  }
  const row = r.rows[0];
  if (!row || !row.google_refresh_token_enc) return null;
  const refreshToken = decryptSecret(row.google_refresh_token_enc);
  if (!refreshToken) return null;
  const hasCustomRules = Boolean(row.google_reminder_rules);
  return {
    email: row.google_email || '',
    refreshToken,
    calendarId: row.google_calendar_id || 'primary',
    connectedAt: row.google_connected_at,
    reminderRules: normalizeReminderRules(row.google_reminder_rules),
    hasCustomRules,
  };
}

async function getUserReminderRules(pool, userId) {
  if (!userId) return { rules: cloneDefaultReminderRules(), isCustom: false };
  try {
    const r = await pool.query(`SELECT google_reminder_rules FROM users WHERE id = $1`, [userId]);
    const raw = r.rows[0]?.google_reminder_rules;
    return { rules: normalizeReminderRules(raw), isCustom: Boolean(raw) };
  } catch {
    return { rules: cloneDefaultReminderRules(), isCustom: false };
  }
}

async function saveUserReminderRules(pool, userId, rulesOrNull) {
  if (rulesOrNull === null) {
    await pool.query(`UPDATE users SET google_reminder_rules = NULL WHERE id = $1`, [userId]);
    return { rules: cloneDefaultReminderRules(), isCustom: false };
  }
  const normalized = validateAndNormalizeReminderRules(rulesOrNull);
  await pool.query(
    `UPDATE users SET google_reminder_rules = $1::jsonb WHERE id = $2`,
    [JSON.stringify(normalized), userId]
  );
  return { rules: normalized, isCustom: true };
}

async function saveUserCalendarTokens(pool, userId, { email, refreshToken, calendarId = 'primary' }) {
  const enc = encryptSecret(refreshToken);
  await pool.query(
    `UPDATE users
     SET google_email = $1,
         google_refresh_token_enc = $2,
         google_calendar_id = $3,
         google_connected_at = CURRENT_TIMESTAMP
     WHERE id = $4`,
    [email || null, enc, calendarId, userId]
  );
}

async function clearUserCalendarTokens(pool, userId) {
  const creds = await getUserCalendarCreds(pool, userId);
  if (creds?.refreshToken) {
    await revokeRefreshToken(creds.refreshToken);
  }
  await pool.query(
    `UPDATE users
     SET google_email = NULL,
         google_refresh_token_enc = NULL,
         google_connected_at = NULL
     WHERE id = $1`,
    [userId]
  );
}

async function deleteCalendarEvent(pool, userId, googleEventId) {
  const cfg = getConfig();
  if (!cfg.configured || !googleEventId) return { deleted: false };
  const creds = await getUserCalendarCreds(pool, userId);
  if (!creds) return { deleted: false };
  const accessToken = await getAccessTokenFromRefresh(creds.refreshToken);
  try {
    await axios.delete(
      `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(creds.calendarId)}/events/${encodeURIComponent(googleEventId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15_000 }
    );
    return { deleted: true };
  } catch (err) {
    if (err.response?.status === 404 || err.response?.status === 410) return { deleted: true };
    throw err;
  }
}

async function syncTaskToCalendar(pool, taskId, userId, { requestOrigin = '' } = {}) {
  const cfg = getConfig(requestOrigin);
  if (!cfg.configured) return { synced: false, reason: 'not_configured' };
  const creds = await getUserCalendarCreds(pool, userId);
  if (!creds) return { synced: false, reason: 'not_connected' };

  const taskRes = await pool.query('SELECT * FROM tasks WHERE id = $1 AND created_by = $2', [taskId, userId]);
  const task = taskRes.rows[0];
  if (!task) return { synced: false, reason: 'not_found' };

  const [stRes, rcRes] = await Promise.all([
    pool.query('SELECT COUNT(*) AS n FROM task_assignments WHERE task_id = $1', [taskId]),
    pool.query('SELECT COUNT(*) AS n FROM task_recipients WHERE task_id = $1', [taskId]),
  ]);

  const eventBody = buildCalendarEvent(task, {
    frontendUrl: cfg.frontendUrl,
    studentCount: Number(stRes.rows[0]?.n || 0),
    recipientCount: Number(rcRes.rows[0]?.n || 0),
    reminderRules: creds.hasCustomRules ? creds.reminderRules : null,
  });

  // Nếu không đủ điều kiện lên lịch (vd bị xóa deadline hoặc về Nháp) nhưng trước đó đã tạo -> xóa sự kiện cũ
  if (!eventBody) {
    if (task.google_event_id) {
      await deleteCalendarEvent(pool, userId, task.google_event_id);
      await pool.query('UPDATE tasks SET google_event_id = NULL WHERE id = $1', [taskId]);
      return { synced: true, action: 'deleted' };
    }
    return { synced: false, reason: 'skipped' };
  }

  const accessToken = await getAccessTokenFromRefresh(creds.refreshToken);
  const baseUrl = `${GOOGLE_CALENDAR_API}/calendars/${encodeURIComponent(creds.calendarId)}/events`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

  if (task.google_event_id) {
    try {
      const upd = await axios.patch(
        `${baseUrl}/${encodeURIComponent(task.google_event_id)}`,
        eventBody,
        { headers, timeout: 15_000 }
      );
      return { synced: true, action: 'updated', eventId: upd.data?.id || task.google_event_id };
    } catch (err) {
      // Nếu user đã xóa tay sự kiện trên điện thoại (404/410) -> tạo mới lại
      if (err.response?.status !== 404 && err.response?.status !== 410) throw err;
    }
  }

  const created = await axios.post(baseUrl, eventBody, { headers, timeout: 15_000 });
  const eventId = created.data?.id || null;
  if (eventId) {
    await pool.query('UPDATE tasks SET google_event_id = $1 WHERE id = $2', [eventId, taskId]);
  }
  return { synced: true, action: 'created', eventId };
}

module.exports = {
  getConfig,
  resolveFrontendUrl,
  isLocalhostUrl,
  createSignedState,
  verifySignedState,
  getAuthUrl,
  exchangeCodeForTokens,
  getAccessTokenFromRefresh,
  fetchGoogleEmail,
  DEFAULT_REMINDER_RULES,
  MAX_REMINDERS_PER_PRIORITY,
  MAX_REMINDER_MINUTES,
  validateAndNormalizeReminderRules,
  normalizeReminderRules,
  rulesToOverrides,
  buildCalendarEvent,
  getUserCalendarCreds,
  getUserReminderRules,
  saveUserReminderRules,
  saveUserCalendarTokens,
  clearUserCalendarTokens,
  deleteCalendarEvent,
  syncTaskToCalendar,
};
