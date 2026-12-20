// frontend/src/services/api.ts
import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// file_url trong DB lưu tương đối (/uploads/...) để đổi domain/port không chết link.
// Helper này ghép origin backend khi hiển thị/tải file.
const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');
export const resolveFileUrl = (url?: string | null) => {
  const u = String(url || '');
  if (!u) return '';
  if (/^(https?:|data:|blob:)/i.test(u)) return u;
  return u.startsWith('/') ? `${API_ORIGIN}${u}` : u;
};

// Link tải xuống từ Supabase Storage: gắn ?download=<tên gốc> để tải về đúng tên tiếng Việt.
export const resolveDownloadUrl = (url?: string | null, fileName?: string | null) => {
  const u = resolveFileUrl(url);
  if (!u || !/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\//i.test(u)) return u;
  const sep = u.includes('?') ? '&' : '?';
  return `${u}${sep}download=${encodeURIComponent(fileName || 'file')}`;
};

// Gói 7: token admin lưu localStorage, tự gắn vào mọi request
export const setAuthToken = (token?: string) => {
  if (token) axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
  else delete axios.defaults.headers.common['Authorization'];
};
setAuthToken(localStorage.getItem('ctsv_token') || undefined);

// Hết hạn/không token mà gọi API ghi → đá về trang đăng nhập
axios.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && window.location.pathname !== '/dang-nhap') {
      localStorage.removeItem('ctsv_token');
      localStorage.removeItem('ctsv_user');
      localStorage.removeItem('ctsv_role');
      window.location.href = '/dang-nhap';
    }
    return Promise.reject(err);
  }
);

export const login = async (username: string, password: string) =>
  (await axios.post(`${API_BASE_URL}/auth/login`, { username, password })).data;
export const getMe = async () => (await axios.get(`${API_BASE_URL}/auth/me`)).data;
export const changePassword = async (currentPassword: string, newPassword: string) =>
  (await axios.post(`${API_BASE_URL}/auth/change-password`, { currentPassword, newPassword })).data;
export const getMySmtp = async () => (await axios.get(`${API_BASE_URL}/auth/smtp`)).data;
export const saveMySmtp = async (data: { smtp_user?: string; smtp_pass?: string; smtp_from?: string; clear?: boolean }) =>
  (await axios.put(`${API_BASE_URL}/auth/smtp`, data)).data;
// Gửi mail kiểm tra cấu hình SMTP đang lưu (verify đăng nhập + gửi thử)
export const testMySmtp = async (to?: string) =>
  (await axios.post(`${API_BASE_URL}/auth/smtp/test`, { to })).data;

// Tích hợp Google Calendar (OAuth 2.0 — nhận thông báo công việc qua điện thoại)
export type CalendarReminderUnit = 'days' | 'hours';
export interface CalendarReminderItem {
  value: number;
  unit: CalendarReminderUnit;
}
export type CalendarReminderPriority = 'Cao' | 'Bình thường' | 'Thấp';
export type CalendarReminderRules = Record<CalendarReminderPriority, CalendarReminderItem[]>;

export const getGoogleCalendarStatus = async () =>
  (await axios.get(`${API_BASE_URL}/google-calendar/status`)).data;
export const saveGoogleCalendarReminderRules = async (data: { rules?: CalendarReminderRules; reset?: boolean }) =>
  (await axios.put(`${API_BASE_URL}/google-calendar/reminder-rules`, data)).data;
export const getGoogleCalendarAuthUrl = async () =>
  (await axios.get(`${API_BASE_URL}/google-calendar/auth-url`)).data;
export const syncGoogleCalendarAll = async () =>
  (await axios.post(`${API_BASE_URL}/google-calendar/sync-all`)).data;
export const disconnectGoogleCalendar = async () =>
  (await axios.delete(`${API_BASE_URL}/google-calendar/disconnect`)).data;

export const logout = () => {
  localStorage.removeItem('ctsv_token');
  localStorage.removeItem('ctsv_user');
  localStorage.removeItem('ctsv_role');
  setAuthToken(undefined);
};

// Quản lý tài khoản & phân quyền (chỉ admin)
export const getUsers = async () => (await axios.get(`${API_BASE_URL}/users`)).data;
export const addUser = async (data: { username: string; password: string; role: string }) =>
  (await axios.post(`${API_BASE_URL}/users`, data)).data;
export const updateUser = async (id: number, data: { role?: string; password?: string }) =>
  (await axios.put(`${API_BASE_URL}/users/${id}`, data)).data;
export const deleteUser = async (id: number) =>
  (await axios.delete(`${API_BASE_URL}/users/${id}`)).data;

// Hàm lấy số liệu thống kê
export const getTaskStats = async () => {
  const response = await axios.get(`${API_BASE_URL}/tasks/stats`);
  return response.data;
};

export const syncStudentsByClass = async (classId: string) => {
  const response = await axios.post(`${API_BASE_URL}/students/sync`, { classId });
  return response.data;
};

export const getStudents = async () => {
  const response = await axios.get(`${API_BASE_URL}/students`);
  return response.data;
};

export const getTeachers = async () => (await axios.get(`${API_BASE_URL}/teachers`)).data;
export const addTeacher = async (data: unknown) => (await axios.post(`${API_BASE_URL}/teachers`, data)).data;
export const getClasses = async () => (await axios.get(`${API_BASE_URL}/classes`)).data;
export const assignTeacherToClass = async (classCode: string, teacherId: number | null) => 
  (await axios.put(`${API_BASE_URL}/classes/${classCode}/assign`, { teacher_id: teacherId })).data;

export const updateTeacher = async (id: number, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/teachers/${id}`, data)).data;
export const deleteTeacher = async (id: number) => (await axios.delete(`${API_BASE_URL}/teachers/${id}`)).data;
// Gỡ khỏi danh bạ = chỉ xoá hòm thư, giữ GV + phân công GVCN
export const clearTeacherEmail = async (id: number) => (await axios.delete(`${API_BASE_URL}/teachers/${id}/email`)).data;

export const addClass = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/classes`, data)).data;
export const updateClass = async (classCode: string, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/classes/${classCode}`, data)).data;
export const deleteClass = async (classCode: string) => (await axios.delete(`${API_BASE_URL}/classes/${classCode}`)).data;
// Gỡ khỏi danh bạ = chỉ xoá hòm thư lớp, giữ lớp + sinh viên
export const clearClassEmail = async (classCode: string) => (await axios.delete(`${API_BASE_URL}/classes/${classCode}/email`)).data;

export const addStudent = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/students`, data)).data;
export const updateStudent = async (studentId: string, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/students/${studentId}`, data)).data;
export const deleteStudent = async (studentId: string) => (await axios.delete(`${API_BASE_URL}/students/${studentId}`)).data;

// Quản lý Công việc
export const getTasks = async (params?: object) => (await axios.get(`${API_BASE_URL}/tasks`, { params })).data;
export const getTask = async (id: number) => (await axios.get(`${API_BASE_URL}/tasks/${id}`)).data;
export const addTask = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/tasks`, data)).data;
export const updateTask = async (id: number, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/tasks/${id}`, data)).data;
export const setTaskStatus = async (id: number, status: string) => (await axios.put(`${API_BASE_URL}/tasks/${id}/status`, { status })).data;
export const deleteTask = async (id: number) => (await axios.delete(`${API_BASE_URL}/tasks/${id}`)).data;

// File đính kèm
// Upload File & Link
export const getTaskAttachments = async (taskId: number) => (await axios.get(`${API_BASE_URL}/tasks/${taskId}/attachments`)).data;
export const addTaskAttachmentLink = async (taskId: number, file_url: string) => (await axios.post(`${API_BASE_URL}/tasks/${taskId}/attachments/link`, { file_url })).data;
export const uploadTaskFiles = async (taskId: number, formData: FormData) => (await axios.post(`${API_BASE_URL}/tasks/${taskId}/attachments/file`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
export const deleteAttachment = async (id: number) => (await axios.delete(`${API_BASE_URL}/attachments/${id}`)).data;

// Người nhận email thật (§3.1) + lịch sử gửi + gửi email
export const getTaskRecipients = async (taskId: number) => (await axios.get(`${API_BASE_URL}/tasks/${taskId}/recipients`)).data;
export const addTaskRecipient = async (taskId: number, data: object) => (await axios.post(`${API_BASE_URL}/tasks/${taskId}/recipients`, data)).data;
export const deleteRecipient = async (id: number) => (await axios.delete(`${API_BASE_URL}/recipients/${id}`)).data;
export const getTaskHistory = async (taskId: number) => (await axios.get(`${API_BASE_URL}/tasks/${taskId}/history`)).data;
export const sendTaskEmail = async (taskId: number, send_type?: string, include_assignments = true) =>
  (await axios.post(`${API_BASE_URL}/tasks/${taskId}/send`, { send_type, include_assignments })).data;

// Phân công sinh viên (tái dùng bảng task_assignments — Gói 4)
export const getTaskParticipants = async (taskId: number) => (await axios.get(`${API_BASE_URL}/tasks/${taskId}/participants`)).data;
export const addTaskParticipants = async (taskId: number, student_ids: string[]) => (await axios.post(`${API_BASE_URL}/tasks/${taskId}/participants`, { student_ids })).data;
export const updateParticipant = async (id: number, data: object) => (await axios.patch(`${API_BASE_URL}/participants/${id}`, data)).data;
export const deleteParticipant = async (id: number) => (await axios.delete(`${API_BASE_URL}/participants/${id}`)).data;

// Điểm danh 1 SV: chỉ task Kết thúc (mỗi bản ghi = 1 đơn vị điểm danh)
export const getStudentAttendance = async (studentId: string) =>
  (await axios.get(`${API_BASE_URL}/students/${encodeURIComponent(studentId)}/attendance`)).data;

// Công việc 1 SV được phân công (panel Hồ sơ SV — mọi trạng thái)
export const getStudentAssignments = async (studentId: string) =>
  (await axios.get(`${API_BASE_URL}/students/${encodeURIComponent(studentId)}/assignments`)).data;

// Danh sách học kỳ quản lý (dùng cho bộ lọc Công việc & dropdown trang Soạn)
export const getManagedSemesters = async () => (await axios.get(`${API_BASE_URL}/semesters`)).data;
export const addSemester = async (data: { term: string; academic_year: string }) =>
  (await axios.post(`${API_BASE_URL}/semesters`, data)).data;
export const updateSemester = async (id: number, data: { term: string; academic_year: string }) =>
  (await axios.put(`${API_BASE_URL}/semesters/${id}`, data)).data;
export const deleteSemester = async (id: number) =>
  (await axios.delete(`${API_BASE_URL}/semesters/${id}`)).data;

// Báo cáo tổng hợp (Gói 6, chỉ đọc)
export const getTaskReport = async (params: { group?: string; from?: string; to?: string; semester?: string }) =>
  (await axios.get(`${API_BASE_URL}/reports/tasks`, { params })).data;
export const getSemesters = async () => (await axios.get(`${API_BASE_URL}/reports/semesters`)).data;
export const getParticipation = async (semester?: string, classCode?: string, extra?: { from?: string; to?: string }) =>
  (await axios.get(`${API_BASE_URL}/reports/participation`, { params: { ...(semester ? { semester } : {}), ...(classCode ? { class_code: classCode } : {}), ...(extra?.from ? { from: extra.from } : {}), ...(extra?.to ? { to: extra.to } : {}) } })).data;
export const getParticipationByClass = async (semester?: string, extra?: { from?: string; to?: string }) =>
  (await axios.get(`${API_BASE_URL}/reports/participation-by-class`, { params: { ...(semester ? { semester } : {}), ...(extra?.from ? { from: extra.from } : {}), ...(extra?.to ? { to: extra.to } : {}) } })).data;
export const getPerformance = async (params: { from?: string; to?: string; semester?: string }) =>
  (await axios.get(`${API_BASE_URL}/reports/performance`, { params })).data;

// eOffice (§3, luồng B): văn bản + tạo công việc tự động
export const getEofficeDocs = async (params: object) => (await axios.get(`${API_BASE_URL}/eoffice/documents`, { params })).data;
export const getEofficeDoc = async (id: string) => (await axios.get(`${API_BASE_URL}/eoffice/documents/${id}`)).data;
export const createTaskFromEoffice = async (id: string) => (await axios.post(`${API_BASE_URL}/eoffice/documents/${id}/create-task`)).data;

// AI soạn email từ file đính kèm (Phase 1)
export const draftEmailFromFiles = async (taskId: number, attachment_ids?: number[]) =>
  (await axios.post(`${API_BASE_URL}/tasks/${taskId}/draft-email`, { attachment_ids })).data;

// Tủ hồ sơ (tab Hồ sơ): file gom theo tháng tạo công việc
export const getFilesLibrary = async () => (await axios.get(`${API_BASE_URL}/files/library`)).data;
export const searchFiles = async (params: { q?: string; type?: string; source?: string }) =>
  (await axios.get(`${API_BASE_URL}/files/search`, { params })).data;

// Danh bạ CC ban lãnh đạo (cụm Cc)
export const getCcContacts = async () => (await axios.get(`${API_BASE_URL}/cc-contacts`)).data;
export const addCcContact = async (data: object) => (await axios.post(`${API_BASE_URL}/cc-contacts`, data)).data;
export const updateCcContact = async (id: number, data: object) => (await axios.put(`${API_BASE_URL}/cc-contacts/${id}`, data)).data;
export const deleteCcContact = async (id: number) => (await axios.delete(`${API_BASE_URL}/cc-contacts/${id}`)).data;

// Module Hoạt động (Khoa, Danh mục, Hoạt động, Đợt tổ chức, Đăng ký, Minh chứng, Báo cáo)
export const getFaculties = async () => (await axios.get(`${API_BASE_URL}/faculties`)).data;
export const addFaculty = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/faculties`, data)).data;
export const updateFaculty = async (id: number, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/faculties/${id}`, data)).data;
export const deleteFaculty = async (id: number) => (await axios.delete(`${API_BASE_URL}/faculties/${id}`)).data;

export const getActivityCategories = async () => (await axios.get(`${API_BASE_URL}/activity-categories`)).data;
export const addActivityCategory = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/activity-categories`, data)).data;
export const updateActivityCategory = async (id: number, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/activity-categories/${id}`, data)).data;
export const deleteActivityCategory = async (id: number) => (await axios.delete(`${API_BASE_URL}/activity-categories/${id}`)).data;

export const getActivities = async (params?: Record<string, unknown>) => (await axios.get(`${API_BASE_URL}/activities`, { params })).data;
export const getActivity = async (id: number) => (await axios.get(`${API_BASE_URL}/activities/${id}`)).data;
export const addActivity = async (data: Record<string, unknown>) => (await axios.post(`${API_BASE_URL}/activities`, data)).data;
export const updateActivity = async (id: number, data: Record<string, unknown>) => (await axios.put(`${API_BASE_URL}/activities/${id}`, data)).data;
export const deleteActivity = async (id: number) => (await axios.delete(`${API_BASE_URL}/activities/${id}`)).data;

export const addActivitySession = async (activityId: number, data: Record<string, unknown>) =>
  (await axios.post(`${API_BASE_URL}/activities/${activityId}/sessions`, data)).data;
export const updateActivitySession = async (id: number, data: Record<string, unknown>) =>
  (await axios.put(`${API_BASE_URL}/activity-sessions/${id}`, data)).data;
export const deleteActivitySession = async (id: number) =>
  (await axios.delete(`${API_BASE_URL}/activity-sessions/${id}`)).data;

export const getSessionRegistrations = async (sessionId: number, params?: Record<string, unknown>) =>
  (await axios.get(`${API_BASE_URL}/activity-sessions/${sessionId}/registrations`, { params })).data;
export const addSessionRegistrations = async (sessionId: number, data: { student_ids?: string[]; class_codes?: string[] }) =>
  (await axios.post(`${API_BASE_URL}/activity-sessions/${sessionId}/registrations`, data)).data;
export const updateActivityRegistration = async (id: number, data: Record<string, unknown>) =>
  (await axios.patch(`${API_BASE_URL}/activity-registrations/${id}`, data)).data;
export const deleteActivityRegistration = async (id: number) =>
  (await axios.delete(`${API_BASE_URL}/activity-registrations/${id}`)).data;

export const getRegistrationEvidence = async (registrationId: number) =>
  (await axios.get(`${API_BASE_URL}/activity-registrations/${registrationId}/evidence`)).data;
export const uploadRegistrationEvidence = async (registrationId: number, formData: FormData) =>
  (await axios.post(`${API_BASE_URL}/activity-registrations/${registrationId}/evidence/file`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
export const addRegistrationEvidenceLink = async (registrationId: number, data: { file_url: string; file_name?: string; note?: string }) =>
  (await axios.post(`${API_BASE_URL}/activity-registrations/${registrationId}/evidence/link`, data)).data;
export const deleteActivityEvidence = async (id: number) =>
  (await axios.delete(`${API_BASE_URL}/activity-evidence/${id}`)).data;

export const getActivityReport = async (params?: Record<string, unknown>) =>
  (await axios.get(`${API_BASE_URL}/reports/activities`, { params })).data;
export const getActivityParticipationByClass = async (params?: Record<string, unknown>) =>
  (await axios.get(`${API_BASE_URL}/reports/activity-participation-by-class`, { params })).data;
export const getDashboardOverview = async () =>
  (await axios.get(`${API_BASE_URL}/dashboard/overview`)).data;


