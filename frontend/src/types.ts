// Shared types & constants cho module Công việc
export const STATUS_OPTIONS = ['Nháp', 'Đã gửi', 'Kết thúc'];
export const TASK_TYPE_OPTIONS = [
  { value: 'ThongBaoDon', label: 'Thông báo đơn' },
  { value: 'ChienDichPhanCong', label: 'Chiến dịch phân công (cần chọn SV / lớp)' },
];

export interface Task {
  id: number;
  title: string;
  content: string;
  deadline: string;
  priority: string;
  status: string;
  source: string;
  semester: string;
  task_type?: string;
  ref_doc_number?: string;
  ref_issue_date?: string;
  remind_before_days?: number;
}

export interface Recipient {
  id?: number;
  recipient_email: string;
  recipient_name?: string;
  recipient_group?: string;
  kind?: string; // 'to' (mặc định) | 'cc' — cụm Cc ban lãnh đạo
}

export interface Attachment {
  id: number;
  file_name: string;
  file_url: string;
  file_type?: string;
  /** false = DB còn dòng nhưng file đã mất trên đĩa (link sẽ 404). */
  file_exists?: boolean;
}

export interface HistoryRow {
  id: number;
  recipient_email: string;
  subject: string;
  send_type?: string;
  status: string;
  sent_at?: string;
  created_at?: string;
}

// Một dòng phân công SV (bảng task_assignments join students)
export interface Participant {
  id: number;
  task_id: number;
  student_id: string;
  class_code: string | null;
  status: string;
  note?: string | null;
  FirstName?: string;
  LastName?: string;
  ClassStudentID?: string;
  Gender?: string;
  ClassRoleID?: number;
}

export const PARTICIPANT_STATUSES = ['Được phân công', 'Đã xác nhận', 'Đã tham gia', 'Vắng'];

export const statusColor = (status: string) => {
  if (status === 'Kết thúc') return 'success';
  if (status === 'Đã gửi') return 'processing';
  if (status === 'Nháp') return 'gold';
  return 'default';
};

// Shared types & constants cho module Hoạt động
export const ACTIVITY_STATUSES = ['Nháp', 'Đang mở', 'Đã kết thúc', 'Hủy'];
export const SESSION_STATUSES = ['Nháp', 'Mở đăng ký', 'Đóng đăng ký', 'Đang diễn ra', 'Đã kết thúc', 'Hủy'];
export const REGISTRATION_STATUSES = ['Đã đăng ký', 'Đã xác nhận', 'Đã tham gia', 'Vắng', 'Từ chối', 'Đã hủy'];

export const activityStatusColor = (status: string) => {
  if (status === 'Đang mở') return 'processing';
  if (status === 'Đã kết thúc') return 'success';
  if (status === 'Hủy') return 'error';
  if (status === 'Nháp') return 'gold';
  return 'default';
};

export const sessionStatusColor = (status: string) => {
  if (status === 'Mở đăng ký') return 'processing';
  if (status === 'Đang diễn ra') return 'cyan';
  if (status === 'Đã kết thúc') return 'success';
  if (status === 'Đóng đăng ký') return 'orange';
  if (status === 'Hủy') return 'error';
  if (status === 'Nháp') return 'gold';
  return 'default';
};

export interface SemesterItem {
  id: number;
  term: string;
  academic_year: string;
  name: string;
  created_at?: string;
}

export interface Faculty {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  class_count?: number;
  activity_count?: number;
  created_at?: string;
}

export interface ActivityCategory {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  color?: string | null;
  is_active?: boolean;
  activity_count?: number;
  created_at?: string;
}

export interface ActivitySession {
  id: number;
  activity_id: number;
  name: string;
  description?: string | null;
  registration_start?: string | null;
  registration_end?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  capacity?: number | null;
  credit_points?: number | null;
  status: string;
  registration_count?: number;
  confirmed_count?: number;
  participated_count?: number;
  absent_count?: number;
}

export interface Activity {
  id: number;
  code?: string | null;
  name: string;
  description?: string | null;
  category_id?: number | null;
  category_name?: string | null;
  category_color?: string | null;
  faculty_id?: number | null;
  faculty_name?: string | null;
  organizer?: string | null;
  location?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  semester?: string | null;
  status: string;
  session_count?: number;
  registration_count?: number;
  participated_count?: number;
  first_start_time?: string | null;
  sessions?: ActivitySession[];
}

export interface ActivityRegistration {
  id: number;
  session_id: number;
  student_id: string;
  class_code?: string | null;
  status: string;
  note?: string | null;
  result_note?: string | null;
  registered_at?: string | null;
  confirmed_at?: string | null;
  confirmed_by?: string | null;
  FirstName?: string;
  LastName?: string;
  ClassStudentID?: string;
  evidence_count?: number;
}

export interface ActivityEvidence {
  id: number;
  registration_id: number;
  file_name: string;
  file_url: string;
  file_type?: string | null;
  file_size?: string | null;
  file_hash?: string | null;
  note?: string | null;
  uploaded_at?: string | null;
  file_exists?: boolean;
}
