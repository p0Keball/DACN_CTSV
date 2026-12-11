import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Table, Input, Select, Button, Tag, Space, Card, message, Modal,
  Descriptions, Badge, Tabs, Form, Popconfirm, Divider, List,
  Spin, Empty, Typography, DatePicker
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined,
  SearchOutlined, DownloadOutlined, SyncOutlined, MailOutlined,
  PaperClipOutlined, SendOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { 
  syncStudentsByClass, getStudents, getTeachers, addTeacher, 
  getClasses, assignTeacherToClass, updateTeacher, deleteTeacher, 
  addClass, updateClass, deleteClass, addStudent, updateStudent, deleteStudent,
  getTasks, getTaskAttachments, getStudentAssignments, resolveFileUrl
} from '../services/api';
import { exportToExcel } from '../utils/exportExcel';
import { useNavigate } from 'react-router-dom';

const { Option } = Select;
const { Text } = Typography;

//#region --- CÁC INTERFACE ---
interface Student {
  StudentID: string;
  FirstName: string;
  LastName: string;
  ClassStudentID: string;
  BirthDay: string;
  Gender: string;
  ClassRoleID: number;
  BirthPlace?: string;
  PermanentResidence?: string;
  StudyProgramID?: string;
  Email?: string;
  Phone?: string;
  IsInClass?: boolean;
}

interface Teacher {
  id: number;
  full_name: string;
  email: string | null;
  phone: string | null;
  department?: string | null;
}

interface ClassItem {
  class_code: string;
  class_name: string;
  teacher_id: number | null;
  teacher_name: string | null;
  teacher_email?: string | null;
  teacher_phone?: string | null;
  email?: string | null;
}

interface Task {
  id: number;
  title: string;
  content: string;
  deadline: string;
  priority: string;
  status: string;
  semester?: string;
}

interface Attachment {
  id: number;
  file_name: string;
  file_url: string;
}

// 1 công việc sinh viên được phân công
interface AssignmentItem {
  id: number;
  task_id: number;
  title: string;
  deadline?: string | null;
  task_status: string;
  semester?: string | null;
  class_code?: string | null;
}

const EMPTY_ASSIGNMENTS: { total: number; items: AssignmentItem[] } = { total: 0, items: [] };
//#endregion


//#region --- COMPONENT: DANH SÁCH SINH VIÊN ---
interface StudentListProps {
  searchText: string;
  selectedClass: string;
  onExportAction: (action: () => void) => void;
  // Đổi số này (từ component cha) để buộc tải lại sau khi tab khác thay đổi dữ liệu
  refreshKey?: number;
  onDataChanged?: () => void;
}

const StudentList: React.FC<StudentListProps> = ({ searchText, selectedClass, onExportAction, refreshKey = 0, onDataChanged }) => {
  const navigate = useNavigate();
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Công việc SV được phân công (chỉ hiển thị mục đã Kết thúc — chỉ để xem, không tính điểm)
  const [assignments, setAssignments] = useState<{ total: number; items: AssignmentItem[] }>(EMPTY_ASSIGNMENTS);
  const [assignLoading, setAssignLoading] = useState(false);
  // Lọc công việc theo tháng: 'all' | 'YYYY-MM' | 'none' (chưa có hạn)
  const [assignMonth, setAssignMonth] = useState<string>('all');

  const closeStudentPanel = useCallback(() => {
    setSelectedStudent(null);
    setAssignments(EMPTY_ASSIGNMENTS);
    setAssignMonth('all');
  }, []);

  const loadAssignments = useCallback((studentId: string) => {
    setAssignLoading(true);
    setAssignMonth('all');
    getStudentAssignments(studentId)
      .then((res) => {
        if (res.success) setAssignments(res.data);
      })
      .catch(() => setAssignments(EMPTY_ASSIGNMENTS))
      .finally(() => setAssignLoading(false));
  }, []);

  // Panel chỉ hiện công việc đã ở trạng thái 'Kết thúc' (bỏ Nháp/Đã gửi)
  const finishedAssignments = useMemo(
    () => assignments.items.filter((it) => it.task_status === 'Kết thúc'),
    [assignments.items]
  );

  // Số công việc theo từng tháng (dựa vào deadline) — nuôi lịch chọn tháng
  const assignmentMonthCounts = useMemo(() => {
    const counters = new Map<string, number>();
    for (const it of finishedAssignments) {
      const d = it.deadline ? dayjs(it.deadline) : null;
      const key = d && d.isValid() ? d.format('YYYY-MM') : 'none';
      counters.set(key, (counters.get(key) || 0) + 1);
    }
    return counters;
  }, [finishedAssignments]);

  const undatedAssignmentCount = assignmentMonthCounts.get('none') || 0;

  const visibleAssignments = useMemo(() => {
    if (assignMonth === 'all') return finishedAssignments;
    return finishedAssignments.filter((it) => {
      const d = it.deadline ? dayjs(it.deadline) : null;
      const key = d && d.isValid() ? d.format('YYYY-MM') : 'none';
      return key === assignMonth;
    });
  }, [finishedAssignments, assignMonth]);

  // Click ra ngoài cụm bảng + chi tiết thì đóng panel, bảng về full như cũ
  // Bỏ qua click trong portal của antd (dropdown Select...) để thao tác không bị thoát panel
  useEffect(() => {
    if (!selectedStudent) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('.ant-select-dropdown, .ant-dropdown, .ant-picker-dropdown, .ant-modal-wrap, .ant-message, .ant-notification')) return;
      if (wrapRef.current && !wrapRef.current.contains(target)) {
        closeStudentPanel();
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedStudent, closeStudentPanel]);

  const [isFormVisible, setIsFormVisible] = useState(false);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  // Giữ nguyên bản ghi đang sửa để hiện khối "thông tin học vụ" chỉ đọc (DLU)
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  // Lọc theo chương trình đào tạo (mã lấy động từ dữ liệu, không hard-code)
  const [selectedProgram, setSelectedProgram] = useState<string>('');
  const [form] = Form.useForm();

  // --- STATE CHO MODAL SOẠN EMAIL CÔNG VIỆC ---
  const [isEmailModalVisible, setIsEmailModalVisible] = useState(false);
  const [availableTasks, setAvailableTasks] = useState<Task[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [taskAttachments, setTaskAttachments] = useState<Attachment[]>([]);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  const openAddStudent = () => { setEditingStudentId(null); setEditingStudent(null); form.resetFields(); setIsFormVisible(true); };
  const openEditStudent = (record: Student) => { setEditingStudentId(record.StudentID); setEditingStudent(record); form.setFieldsValue(record); setIsFormVisible(true); };

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getStudents();
      if (res.success) {
        setStudents(res.data);
        // Giữ panel chi tiết đồng bộ với dữ liệu mới (VD: vừa đồng bộ từ DLU)
        setSelectedStudent(prev => prev
          ? (res.data.find((s: Student) => s.StudentID === prev.StudentID) || null)
          : null);
      }
    } catch {
      message.error('Không thể tải dữ liệu sinh viên');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    Promise.resolve()
      .then(() => { if (isMounted) return loadStudents(); })
      .catch(() => undefined);
    return () => { isMounted = false; };
  }, [loadStudents, refreshKey]);

  // Sau mỗi thay đổi: báo cha tăng refreshKey để mọi tab (GVCN, lớp học) cùng tải lại
  const refreshData = useCallback(() => {
    if (onDataChanged) onDataChanged();
    else loadStudents();
  }, [onDataChanged, loadStudents]);

  const filteredStudents = useMemo(() => {
    return students.filter((student) => {
      const matchClass = selectedClass === 'all' || student.ClassStudentID === selectedClass;
      const matchProgram = !selectedProgram || student.StudyProgramID === selectedProgram;
      const searchLower = searchText.toLowerCase();
      const mssv = student.StudentID.toLowerCase();
      const fullName = `${student.FirstName} ${student.LastName}`.toLowerCase();
      
      const matchSearch = mssv.includes(searchLower) || fullName.includes(searchLower);
      return matchClass && matchProgram && matchSearch;
    });
  }, [students, selectedClass, selectedProgram, searchText]);

  // Danh sách mã CTĐT có thật trong dữ liệu (hiện DB có nhiều mã hơn 2 mã hard-code cũ)
  const programOptions = useMemo(() => {
    const codes = new Set(students.map(s => s.StudyProgramID).filter((v): v is string => !!v));
    return Array.from(codes).sort().map(code => ({ value: code, label: code }));
  }, [students]);

  // Đăng ký hàm xuất Excel lên Component cha
  useEffect(() => {
    onExportAction(() => () => {
      if (filteredStudents.length === 0) {
        message.warning('Không có dữ liệu sinh viên để xuất!');
        return;
      }
      const dataToExport = filteredStudents.map(student => ({
        ...student,
        ClassRoleID: student.ClassRoleID === 1 ? 'Lớp trưởng' : 'Sinh viên'
      }));
      const columnMapping = { 
        StudentID: 'MSSV', FirstName: 'Họ và tên đệm', LastName: 'Tên', 
        ClassStudentID: 'Lớp', BirthDay: 'Ngày sinh', Gender: 'Giới tính', 
        ClassRoleID: 'Chức vụ', StudyProgramID: 'Chương trình ĐT',
        BirthPlace: 'Nơi sinh', PermanentResidence: 'Thường trú',
        Email: 'Email', Phone: 'Điện thoại'
      };
      const fileName = selectedClass === 'all' ? 'Danh_sach_sinh_vien' : `Danh_sach_sinh_vien_${selectedClass}`;
      exportToExcel(dataToExport, columnMapping, fileName);
    });
  }, [filteredStudents, selectedClass, onExportAction]);

  const handleSaveStudent = async (values: Record<string, unknown>) => {
    const res = editingStudentId ? await updateStudent(editingStudentId, values) : await addStudent(values);
    if (res.success) {
      message.success(`${editingStudentId ? 'Cập nhật' : 'Thêm'} sinh viên thành công!`);
      setIsFormVisible(false);
      refreshData();
    } else message.error('Lỗi khi lưu thông tin sinh viên');
  };

  const handleDeleteMultiple = async () => {
    if (selectedRowKeys.length === 0) return;
    setLoading(true);
    try {
      await Promise.all(selectedRowKeys.map(id => deleteStudent(id as string)));
      message.success(`Đã xóa thành công ${selectedRowKeys.length} sinh viên`);
      setSelectedRowKeys([]);
      refreshData();
    } catch {
      message.error('Có lỗi xảy ra khi xóa nhiều sinh viên');
    } finally {
      setLoading(false);
    }
  };

  // --- XỬ LÝ MỞ MODAL SOẠN EMAIL CÔNG VIỆC ---
  const handleOpenEmailModal = async () => {
    if (selectedRowKeys.length === 0) return;
    setIsEmailModalVisible(true);
    setLoadingTasks(true);
    setSelectedTaskId(null);
    setTaskAttachments([]);
    setEmailSubject('[DLU CTSV] Thông báo từ Phòng Công tác Sinh viên');
    
    // Tạo footer tiêu chuẩn
    const footer = `\n\n------------------------------------------------------\nPhòng Công tác Sinh viên (CTSV)\nTrường Đại học Đà Lạt (DLU)\nĐịa chỉ: 01 Phù Đổng Thiên Vương, Phường 8, TP. Đà Lạt\nEmail: ctsv@dlu.edu.vn\nĐiện thoại: 02633.xxx.xxx`;
    setEmailBody(`Kính gửi các bạn sinh viên,${footer}`);

    try {
      const res = await getTasks();
      if (res.success) {
        setAvailableTasks(res.data);
      }
    } catch {
      message.error('Không thể tải danh sách công việc');
    } finally {
      setLoadingTasks(false);
    }
  };

  // Khi chọn 1 Công việc từ Dropdown
  const handleSelectTask = async (taskId: number) => {
    setSelectedTaskId(taskId);
    const task = availableTasks.find(t => t.id === taskId);
    if (!task) return;

    let attachments: Attachment[] = [];
    try {
      const res = await getTaskAttachments(taskId);
      if (res.success) {
        attachments = res.data;
        setTaskAttachments(res.data);
      }
    } catch {
      setTaskAttachments([]);
    }

    // Tự động dựng Tiêu đề & Nội dung
    setEmailSubject(`[DLU CTSV] ${task.title}`);

    let body = `Kính gửi các bạn sinh viên,\n\n`;
    body += `Phòng Công tác Sinh viên thông báo về công việc/sự kiện: "${task.title}".\n\n`;
    
    if (task.content) {
      body += `📌 NỘI DUNG CHI TIẾT:\n${task.content}\n\n`;
    }
    
    if (task.deadline) {
      const formattedDeadline = new Date(task.deadline).toLocaleString('vi-VN');
      body += `⏰ HẠN CHÓT THỰC HIỆN: ${formattedDeadline}\n\n`;
    }

    if (attachments.length > 0) {
      body += `📎 TỆP ĐÍNH KÈM / TÀI LIỆU LIÊN QUAN:\n`;
      attachments.forEach((att, idx) => {
        body += `${idx + 1}. ${att.file_name}: ${resolveFileUrl(att.file_url)}\n`;
      });
      body += `\n`;
    }

    body += `Đề nghị các bạn sinh viên chú ý theo dõi và thực hiện đúng thời hạn.\n\nTrân trọng!`;
    body += `\n\n------------------------------------------------------\nPhòng Công tác Sinh viên (CTSV)\nTrường Đại học Đà Lạt (DLU)\nĐịa chỉ: 01 Phù Đổng Thiên Vương, Phường 8, TP. Đà Lạt\nEmail: ctsv@dlu.edu.vn\nĐiện thoại: 02633.xxx.xxx`;

    setEmailBody(body);
  };

  // Tiến hành mở Gmail để gửi Email
  const handleSendEmailViaGmail = async () => {
    const emails = selectedRowKeys.map(id => `${id}@dlu.edu.vn`);
    const bccList = emails.join(', ');

    if (selectedRowKeys.length > 10) {
      try {
        await navigator.clipboard.writeText(bccList);
        message.success(`Đã sao chép ${selectedRowKeys.length} email! Hãy bấm Ctrl+V vào ô BCC trên Gmail.`);
      } catch {
        message.warning('Không thể tự động chép email, vui lòng kiểm tra quyền truy cập Clipboard.');
      }

      const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
      window.open(gmailUrl, '_blank');
    } else {
      const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&bcc=${encodeURIComponent(bccList)}&su=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;
      window.open(gmailUrl, '_blank');
    }

    setIsEmailModalVisible(false);
  };

  const handleDeleteSingle = async (id: string) => {
    setLoading(true);
    try {
      await deleteStudent(id);
      message.success('Đã xóa sinh viên');
      closeStudentPanel();
      refreshData();
    } catch {
      message.error('Có lỗi xảy ra khi xóa sinh viên');
    } finally {
      setLoading(false);
    }
  };

  const handleRowClick = (record: Student) => (e: React.MouseEvent) => {
    // Bấm vào checkbox chọn dòng thì không toggle panel chi tiết
    const target = e.target as HTMLElement;
    if (target.closest('.ant-checkbox-wrapper, .ant-checkbox, input, button, a')) return;
    if (selectedStudent?.StudentID === record.StudentID) {
      closeStudentPanel();
    } else {
      setSelectedStudent(record);
      loadAssignments(record.StudentID);
    }
  };

  const fullColumns = [
    { title: 'MSSV', dataIndex: 'StudentID', key: 'StudentID', width: '12%', sorter: (a: Student, b: Student) => a.StudentID.localeCompare(b.StudentID) },
    { title: 'Họ và tên', key: 'FullName', sorter: (a: Student, b: Student) => a.FirstName.localeCompare(b.FirstName), render: (_: unknown, record: Student) => `${record.FirstName} ${record.LastName}` },
    { title: 'Lớp', dataIndex: 'ClassStudentID', key: 'ClassStudentID', width: '10%' },
    { title: 'Chương trình ĐT', dataIndex: 'StudyProgramID', key: 'StudyProgramID', width: '13%', render: (program: string) => program || '---' },
    { title: 'Ngày sinh', dataIndex: 'BirthDay', key: 'BirthDay', width: '14%' },
    { title: 'Giới tính', dataIndex: 'Gender', key: 'Gender', width: '10%', render: (gender: string) => <Tag color={gender === 'Nam' ? 'blue' : 'magenta'}>{gender}</Tag> },
    { title: 'Chức vụ', dataIndex: 'ClassRoleID', key: 'ClassRoleID', width: '15%', render: (role: number) => <Tag color={role === 1 ? 'gold' : 'default'}>{role === 1 ? 'Lớp trưởng' : 'Sinh viên'}</Tag> },
  ];

  // Khi đã chọn 1 hàng: bảng thu nhỏ bên trái, chỉ giữ MSSV / Họ tên / Lớp
  const compactColumns = [
    { title: 'MSSV', dataIndex: 'StudentID', key: 'StudentID', width: '30%' },
    { title: 'Họ và tên', key: 'FullName', render: (_: unknown, record: Student) => `${record.FirstName} ${record.LastName}` },
    { title: 'Lớp', dataIndex: 'ClassStudentID', key: 'ClassStudentID', width: '22%' },
  ];

  return (
    <div>
      <Space style={{ marginBottom: 16 }} wrap>
        <Button type="primary" icon={<PlusOutlined />} onClick={openAddStudent}>Thêm Sinh Viên</Button>

        {/* Lọc theo CTĐT — mã lấy từ dữ liệu đồng bộ DLU (chỉ để xem/lọc, không sửa) */}
        <Select
          allowClear
          value={selectedProgram || undefined}
          onChange={(value) => setSelectedProgram(value || '')}
          placeholder="Tất cả chương trình"
          style={{ width: 200 }}
          options={programOptions}
        />
        
        {/* Nút Gửi Email và Xóa khi có item được tick */}
        {selectedRowKeys.length > 0 && (
          <Space>
            <Button 
              icon={<MailOutlined />} 
              onClick={handleOpenEmailModal}
              style={{ backgroundColor: '#eab308', color: '#fff', borderColor: '#eab308' }}
            >
              Gửi Email ({selectedRowKeys.length})
            </Button>
            
            <Popconfirm title={`Bạn chắc chắn muốn xóa ${selectedRowKeys.length} sinh viên đã chọn?`} onConfirm={handleDeleteMultiple}>
              <Button danger icon={<DeleteOutlined />}>Xóa mục đã chọn</Button>
            </Popconfirm>
          </Space>
        )}
      </Space>

      <div ref={wrapRef} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ flex: selectedStudent ? '0 0 52%' : '1 1 100%', minWidth: 0, transition: 'flex 0.2s ease' }}>
          <Table
            rowSelection={{ selectedRowKeys, onChange: setSelectedRowKeys }}
            columns={selectedStudent ? compactColumns : fullColumns}
            dataSource={filteredStudents}
            rowKey="StudentID"
            loading={loading}
            onRow={(record) => ({ onClick: handleRowClick(record), style: { cursor: 'pointer' } })}
            rowClassName={(record) => selectedStudent?.StudentID === record.StudentID ? 'ant-table-row-selected' : ''}
            pagination={{
              defaultPageSize: 10,
              showSizeChanger: true,
              pageSizeOptions: ['10', '20', '50', '100'],
              showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} bản ghi`,
            }}
          />
        </div>

        {selectedStudent && (
          <Card
            size="small"
            title={<span style={{ color: '#237804', fontWeight: 600 }}>Hồ sơ sinh viên</span>}
            extra={<Button type="text" onClick={closeStudentPanel}>Đóng ✕</Button>}
            style={{ flex: '1 1 48%', minWidth: 0, position: 'sticky', top: 0 }}
          >
            <Descriptions bordered column={2} size="small" labelStyle={{ width: '130px', background: 'var(--surface-alt)', fontWeight: 500 }}>
              <Descriptions.Item label="Họ và tên" span={2}><strong style={{ fontSize: '15px' }}>{`${selectedStudent.FirstName} ${selectedStudent.LastName}`}</strong></Descriptions.Item>
              <Descriptions.Item label="Mã số SV">{selectedStudent.StudentID}</Descriptions.Item>
              <Descriptions.Item label="Lớp">{selectedStudent.ClassStudentID}</Descriptions.Item>
              <Descriptions.Item label="Giới tính">{selectedStudent.Gender}</Descriptions.Item>
              <Descriptions.Item label="Ngày sinh">{selectedStudent.BirthDay}</Descriptions.Item>
              <Descriptions.Item label="Chức vụ">{selectedStudent.ClassRoleID === 1 ? <Tag color="gold">Lớp trưởng</Tag> : 'Sinh viên'}</Descriptions.Item>
              <Descriptions.Item label="Trạng thái">{selectedStudent.IsInClass ? <Badge status="success" text="Đang theo học" /> : <Badge status="error" text="Đã nghỉ / Bảo lưu" />}</Descriptions.Item>
              <Descriptions.Item label="Chương trình ĐT" span={2}>{selectedStudent.StudyProgramID || '---'}</Descriptions.Item>
              <Descriptions.Item label="Email">{selectedStudent.Email || '---'}</Descriptions.Item>
              <Descriptions.Item label="Điện thoại">{selectedStudent.Phone || '---'}</Descriptions.Item>
              <Descriptions.Item label="Nơi sinh" span={2}>{selectedStudent.BirthPlace || '---'}</Descriptions.Item>
              <Descriptions.Item label="Thường trú" span={2}>{selectedStudent.PermanentResidence || '---'}</Descriptions.Item>
            </Descriptions>

            <div style={{ margin: '14px 0 8px' }}>
              <div style={{ fontSize: 13, color: '#237804', fontWeight: 600, marginBottom: 8 }}>
                Công việc đã kết thúc ({visibleAssignments.length}/{finishedAssignments.length})
              </div>
              {/* Chọn tháng bằng lịch (calendar) — tháng nào có việc mới chọn được */}
              <Space size={[8, 8]} wrap>
                <DatePicker
                  picker="month"
                  format="MM/YYYY"
                  placeholder="Chọn tháng"
                  style={{ width: 150 }}
                  value={assignMonth !== 'all' && assignMonth !== 'none' ? dayjs(`${assignMonth}-01`) : null}
                  onChange={(v) => setAssignMonth(v ? v.format('YYYY-MM') : 'all')}
                  allowClear
                  disabled={finishedAssignments.length === 0}
                  disabledDate={(d) => !assignmentMonthCounts.has(d.format('YYYY-MM'))}
                />
                {assignMonth !== 'all' && assignMonth !== 'none' && (
                  <Button size="small" onClick={() => setAssignMonth('all')}>
                    Tất cả ({finishedAssignments.length})
                  </Button>
                )}
                {undatedAssignmentCount > 0 && (
                  <Button
                    size="small"
                    type={assignMonth === 'none' ? 'primary' : 'default'}
                    onClick={() => setAssignMonth(assignMonth === 'none' ? 'all' : 'none')}
                  >
                    Chưa có hạn ({undatedAssignmentCount})
                  </Button>
                )}
              </Space>
            </div>
            {assignLoading ? (
              <div style={{ textAlign: 'center', padding: 12 }}><Spin size="small" /></div>
            ) : finishedAssignments.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có công việc nào đã kết thúc" style={{ margin: '4px 0 8px' }} />
            ) : visibleAssignments.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công việc nào trong tháng đã chọn" style={{ margin: '4px 0 8px' }} />
            ) : (
              <List
                size="small"
                bordered
                dataSource={visibleAssignments}
                renderItem={(it) => {
                  const time = it.deadline
                    ? new Date(it.deadline).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : 'Không có hạn';
                  return (
                    <List.Item
                      style={{ padding: '6px 10px' }}
                      actions={[
                        <Tag key="status" color="green" style={{ margin: 0 }}>Kết thúc</Tag>,
                      ]}
                    >
                      <div
                        title={`${it.deadline ? new Date(it.deadline).toLocaleString('vi-VN') : 'Không có hạn'} — ${it.title}`}
                        style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 13, flex: 1, minWidth: 0, display: 'flex', gap: 4 }}
                      >
                        <span style={{ flexShrink: 0 }}>{time} •</span>
                        <Typography.Link
                          ellipsis
                          title={`${it.title} — xem chi tiết công việc`}
                          style={{ fontSize: 13, minWidth: 0 }}
                          onClick={() => navigate(`/cong-viec?taskId=${it.task_id}`)}
                        >
                          {it.title}
                        </Typography.Link>
                        {it.semester && <span style={{ flexShrink: 0, color: '#999' }}>• {it.semester}</span>}
                      </div>
                    </List.Item>
                  );
                }}
              />
            )}
            <Space style={{ marginTop: 12 }}>
              <Button icon={<EditOutlined />} onClick={() => openEditStudent(selectedStudent)}>Sửa</Button>
              <Popconfirm title={`Xóa sinh viên ${selectedStudent.StudentID}?`} onConfirm={() => handleDeleteSingle(selectedStudent.StudentID)}>
                <Button danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            </Space>
          </Card>
        )}
      </div>

      {/* --- MODAL SOẠN EMAIL CÔNG VIỆC GỬI SINH VIÊN --- */}
      <Modal
        title={<Space><MailOutlined style={{ color: '#eab308' }} /> Soạn Email Gửi Sinh Viên</Space>}
        open={isEmailModalVisible}
        onCancel={() => setIsEmailModalVisible(false)}
        width={750}
        destroyOnClose
        footer={[
          <Button key="cancel" onClick={() => setIsEmailModalVisible(false)}>Hủy</Button>,
          <Button 
            key="send" 
            type="primary" 
            icon={<SendOutlined />} 
            onClick={handleSendEmailViaGmail}
            style={{ backgroundColor: '#eab308', borderColor: '#eab308' }}
          >
            Mở trên Gmail ({selectedRowKeys.length} SV)
          </Button>
        ]}
      >
        <Form layout="vertical">
          <Form.Item label="Chọn Công việc có sẵn (để chèn nội dung & file đính kèm)">
            <Select
              showSearch
              placeholder="-- Chọn công việc/thông báo --"
              loading={loadingTasks}
              value={selectedTaskId}
              onChange={handleSelectTask}
              optionFilterProp="children"
              allowClear
              onClear={() => {
                setSelectedTaskId(null);
                setTaskAttachments([]);
              }}
            >
              {availableTasks.map(t => (
                <Option key={t.id} value={t.id}>
                  [{t.semester || 'Thông báo'}] {t.title}
                </Option>
              ))}
            </Select>
          </Form.Item>

          {taskAttachments.length > 0 && (
            <Card size="small" style={{ marginBottom: 16, backgroundColor: 'var(--surface-tint)', borderColor: 'var(--surface-tint-border)' }}>
              <div style={{ fontWeight: 500, marginBottom: 8, color: '#389e0d' }}>
                <PaperClipOutlined /> Các file đính kèm trong công việc ({taskAttachments.length}):
              </div>
              <List
                size="small"
                dataSource={taskAttachments}
                renderItem={(item) => (
                  <List.Item key={item.id} style={{ padding: '4px 0' }}>
                    <a href={resolveFileUrl(item.file_url)} target="_blank" rel="noopener noreferrer">
                      📄 {item.file_name}
                    </a>
                  </List.Item>
                )}
              />
            </Card>
          )}

          <Form.Item label="Tiêu đề Email (Subject)" required>
            <Input 
              value={emailSubject} 
              onChange={(e) => setEmailSubject(e.target.value)} 
              placeholder="Nhập tiêu đề email..."
            />
          </Form.Item>

          <Form.Item label="Nội dung Email (Body)" required>
            <Input.TextArea 
              rows={10} 
              value={emailBody} 
              onChange={(e) => setEmailBody(e.target.value)} 
              placeholder="Nhập nội dung email..."
            />
          </Form.Item>

          <Tag color="blue">
            Sẽ gửi tới {selectedRowKeys.length} sinh viên đã chọn (qua ô BCC để bảo mật thông tin người nhận)
          </Tag>
        </Form>
      </Modal>

      {/* Modal Thêm/Sửa Sinh Viên */}
      <Modal title={editingStudentId ? "Sửa Sinh viên" : "Thêm Sinh viên"} open={isFormVisible} onCancel={() => setIsFormVisible(false)} onOk={() => form.submit()} width={600} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={handleSaveStudent}>
          <Space style={{ display: 'flex', gap: '16px' }}>
            <Form.Item name="StudentID" label="MSSV" rules={[{ required: true }]} style={{ width: '150px' }}><Input disabled={!!editingStudentId} /></Form.Item>
            <Form.Item name="FirstName" label="Họ và tên đệm" rules={[{ required: true }]} style={{ width: '200px' }}><Input /></Form.Item>
            <Form.Item name="LastName" label="Tên" rules={[{ required: true }]} style={{ width: '150px' }}><Input /></Form.Item>
          </Space>
          <Space style={{ display: 'flex', gap: '16px' }}>
            <Form.Item name="ClassStudentID" label="Mã Lớp" rules={[{ required: true }]} style={{ width: '150px' }}><Input /></Form.Item>
            <Form.Item name="Gender" label="Giới tính" style={{ width: '150px' }}><Select options={[{value: 'Nam', label: 'Nam'}, {value: 'Nữ', label: 'Nữ'}]} /></Form.Item>
            <Form.Item name="BirthDay" label="Ngày sinh" style={{ width: '200px' }}><Input placeholder="DD/MM/YYYY" /></Form.Item>
          </Space>
          <Form.Item name="ClassRoleID" label="Chức vụ" style={{ width: '150px' }}><Select options={[{value: 0, label: 'Sinh viên'}, {value: 1, label: 'Lớp trưởng'}]} /></Form.Item>
          <Divider>Liên hệ (website quản lý)</Divider>
          <Space style={{ display: 'flex', gap: '24px' }}>
            <Form.Item name="Email" label="Email" style={{ width: 260 }} rules={[{ type: 'email', message: 'Email không hợp lệ' }]}>
              <Input placeholder="sv@dlu.edu.vn" />
            </Form.Item>
            <Form.Item name="Phone" label="Điện thoại" style={{ width: 200 }}>
              <Input placeholder="09xx xxx xxx" />
            </Form.Item>
          </Space>
          {editingStudent && (
            <>
              <Divider>Thông tin học vụ (đồng bộ từ DLU — chỉ xem)</Divider>
              <Descriptions bordered size="small" column={1}>
                <Descriptions.Item label="Chương trình ĐT">{editingStudent.StudyProgramID || '---'}</Descriptions.Item>
                <Descriptions.Item label="Nơi sinh">{editingStudent.BirthPlace || '---'}</Descriptions.Item>
                <Descriptions.Item label="Thường trú">{editingStudent.PermanentResidence || '---'}</Descriptions.Item>
              </Descriptions>
            </>
          )}
        </Form>
      </Modal>
    </div>
  );
};
//#endregion


//#region --- COMPONENT: QUẢN LÝ GIẢNG VIÊN ---
interface TeacherListProps {
  searchText: string;
  onOpenClassStudents?: (classCode: string) => void;
  // Cha tăng số này khi tab khác (lớp học / sinh viên) thay đổi dữ liệu → tự tải lại
  refreshKey?: number;
  onDataChanged?: () => void;
}

const TeacherList: React.FC<TeacherListProps> = ({ searchText, onOpenClassStudents, refreshKey = 0, onDataChanged }) => {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const [assignFilter, setAssignFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedTeacher) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setSelectedTeacher(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedTeacher]);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form] = Form.useForm();

  const loadTeachers = useCallback(async () => {
    setLoading(true);
    try {
      const [resT, resC, resS] = await Promise.all([getTeachers(), getClasses(), getStudents()]);
      if (resT.success) setTeachers(resT.data);
      if (resC.success) setClasses(resC.data);
      if (resS.success) setStudents(resS.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve()
      .then(() => loadTeachers())
      .catch(() => undefined);
  }, [loadTeachers, refreshKey]);

  const refreshData = useCallback(() => {
    if (onDataChanged) onDataChanged();
    else loadTeachers();
  }, [onDataChanged, loadTeachers]);

  // Gom lớp phụ trách & sĩ số theo từng GVCN
  const classCountByTeacher = useMemo(() => {
    const stuCount = new Map<string, number>();
    for (const s of students) {
      stuCount.set(s.ClassStudentID, (stuCount.get(s.ClassStudentID) || 0) + 1);
    }
    const map = new Map<number, { classes: Array<ClassItem & { studentCount: number }>; totalStudents: number }>();
    for (const c of classes) {
      if (!c.teacher_id) continue;
      const cur = map.get(c.teacher_id) || { classes: [], totalStudents: 0 };
      const count = stuCount.get(c.class_code) || 0;
      cur.classes.push({ ...c, studentCount: count });
      cur.totalStudents += count;
      map.set(c.teacher_id, cur);
    }
    return map;
  }, [classes, students]);

  const filteredTeachers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return teachers.filter(t => {
      const assigned = classCountByTeacher.get(t.id)?.classes || [];
      if (assignFilter === 'assigned' && assigned.length === 0) return false;
      if (assignFilter === 'unassigned' && assigned.length > 0) return false;
      if (!q) return true;
      return (
        (t.full_name || '').toLowerCase().includes(q) ||
        (t.email || '').toLowerCase().includes(q) ||
        (t.phone || '').toLowerCase().includes(q) ||
        (t.department || '').toLowerCase().includes(q) ||
        assigned.some(c => c.class_code.toLowerCase().includes(q))
      );
    });
  }, [teachers, searchText, assignFilter, classCountByTeacher]);

  const openAddForm = () => {
    setEditingId(null);
    form.resetFields();
    form.setFieldsValue({ department: 'Khoa Công nghệ Thông tin' });
    setIsModalVisible(true);
  };
  const openEditForm = (record: Teacher) => {
    setEditingId(record.id);
    form.setFieldsValue({ ...record, department: record.department || 'Khoa Công nghệ Thông tin' });
    setIsModalVisible(true);
  };

  const handleSave = async (values: Omit<Teacher, 'id'>) => {
    const res = editingId ? await updateTeacher(editingId, values) : await addTeacher(values);
    if (res.success) {
      message.success(`${editingId ? 'Cập nhật' : 'Thêm'} giảng viên thành công!`);
      setIsModalVisible(false);
      refreshData();
    } else message.error('Lỗi khi lưu thông tin');
  };

  const handleDeleteMultiple = async () => {
    if (selectedRowKeys.length === 0) return;
    setLoading(true);
    try {
      await Promise.all(selectedRowKeys.map(id => deleteTeacher(id as number)));
      message.success(`Đã xóa thành công ${selectedRowKeys.length} giảng viên`);
      setSelectedRowKeys([]);
      refreshData();
    } catch {
      message.error('Có lỗi xảy ra khi xóa giảng viên');
    } finally {
      setLoading(false);
    }
  };

  const handleRowClick = (record: Teacher) => (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('.ant-checkbox-wrapper, .ant-checkbox, input, button, a')) return;
    setSelectedTeacher((prev) => (prev?.id === record.id ? null : record));
  };

  const handleDeleteSingle = async (id: number) => {
    setLoading(true);
    try {
      await deleteTeacher(id);
      message.success('Đã xóa giảng viên');
      setSelectedTeacher(null);
      refreshData();
    } catch {
      message.error('Có lỗi xảy ra khi xóa giảng viên');
    } finally {
      setLoading(false);
    }
  };

  const handleExportTeachers = () => {
    const rows = filteredTeachers.map(t => {
      const info = classCountByTeacher.get(t.id);
      return {
        full_name: t.full_name,
        department: t.department || 'Khoa Công nghệ Thông tin',
        email: t.email || '',
        phone: t.phone || '',
        classes: info?.classes.map(c => c.class_code).join(', ') || 'Chưa phân công',
        total_students: info?.totalStudents || 0,
      };
    });
    exportToExcel(
      rows,
      {
        full_name: 'Họ và tên',
        department: 'Khoa / Bộ môn',
        email: 'Email',
        phone: 'Số điện thoại',
        classes: 'Lớp chủ nhiệm',
        total_students: 'Tổng SV phụ trách',
      },
      'danh-sach-gvcn'
    );
  };

  const fullColumns = [
    {
      title: 'Họ và tên',
      dataIndex: 'full_name',
      key: 'full_name',
      render: (text: string) => <strong style={{ color: '#237804' }}>{text}</strong>,
    },
    {
      title: 'Khoa / Bộ môn',
      dataIndex: 'department',
      key: 'department',
      render: (v: string | null) => v || 'Khoa Công nghệ Thông tin',
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
      render: (v: string | null) => v || <Tag color="default">Chưa có email</Tag>,
    },
    {
      title: 'Số điện thoại',
      dataIndex: 'phone',
      key: 'phone',
      render: (v: string | null) => v || '—',
    },
    {
      title: 'Lớp chủ nhiệm',
      key: 'classes',
      render: (_: unknown, record: Teacher) => {
        const info = classCountByTeacher.get(record.id);
        if (!info || info.classes.length === 0) return <Tag color="default">Chưa phân công</Tag>;
        return (
          <Space wrap size={[4, 4]}>
            {info.classes.map(c => (
              <Tag key={c.class_code} color="green">{c.class_code} ({c.studentCount} SV)</Tag>
            ))}
          </Space>
        );
      },
    },
  ];

  const compactColumns = [
    {
      title: 'Họ và tên',
      dataIndex: 'full_name',
      key: 'full_name',
      render: (text: string) => <strong style={{ color: '#237804' }}>{text}</strong>,
    },
    {
      title: 'Lớp chủ nhiệm',
      key: 'classes',
      render: (_: unknown, record: Teacher) => {
        const info = classCountByTeacher.get(record.id);
        if (!info || info.classes.length === 0) return <Tag>Chưa phân công</Tag>;
        return info.classes.map(c => <Tag key={c.class_code} color="green">{c.class_code}</Tag>);
      },
    },
  ];

  const selectedTeacherInfo = selectedTeacher ? classCountByTeacher.get(selectedTeacher.id) : undefined;
  const assignedTeacherCount = teachers.filter(t => (classCountByTeacher.get(t.id)?.classes.length || 0) > 0).length;

  return (
    <div>
      <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Space wrap>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAddForm}>Thêm Giảng viên</Button>
          <Select
            style={{ width: 190 }}
            value={assignFilter}
            onChange={setAssignFilter}
            options={[
              { value: 'all', label: `Tất cả GV (${teachers.length})` },
              { value: 'assigned', label: `Đang chủ nhiệm (${assignedTeacherCount})` },
              { value: 'unassigned', label: `Chưa chủ nhiệm (${teachers.length - assignedTeacherCount})` },
            ]}
          />
          {selectedRowKeys.length > 0 && (
            <Popconfirm title={`Xóa ${selectedRowKeys.length} giảng viên đã chọn?`} onConfirm={handleDeleteMultiple}>
              <Button danger icon={<DeleteOutlined />}>Xóa mục đã chọn ({selectedRowKeys.length})</Button>
            </Popconfirm>
          )}
        </Space>
        <Button icon={<DownloadOutlined />} onClick={handleExportTeachers} disabled={filteredTeachers.length === 0}>
          Xuất Excel
        </Button>
      </Space>

      <div ref={wrapRef} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ flex: selectedTeacher ? '0 0 52%' : '1 1 100%', minWidth: 0, transition: 'flex 0.2s ease' }}>
          <Table
            rowSelection={{ selectedRowKeys, onChange: setSelectedRowKeys }}
            columns={selectedTeacher ? compactColumns : fullColumns}
            dataSource={filteredTeachers}
            rowKey="id"
            loading={loading}
            onRow={(record) => ({ onClick: handleRowClick(record), style: { cursor: 'pointer' } })}
            rowClassName={(record) => selectedTeacher?.id === record.id ? 'ant-table-row-selected' : ''}
            pagination={{
              defaultPageSize: 10,
              showSizeChanger: true,
              pageSizeOptions: ['10', '20', '50', '100'],
              showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} giảng viên`,
            }}
          />
        </div>

        {selectedTeacher && (
          <Card
            size="small"
            title={<span style={{ color: '#237804', fontWeight: 600 }}>Chi tiết giảng viên</span>}
            extra={<Button type="text" onClick={() => setSelectedTeacher(null)}>Đóng ✕</Button>}
            style={{ flex: '1 1 48%', minWidth: 0, position: 'sticky', top: 0 }}
          >
            <Descriptions bordered column={1} size="small" labelStyle={{ width: '140px', background: 'var(--surface-alt)', fontWeight: 500 }}>
              <Descriptions.Item label="Họ và tên"><strong>{selectedTeacher.full_name}</strong></Descriptions.Item>
              <Descriptions.Item label="Khoa / Bộ môn">{selectedTeacher.department || 'Khoa Công nghệ Thông tin'}</Descriptions.Item>
              <Descriptions.Item label="Email">{selectedTeacher.email || '—'}</Descriptions.Item>
              <Descriptions.Item label="Số điện thoại">{selectedTeacher.phone || '—'}</Descriptions.Item>
              <Descriptions.Item label="Tổng SV phụ trách">
                <Tag color="blue">{selectedTeacherInfo?.totalStudents || 0} sinh viên</Tag>
              </Descriptions.Item>
            </Descriptions>

            <Divider style={{ fontSize: 13, color: '#237804', margin: '14px 0 8px' }}>
              Các lớp đang chủ nhiệm ({selectedTeacherInfo?.classes.length || 0})
            </Divider>
            {!selectedTeacherInfo || selectedTeacherInfo.classes.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa được phân công chủ nhiệm lớp nào" style={{ margin: '4px 0 8px' }} />
            ) : (
              <List
                size="small"
                bordered
                dataSource={selectedTeacherInfo.classes}
                renderItem={(cls) => (
                  <List.Item
                    actions={[
                      onOpenClassStudents && (
                        <Button
                          key="view"
                          type="link"
                          size="small"
                          onClick={() => onOpenClassStudents(cls.class_code)}
                        >
                          Xem SV
                        </Button>
                      ),
                    ].filter(Boolean)}
                  >
                    <Space>
                      <Tag color="green">{cls.class_code}</Tag>
                      <span>{cls.class_name}</span>
                      <Text type="secondary">({cls.studentCount} SV)</Text>
                    </Space>
                  </List.Item>
                )}
              />
            )}

            <Space style={{ marginTop: 12 }}>
              <Button icon={<EditOutlined />} onClick={() => openEditForm(selectedTeacher)}>Sửa</Button>
              <Popconfirm title={`Xóa giảng viên ${selectedTeacher.full_name}?`} onConfirm={() => handleDeleteSingle(selectedTeacher.id)}>
                <Button danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            </Space>
          </Card>
        )}
      </div>

      <Modal title={editingId ? "Sửa Giảng viên" : "Thêm Giảng viên mới"} open={isModalVisible} onCancel={() => setIsModalVisible(false)} onOk={() => form.submit()} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <Form.Item name="full_name" label="Họ và tên" rules={[{ required: true, message: 'Nhập họ và tên' }]}><Input /></Form.Item>
          <Form.Item name="department" label="Khoa / Bộ môn"><Input placeholder="Khoa Công nghệ Thông tin" /></Form.Item>
          <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email', message: 'Nhập email hợp lệ' }]}><Input /></Form.Item>
          <Form.Item name="phone" label="Số điện thoại"><Input /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
//#endregion


//#region --- COMPONENT: QUẢN LÝ LỚP HỌC ---
interface ClassManagementProps {
  searchText: string;
  onOpenClassStudents?: (classCode: string) => void;
  // Cha tăng số này khi tab khác (GVCN / sinh viên) thay đổi dữ liệu → tự tải lại
  refreshKey?: number;
  onDataChanged?: () => void;
}

const ClassManagement: React.FC<ClassManagementProps> = ({ searchText, onOpenClassStudents, refreshKey = 0, onDataChanged }) => {
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(false);
  const [gvcnFilter, setGvcnFilter] = useState<'all' | 'has_gvcn' | 'no_gvcn'>('all');
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [selectedClassRow, setSelectedClassRow] = useState<ClassItem | null>(null);
  const [syncingCode, setSyncingCode] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [form] = Form.useForm();

  useEffect(() => {
    if (!selectedClassRow) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setSelectedClassRow(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedClassRow]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [resClasses, resTeachers, resStudents] = await Promise.all([
        getClasses(), getTeachers(), getStudents(),
      ]);
      if (resClasses.success) {
        setClasses(resClasses.data);
        setSelectedClassRow(prev => prev ? (resClasses.data.find((c: ClassItem) => c.class_code === prev.class_code) || null) : null);
      }
      if (resTeachers.success) setTeachers(resTeachers.data);
      if (resStudents.success) setStudents(resStudents.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve()
      .then(() => loadData())
      .catch(() => undefined);
  }, [loadData, refreshKey]);

  const refreshData = useCallback(() => {
    if (onDataChanged) onDataChanged();
    else loadData();
  }, [onDataChanged, loadData]);

  // Thống kê sĩ số, nam/nữ, lớp trưởng theo từng lớp
  const classStatsMap = useMemo(() => {
    const map = new Map<string, { total: number; male: number; female: number; monitor: Student | null }>();
    for (const s of students) {
      const cur = map.get(s.ClassStudentID) || { total: 0, male: 0, female: 0, monitor: null };
      cur.total += 1;
      if ((s.Gender || '').toLowerCase() === 'nam') cur.male += 1;
      else if ((s.Gender || '').toLowerCase() === 'nữ') cur.female += 1;
      if (s.ClassRoleID === 1 && !cur.monitor) cur.monitor = s;
      map.set(s.ClassStudentID, cur);
    }
    return map;
  }, [students]);

  const filteredClasses = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return classes.filter(c => {
      if (gvcnFilter === 'has_gvcn' && !c.teacher_id) return false;
      if (gvcnFilter === 'no_gvcn' && c.teacher_id) return false;
      if (!q) return true;
      return (
        c.class_code.toLowerCase().includes(q) ||
        c.class_name.toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.teacher_name || '').toLowerCase().includes(q)
      );
    });
  }, [classes, searchText, gvcnFilter]);

  const handleAssign = async (classCode: string, teacherId: number | null) => {
    const res = await assignTeacherToClass(classCode, teacherId ?? null);
    if (res.success) {
      message.success(`Đã cập nhật GVCN cho lớp ${classCode}`);
      refreshData();
    }
  };

  const handleSyncClass = async (classCode: string) => {
    setSyncingCode(classCode);
    try {
      const res = await syncStudentsByClass(classCode);
      if (res.success) {
        message.success(`Đã đồng bộ ${res.data.length} sinh viên lớp ${classCode}`);
        refreshData();
      } else {
        message.error(res.message || 'Lỗi đồng bộ');
      }
    } catch {
      message.error('Không kết nối được DLU Proxy');
    } finally {
      setSyncingCode(null);
    }
  };

  const openAddForm = () => { setEditingCode(null); form.resetFields(); setIsModalVisible(true); };
  const openEditForm = (record: ClassItem) => { setEditingCode(record.class_code); form.setFieldsValue(record); setIsModalVisible(true); };

  const handleSave = async (values: Record<string, unknown>) => {
    const res = editingCode ? await updateClass(editingCode, values) : await addClass(values);
    if (res.success) {
      message.success(`${editingCode ? 'Cập nhật' : 'Thêm'} lớp học thành công!`);
      setIsModalVisible(false);
      refreshData();
    } else message.error('Lỗi khi lưu lớp học');
  };

  const handleDelete = async (classCode: string) => {
    const res = await deleteClass(classCode);
    if (res.success) { message.success('Xóa thành công!'); refreshData(); }
  };

  const handleDeleteAndClose = async (classCode: string) => {
    await handleDelete(classCode);
    setSelectedClassRow(null);
  };

  const handleRowClick = (record: ClassItem) => (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    // Bấm vào Select gán GVCN trong bảng full thì không toggle panel
    if (target.closest('.ant-select, button, a, input')) return;
    setSelectedClassRow((prev) => (prev?.class_code === record.class_code ? null : record));
  };

  const handleExportClasses = () => {
    const rows = filteredClasses.map(c => {
      const st = classStatsMap.get(c.class_code);
      return {
        class_code: c.class_code,
        class_name: c.class_name,
        email: c.email || '',
        total: st?.total || 0,
        monitor: st?.monitor ? `${st.monitor.FirstName} ${st.monitor.LastName} (${st.monitor.StudentID})` : '',
        teacher_name: c.teacher_name || 'Chưa phân công',
      };
    });
    exportToExcel(
      rows,
      {
        class_code: 'Mã lớp',
        class_name: 'Tên lớp',
        email: 'Email lớp',
        total: 'Sĩ số',
        monitor: 'Lớp trưởng',
        teacher_name: 'GVCN',
      },
      'danh-sach-lop-hoc'
    );
  };

  const fullColumns = [
    {
      title: 'Mã lớp',
      dataIndex: 'class_code',
      key: 'class_code',
      width: 110,
      render: (v: string) => <strong style={{ color: '#237804' }}>{v}</strong>,
    },
    { title: 'Tên lớp', dataIndex: 'class_name', key: 'class_name' },
    {
      title: 'Email lớp',
      dataIndex: 'email',
      key: 'email',
      render: (v: string | null) => v || <Text type="secondary">—</Text>,
    },
    {
      title: 'Sĩ số',
      key: 'total',
      width: 90,
      render: (_: unknown, record: ClassItem) => {
        const total = classStatsMap.get(record.class_code)?.total || 0;
        return <Tag color={total > 0 ? 'blue' : 'default'}>{total} SV</Tag>;
      },
    },
    {
      title: 'Lớp trưởng',
      key: 'monitor',
      render: (_: unknown, record: ClassItem) => {
        const m = classStatsMap.get(record.class_code)?.monitor;
        return m ? `${m.FirstName} ${m.LastName}`.trim() : <Text type="secondary">—</Text>;
      },
    },
    {
      title: 'Giảng viên Chủ nhiệm',
      key: 'teacher_id',
      width: 240,
      render: (_: unknown, record: ClassItem) => (
        <Select
          showSearch allowClear style={{ width: '100%' }} placeholder="Chọn Giảng viên..."
          value={record.teacher_id ?? undefined}
          onChange={(val) => handleAssign(record.class_code, val ?? null)}
          options={teachers.map(t => ({ label: t.full_name, value: t.id }))}
          filterOption={(input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
        />
      ),
    },
  ];

  const compactColumns = [
    {
      title: 'Mã lớp',
      dataIndex: 'class_code',
      key: 'class_code',
      width: 110,
      render: (v: string) => <strong style={{ color: '#237804' }}>{v}</strong>,
    },
    { title: 'Tên lớp', dataIndex: 'class_name', key: 'class_name' },
    {
      title: 'Sĩ số',
      key: 'total',
      width: 85,
      render: (_: unknown, record: ClassItem) => <Tag color="blue">{classStatsMap.get(record.class_code)?.total || 0} SV</Tag>,
    },
  ];

  const hasGvcnCount = classes.filter(c => !!c.teacher_id).length;
  const selectedStats = selectedClassRow ? classStatsMap.get(selectedClassRow.class_code) : undefined;

  return (
    <div>
      <Space wrap style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }}>
        <Space wrap>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAddForm}>Thêm Lớp học</Button>
          <Select
            style={{ width: 200 }}
            value={gvcnFilter}
            onChange={setGvcnFilter}
            options={[
              { value: 'all', label: `Tất cả lớp (${classes.length})` },
              { value: 'has_gvcn', label: `Đã có GVCN (${hasGvcnCount})` },
              { value: 'no_gvcn', label: `Chưa có GVCN (${classes.length - hasGvcnCount})` },
            ]}
          />
        </Space>
        <Button icon={<DownloadOutlined />} onClick={handleExportClasses} disabled={filteredClasses.length === 0}>
          Xuất Excel
        </Button>
      </Space>

      <div ref={wrapRef} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ flex: selectedClassRow ? '0 0 52%' : '1 1 100%', minWidth: 0, transition: 'flex 0.2s ease' }}>
          <Table
            columns={selectedClassRow ? compactColumns : fullColumns}
            dataSource={filteredClasses}
            rowKey="class_code"
            loading={loading}
            pagination={{
              defaultPageSize: 10,
              showSizeChanger: true,
              pageSizeOptions: ['10', '20', '50'],
              showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} lớp`,
            }}
            onRow={(record) => ({ onClick: handleRowClick(record), style: { cursor: 'pointer' } })}
            rowClassName={(record) => selectedClassRow?.class_code === record.class_code ? 'ant-table-row-selected' : ''}
          />
        </div>

        {selectedClassRow && (
          <Card
            size="small"
            title={<span style={{ color: '#237804', fontWeight: 600 }}>Chi tiết lớp {selectedClassRow.class_code}</span>}
            extra={<Button type="text" onClick={() => setSelectedClassRow(null)}>Đóng ✕</Button>}
            style={{ flex: '1 1 48%', minWidth: 0, position: 'sticky', top: 0 }}
          >
            <Descriptions bordered column={1} size="small" labelStyle={{ width: '150px', background: 'var(--surface-alt)', fontWeight: 500 }}>
              <Descriptions.Item label="Mã lớp"><strong>{selectedClassRow.class_code}</strong></Descriptions.Item>
              <Descriptions.Item label="Tên lớp">{selectedClassRow.class_name}</Descriptions.Item>
              <Descriptions.Item label="Email lớp">{selectedClassRow.email || '—'}</Descriptions.Item>
              <Descriptions.Item label="Sĩ số">
                <Tag color="blue">{selectedStats?.total || 0} sinh viên</Tag>
                {selectedStats && selectedStats.total > 0 && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    (Nam: {selectedStats.male} • Nữ: {selectedStats.female})
                  </Text>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Lớp trưởng">
                {selectedStats?.monitor
                  ? `${selectedStats.monitor.FirstName} ${selectedStats.monitor.LastName} (${selectedStats.monitor.StudentID})`
                  : 'Chưa xác định'}
              </Descriptions.Item>
              <Descriptions.Item label="GVCN hiện tại">
                {selectedClassRow.teacher_name ? (
                  <div>
                    <div><strong>{selectedClassRow.teacher_name}</strong></div>
                    {(selectedClassRow.teacher_email || selectedClassRow.teacher_phone) && (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {[selectedClassRow.teacher_email, selectedClassRow.teacher_phone].filter(Boolean).join(' • ')}
                      </Text>
                    )}
                  </div>
                ) : 'Chưa phân công'}
              </Descriptions.Item>
            </Descriptions>

            <div style={{ marginTop: 12 }}>
              <div style={{ marginBottom: 6, fontWeight: 500 }}>Gán Giảng viên Chủ nhiệm:</div>
              <Select
                showSearch allowClear style={{ width: '100%' }} placeholder="Chọn Giảng viên..."
                value={selectedClassRow.teacher_id ?? undefined}
                onChange={(val) => handleAssign(selectedClassRow.class_code, val ?? null)}
                options={teachers.map(t => ({ label: t.full_name, value: t.id }))}
                filterOption={(input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
              />
            </div>

            <Space wrap style={{ marginTop: 14 }}>
              {onOpenClassStudents && (
                <Button type="primary" ghost onClick={() => onOpenClassStudents(selectedClassRow.class_code)}>
                  Xem sinh viên ({selectedStats?.total || 0})
                </Button>
              )}
              <Button
                icon={<SyncOutlined />}
                loading={syncingCode === selectedClassRow.class_code}
                onClick={() => handleSyncClass(selectedClassRow.class_code)}
              >
                Đồng bộ SV
              </Button>
              <Button icon={<EditOutlined />} onClick={() => openEditForm(selectedClassRow)}>Sửa</Button>
              <Popconfirm title="Xóa lớp sẽ xóa toàn bộ sinh viên bên trong. Tiếp tục?" onConfirm={() => handleDeleteAndClose(selectedClassRow.class_code)}>
                <Button danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            </Space>
          </Card>
        )}
      </div>

      <Modal title={editingCode ? "Sửa Lớp học" : "Thêm Lớp học mới"} open={isModalVisible} onCancel={() => setIsModalVisible(false)} onOk={() => form.submit()} destroyOnClose>
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <Form.Item name="class_code" label="Mã lớp (VD: ITK47A)" rules={[{ required: true, message: 'Nhập mã lớp' }]}><Input disabled={!!editingCode} /></Form.Item>
          <Form.Item name="class_name" label="Tên lớp" rules={[{ required: true, message: 'Nhập tên lớp' }]}><Input /></Form.Item>
          <Form.Item name="email" label="Email lớp" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}><Input placeholder="vd: itk47a@dlu.edu.vn" /></Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
//#endregion


//#region --- COMPONENT CHÍNH QUẢN LÝ BAO QUÁT ---
const AcademicManagement: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('1');
  const [searchText, setSearchText] = useState<string>('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [isSyncing, setIsSyncing] = useState(false);
  // Mỗi lần dữ liệu thay đổi ở 1 tab → tăng số này để cả 3 tab tự tải lại
  // (AntD Tabs giữ tab đã mount nên trước đây dữ liệu tab khác bị cũ)
  const [dataVersion, setDataVersion] = useState(0);
  const bumpDataVersion = useCallback(() => setDataVersion((v) => v + 1), []);

  // Hàm trigger xuất Excel được truyền từ component con lên
  const [triggerExport, setTriggerExport] = useState<(() => void) | null>(null);

  const handleSync = async () => {
    if (activeTab === '1') {
      if (selectedClass === 'all') {
        message.warning('Vui lòng chọn một lớp cụ thể để đồng bộ sinh viên!');
        return;
      }
      setIsSyncing(true);
      try {
        const res = await syncStudentsByClass(selectedClass);
        if (res.success) {
          message.success(`Đồng bộ thành công ${res.data.length} sinh viên lớp ${selectedClass}`);
          bumpDataVersion();
        } else {
          message.error(res.message || 'Lỗi đồng bộ dữ liệu');
        }
      } catch {
        message.error('Không thể kết nối đến máy chủ');
      } finally {
        setIsSyncing(false);
      }
    } else {
      message.info('Tính năng đồng bộ hiện chỉ hỗ trợ cho Danh sách Sinh viên.');
    }
  };

  return (
    <div style={{ background: 'var(--surface-card)', padding: '24px', borderRadius: '8px', minHeight: '80vh' }}>
      
      {/* --- THANH CÔNG CỤ DÙNG CHUNG (TỐI TÂN) --- */}
      <Card style={{ marginBottom: '20px', background: 'var(--surface-alt)' }} bodyStyle={{ padding: '16px' }}>
        <Space size="middle" wrap style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
          
          <Space>
            <Input 
              placeholder={
                activeTab === '1' ? "Tìm kiếm MSSV, Tên sinh viên..." : 
                activeTab === '2' ? "Tìm kiếm Giảng viên, Email..." : 
                "Tìm kiếm Mã lớp, Tên lớp..."
              }
              prefix={<SearchOutlined />} 
              style={{ width: 350, borderRadius: '6px' }} 
              value={searchText} 
              onChange={(e) => setSearchText(e.target.value)} 
              allowClear
            />
            
            {/* Bộ lọc Lớp - Chỉ hiện khi ở Tab Sinh Viên */}
            {activeTab === '1' && (
              <Select value={selectedClass} onChange={setSelectedClass} style={{ width: 150 }}>
                <Option value="all">Tất cả lớp</Option>
                <Option value="ITK46A">ITK46A</Option>
                <Option value="ITK46B">ITK46B</Option>
                <Option value="ITK47A">ITK47A</Option>
                <Option value="ITK47B">ITK47B</Option>
                <Option value="ITK47C">ITK47C</Option>
                <Option value="ITK48A">ITK48A</Option>
                <Option value="ITK48B">ITK48B</Option>
                <Option value="ITK49A">ITK49A</Option>
                <Option value="ITK49B">ITK49B</Option>
                <Option value="ITK49C">ITK49C</Option>
              </Select>
            )}
          </Space>

          <Space>
            {activeTab === '1' && (
              <Button type="primary" icon={<SyncOutlined />} loading={isSyncing} onClick={handleSync}>
                Đồng bộ
              </Button>
            )}
            {activeTab === '1' && (
              <Button icon={<DownloadOutlined />} onClick={() => triggerExport && triggerExport()}>
                Xuất Excel
              </Button>
            )}
          </Space>

        </Space>
      </Card>

      {/* --- CÁC TAB CHỨA NỘI DUNG CHÍNH --- */}
      <Tabs 
        activeKey={activeTab} 
        onChange={setActiveTab}
        items={[
          { 
            key: '1', 
            label: 'Danh sách Sinh viên', 
            children: (
              <StudentList
                searchText={searchText}
                selectedClass={selectedClass}
                onExportAction={setTriggerExport}
                refreshKey={dataVersion}
                onDataChanged={bumpDataVersion}
              />
            )
          },
          { 
            key: '2', 
            label: 'Giảng viên Chủ nhiệm', 
            children: (
              <TeacherList
                searchText={searchText}
                onOpenClassStudents={(code) => { setSelectedClass(code); setActiveTab('1'); }}
                refreshKey={dataVersion}
                onDataChanged={bumpDataVersion}
              />
            )
          },
          { 
            key: '3', 
            label: 'Quản lý Lớp học', 
            children: (
              <ClassManagement
                searchText={searchText}
                onOpenClassStudents={(code) => { setSelectedClass(code); setActiveTab('1'); }}
                refreshKey={dataVersion}
                onDataChanged={bumpDataVersion}
              />
            )
          }
        ]} 
      />
    </div>
  );
};
//#endregion


export default AcademicManagement;
