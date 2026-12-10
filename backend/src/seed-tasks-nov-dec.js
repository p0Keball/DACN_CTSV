// Seed dữ liệu CÔNG VIỆC MẪU quanh tháng 11 & 12/2026 (chạy lại được, không bị trùng).
// Cách dùng: cd backend && node src/seed-tasks-nov-dec.js
// Yêu cầu: backend/.env có DATABASE_URL, DB đã có tài khoản admin + sinh viên.
// Ghi chú:
//  - Task quá deadline ở trạng thái 'Đã gửi' sẽ tự chuyển 'Kết thúc' (closeExpiredTasks),
//    nên nhóm tháng 11 & đầu tháng 12 để 'Kết thúc' sẽ hiện trong panel Hồ sơ sinh viên.
//  - Xóa mẫu khi xong: DELETE FROM tasks WHERE title LIKE '[MẪU]%';
require('dotenv').config();
const pool = require('./config/db');

const TASKS = [
  // ===== Tháng 11/2026 — đã kết thúc =====
  {
    title: '[MẪU] Họp Ban Cán sự lớp tháng 11',
    content: 'Họp giao ban Ban Cán sự các lớp về công tác học vụ và phong trào tháng 11.',
    deadline: '2026-11-03 08:00:00+07',
    priority: 'Cao', status: 'Kết thúc', task_type: 'Cuộc họp',
  },
  {
    title: '[MẪU] Tuyên truyền phòng chống ma túy học đường',
    content: 'Sinh viên tham dự buổi tuyên truyền tại Hội trường A, điểm danh theo lớp.',
    deadline: '2026-11-06 14:00:00+07',
    priority: 'Bình thường', status: 'Kết thúc', task_type: 'Sự kiện',
  },
  {
    title: '[MẪU] Đăng ký tham gia hiến máu nhân đạo đợt 3',
    content: 'Đăng ký theo lớp, ưu tiên sinh viên đủ điều kiện sức khỏe.',
    deadline: '2026-11-11 09:00:00+07',
    priority: 'Bình thường', status: 'Kết thúc', task_type: 'Phong trào',
  },
  {
    title: '[MẪU] Nộp báo cáo rèn luyện tháng 10/2026',
    content: 'Lớp trưởng tổng hợp và nộp báo cáo rèn luyện của lớp trước 17h.',
    deadline: '2026-11-15 17:00:00+07',
    priority: 'Cao', status: 'Kết thúc', task_type: 'Báo cáo',
  },
  {
    title: '[MẪU] Ngày hội việc làm DLU 2026',
    content: 'Sinh viên năm cuối tham gia ngày hội việc làm, mang theo CV.',
    deadline: '2026-11-20 08:30:00+07',
    priority: 'Bình thường', status: 'Kết thúc', task_type: 'Sự kiện',
  },
  {
    title: '[MẪU] Tổng kết phong trào thi đua tháng 11',
    content: 'Tổng kết, khen thưởng các tập thể và cá nhân có thành tích.',
    deadline: '2026-11-27 16:00:00+07',
    priority: 'Thấp', status: 'Kết thúc', task_type: 'Cuộc họp',
  },

  // ===== Tháng 12/2026 — đã kết thúc (đầu tháng) =====
  {
    title: '[MẪU] Cuộc thi Olympic Tin học cấp trường',
    content: 'Thi tập trung tại phòng máy, thí sinh có mặt trước 15 phút.',
    deadline: '2026-12-02 08:00:00+07',
    priority: 'Cao', status: 'Kết thúc', task_type: 'Cuộc thi',
  },
  {
    title: '[MẪU] Sinh hoạt công dân - sinh viên đợt 2',
    content: 'Sinh hoạt theo lớp, có điểm danh và thu bài thu hoạch.',
    deadline: '2026-12-05 14:00:00+07',
    priority: 'Bình thường', status: 'Kết thúc', task_type: 'Sự kiện',
  },
  {
    title: '[MẪU] Nộp minh chứng hoạt động ngoại khóa học kỳ 1',
    content: 'Nộp minh chứng (ảnh, giấy chứng nhận) để tính điểm rèn luyện.',
    deadline: '2026-12-08 17:00:00+07',
    priority: 'Cao', status: 'Kết thúc', task_type: 'Báo cáo',
  },

  // ===== Tháng 12/2026 — đang triển khai (Đã gửi, sẽ tự kết thúc khi quá hạn) =====
  {
    title: '[MẪU] Họp lớp triển khai kế hoạch thi học kỳ 1',
    content: 'GVCN phổ biến lịch thi, quy chế thi và kế hoạch ôn tập.',
    deadline: '2026-12-15 08:00:00+07',
    priority: 'Cao', status: 'Đã gửi', task_type: 'Cuộc họp',
  },
  {
    title: '[MẪU] Đóng học phí học kỳ 1 (đợt 2)',
    content: 'Sinh viên đóng học phí đúng hạn qua cổng thanh toán của trường.',
    deadline: '2026-12-18 17:00:00+07',
    priority: 'Cao', status: 'Đã gửi', task_type: 'Thông báo',
  },
  {
    title: '[MẪU] Ngày hội hiến máu nhân đạo đợt 4',
    content: 'Đăng ký và tham gia hiến máu tại Nhà Văn hóa sinh viên.',
    deadline: '2026-12-22 09:00:00+07',
    priority: 'Bình thường', status: 'Đã gửi', task_type: 'Phong trào',
  },
  {
    title: '[MẪU] Đăng ký đề tài đồ án tốt nghiệp',
    content: 'Sinh viên năm cuối đăng ký đề tài với giảng viên hướng dẫn.',
    deadline: '2026-12-28 16:00:00+07',
    priority: 'Bình thường', status: 'Đã gửi', task_type: 'Thông báo',
  },

  // ===== Tháng 12/2026 — còn là nháp =====
  {
    title: '[MẪU] Họp phụ huynh - GVCN học kỳ 1',
    content: 'Dự kiến họp phụ huynh cuối học kỳ 1 (chưa gửi thông báo).',
    deadline: '2026-12-30 09:00:00+07',
    priority: 'Thấp', status: 'Nháp', task_type: 'Cuộc họp',
  },
];

// Trạng thái điểm danh mẫu (đa dạng để báo cáo rèn luyện có số liệu)
const ASSIGN_STATUSES = ['Đã tham gia', 'Đã tham gia', 'Đã tham gia', 'Vắng', 'Được phân công'];

async function main() {
  // 1. Chủ sở hữu task: tài khoản đầu tiên (thường là admin)
  const u = await pool.query('SELECT id, username FROM users ORDER BY id LIMIT 1');
  if (u.rows.length === 0) {
    console.error('❌ Bảng users trống. Hãy tạo tài khoản (node setup-admin.js) rồi chạy lại.');
    process.exit(1);
  }
  const owner = u.rows[0];
  console.log(`👤 Gán task cho tài khoản: ${owner.username} (id=${owner.id})`);

  const st = await pool.query('SELECT COUNT(*)::int AS n FROM students');
  if (st.rows[0].n === 0) {
    console.error('❌ Bảng students trống. Hãy Đồng bộ sinh viên trước rồi chạy lại.');
    process.exit(1);
  }
  console.log(`👥 Sinh viên trong DB: ${st.rows[0].n}`);

  // 2. Dọn mẫu cũ (CASCADE xóa luôn task_assignments)
  const del = await pool.query(`DELETE FROM tasks WHERE title LIKE '[MẪU]%'`);
  console.log(`🧹 Đã dọn ${del.rowCount} task mẫu cũ (nếu có).`);

  // 3. Tạo task + phân công cho toàn bộ SV đang theo học
  let created = 0;
  let assigned = 0;
  for (let i = 0; i < TASKS.length; i++) {
    const t = TASKS[i];
    const ins = await pool.query(
      `INSERT INTO tasks (title, content, deadline, priority, status, task_type, source, semester, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'Thủ công', 'HK1 2026-2027', $7)
       RETURNING id, title, deadline, status`,
      [t.title, t.content, t.deadline, t.priority, t.status, t.task_type, owner.id]
    );
    const task = ins.rows[0];
    created += 1;

    const assignStatus = ASSIGN_STATUSES[i % ASSIGN_STATUSES.length];
    const a = await pool.query(
      `INSERT INTO task_assignments (task_id, student_id, class_code, status)
       SELECT $1, s.student_id, s.class_id, $2
       FROM students s
       WHERE s.is_in_class IS NOT FALSE
       ON CONFLICT (task_id, student_id) DO UPDATE SET status = EXCLUDED.status`,
      [task.id, assignStatus]
    );
    assigned += a.rowCount;
    console.log(`  ✅ #${task.id} [${task.status}] ${task.title}`);
  }

  // 4. Kiểm chứng đúng dữ liệu panel Hồ sơ SV sẽ thấy (chỉ task 'Kết thúc', nhóm theo tháng)
  const sample = await pool.query(
    `SELECT s.student_id, s.first_name, s.last_name
     FROM students s ORDER BY s.student_id LIMIT 1`
  );
  const sv = sample.rows[0];
  const panel = await pool.query(
    `SELECT to_char(t.deadline, 'YYYY-MM') AS month,
            t.title, t.status AS task_status, t.deadline
     FROM task_assignments ta
     JOIN tasks t ON t.id = ta.task_id
     WHERE ta.student_id = $1 AND t.status = 'Kết thúc'
     ORDER BY t.deadline DESC`,
    [sv.student_id]
  );
  const byMonth = new Map();
  for (const r of panel.rows) byMonth.set(r.month, (byMonth.get(r.month) || 0) + 1);

  console.log(`\n📊 Đã tạo ${created} task, ${assigned} bản ghi phân công.`);
  console.log(`🔎 Panel của SV ${sv.student_id} (${sv.first_name} ${sv.last_name}) — task 'Kết thúc' theo tháng:`);
  for (const [m, n] of [...byMonth.entries()].sort().reverse()) {
    console.log(`   ${m}: ${n} công việc`);
  }

  console.log('\nKế tiếp: mở web → Quản lý đào tạo → tab Sinh viên → click 1 SV.');
  console.log(`Xóa dữ liệu mẫu: DELETE FROM tasks WHERE title LIKE '[MẪU]%';`);
  await pool.end();
}

main().catch((e) => { console.error('❌ Seed lỗi:', e.message); process.exit(1); });
