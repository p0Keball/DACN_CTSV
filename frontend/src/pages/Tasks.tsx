import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Table, Button, Space, Card, message, Popconfirm, Tag, Divider, Drawer, Tabs, Descriptions, Select, Input, DatePicker } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, FileTextOutlined, CheckCircleOutlined, RollbackOutlined, SettingOutlined, ClockCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import DOMPurify from 'dompurify';
import {
  getTasks, getTask, deleteTask, setTaskStatus, getManagedSemesters,
  getTaskAttachments, getTaskRecipients, getTaskHistory,
  getTaskParticipants, updateParticipant, resolveFileUrl,
} from '../services/api';
import SemesterManagerModal from '../components/SemesterManagerModal';
import { useLocation, useNavigate } from 'react-router-dom';
import { statusColor, STATUS_OPTIONS, PARTICIPANT_STATUSES } from '../types';
import type { Task, Recipient, Attachment, HistoryRow, Participant, SemesterItem } from '../types';

interface TasksListProps {
  onNew: () => void;
  onEdit: (task: Task) => void;
  onDeleted?: (taskId: number) => void;
  /** Tăng số này để bắt danh sách tải lại (vd sau khi tab soạn lưu xong). */
  refreshToken?: number;
}

const UPCOMING_FILTER = '__upcoming__';

const isUpcomingTask = (task: Task): boolean => {
  if (task.status !== 'Đã gửi' || !task.deadline) return false;
  const now = dayjs();
  const dl = dayjs(task.deadline);
  return dl.isValid() && !dl.isBefore(now) && !dl.isAfter(now.add(3, 'day'));
};

// Danh sách công việc (bảng + Drawer chi tiết). Soạn/sửa do tab cha mở.
const Tasks: React.FC<TasksListProps> = ({ onNew, onEdit, onDeleted, refreshToken }) => {
  const [tasks, setTasks] = useState<Task[]>([]);

  const [isAssignVisible, setIsAssignVisible] = useState(false);
  const [currentAssignTask, setCurrentAssignTask] = useState<Task | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [savingPartId, setSavingPartId] = useState<number | null>(null);

  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = new URLSearchParams(location.search);
  const searchKeyword = searchParams.get('search')?.toLowerCase() || '';
  const filterHk = searchParams.get('hk') || '';
  const filterYear = searchParams.get('year') || '';
  // Deep-link từ Lịch / Hồ sơ SV / Thông báo / Google Calendar: ?taskId=... (tương thích ngược ?openTask=...)
  const taskIdParam = searchParams.get('taskId') || searchParams.get('openTask');
  const autoOpened = useRef<string | null>(null);
  const fetchedForDeepLink = useRef<string | null>(null);

  // Bộ lọc toolbar (lọc ở backend, cộng dồn): tên + tháng deadline + trạng thái + ưu tiên + học kỳ + nguồn + phân công
  const [fSearch, setFSearch] = useState('');
  const [fKeyword, setFKeyword] = useState('');
  const [fMonth, setFMonth] = useState<string | null>(null);
  const [fMonthVal, setFMonthVal] = useState<dayjs.Dayjs | null>(null);
  const [fTaskType, setFTaskType] = useState('all');
  const [fStatus, setFStatus] = useState<string | undefined>(undefined);
  const [fPriority, setFPriority] = useState<string | undefined>(undefined);
  const [fSemester, setFSemester] = useState<string | undefined>(undefined);
  const [fSource, setFSource] = useState<string | undefined>(undefined);
  const [fUpcoming, setFUpcoming] = useState(false);
  const [semesters, setSemesters] = useState<string[]>(['HK1 2026-2027', 'HK2 2026-2027']);
  const [semModalOpen, setSemModalOpen] = useState(false);

  // Deep-link ?status=... hoặc ?upcoming=1 từ các thẻ KPI Dashboard: bật đúng bộ lọc rồi xóa query
  const statusParam = searchParams.get('status');
  const upcomingParam = searchParams.get('upcoming');
  useEffect(() => {
    const hasStatus = !!(statusParam && STATUS_OPTIONS.includes(statusParam));
    const hasUpcoming = upcomingParam === '1';
    if (!hasStatus && !hasUpcoming) return;
    let alive = true;
    Promise.resolve().then(() => {
      if (!alive) return;
      if (hasUpcoming) {
        setFUpcoming(true);
        setFStatus(undefined);
      } else if (hasStatus) {
        setFStatus(statusParam as string);
        setFUpcoming(false);
      }
      const sp = new URLSearchParams(location.search);
      sp.delete('status');
      sp.delete('upcoming');
      const qs = sp.toString();
      navigate({ pathname: location.pathname, search: qs ? `?${qs}` : '' }, { replace: true });
    });
    return () => { alive = false; };
  }, [statusParam, upcomingParam, location.pathname, location.search, navigate]);

  useEffect(() => {
    const syncSemesters = () => {
      getManagedSemesters()
        .then(res => {
          if (res.success && Array.isArray(res.data)) {
            const names = (res.data as SemesterItem[]).map(x => x.name);
            setSemesters(names);
            setFSemester(cur => (cur && !names.includes(cur) ? undefined : cur));
          }
        })
        .catch(() => undefined);
    };
    syncSemesters();
    window.addEventListener('ctsv-semesters-change', syncSemesters);
    return () => window.removeEventListener('ctsv-semesters-change', syncSemesters);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setFKeyword(fSearch.trim()), 300);
    return () => window.clearTimeout(t);
  }, [fSearch]);

  const hasActiveFilters = !!(fSearch || fMonth || fTaskType !== 'all' || fStatus || fPriority || fSemester || fSource || fUpcoming);
  const resetFilters = () => {
    setFSearch('');
    setFKeyword('');
    setFMonth(null);
    setFMonthVal(null);
    setFTaskType('all');
    setFStatus(undefined);
    setFPriority(undefined);
    setFSemester(undefined);
    setFSource(undefined);
    setFUpcoming(false);
  };

  const filteredTasks = tasks.filter(task => {
    const matchSearch = (task.title || '').toLowerCase().includes(searchKeyword);
    const matchHk = filterHk ? (task.semester || '').includes(filterHk) : true;
    const matchYear = filterYear ? (task.semester || '').includes(filterYear) : true;
    const matchUpcoming = fUpcoming ? isUpcomingTask(task) : true;
    return matchSearch && matchHk && matchYear && matchUpcoming;
  });

  const loadTasks = useCallback(async () => {
    const res = await getTasks({
      ...(fKeyword ? { search: fKeyword } : {}),
      ...(fMonth ? { month: fMonth } : {}),
      ...(fTaskType !== 'all' ? { task_type: fTaskType } : {}),
      ...(fUpcoming ? { status: 'Đã gửi' } : fStatus ? { status: fStatus } : {}),
      ...(fPriority ? { priority: fPriority } : {}),
      ...(fSemester ? { semester: fSemester } : {}),
      ...(fSource ? { source: fSource } : {}),
    });
    if (res.success) setTasks(res.data);
  }, [fKeyword, fMonth, fTaskType, fStatus, fUpcoming, fPriority, fSemester, fSource]);

  useEffect(() => {
    let isMounted = true;
    const fetchData = async () => { if (isMounted) await loadTasks(); };
    fetchData();
    return () => { isMounted = false; };
  }, [loadTasks, refreshToken]);

  const openAssignDrawer = useCallback(async (record: Task) => {
    setCurrentAssignTask(record);
    setIsAssignVisible(true);
    try {
      const [att, rec, his, part] = await Promise.all([
        getTaskAttachments(record.id), getTaskRecipients(record.id), getTaskHistory(record.id),
        getTaskParticipants(record.id),
      ]);
      if (att.success) setAttachments(att.data);
      if (rec.success) setRecipients(rec.data);
      if (his.success) setHistory(his.data);
      if (part.success) setParticipants(part.data);
    } catch { message.error('Không tải được chi tiết công việc'); }
  }, []);

  // Đổi trạng thái điểm danh 1 SV (Được phân công → Đã xác nhận → Đã tham gia / Vắng).
  // Cập nhật lạc quan tại chỗ, lỗi thì trả lại trạng thái cũ.
  const handleParticipantStatus = async (row: Participant, status: string) => {
    const prev = row.status;
    if (prev === status) return;
    setParticipants(list => list.map(p => (p.id === row.id ? { ...p, status } : p)));
    setSavingPartId(row.id);
    try {
      const res = await updateParticipant(row.id, { status });
      if (!res.success) {
        setParticipants(list => list.map(p => (p.id === row.id ? { ...p, status: prev } : p)));
        message.error(res.message || 'Không cập nhật được trạng thái');
      }
    } catch {
      setParticipants(list => list.map(p => (p.id === row.id ? { ...p, status: prev } : p)));
      message.error('Không cập nhật được trạng thái phân công');
    } finally {
      setSavingPartId(null);
    }
  };


  // ?taskId=... (từ Lịch / Hồ sơ SV / chuông thông báo) → mở Drawer khi bảng đã tải xong.
  // Nếu task không nằm trong danh sách đang lọc (hoặc bảng chưa kịp tải) thì tải thẳng
  // đúng task đó 1 lần — trước đây chỉ tìm trong `tasks` nên link có thể không mở được.
  useEffect(() => {
    if (!taskIdParam) {
      autoOpened.current = null;
      fetchedForDeepLink.current = null;
      return;
    }
    if (autoOpened.current === taskIdParam) return;
    const found = tasks.find(t => String(t.id) === taskIdParam);
    if (found) {
      autoOpened.current = taskIdParam;
      Promise.resolve()
        .then(() => openAssignDrawer(found))
        .catch(() => undefined);
      return;
    }
    if (fetchedForDeepLink.current === taskIdParam) return;
    fetchedForDeepLink.current = taskIdParam;
    (async () => {
      try {
        const res = await getTask(Number(taskIdParam));
        if (res.success && res.data) {
          autoOpened.current = taskIdParam;
          await openAssignDrawer(res.data);
        }
      } catch {
        message.error('Không tìm thấy công việc (có thể đã bị xóa)');
      }
    })();
  }, [taskIdParam, tasks, openAssignDrawer]);

  // Đóng Drawer thì gỡ taskId/openTask khỏi URL để bấm lại link đó vẫn mở được
  const closeAssignDrawer = () => {
    setIsAssignVisible(false);
    if (taskIdParam) {
      const sp = new URLSearchParams(location.search);
      sp.delete('taskId');
      sp.delete('openTask');
      const search = sp.toString();
      navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await deleteTask(id);
      if (res.success) {
        message.success('Xóa thành công!');
        onDeleted?.(id);
        if (currentAssignTask?.id === id) closeAssignDrawer();
        loadTasks();
      } else message.error(res.message || 'Lỗi khi xóa');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không xóa được công việc');
    }
  };

  // Kết thúc / Mở lại. Mở lại task CHƯA TỪNG GỬI (Nháp) thì quay về 'Nháp', không phải
  // 'Đã gửi' (backend quyết định theo trạng thái trước, tránh "mở lại thành Đã gửi dù
  // chưa từng gửi"). Mở lại task 'Đã gửi' đã quá deadline sẽ bị auto-close lại → chặn trước.
  const handleToggleStatus = async (task: Task) => {
    let next: string;
    if (task.status === 'Kết thúc') {
      try {
        const histRes = await getTaskHistory(task.id);
        const hasSent = histRes.success && Array.isArray(histRes.data) && histRes.data.length > 0;
        next = hasSent ? 'Đã gửi' : 'Nháp';
      } catch {
        next = 'Đã gửi';
      }
      if (next === 'Đã gửi' && task.deadline && dayjs(task.deadline).isBefore(dayjs())) {
        message.warning('Deadline đã qua — hãy đổi deadline trước khi mở lại, nếu không công việc sẽ tự Kết thúc lại.');
        return;
      }
    } else {
      next = 'Kết thúc';
    }

    const res = await setTaskStatus(task.id, next);
    if (res.success) {
      message.success(next === 'Kết thúc' ? 'Đã Kết thúc công việc' : 'Đã mở lại công việc (trạng thái: ' + next + ')');
      loadTasks();
    } else {
      message.error('Không đổi được trạng thái');
    }
  };

  const columns = [
    { title: 'Tiêu đề (Subject email)', dataIndex: 'title', key: 'title', width: '28%', render: (text: string) => <strong style={{ color: '#237804' }}>{text}</strong> },
    {
      title: 'Loại', dataIndex: 'task_type', key: 'task_type', width: '13%',
      render: (v: string) => v === 'ChienDichPhanCong' ? <Tag color="purple">Chiến dịch</Tag> : <Tag>Thông báo</Tag>,
    },
    { title: 'Học kỳ', dataIndex: 'semester', key: 'semester', width: '12%' },
    {
      title: 'Deadline',
      dataIndex: 'deadline',
      key: 'deadline',
      render: (date: string, record: Task) => (
        <Space size={6} wrap>
          <span>{date ? dayjs(date).format('DD/MM/YYYY HH:mm') : 'Không có'}</span>
          {isUpcomingTask(record) && <Tag color="orange" style={{ margin: 0 }}>Sắp đến hạn</Tag>}
        </Space>
      ),
    },
    { title: 'Ưu tiên', dataIndex: 'priority', key: 'priority', render: (priority: string) => {
        const color = priority === 'Cao' ? 'red' : priority === 'Thấp' ? 'green' : 'orange';
        return <Tag color={color}>{priority}</Tag>;
      }
    },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', render: (status: string) => <Tag color={statusColor(status)}>{status}</Tag> },
    { title: 'Thao tác', key: 'action', width: '14%', render: (_: unknown, record: Task) => (
        <Space size="small">
          {record.status === 'Kết thúc' ? (
            <Button
              type="link"
              icon={<RollbackOutlined />}
              title="Mở lại công việc"
              onClick={(e) => { e.stopPropagation(); handleToggleStatus(record); }}
            />
          ) : record.status === 'Đã gửi' ? (
            <Popconfirm title="Đánh dấu công việc đã Kết thúc?" onConfirm={() => handleToggleStatus(record)}>
              <Button
                type="link"
                icon={<CheckCircleOutlined />}
                title="Kết thúc công việc"
                onClick={(e) => e.stopPropagation()}
              />
            </Popconfirm>
          ) : (
            <Button
              type="link"
              disabled
              icon={<CheckCircleOutlined />}
              title="Công việc Nháp chưa gửi — hãy Gửi trước khi Kết thúc"
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <Button type="link" icon={<EditOutlined />} onClick={(e) => { e.stopPropagation(); onEdit(record); }} />
          <Popconfirm title="Xóa công việc này?" onConfirm={() => handleDelete(record.id)}>
            <Button type="link" danger icon={<DeleteOutlined />} onClick={(e) => e.stopPropagation()} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  // Bấm vào hàng mở Drawer chi tiết (thay nút Chi tiết); bấm nút/select/input thì không
  const handleRowClick = (record: Task) => (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, .ant-select, .ant-picker, .ant-popover, .ant-modal')) return;
    openAssignDrawer(record);
  };

  return (
    <div>
      <Card style={{ borderRadius: '8px', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
        <Space className="ctsv-task-toolbar" size={[6, 8]} wrap style={{ marginBottom: 16 }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={onNew}>
            Soạn công việc
          </Button>
          <Input.Search
            style={{ width: 175 }}
            placeholder="Tìm tên công việc..."
            value={fSearch}
            onChange={e => setFSearch(e.target.value)}
            allowClear
          />
          <Select
            style={{ width: 168 }}
            placeholder="Trạng thái"
            value={fUpcoming ? UPCOMING_FILTER : fStatus}
            onChange={(v) => {
              if (v === UPCOMING_FILTER) {
                setFUpcoming(true);
                setFStatus(undefined);
              } else {
                setFUpcoming(false);
                setFStatus(v);
              }
            }}
            allowClear
            options={[
              { value: 'Nháp', label: 'Nháp' },
              { value: 'Đã gửi', label: 'Đã gửi' },
              {
                value: UPCOMING_FILTER,
                label: (
                  <Space size={6}>
                    <ClockCircleOutlined style={{ color: '#fa8c16' }} />
                    <span>Sắp đến hạn (3 ngày)</span>
                  </Space>
                ),
              },
              { value: 'Kết thúc', label: 'Kết thúc' },
            ]}
          />
          <Select
            style={{ width: 112 }}
            placeholder="Ưu tiên"
            value={fPriority}
            onChange={setFPriority}
            allowClear
            options={[
              { value: 'Cao', label: 'Cao' },
              { value: 'Bình thường', label: 'Bình thường' },
              { value: 'Thấp', label: 'Thấp' },
            ]}
          />
          <Space.Compact>
            <Select
              style={{ width: 140 }}
              placeholder="Học kỳ"
              value={fSemester}
              onChange={setFSemester}
              allowClear
              options={semesters.map(s => ({ value: s, label: s }))}
            />
            <Button
              icon={<SettingOutlined />}
              title="Thêm / sửa / xóa học kỳ"
              onClick={() => setSemModalOpen(true)}
            />
          </Space.Compact>
          <Select
            style={{ width: 112 }}
            placeholder="Nguồn"
            value={fSource}
            onChange={setFSource}
            allowClear
            options={[
              { value: 'Thủ công', label: 'Thủ công' },
              { value: 'E-Office', label: 'E-Office' },
            ]}
          />
          <DatePicker
            picker="month"
            style={{ width: 132 }}
            placeholder="Lọc theo tháng"
            title="Lọc các công việc Đã gửi và Kết thúc trong tháng"
            format="MM/YYYY"
            value={fMonthVal}
            onChange={(v) => { setFMonthVal(v); setFMonth(v ? v.format('YYYY-MM') : null); }}
            allowClear
          />
          <Select
            style={{ width: 126 }}
            value={fTaskType}
            onChange={setFTaskType}
            options={[
              { value: 'all', label: 'Mọi loại việc' },
              { value: 'ThongBaoDon', label: 'Thông báo' },
              { value: 'ChienDichPhanCong', label: 'Chiến dịch' },
            ]}
          />
          {hasActiveFilters && (
            <Button onClick={resetFilters}>Đặt lại</Button>
          )}
        </Space>
        <Table
          columns={columns}
          dataSource={filteredTasks}
          rowKey="id"
          pagination={{ pageSize: 10 }}
          onRow={(record) => ({ onClick: handleRowClick(record), style: { cursor: 'pointer' } })}
        />
      </Card>

      {/* DRAWER CHI TIẾT: email + lịch sử gửi */}
      <Drawer
        title={currentAssignTask ? `Công việc: ${currentAssignTask.title}` : 'Chi tiết công việc'}
        size={860}
        onClose={closeAssignDrawer}
        open={isAssignVisible}
        destroyOnHidden
        extra={
          currentAssignTask && (
            <Button
              type="primary"
              size="small"
              icon={<EditOutlined />}
              onClick={() => {
                const task = currentAssignTask;
                closeAssignDrawer();
                onEdit(task);
              }}
            >
              Chỉnh sửa
            </Button>
          )
        }
      >
        <Tabs
          defaultActiveKey="1"
          items={[
            {
              key: '1',
              label: '1. Email & Tài liệu',
              children: (
                <div>
                  <Descriptions column={1} bordered size="small">
                    <Descriptions.Item label="Trạng thái"><Tag color={statusColor(currentAssignTask?.status || '')}>{currentAssignTask?.status}</Tag></Descriptions.Item>
                    <Descriptions.Item label="Loại">{currentAssignTask?.task_type === 'ChienDichPhanCong' ? 'Chiến dịch phân công' : 'Thông báo đơn'}</Descriptions.Item>
                    <Descriptions.Item label="Deadline">{currentAssignTask?.deadline ? dayjs(currentAssignTask.deadline).format('DD/MM/YYYY HH:mm') : 'Không có'}</Descriptions.Item>
                    {currentAssignTask?.source === 'E-Office' && (
                      <Descriptions.Item label="Tham chiếu eOffice">
                        {currentAssignTask?.ref_doc_number || '—'}{currentAssignTask?.ref_issue_date ? ` — ${dayjs(currentAssignTask.ref_issue_date).format('DD/MM/YYYY')}` : ''}
                      </Descriptions.Item>
                    )}
                    <Descriptions.Item label="Nội dung email">
                      {currentAssignTask?.content
                        ? <div className="ctsv-task-drawer-content" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(currentAssignTask.content) }} />
                        : 'Không có mô tả'}
                    </Descriptions.Item>
                  </Descriptions>
                  <Divider>Người nhận ({recipients.length})</Divider>
                  <div style={{ marginBottom: 12 }}>
                    {recipients.map(r => (
                      <Tag key={r.id || r.recipient_email} style={{ marginBottom: 4 }} color={r.kind === 'cc' ? 'purple' : undefined}>
                        {r.kind === 'cc' ? '[Cc] ' : ''}{r.recipient_name ? `${r.recipient_name} <${r.recipient_email}>` : r.recipient_email}
                      </Tag>
                    ))}
                    {recipients.length === 0 && <span style={{ color: '#999' }}>Chưa có người nhận</span>}
                  </div>
                  <Divider>Tập tin đính kèm</Divider>
                  <Card size="small" style={{ backgroundColor: 'var(--surface-alt)' }}>
                    <Space orientation="vertical">
                      {attachments.map(a => (
                        a.file_exists === false ? (
                          <Space key={a.id} size={4} wrap>
                            <Button type="link" disabled icon={<FileTextOutlined />}>{a.file_name}</Button>
                            <Tag color="error">Thiếu file trên máy — cần upload lại</Tag>
                          </Space>
                        ) : (
                          <Button key={a.id} type="link" href={resolveFileUrl(a.file_url)} target="_blank" icon={<FileTextOutlined />}>{a.file_name}</Button>
                        )
                      ))}
                      {attachments.length === 0 && <span style={{ color: '#999' }}>Chưa có file đính kèm</span>}
                    </Space>
                  </Card>
                </div>
              ),
            },
            {
              key: '2',
              label: '2. Lịch sử gửi',
              children: (
                <Table
                  pagination={false}
                  rowKey="id"
                  columns={[
                    { title: 'Thời gian', dataIndex: 'sent_at', render: (v: string, row: HistoryRow) => v ? dayjs(v).format('DD/MM/YYYY HH:mm') : (row.created_at ? dayjs(row.created_at).format('DD/MM/YYYY HH:mm') : '—') },
                    { title: 'Người nhận', dataIndex: 'recipient_email' },
                    { title: 'Loại gửi', dataIndex: 'send_type', render: (v: string) => v || 'Gửi lần đầu' },
                    { title: 'Trạng thái', dataIndex: 'status', render: (v: string) => <Tag color="cyan">{v}</Tag> },
                  ]}
                  dataSource={history}
                  locale={{ emptyText: 'Chưa gửi email nào cho công việc này' }}
                />
              ),
            },
            {
              key: '3',
              label: `3. Phân công (${participants.length})`,
              children: (
                <div>
                  {/* Tổng hợp nhanh điểm danh để báo cáo miệng khi demo */}
                  <Space size={[8, 4]} wrap style={{ marginBottom: 12 }}>
                    {PARTICIPANT_STATUSES.map(s => {
                      const n = participants.filter(p => p.status === s).length;
                      const color = s === 'Đã tham gia' ? 'success' : s === 'Vắng' ? 'error' : s === 'Đã xác nhận' ? 'processing' : 'default';
                      return <Tag key={s} color={color}>{s}: {n}</Tag>;
                    })}
                  </Space>
                  <Table
                    pagination={false}
                    rowKey="id"
                    size="small"
                    columns={[
                      { title: 'MSSV', dataIndex: 'student_id', width: 110 },
                      {
                        title: 'Họ tên',
                        render: (_: unknown, r: Participant) => `${r.FirstName || ''} ${r.LastName || ''}`.trim() || '—',
                      },
                      { title: 'Lớp', dataIndex: 'class_code', width: 100, render: (v: string, r: Participant) => v || r.ClassStudentID || '—' },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'status',
                        width: 175,
                        // Đổi được ngay tại đây → có số liệu điểm rèn luyện cho báo cáo
                        render: (v: string, r: Participant) => (
                          <Select
                            size="small"
                            value={v}
                            style={{ width: '100%' }}
                            loading={savingPartId === r.id}
                            onChange={(next: string) => handleParticipantStatus(r, next)}
                            options={PARTICIPANT_STATUSES.map(s => ({ value: s, label: s }))}
                          />
                        ),
                      },
                    ]}
                    dataSource={participants}
                    locale={{ emptyText: 'Chưa phân công sinh viên nào — thêm ở trang Soạn' }}
                  />
                </div>
              ),
            },
          ]}
        />
      </Drawer>
      <SemesterManagerModal
        open={semModalOpen}
        onClose={() => setSemModalOpen(false)}
        onChanged={(list) => setSemesters(list.map(x => x.name))}
      />
    </div>
  );
};

export default Tasks;
