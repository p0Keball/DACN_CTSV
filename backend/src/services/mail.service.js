// Gửi mail SMTP (Gmail) + chế độ dry-run để test không chạm mail thật.
// Hỗ trợ cấu hình SMTP riêng theo từng tài khoản (mã hóa AES-256-GCM trong DB),
// nếu tài khoản chưa cài thì tự fallback về SMTP mặc định trong backend/.env.
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const DRY_RUN = String(process.env.MAIL_DRY_RUN || '').toLowerCase() === 'true';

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

let defaultTransporter = null;
function getDefaultTransporter() {
  if (defaultTransporter) return defaultTransporter;
  defaultTransporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: {
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
    },
  });
  return defaultTransporter;
}

function createCustomTransporter(cfg) {
  const port = Number(cfg.port || process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: cfg.host || process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
}

async function sendMail({ to, cc, subject, html, attachments, smtpConfig }) {  const hasCustom = !!(smtpConfig && smtpConfig.user && smtpConfig.pass);
  const from = hasCustom
    ? (smtpConfig.from ? `${smtpConfig.from} <${smtpConfig.user}>` : smtpConfig.user)
    : (process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@localhost');
  const atts = Array.isArray(attachments) && attachments.length ? attachments : undefined;
  if (DRY_RUN) {
    console.log(`[MAIL-DRY-RUN] from=${from} to=${(to || []).join(',')} cc=${(cc || []).join(',')} subject=${subject} attachments=${atts ? atts.length : 0}`);
    return { dryRun: true, messageId: 'dry-run', from };
  }
  if (!hasCustom && (!process.env.SMTP_USER || !process.env.SMTP_PASS)) {
    const e = new Error('Chưa cấu hình SMTP cá nhân (trong Cài đặt) hoặc SMTP mặc định ở backend (.env)');
    e.status = 500;
    throw e;
  }
  const transporter = hasCustom ? createCustomTransporter(smtpConfig) : getDefaultTransporter();
  const info = await transporter.sendMail({
    from,
    to,
    cc: cc && cc.length ? cc : undefined,
    subject,
    html,
    attachments: atts,
  });
  return { messageId: info.messageId, from };
}

// Kiểm tra đăng nhập SMTP (không gửi mail) — dùng cho nút "Gửi thử" ở trang Cài đặt.
async function verifySmtp(smtpConfig) {
  const hasCustom = !!(smtpConfig && smtpConfig.user && smtpConfig.pass);
  if (!hasCustom && (!process.env.SMTP_USER || !process.env.SMTP_PASS)) {
    const e = new Error('Chưa cấu hình Gmail cá nhân (Cài đặt) và backend cũng chưa có SMTP mặc định (.env)');
    e.status = 400;
    throw e;
  }
  const transporter = hasCustom ? createCustomTransporter(smtpConfig) : getDefaultTransporter();
  await transporter.verify();
  return { user: hasCustom ? smtpConfig.user : process.env.SMTP_USER };
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
  verifySmtp,
  reminderHtml,
  overdueHtml,
  DRY_RUN,
  encryptSecret,
  decryptSecret,
};
