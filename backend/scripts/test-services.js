// Kiểm thử đơn vị các service lõi (không cần kết nối DB/SMTP thật, luôn chạy MAIL_DRY_RUN=true)
const test = require('node:test');
const assert = require('node:assert/strict');

test('eoffice.service mock provider trả danh sách và chi tiết văn bản', async () => {
  process.env.EOFFICE_PROVIDER = 'mock';
  delete require.cache[require.resolve('../src/services/eoffice.service')];
  const eoffice = require('../src/services/eoffice.service');

  assert.equal(eoffice.PROVIDER, 'mock');
  const list = await eoffice.getDocuments();
  assert.ok(Array.isArray(list.data) && list.data.length >= 2);
  assert.equal(list.pageInfo.totalRecordCount, list.data.length);

  const detail = await eoffice.getDocumentDetail('mock-doc-1');
  assert.equal(detail.id, 'mock-doc-1');
  assert.ok(detail.summaryText.length > 0);

  await assert.rejects(() => eoffice.getDocumentDetail('khong-ton-tai'), { status: 404 });
});

test('mail.service dry-run và escape HTML trong template nhắc hạn', async () => {
  process.env.MAIL_DRY_RUN = 'true';
  delete require.cache[require.resolve('../src/services/mail.service')];
  const mail = require('../src/services/mail.service');

  assert.equal(mail.DRY_RUN, true);
  const res = await mail.sendMail({
    to: ['gvcn@dlu.edu.vn'],
    cc: ['khoa@dlu.edu.vn'],
    subject: 'Test nhắc hạn',
    html: '<p>Nội dung</p>',
  });
  assert.equal(res.dryRun, true);
  assert.equal(res.messageId, 'dry-run');

  const html = mail.reminderHtml({ title: '<script>alert(1)</script>', deadline: '2026-12-20T09:00:00Z' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  const overdue = mail.overdueHtml({ title: 'Họp lớp', deadline: null });
  assert.ok(overdue.includes('quá hạn'));
  assert.ok(overdue.includes('chưa rõ'));
});

test('mail.service bật SMTP Connection Pool và cache transporter theo tài khoản', () => {
  process.env.MAIL_DRY_RUN = 'true';
  delete require.cache[require.resolve('../src/services/mail.service')];
  const mail = require('../src/services/mail.service');

  const opts = mail.buildTransportOptions({ user: 'a@dlu.edu.vn', pass: 'app-pass' }, { pooled: true });
  assert.equal(opts.pool, true);
  assert.ok(opts.maxConnections >= 1);
  assert.ok(opts.rateLimit >= 1);
  assert.ok(opts.rateDelta >= 100);

  const t1 = mail.getPooledTransporter({ userId: 7, user: 'a@dlu.edu.vn', pass: 'pass-1' });
  const t2 = mail.getPooledTransporter({ userId: 7, user: 'a@dlu.edu.vn', pass: 'pass-1' });
  assert.equal(t1, t2, 'Cùng tài khoản & mật khẩu phải tái dùng cùng transporter');

  // Đổi mật khẩu -> tự đóng transporter cũ và tạo mới
  const t3 = mail.getPooledTransporter({ userId: 7, user: 'a@dlu.edu.vn', pass: 'pass-2' });
  assert.notEqual(t3, t1, 'Đổi mật khẩu phải tạo transporter mới');

  // Xóa cache thủ công (khi user lưu/xóa SMTP ở trang Cài đặt)
  mail.clearTransporterCache(7);
  const t4 = mail.getPooledTransporter({ userId: 7, user: 'a@dlu.edu.vn', pass: 'pass-2' });
  assert.notEqual(t4, t3);

  mail.clearTransporterCache();
});

test('MailQueue xử lý 100 email đồng thời (dry-run) mà giới hạn concurrency chặt', async () => {
  process.env.MAIL_DRY_RUN = 'true';
  delete require.cache[require.resolve('../src/services/mail.service')];
  const mail = require('../src/services/mail.service');

  const origLog = console.log;
  console.log = () => {}; // tắt 100 dòng log dry-run cho gọn kết quả test
  try {
    const queue = mail.createMailQueue({ concurrency: 3, maxRetries: 2, retryBaseMs: 10 });
    let inFlight = 0;
    let maxInFlight = 0;

    const jobs = Array.from({ length: 100 }, (_, idx) =>
      queue.enqueue(async () => {
        inFlight += 1;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        // Giả lập độ trễ mạng/nạp buffer ngắn
        await new Promise((r) => setTimeout(r, 5));
        const out = await mail.sendMailNow({
          to: [`gv${idx}@dlu.edu.vn`],
          subject: `Stress test #${idx + 1}`,
          html: '<p>Dry-run</p>',
        });
        inFlight -= 1;
        return out;
      })
    );

    const results = await Promise.all(jobs);
    assert.equal(results.length, 100);
    assert.ok(results.every((r) => r.dryRun === true));
    assert.ok(maxInFlight >= 1 && maxInFlight <= 3, `maxInFlight=${maxInFlight} phải <= 3`);

    const stats = queue.getStats();
    assert.equal(stats.running, 0);
    assert.equal(stats.queued, 0);
    assert.equal(stats.processed, 100);
    assert.equal(stats.failed, 0);
  } finally {
    console.log = origLog;
  }
});

test('MailQueue tự retry lỗi SMTP tạm thời (421/ECONNRESET) và không retry lỗi vĩnh viễn (535)', async () => {
  process.env.MAIL_DRY_RUN = 'true';
  delete require.cache[require.resolve('../src/services/mail.service')];
  const mail = require('../src/services/mail.service');

  assert.equal(mail.isTransientSmtpError({ responseCode: 421, message: 'Too many connections' }), true);
  assert.equal(mail.isTransientSmtpError({ code: 'ECONNRESET' }), true);
  assert.equal(mail.isTransientSmtpError({ responseCode: 535, message: 'Invalid login' }), false);
  assert.equal(mail.isTransientSmtpError({ responseCode: 550, message: 'User unknown' }), false);

  const queue = mail.createMailQueue({ concurrency: 2, maxRetries: 3, retryBaseMs: 10 });

  // 1. Lỗi tạm thời 2 lần rồi thành công ở lần thứ 3
  let transientAttempts = 0;
  const ok = await queue.enqueue(async () => {
    transientAttempts += 1;
    if (transientAttempts < 3) {
      const err = new Error('421 4.7.0 Try again later');
      err.responseCode = 421;
      throw err;
    }
    return 'sent-after-retry';
  });
  assert.equal(ok, 'sent-after-retry');
  assert.equal(transientAttempts, 3);
  assert.equal(queue.getStats().retried, 2);

  // 2. Lỗi vĩnh viễn 535 -> dừng ngay sau 1 lần thử, không tăng retried
  let permAttempts = 0;
  await assert.rejects(
    () => queue.enqueue(async () => {
      permAttempts += 1;
      const err = new Error('535 Username and Password not accepted');
      err.responseCode = 535;
      throw err;
    }),
    /535/
  );
  assert.equal(permAttempts, 1);
  assert.equal(queue.getStats().retried, 2);
  assert.equal(queue.getStats().failed, 1);
});

test('googleCalendar.service ký/xác thực OAuth state và dựng sự kiện đúng quy tắc ưu tiên', () => {
  process.env.JWT_SECRET = 'test-secret-gcal';
  delete require.cache[require.resolve('../src/services/googleCalendar.service')];
  const gcal = require('../src/services/googleCalendar.service');

  // 1. State HMAC hợp lệ, bị sửa và hết hạn
  const state = gcal.createSignedState(42, 60_000);
  const parsed = gcal.verifySignedState(state);
  assert.equal(parsed?.userId, 42);
  assert.equal(gcal.verifySignedState(`${state}tampered`), null);
  const expired = gcal.createSignedState(42, -1000);
  assert.equal(gcal.verifySignedState(expired), null);

  // 2. Nháp hoặc không có deadline -> không tạo sự kiện
  assert.equal(gcal.buildCalendarEvent({ id: 1, title: 'Nháp', status: 'Nháp', deadline: '2026-12-20T10:00:00Z' }), null);
  assert.equal(gcal.buildCalendarEvent({ id: 2, title: 'Không hạn', status: 'Đã gửi', deadline: null }), null);
  assert.equal(gcal.buildCalendarEvent({ id: 3, title: 'Đã xong chưa sync', status: 'Kết thúc', deadline: '2026-12-20T10:00:00Z' }), null);

  // 3. Ưu tiên Cao -> màu Đỏ ('11') + 3 mốc nhắc (3 ngày, 1 ngày, 2 giờ)
  const highEv = gcal.buildCalendarEvent(
    { id: 10, title: 'Nộp hồ sơ BHYT', status: 'Đã gửi', priority: 'Cao', deadline: '2026-12-20T10:00:00Z', semester: 'HK1 2026-2027' },
    { frontendUrl: 'http://localhost:5173', studentCount: 25, recipientCount: 4 }
  );
  assert.equal(highEv.colorId, '11');
  assert.ok(highEv.summary.startsWith('[CTSV - Cao]'));
  assert.deepEqual(highEv.reminders.overrides.map((o) => o.minutes), [4320, 1440, 120]);
  assert.ok(highEv.description.includes('taskId=10'));
  assert.ok(highEv.description.includes('Số sinh viên phân công: 25'));

  // 4. Bình thường (remind_before_days=2) -> màu Xanh lá ('10') + [2 ngày, 2 giờ]
  const normalEv = gcal.buildCalendarEvent(
    { id: 11, title: 'Họp BCS lớp', status: 'Đã gửi', priority: 'Bình thường', task_type: 'ChienDichPhanCong', remind_before_days: 2, deadline: '2026-12-22T09:00:00Z' }
  );
  assert.equal(normalEv.colorId, '10');
  assert.ok(normalEv.summary.startsWith('[CTSV - Chiến dịch]'));
  assert.deepEqual(normalEv.reminders.overrides.map((o) => o.minutes), [2880, 120]);

  // 5. Kết thúc (đã từng sync) -> [Đã xong], màu Xám ('8'), tắt chuông nhắc
  const doneEv = gcal.buildCalendarEvent(
    { id: 12, title: 'Việc đã xong', status: 'Kết thúc', priority: 'Cao', deadline: '2026-12-20T10:00:00Z', google_event_id: 'evt_abc' }
  );
  assert.equal(doneEv.colorId, '8');
  assert.ok(doneEv.summary.startsWith('[Đã xong]'));
  assert.deepEqual(doneEv.reminders.overrides, []);

  // 6. resolveFrontendUrl luôn ưu tiên domain công khai (Vercel) thay vì localhost
  const oldFront = process.env.FRONTEND_URL;
  const oldCors = process.env.CORS_ORIGIN;
  try {
    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.CORS_ORIGIN = 'http://localhost:5173,https://tro-ly-ctsv.vercel.app';
    assert.equal(gcal.resolveFrontendUrl(), 'https://tro-ly-ctsv.vercel.app');
    assert.equal(gcal.resolveFrontendUrl('https://custom.vercel.app'), 'https://custom.vercel.app');

    process.env.FRONTEND_URL = 'https://prod-ctsv.vercel.app/';
    assert.equal(gcal.resolveFrontendUrl('https://other.vercel.app'), 'https://prod-ctsv.vercel.app');

    process.env.FRONTEND_URL = 'http://localhost:5173';
    process.env.CORS_ORIGIN = 'http://localhost:5173';
    assert.equal(gcal.resolveFrontendUrl(), 'http://localhost:5173');
  } finally {
    if (oldFront === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = oldFront;
    if (oldCors === undefined) delete process.env.CORS_ORIGIN; else process.env.CORS_ORIGIN = oldCors;
  }
});

test('Hybrid Mail: đóng gói RFC-2822 MIME tiếng Việt + ưu tiên Gmail API, fallback SMTP (dry-run)', async () => {
  process.env.MAIL_DRY_RUN = 'true';
  process.env.GOOGLE_CLIENT_ID = 'test-client-id';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
  delete require.cache[require.resolve('../src/services/mail.service')];
  delete require.cache[require.resolve('../src/services/googleCalendar.service')];
  const mail = require('../src/services/mail.service');
  const gcal = require('../src/services/googleCalendar.service');

  // 1. OAuth URL phải xin đồng thời cả calendar.events và gmail.send
  const authUrl = gcal.getAuthUrl(99);
  assert.ok(authUrl.includes('calendar.events'));
  assert.ok(authUrl.includes('gmail.send'));

  // 2. Đóng gói MIME buffer tiếng Việt + file đính kèm
  const raw = await mail.buildRawMimeMessage({
    from: 'Trợ lý CTSV <ctsv@dlu.edu.vn>',
    to: ['gvcn@dlu.edu.vn'],
    cc: ['khoa@dlu.edu.vn'],
    subject: '[THÔNG BÁO] - Kế hoạch họp lớp học kỳ 2',
    html: '<p>Kính gửi Quý Thầy/Cô</p>',
    attachments: [{ filename: 'danh-sach.txt', content: Buffer.from('MSSV,HoTen\n2312646,Khanh', 'utf8') }],
  });
  assert.ok(Buffer.isBuffer(raw) && raw.length > 100);
  const mimeText = raw.toString('utf8');
  assert.ok(mimeText.includes('To: gvcn@dlu.edu.vn'));
  assert.ok(mimeText.includes('Cc: khoa@dlu.edu.vn'));
  assert.ok(mimeText.includes('danh-sach.txt'));

  // 3. Có gmailConfig -> ưu tiên Gmail REST API
  const viaGmail = await mail.sendMailNow({
    to: ['gvcn@dlu.edu.vn'],
    subject: 'Test Gmail API',
    html: '<p>Hi</p>',
    gmailConfig: { email: 'troly@gmail.com', refreshToken: 'rt_dummy', from: 'Trợ lý CTSV' },
    smtpConfig: { user: 'fallback@gmail.com', pass: 'app-pass' },
  });
  assert.equal(viaGmail.dryRun, true);
  assert.equal(viaGmail.transport, 'gmail-api');
  assert.ok(viaGmail.from.includes('troly@gmail.com'));

  // 4. Không có gmailConfig -> fallback về SMTP
  const viaSmtp = await mail.sendMailNow({
    to: ['gvcn@dlu.edu.vn'],
    subject: 'Test SMTP fallback',
    html: '<p>Hi</p>',
    smtpConfig: { user: 'fallback@gmail.com', pass: 'app-pass' },
  });
  assert.equal(viaSmtp.dryRun, true);
  assert.equal(viaSmtp.transport, 'smtp');

  // 5. Phân loại retry cho Gmail API HTTP status
  assert.equal(mail.isTransientSmtpError({ response: { status: 429 } }), true);
  assert.equal(mail.isTransientSmtpError({ response: { status: 503 } }), true);
  assert.equal(mail.isTransientSmtpError({ response: { status: 403 } }), false);
  assert.equal(mail.isTransientSmtpError({ response: { status: 401 } }), false);
});

test('googleCalendar.service tùy chỉnh số ngày/giờ và số lần nhắc theo mức ưu tiên', () => {
  delete require.cache[require.resolve('../src/services/googleCalendar.service')];
  const gcal = require('../src/services/googleCalendar.service');

  // 1. Validate & chuẩn hóa: khử trùng 1 ngày vs 24 giờ, sắp xếp giảm dần theo số phút
  const normalized = gcal.validateAndNormalizeReminderRules({
    'Cao': [
      { value: 2, unit: 'hours' },
      { value: 1, unit: 'days' },
      { value: 24, unit: 'hours' },
      { value: 5, unit: 'days' },
    ],
    'Bình thường': [
      { value: 6, unit: 'hours' },
    ],
    'Thấp': [],
  });
  assert.deepEqual(normalized['Cao'], [
    { value: 5, unit: 'days' },
    { value: 1, unit: 'days' },
    { value: 2, unit: 'hours' },
  ]);
  assert.deepEqual(normalized['Bình thường'], [{ value: 6, unit: 'hours' }]);
  assert.deepEqual(normalized['Thấp'], []);

  // 2. Từ chối các trường hợp không hợp lệ (status 400)
  assert.throws(
    () => gcal.validateAndNormalizeReminderRules({
      'Cao': Array.from({ length: 6 }, (_, i) => ({ value: i + 1, unit: 'hours' })),
    }),
    (err) => err.status === 400
  );
  assert.throws(
    () => gcal.validateAndNormalizeReminderRules({ 'Cao': [{ value: 0, unit: 'days' }] }),
    (err) => err.status === 400
  );
  assert.throws(
    () => gcal.validateAndNormalizeReminderRules({ 'Cao': [{ value: 29, unit: 'days' }] }),
    (err) => err.status === 400
  );
  assert.throws(
    () => gcal.validateAndNormalizeReminderRules({ 'Cao': [{ value: 673, unit: 'hours' }] }),
    (err) => err.status === 400
  );
  assert.throws(
    () => gcal.validateAndNormalizeReminderRules({ 'Cao': [{ value: 10, unit: 'minutes' }] }),
    (err) => err.status === 400
  );

  // 3. buildCalendarEvent áp dụng đúng reminderRules tùy chỉnh (kể cả 0 mốc nhắc)
  const customHigh = gcal.buildCalendarEvent(
    { id: 20, title: 'Nộp báo cáo', status: 'Đã gửi', priority: 'Cao', deadline: '2026-12-25T10:00:00Z' },
    { reminderRules: normalized }
  );
  assert.deepEqual(customHigh.reminders.overrides.map((o) => o.minutes), [7200, 1440, 120]);

  const customNormal = gcal.buildCalendarEvent(
    { id: 21, title: 'Thông báo thường', status: 'Đã gửi', priority: 'Bình thường', deadline: '2026-12-25T10:00:00Z' },
    { reminderRules: normalized }
  );
  assert.deepEqual(customNormal.reminders.overrides.map((o) => o.minutes), [360]);

  const customLow = gcal.buildCalendarEvent(
    { id: 22, title: 'Việc ưu tiên thấp', status: 'Đã gửi', priority: 'Thấp', deadline: '2026-12-25T10:00:00Z' },
    { reminderRules: normalized }
  );
  assert.deepEqual(customLow.reminders.overrides, []);

  // 4. Không truyền reminderRules vẫn giữ hành vi mặc định cũ
  const fallbackNormal = gcal.buildCalendarEvent(
    { id: 23, title: 'Mặc định', status: 'Đã gửi', priority: 'Bình thường', remind_before_days: 2, deadline: '2026-12-25T10:00:00Z' }
  );
  assert.deepEqual(fallbackNormal.reminders.overrides.map((o) => o.minutes), [2880, 120]);
});

test('buildAssignmentEmailPayload luôn đính kèm file Excel khi có phân công SV (cả <=50 và >50 SV, dry-run)', async () => {
  process.env.MAIL_DRY_RUN = 'true';
  delete require.cache[require.resolve('../src/services/mail.service')];
  const mail = require('../src/services/mail.service');
  const XLSX = require('xlsx');

  // 1. Không có SV phân công -> không chèn bảng, không tạo file Excel
  const empty = mail.buildAssignmentEmailPayload([], '<p>Nội dung</p>');
  assert.equal(empty.html, '<p>Nội dung</p>');
  assert.equal(empty.attachment, null);

  // 2. Có 3 SV (<= 50) -> chèn bảng HTML đủ 3 dòng VÀ vẫn đính kèm file Excel 3 dòng
  const smallRows = [
    { student_id: '2312646', first_name: 'Trần Quốc', last_name: 'Khánh', class_code: 'CTK47A' },
    { student_id: '2312637', first_name: 'Trần Gia', last_name: 'Huy', class_code: 'CTK47A' },
    { student_id: '2312690', first_name: 'Nguyễn Nhất', last_name: 'Minh', class_code: 'CTK47B' },
  ];
  const small = mail.buildAssignmentEmailPayload(smallRows, '<p>Kính gửi</p>');
  assert.ok(small.html.includes('Các sinh viên được phân công (3)'));
  assert.ok(!small.html.includes('sinh viên khác'));
  assert.ok(small.attachment && small.attachment.filename === 'phan-cong-sinh-vien.xlsx');
  assert.ok(Buffer.isBuffer(small.attachment.content) && small.attachment.content.length > 0);

  const wbSmall = XLSX.read(small.attachment.content, { type: 'buffer' });
  const parsedSmall = XLSX.utils.sheet_to_json(wbSmall.Sheets['PhanCong']);
  assert.equal(parsedSmall.length, 3);
  assert.equal(parsedSmall[0]['MSSV'], '2312646');
  assert.equal(parsedSmall[0]['Họ tên'], 'Trần Quốc Khánh');
  assert.equal(parsedSmall[0]['Lớp'], 'CTK47A');

  // 3. Có 65 SV (> 50) -> bảng HTML tối đa 50 dòng + ghi chú 15 SV khác + Excel đủ cả 65 dòng
  const largeRows = Array.from({ length: 65 }, (_, i) => ({
    student_id: `2310${String(i + 1).padStart(3, '0')}`,
    first_name: 'Sinh viên',
    last_name: `#${i + 1}`,
    class_code: 'CTK47A',
  }));
  const large = mail.buildAssignmentEmailPayload(largeRows, '<p>Nội dung</p>');
  assert.ok(large.html.includes('Các sinh viên được phân công (65)'));
  assert.ok(large.html.includes('… và 15 sinh viên khác (xem file Excel đính kèm).'));
  assert.ok(large.attachment && large.attachment.filename === 'phan-cong-sinh-vien.xlsx');

  const wbLarge = XLSX.read(large.attachment.content, { type: 'buffer' });
  const parsedLarge = XLSX.utils.sheet_to_json(wbLarge.Sheets['PhanCong']);
  assert.equal(parsedLarge.length, 65);

  // 4. Đóng gói MIME & sendMailNow dry-run với attachment Excel (không gửi mail thật)
  const rawMime = await mail.buildRawMimeMessage({
    from: 'ctsv@dlu.edu.vn',
    to: ['gvcn@dlu.edu.vn'],
    subject: 'Test đính kèm Excel phân công',
    html: small.html,
    attachments: [small.attachment],
  });
  assert.ok(rawMime.toString('utf8').includes('phan-cong-sinh-vien.xlsx'));

  const dryRes = await mail.sendMailNow({
    to: ['gvcn@dlu.edu.vn'],
    subject: 'Test đính kèm Excel phân công',
    html: small.html,
    attachments: [small.attachment],
  });
  assert.equal(dryRes.dryRun, true);
});
