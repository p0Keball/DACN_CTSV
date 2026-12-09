// Kiểm thử đơn vị các service lõi (không cần kết nối DB/SMTP thật)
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
