// Migration module "Hoạt động" — chạy 1 lần trên Supabase:
//   cd backend && node scripts/migrate-activities.js
// Idempotent: chạy lại nhiều lần không lỗi, không nhân đôi dữ liệu mẫu.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

const statements = [
  // 1. Khoa
  `CREATE TABLE IF NOT EXISTS faculties (
    id SERIAL PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )`,

  // 2. Gắn lớp vào khoa (nullable để không phá dữ liệu lớp cũ)
  `ALTER TABLE classes ADD COLUMN IF NOT EXISTS faculty_id INT REFERENCES faculties(id) ON DELETE SET NULL`,

  // 3. Danh mục hoạt động (tương thích bảng cũ đã có name/description/color)
  `CREATE TABLE IF NOT EXISTS activity_categories (
    id SERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    color VARCHAR(20) DEFAULT '#237804',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE activity_categories ADD COLUMN IF NOT EXISTS code VARCHAR(30)`,
  `ALTER TABLE activity_categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`,
  `UPDATE activity_categories SET code = CASE name
      WHEN 'Tình nguyện' THEN 'TINH_NGUYEN'
      WHEN 'Học thuật' THEN 'HOC_THUAT'
      WHEN 'Văn hóa - Văn nghệ' THEN 'VAN_HOA'
      WHEN 'Thể dục - Thể thao' THEN 'THE_THAO'
      WHEN 'Kỹ năng - Hướng nghiệp' THEN 'KY_NANG'
      WHEN 'Chính trị - Xã hội' THEN 'CHINH_TRI'
      ELSE 'CAT_' || id
    END
    WHERE code IS NULL`,
  `UPDATE activity_categories SET code = 'CAT_' || id WHERE code IS NULL`,
  `ALTER TABLE activity_categories ALTER COLUMN code SET NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS activity_categories_code_key ON activity_categories (code)`,

  // 4. Hoạt động
  `CREATE TABLE IF NOT EXISTS activities (
    id SERIAL PRIMARY KEY,
    code VARCHAR(30) UNIQUE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    category_id INT REFERENCES activity_categories(id) ON DELETE SET NULL,
    faculty_id INT REFERENCES faculties(id) ON DELETE SET NULL,
    organizer VARCHAR(150),
    location VARCHAR(200),
    start_date DATE,
    end_date DATE,
    semester VARCHAR(20),
    status VARCHAR(30) DEFAULT 'Nháp',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT activities_status_chk CHECK (status IN ('Nháp', 'Đang mở', 'Đã kết thúc', 'Hủy'))
  )`,

  // 5. Đợt tổ chức (mỗi hoạt động có thể có nhiều đợt)
  `CREATE TABLE IF NOT EXISTS activity_sessions (
    id SERIAL PRIMARY KEY,
    activity_id INT NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    description TEXT,
    registration_start TIMESTAMP WITH TIME ZONE,
    registration_end TIMESTAMP WITH TIME ZONE,
    start_time TIMESTAMP WITH TIME ZONE,
    end_time TIMESTAMP WITH TIME ZONE,
    capacity INT,
    credit_points INT DEFAULT 0,
    status VARCHAR(30) DEFAULT 'Nháp',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT activity_sessions_status_chk CHECK (status IN ('Nháp', 'Mở đăng ký', 'Đóng đăng ký', 'Đang diễn ra', 'Đã kết thúc', 'Hủy'))
  )`,

  // 6. Đăng ký tham gia của sinh viên
  `CREATE TABLE IF NOT EXISTS activity_registrations (
    id SERIAL PRIMARY KEY,
    session_id INT NOT NULL REFERENCES activity_sessions(id) ON DELETE CASCADE,
    student_id VARCHAR(20) NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
    class_code VARCHAR(20) REFERENCES classes(class_code) ON DELETE SET NULL,
    status VARCHAR(30) DEFAULT 'Đã đăng ký',
    note TEXT,
    result_note TEXT,
    registered_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    confirmed_at TIMESTAMP WITH TIME ZONE,
    confirmed_by VARCHAR(100),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (session_id, student_id),
    CONSTRAINT activity_registrations_status_chk CHECK (status IN ('Đã đăng ký', 'Đã xác nhận', 'Đã tham gia', 'Vắng', 'Từ chối', 'Đã hủy'))
  )`,

  // 7. Minh chứng tham gia (file/ảnh/link gắn từng sinh viên)
  `CREATE TABLE IF NOT EXISTS activity_evidence (
    id SERIAL PRIMARY KEY,
    registration_id INT NOT NULL REFERENCES activity_registrations(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    file_url TEXT NOT NULL,
    file_type TEXT,
    file_size VARCHAR(50),
    file_hash VARCHAR(64),
    note TEXT,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )`,

  // 8. Lịch sử xác nhận / xử lý trạng thái
  `CREATE TABLE IF NOT EXISTS activity_registration_logs (
    id SERIAL PRIMARY KEY,
    registration_id INT NOT NULL REFERENCES activity_registrations(id) ON DELETE CASCADE,
    old_status VARCHAR(30),
    new_status VARCHAR(30),
    note TEXT,
    changed_by VARCHAR(100),
    changed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
  )`,

  `CREATE INDEX IF NOT EXISTS activity_sessions_activity_idx ON activity_sessions (activity_id)`,
  `CREATE INDEX IF NOT EXISTS activity_registrations_session_idx ON activity_registrations (session_id)`,
  `CREATE INDEX IF NOT EXISTS activity_registrations_student_idx ON activity_registrations (student_id)`,
  `CREATE INDEX IF NOT EXISTS activity_evidence_registration_idx ON activity_evidence (registration_id)`,
  `CREATE INDEX IF NOT EXISTS activities_category_idx ON activities (category_id)`,
  `CREATE INDEX IF NOT EXISTS activities_faculty_idx ON activities (faculty_id)`,

  // Dữ liệu mẫu tối thiểu
  `INSERT INTO faculties (code, name, description)
   VALUES ('CNTT', 'Khoa Công nghệ Thông tin', 'Khoa chủ quản đồ án CTSV')
   ON CONFLICT (code) DO NOTHING`,

  `UPDATE classes
   SET faculty_id = (SELECT id FROM faculties WHERE code = 'CNTT')
   WHERE faculty_id IS NULL`,

  `INSERT INTO activity_categories (code, name, description, color) VALUES
     ('TINH_NGUYEN', 'Tình nguyện', 'Chiến dịch tình nguyện, hiến máu, mùa hè xanh', '#13c2c2'),
     ('HOC_THUAT', 'Học thuật', 'Hội thảo, cuộc thi học thuật, nghiên cứu khoa học', '#1677ff'),
     ('VAN_HOA', 'Văn hóa - Văn nghệ', 'Văn nghệ, lễ hội, giao lưu', '#eb2f96'),
     ('THE_THAO', 'Thể dục - Thể thao', 'Giải bóng đá, chạy bộ, hội thao', '#fa8c16'),
     ('KY_NANG', 'Kỹ năng - Hướng nghiệp', 'Tập huấn kỹ năng, ngày hội việc làm', '#722ed1'),
     ('CHINH_TRI', 'Chính trị - Xã hội', 'Sinh hoạt chính trị, tuyên truyền pháp luật', '#f5222d')
   ON CONFLICT (name) DO NOTHING`,
];

(async () => {
  try {
    for (let i = 0; i < statements.length; i += 1) {
      await pool.query(statements[i]);
      console.log(`[migrate-activities] OK ${i + 1}/${statements.length}`);
    }
    const counts = await pool.query(`
      SELECT
        (SELECT COUNT(*) FROM faculties) AS faculties,
        (SELECT COUNT(*) FROM activity_categories) AS categories,
        (SELECT COUNT(*) FROM activities) AS activities,
        (SELECT COUNT(*) FROM activity_sessions) AS sessions,
        (SELECT COUNT(*) FROM activity_registrations) AS registrations
    `);
    console.log('[migrate-activities] Hoàn tất:', counts.rows[0]);
  } catch (err) {
    console.error('[migrate-activities] LỖI:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
