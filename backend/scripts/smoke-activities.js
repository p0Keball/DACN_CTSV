require('dotenv').config();
const axios = require('axios');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const base = `http://localhost:${process.env.PORT || 5000}/api`;
const token = jwt.sign({ id: 1, username: 'smoke-test', role: 'admin' }, process.env.JWT_SECRET || 'dev-secret-change-me');
const api = axios.create({ baseURL: base, headers: { Authorization: `Bearer ${token}` } });

(async () => {
  let activityId = null;
  try {
    const cats = await api.get('/activity-categories');
    const faks = await api.get('/faculties');
    const students = await api.get('/students');
    console.log('categories:', cats.data.data.length, 'faculties:', faks.data.data.length, 'students:', students.data.data.length);

    const firstCat = cats.data.data[0];
    const firstFaculty = faks.data.data[0];
    const firstStudent = students.data.data[0];

    const created = await api.post('/activities', {
      code: `SMOKE_${Date.now()}`,
      name: 'Hoạt động kiểm thử tự động',
      description: 'Tạo bởi smoke test, sẽ tự xóa',
      category_id: firstCat.id,
      faculty_id: firstFaculty.id,
      organizer: 'Phòng CTSV',
      location: 'Hội trường A32',
      start_date: new Date().toISOString().slice(0, 10),
      end_date: new Date().toISOString().slice(0, 10),
      semester: 'HK1 2026-2027',
      status: 'Đang mở',
    });
    activityId = created.data.data.id;
    console.log('created activity:', activityId);

    const session = await api.post(`/activities/${activityId}/sessions`, {
      name: 'Đợt kiểm thử',
      registration_start: new Date(Date.now() - 86400000).toISOString(),
      registration_end: new Date(Date.now() + 86400000).toISOString(),
      start_time: new Date(Date.now() + 172800000).toISOString(),
      end_time: new Date(Date.now() + 180000000).toISOString(),
      capacity: 10,
      credit_points: 5,
      status: 'Mở đăng ký',
    });
    const sessionId = session.data.data.id;
    console.log('created session:', sessionId);

    const added = await api.post(`/activity-sessions/${sessionId}/registrations`, { student_ids: [firstStudent.StudentID] });
    console.log('registrations added:', added.data.added);
    const regId = added.data.data[0].id;

    const patched = await api.patch(`/activity-registrations/${regId}`, { status: 'Đã tham gia', result_note: 'Smoke test OK' });
    console.log('patched status:', patched.data.data.status);

    const link = await api.post(`/activity-registrations/${regId}/evidence/link`, { file_url: 'https://example.com/minh-chung.pdf', file_name: 'minh-chung.pdf' });
    console.log('evidence link:', link.data.data[0].file_name);
    await api.delete(`/activity-evidence/${link.data.data[0].id}`);

    // Upload file minh chứng thật (FormData + Blob có sẵn ở Node 18+)
    const fd = new FormData();
    fd.append('files', new Blob(['minh chung smoke test'], { type: 'text/plain' }), 'minh-chung.txt');
    const uploadRes = await fetch(`${base}/activity-registrations/${regId}/evidence/file`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    const uploadJson = await uploadRes.json();
    if (!uploadRes.ok) throw new Error(`upload failed: ${JSON.stringify(uploadJson)}`);
    const uploaded = uploadJson.data[0];
    console.log('uploaded evidence:', uploaded.file_name, 'exists:', uploaded.file_exists, 'url:', uploaded.file_url);

    const diskPath = path.join(__dirname, '..', 'src', uploaded.file_url.replace(/^\/uploads\//, 'uploads/'));
    console.log('file on disk after upload:', fs.existsSync(diskPath));
    await api.delete(`/activity-evidence/${uploaded.id}`);
    console.log('file on disk after delete:', fs.existsSync(diskPath));

    const regs = await api.get(`/activity-sessions/${sessionId}/registrations`);
    console.log('session registrations:', regs.data.data.length, 'evidence_count:', regs.data.data[0].evidence_count);

    const detail = await api.get(`/activities/${activityId}`);
    console.log('activity sessions:', detail.data.data.sessions.length);

    const report = await api.get('/reports/activities');
    console.log('report rows:', report.data.data.length);
    const classReport = await api.get('/reports/activity-participation-by-class');
    console.log('class report rows:', classReport.data.data.length);

    const overview = await api.get('/dashboard/overview');
    console.log('dashboard totals:', overview.data.data.totals);
  } catch (err) {
    console.error('SMOKE ERROR:', err.response?.status, err.response?.data || err.message);
    process.exitCode = 1;
  } finally {
    if (activityId) {
      try {
        await api.delete(`/activities/${activityId}`);
        console.log('cleaned up activity', activityId);
      } catch (e) {
        console.error('cleanup failed:', e.message);
      }
    }
  }
})();
