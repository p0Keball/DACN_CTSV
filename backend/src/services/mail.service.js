// Gửi mail SMTP (Gmail) + chế độ dry-run để test không chạm mail thật.
// Hỗ trợ cấu hình SMTP riêng theo từng tài khoản (mã hóa AES-256-GCM trong DB),
// nếu tài khoản chưa cài thì tự fallback về SMTP mặc định trong backend/.env.
// Tối ưu SMTP: Connection Pool (pool: true, rateLimit), cache transporter theo tài khoản,
// hàng đợi giới hạn đồng thời (MailQueue) và tự động retry khi gặp lỗi SMTP tạm thời (4xx/mạng).
const crypto = require('crypto');
const axios = require('axios');
const nodemailer = require('nodemailer');
const XLSX = require('xlsx');

const DRY_RUN = String(process.env.MAIL_DRY_RUN || '').toLowerCase() === 'true';
const GMAIL_UPLOAD_SEND_URL = 'https://www.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

const SMTP_MAX_CONNECTIONS = Math.max(1, Number(process.env.SMTP_MAX_CONNECTIONS || 2));
const SMTP_MAX_MESSAGES = Math.max(1, Number(process.env.SMTP_MAX_MESSAGES || 50));
const SMTP_RATE_DELTA = Math.max(100, Number(process.env.SMTP_RATE_DELTA || 1000));
const SMTP_RATE_LIMIT = Math.max(1, Number(process.env.SMTP_RATE_LIMIT || 2));
const SMTP_IDLE_TTL_MS = Math.max(60_000, Number(process.env.SMTP_IDLE_TTL_MS || 10 * 60 * 1000));

const MAIL_QUEUE_CONCURRENCY = Math.max(1, Number(process.env.MAIL_QUEUE_CONCURRENCY || 2));
const MAIL_RETRY_MAX = Math.max(0, Number(process.env.MAIL_RETRY_MAX || 3));
const MAIL_RETRY_BASE_MS = Math.max(50, Number(process.env.MAIL_RETRY_BASE_MS || 1000));

const encKey = () =>
  crypto.createHash('sha256')
    .update(String(process.env.SMTP_ENC_KEY || process.env.JWT_SECRET || 'dev-secret-change-me'))
    .digest();

function encryptSecret(plain) {
  const text = String(plain || '');
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(payload) {
  if (!payload) return '';
  try {
    const [ivHex, tagHex, dataHex] = String(payload).split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function buildTransportOptions(cfg, { pooled = true } = {}) {
  const host = cfg?.host || process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(cfg?.port || process.env.SMTP_PORT || 587);
  const opts = {
    host,
    port,
    secure: port === 465,
    auth: {
      user: cfg?.user ?? process.env.SMTP_USER ?? '',
      pass: cfg?.pass ?? process.env.SMTP_PASS ?? '',
    },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  };
  if (pooled) {
    opts.pool = true;
    opts.maxConnections = SMTP_MAX_CONNECTIONS;
    opts.maxMessages = SMTP_MAX_MESSAGES;
    opts.rateDelta = SMTP_RATE_DELTA;
    opts.rateLimit = SMTP_RATE_LIMIT;
  }
  return opts;
}

function credentialFingerprint(opts) {
  return crypto
    .createHash('sha256')
    .update(`${opts.host}|${opts.port}|${opts.auth.user}|${opts.auth.pass}`)
    .digest('hex');
}

// Cache pooled transporter theo khóa tài khoản (user:<id> hoặc default) để tái dùng kết nối TLS
const transporterCache = new Map();

function getPooledTransporter(cfg) {
  const hasCustom = !!(cfg && cfg.user && cfg.pass);
  const cacheKey = hasCustom
    ? (cfg.userId ? `user:${cfg.userId}` : `custom:${cfg.user}`)
    : 'default';
  const opts = buildTransportOptions(hasCustom ? cfg : null, { pooled: true });
  const fp = credentialFingerprint(opts);
  const cached = transporterCache.get(cacheKey);
  if (cached && cached.fingerprint === fp) {
    cached.lastUsedAt = Date.now();
    return cached.transporter;
  }
  if (cached) {
    try { cached.transporter.close(); } catch { /* bỏ qua */ }
    transporterCache.delete(cacheKey);
  }
  const transporter = nodemailer.createTransport(opts);
  transporterCache.set(cacheKey, { transporter, fingerprint: fp, lastUsedAt: Date.now() });
  return transporter;
}

function clearTransporterCache(userId) {
  if (userId === undefined || userId === null) {
    for (const entry of transporterCache.values()) {
      try { entry.transporter.close(); } catch { /* bỏ qua */ }
    }
    transporterCache.clear();
    return;
  }
  const key = typeof userId === 'string' && userId.includes(':') ? userId : `user:${userId}`;
  const entry = transporterCache.get(key);
  if (entry) {
    try { entry.transporter.close(); } catch { /* bỏ qua */ }
    transporterCache.delete(key);
  }
}

// Dọn các transporter nhàn rỗi lâu để tránh giữ socket mở vô ích (.unref() để không treo process/test)
const idleSweepTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of transporterCache.entries()) {
    if (now - entry.lastUsedAt > SMTP_IDLE_TTL_MS) {
      try { entry.transporter.close(); } catch { /* bỏ qua */ }
      transporterCache.delete(key);
    }
  }
}, Math.min(SMTP_IDLE_TTL_MS, 5 * 60 * 1000));
if (typeof idleSweepTimer.unref === 'function') idleSweepTimer.unref();

// Lỗi SMTP tạm thời (4xx như 421/450/451/452/454 hoặc rớt mạng) mới nên thử lại;
// lỗi 5xx (535 sai mật khẩu, 550 sai địa chỉ) trả lỗi ngay không retry.
function isTransientSmtpError(err) {
  if (!err) return false;
  const httpStatus = Number(err.response?.status || err.status);
  if (httpStatus === 429 || (httpStatus >= 500 && httpStatus < 600)) return true;
  if (httpStatus >= 400 && httpStatus < 500) return false;
  const rc = Number(err.responseCode);
  if (rc >= 400 && rc < 500) return true;
  if (rc >= 500 && rc < 600) return false;
  const code = String(err.code || '').toUpperCase();
  if (['ECONNRESET', 'ETIMEDOUT', 'ESOCKET', 'EPIPE', 'EAI_AGAIN', 'ECONNECTION', 'ENETUNREACH'].includes(code)) {
    return true;
  }
  const msg = String(err.message || '');
  if (/\b4(21|50|51|52|54)\b/.test(msg)) return true;
  return false;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Hàng đợi gửi mail nội bộ: giới hạn số tác vụ nạp file & gửi song song (tránh tràn RAM & rate-limit Gmail)
function createMailQueue({
  concurrency = MAIL_QUEUE_CONCURRENCY,
  maxRetries = MAIL_RETRY_MAX,
  retryBaseMs = MAIL_RETRY_BASE_MS,
  minIntervalMs = 0,
} = {}) {
  const limit = Math.max(1, Number(concurrency) || 1);
  const queue = [];
  let running = 0;
  let lastStartAt = 0;
  let processed = 0;
  let failed = 0;
  let retried = 0;

  const runJob = async (item) => {
    running += 1;
    try {
      if (minIntervalMs > 0) {
        const wait = minIntervalMs - (Date.now() - lastStartAt);
        if (wait > 0) await sleep(wait);
      }
      lastStartAt = Date.now();

      let attempt = 0;
      while (true) {
        try {
          const val = await item.fn();
          processed += 1;
          item.resolve(val);
          return;
        } catch (err) {
          const retriesAllowed = item.maxRetries ?? maxRetries;
          if (attempt < retriesAllowed && isTransientSmtpError(err)) {
            attempt += 1;
            retried += 1;
            const delay = retryBaseMs * (2 ** (attempt - 1));
            await sleep(delay);
            continue;
          }
          failed += 1;
          item.reject(err);
          return;
        }
      }
    } finally {
      running -= 1;
      drain();
    }
  };

  const drain = () => {
    while (running < limit && queue.length > 0) {
      const next = queue.shift();
      runJob(next);
    }
  };

  const enqueue = (fn, opts = {}) =>
    new Promise((resolve, reject) => {
      queue.push({ fn, resolve, reject, maxRetries: opts.maxRetries });
      drain();
    });

  const getStats = () => ({
    concurrency: limit,
    running,
    queued: queue.length,
    processed,
    failed,
    retried,
  });

  return { enqueue, getStats };
}

const mailQueue = createMailQueue({
  concurrency: MAIL_QUEUE_CONCURRENCY,
  maxRetries: MAIL_RETRY_MAX,
  retryBaseMs: MAIL_RETRY_BASE_MS,
});

// Đóng gói email (UTF-8 tiếng Việt, HTML, To/Cc, file đính kèm) thành Buffer chuẩn RFC-2822 (message/rfc822)
// bằng chính streamTransport tích hợp sẵn trong nodemailer (không cần cài thêm thư viện).
async function buildRawMimeMessage({ from, to, cc, subject, html, attachments }) {
  const compiler = nodemailer.createTransport({
    streamTransport: true,
    newline: 'unix',
    buffer: true,
  });
  const info = await compiler.sendMail({
    from,
    to,
    cc: cc && cc.length ? cc : undefined,
    subject,
    html,
    attachments: Array.isArray(attachments) && attachments.length ? attachments : undefined,
  });
  return info.message;
}

async function fetchGmailAccessToken(refreshToken) {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    const e = new Error('Chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET ở backend (.env)');
    e.status = 400;
    throw e;
  }
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await axios.post(GOOGLE_TOKEN_URL, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 15_000,
  });
  return res.data.access_token;
}

// Gửi email qua Gmail REST API (HTTPS cổng 443) — vượt tường lửa chặn cổng SMTP trên Render Free.
async function sendViaGmailApi({ to, cc, subject, html, attachments, gmailConfig }) {
  const from = gmailConfig.from
    ? `${gmailConfig.from} <${gmailConfig.email}>`
    : gmailConfig.email;
  const rawBuffer = await buildRawMimeMessage({ from, to, cc, subject, html, attachments });
  try {
    const accessToken = gmailConfig.accessToken || await fetchGmailAccessToken(gmailConfig.refreshToken);
    const res = await axios.post(GMAIL_UPLOAD_SEND_URL, rawBuffer, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'message/rfc822',
      },
      maxBodyLength: 36 * 1024 * 1024,
      maxContentLength: 36 * 1024 * 1024,
      timeout: 30_000,
    });
    return { messageId: res.data?.id || 'gmail-api', from, transport: 'gmail-api' };
  } catch (err) {
    const status = err.response?.status;
    const gMsg = String(err.response?.data?.error?.message || err.response?.data?.error_description || err.message || '');
    if (status === 403 && /insufficient|scope/i.test(gMsg)) {
      const e = new Error('Tài khoản Google chưa cấp quyền gửi email (gmail.send) — hãy vào Cài đặt → tab Google bấm "Đổi / Kết nối lại tài khoản Google" 1 lần nữa.');
      e.status = 400;
      throw e;
    }
    if (status === 403 && /has not been used|disabled/i.test(gMsg)) {
      const e = new Error('Chưa bật Gmail API trên Google Cloud Console — hãy tìm "Gmail API" và bấm Enable.');
      e.status = 400;
      throw e;
    }
    if (status === 400 && /invalid_grant/i.test(gMsg)) {
      const e = new Error('Phiên kết nối Google đã hết hạn hoặc bị thu hồi — hãy vào Cài đặt → tab Google kết nối lại.');
      e.status = 400;
      throw e;
    }
    throw err;
  }
}

async function sendMailNow({ to, cc, subject, html, attachments, smtpConfig, gmailConfig }) {
  const hasGmail = !!(gmailConfig && gmailConfig.refreshToken && gmailConfig.email);
  const hasCustomSmtp = !!(smtpConfig && smtpConfig.user && smtpConfig.pass);
  const from = hasGmail
    ? (gmailConfig.from ? `${gmailConfig.from} <${gmailConfig.email}>` : gmailConfig.email)
    : hasCustomSmtp
      ? (smtpConfig.from ? `${smtpConfig.from} <${smtpConfig.user}>` : smtpConfig.user)
      : (process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@localhost');
  const atts = Array.isArray(attachments) && attachments.length ? attachments : undefined;
  const transport = hasGmail ? 'gmail-api' : 'smtp';

  if (DRY_RUN) {
    console.log(`[MAIL-DRY-RUN] via=${transport} from=${from} to=${(to || []).join(',')} cc=${(cc || []).join(',')} subject=${subject} attachments=${atts ? atts.length : 0}`);
    return { dryRun: true, messageId: 'dry-run', from, transport };
  }

  // Ưu tiên 1: Gmail REST API (HTTPS 443 — chạy ổn định trên Render Free, không bị chặn port 587/465)
  if (hasGmail) {
    return sendViaGmailApi({ to, cc, subject, html, attachments: atts, gmailConfig });
  }

  // Ưu tiên 2 (Fallback): SMTP Pool (dùng tốt trên Local / VPS / Render trả phí)
  if (!hasCustomSmtp && (!process.env.SMTP_USER || !process.env.SMTP_PASS)) {
    const e = new Error('Chưa kết nối Google (Gmail API) và cũng chưa cấu hình SMTP cá nhân / hệ thống.');
    e.status = 500;
    throw e;
  }
  const transporter = getPooledTransporter(hasCustomSmtp ? smtpConfig : null);
  const info = await transporter.sendMail({
    from,
    to,
    cc: cc && cc.length ? cc : undefined,
    subject,
    html,
    attachments: atts,
  });
  return { messageId: info.messageId, from, transport: 'smtp' };
}

// Mặc định sendMail đi qua mailQueue (kiểm soát concurrency + retry lỗi SMTP tạm thời)
async function sendMail(payload) {
  return mailQueue.enqueue(() => sendMailNow(payload));
}

// Kiểm tra đăng nhập SMTP (không gửi mail) — dùng cho nút "Gửi thử" ở trang Cài đặt.
async function verifySmtp(smtpConfig) {
  const hasCustom = !!(smtpConfig && smtpConfig.user && smtpConfig.pass);
  if (!hasCustom && (!process.env.SMTP_USER || !process.env.SMTP_PASS)) {
    const e = new Error('Chưa cấu hình Gmail cá nhân (Cài đặt) và backend cũng chưa có SMTP mặc định (.env)');
    e.status = 400;
    throw e;
  }
  const transporter = nodemailer.createTransport(buildTransportOptions(hasCustom ? smtpConfig : null, { pooled: false }));
  try {
    await transporter.verify();
    return { user: hasCustom ? smtpConfig.user : process.env.SMTP_USER };
  } finally {
    try { transporter.close(); } catch { /* bỏ qua */ }
  }
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Dựng bảng HTML phân công SV (tối đa 50 dòng trong nội dung email) và LUÔN tạo file Excel
// `phan-cong-sinh-vien.xlsx` đầy đủ bất cứ khi nào có ít nhất 1 sinh viên được phân công.
function buildAssignmentEmailPayload(assignRows, baseHtml = '', { cap = 50, insertBeforeClosing } = {}) {
  const rows = Array.isArray(assignRows) ? assignRows : [];
  let html = baseHtml || '';
  if (rows.length === 0) return { html, attachment: null };

  const placeBlock = typeof insertBeforeClosing === 'function'
    ? insertBeforeClosing
    : (cur, blk) => cur + blk;

  const shown = rows.slice(0, cap);
  const hidden = rows.length - shown.length;
  const fullName = (r) => `${r.first_name || ''} ${r.last_name || ''}`.trim();
  const bodyRows = shown
    .map((r) => `<tr><td>${esc(r.student_id)}</td><td>${esc(fullName(r))}</td><td>${esc(r.class_code || '')}</td></tr>`)
    .join('');

  const tableHtml = `\n<p><strong>Các sinh viên được phân công (${rows.length}):</strong></p>
<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:13px;min-width:360px">
<thead><tr style="background:#f0f0f0"><th align="left">MSSV</th><th align="left">Họ tên</th><th align="left">Lớp</th></tr></thead>
<tbody>${bodyRows}</tbody>
</table>`;
  html = placeBlock(html, tableHtml);

  if (hidden > 0) {
    const note = `\n<p>… và ${hidden} sinh viên khác (xem file Excel đính kèm).</p>`;
    html = placeBlock(html, note);
  }

  const data = rows.map((r) => ({
    'MSSV': r.student_id,
    'Họ tên': fullName(r),
    'Lớp': r.class_code || '',
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'PhanCong');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  return {
    html,
    attachment: { filename: 'phan-cong-sinh-vien.xlsx', content: buf },
  };
}

const reminderHtml = (task) => `
<p>Kính gửi quý thầy/cô,</p>
<p>Công việc <strong>${esc(task.title)}</strong> đến hạn lúc <strong>${task.deadline ? new Date(task.deadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'chưa rõ'}</strong>.</p>
<p>Trợ lý CTSV đề nghị quý thầy/cô kiểm tra và phản hồi trước thời hạn trên.</p>
<p>Trân trọng cảm ơn!</p>`;

const overdueHtml = (task) => `
<p>Kính gửi quý thầy/cô,</p>
<p>Công việc <strong>${esc(task.title)}</strong> đã <strong style="color:red">quá hạn</strong> (hạn: ${task.deadline ? new Date(task.deadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'chưa rõ'}).</p>
<p>Trợ lý CTSV đề nghị quý thầy/cô cập nhật tiến độ sớm nhất có thể.</p>
<p>Trân trọng cảm ơn!</p>`;

module.exports = {
  sendMail,
  sendMailNow,
  sendViaGmailApi,
  buildRawMimeMessage,
  verifySmtp,
  reminderHtml,
  overdueHtml,
  buildAssignmentEmailPayload,
  DRY_RUN,
  encryptSecret,
  decryptSecret,
  buildTransportOptions,
  getPooledTransporter,
  clearTransporterCache,
  isTransientSmtpError,
  createMailQueue,
  mailQueue,
};
