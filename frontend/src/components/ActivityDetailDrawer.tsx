import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button, Col, DatePicker, Descriptions, Divider, Drawer, Empty, Form, Input,
  message, Modal, Popconfirm, Row, Select, Space, Table, Tag, Tooltip, Typography,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, FileTextOutlined, LinkOutlined,
  TeamOutlined, CheckCircleOutlined, UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import {
  getActivity, addActivitySession, updateActivitySession, deleteActivitySession,
  getSessionRegistrations, addSessionRegistrations, updateActivityRegistration,
  deleteActivityRegistration, getRegistrationEvidence, uploadRegistrationEvidence,
  addRegistrationEvidenceLink, deleteActivityEvidence, getClasses, getStudents,
  resolveFileUrl, resolveDownloadUrl,
} from '../services/api';
import type {
  Activity, ActivitySession, ActivityRegistration, ActivityEvidence,
} from '../types';
import {
  SESSION_STATUSES, REGISTRATION_STATUSES, sessionStatusColor,
  activityStatusColor,
} from '../types';

const { TextArea } = Input;

interface StudentLite {
  StudentID: string;
  FirstName: string;
  LastName: string;
  ClassStudentID: string;
}

interface ClassLite {
  class_code: string;
  class_name: string;
}

const dt = (v?: Dayjs | null) => (v ? v.toISOString() : null);
const d = (v?: string | null) => (v ? dayjs(v) : undefined);
const fmt = (v?: string | null, pattern = 'DD/MM/YYYY HH:mm') => (v ? dayjs(v).format(pattern) : '—');

// ============================================================
// MODAL MINH CHỨNG
// ============================================================
interface EvidenceModalProps {
  registration: ActivityRegistration | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const EvidenceModal: React.FC<EvidenceModalProps> = ({ registration, open, onClose, onChanged }) => {
  const [items, setItems] = useState<ActivityEvidence[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [link, setLink] = useState('');
  const [linkName, setLinkName] = useState('');
  const fileRef = React.useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!registration) return;
    setLoading(true);
    try {
      const res = await getRegistrationEvidence(registration.id);
      if (res.success) setItems(res.data);
    } catch {
      message.error('Không tải được minh chứng');
    } finally {
      setLoading(false);
    }
  }, [registration]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const run = async () => { if (alive) await load(); };
    run();
    return () => { alive = false; };
  }, [open, load]);

  const upload = async (files: FileList | null) => {
    if (!registration || !files || files.length === 0) return;
    const fd = new FormData();
    Array.from(files).forEach(f => fd.append('files', f));
    setUploading(true);
    try {
      const res = await uploadRegistrationEvidence(registration.id, fd);
      if (res.success) {
        message.success(`Đã tải ${res.data.length} minh chứng`);
        load();
        onChanged();
      } else message.error(res.message || 'Tải minh chứng thất bại');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Tải minh chứng thất bại');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addLink = async () => {
    if (!registration || !link.trim()) return;
    try {
      const res = await addRegistrationEvidenceLink(registration.id, {
        file_url: link.trim(),
        file_name: linkName.trim() || undefined,
      });
      if (res.success) {
        message.success('Đã thêm link minh chứng');
        setLink('');
        setLinkName('');
        load();
        onChanged();
      } else message.error(res.message || 'Không thêm được link');
    } catch {
      message.error('Không thêm được link');
    }
  };

  return (
    <Modal
      title={`Minh chứng — ${registration?.student_id || ''}`}
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
      width={760}
      destroyOnHidden
    >
      <Space wrap style={{ marginBottom: 12 }}>
        <input ref={fileRef} type="file" multiple style={{ display: 'none' }} onChange={(e) => upload(e.target.files)} />
        <Button icon={<UploadOutlined />} loading={uploading} onClick={() => fileRef.current?.click()}>
          Tải file minh chứng
        </Button>
        <span style={{ color: '#8c8c8c', fontSize: 12 }}>PDF/ảnh/Office, tối đa 20MB/file</span>
      </Space>
      <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
        <Input placeholder="Tên link (không bắt buộc)" value={linkName} onChange={e => setLinkName(e.target.value)} style={{ width: '35%' }} />
        <Input placeholder="Dán link Google Drive / ảnh / tài liệu..." value={link} onChange={e => setLink(e.target.value)} />
        <Button type="primary" icon={<LinkOutlined />} onClick={addLink}>Thêm link</Button>
      </Space.Compact>
      <Table
        size="small"
        rowKey="id"
        loading={loading}
        pagination={false}
        dataSource={items}
        locale={{ emptyText: 'Chưa có minh chứng nào' }}
        columns={[
          {
            title: 'Tên',
            render: (_: unknown, r: ActivityEvidence) => (
              r.file_exists === false
                ? <span style={{ color: '#cf1322' }}>{r.file_name} <Tag color="error">Thiếu file</Tag></span>
                : <a href={resolveFileUrl(r.file_url)} target="_blank" rel="noreferrer">{r.file_name}</a>
            ),
          },
          { title: 'Loại', dataIndex: 'file_type', width: 150, render: (v: string) => v || '—' },
          { title: 'Ngày tải', dataIndex: 'uploaded_at', width: 150, render: (v: string) => fmt(v, 'DD/MM/YYYY HH:mm') },
          {
            title: '', width: 100,
            render: (_: unknown, r: ActivityEvidence) => (
              <Space size={0}>
                <Button
                  type="link" size="small" icon={<FileTextOutlined />}
                  href={resolveDownloadUrl(r.file_url, r.file_name)} target="_blank"
                  disabled={r.file_exists === false}
                />
                <Popconfirm
                  title="Xóa minh chứng này?"
                  onConfirm={async () => {
                    const res = await deleteActivityEvidence(r.id);
                    if (res.success) { message.success('Đã xóa minh chứng'); load(); onChanged(); }
                    else message.error(res.message || 'Không xóa được');
                  }}
                >
                  <Button type="link" danger size="small" icon={<DeleteOutlined />} />
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />
    </Modal>
  );
};

// ============================================================
// MODAL KẾT QUẢ / GHI CHÚ
// ============================================================
interface ResultModalProps {
  registration: ActivityRegistration | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const ResultModal: React.FC<ResultModalProps> = ({ registration, open, onClose, onChanged }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !registration) return;
    form.setFieldsValue({ note: registration.note, result_note: registration.result_note });
  }, [open, registration, form]);

  const save = async () => {
    if (!registration) return;
    try {
      const values = await form.validateFields();
      setSaving(true);
      const res = await updateActivityRegistration(registration.id, values);
      if (res.success) {
        message.success('Đã lưu kết quả');
        onChanged();
        onClose();
      } else message.error(res.message || 'Không lưu được');
    } catch {
      // validate error
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Kết quả xử lý — ${registration?.student_id || ''}`}
      open={open}
      onCancel={onClose}
      onOk={save}
      confirmLoading={saving}
      okText="Lưu"
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item name="note" label="Ghi chú đăng ký">
          <TextArea rows={2} placeholder="VD: Sinh viên đăng ký bổ sung..." />
        </Form.Item>
        <Form.Item name="result_note" label="Kết quả xác nhận">
          <TextArea rows={3} placeholder="VD: Đã duyệt minh chứng, cộng 5 điểm rèn luyện..." />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ============================================================
// MODAL THÊM SINH VIÊN VÀO ĐỢT
// ============================================================
interface AddStudentsModalProps {
  sessionId: number | null;
  open: boolean;
  existingIds: string[];
  onClose: () => void;
  onChanged: () => void;
}

const AddStudentsModal: React.FC<AddStudentsModalProps> = ({ sessionId, open, existingIds, onClose, onChanged }) => {
  const [students, setStudents] = useState<StudentLite[]>([]);
  const [classes, setClasses] = useState<ClassLite[]>([]);
  const [classCodes, setClassCodes] = useState<string[]>([]);
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const run = async () => {
      setLoading(true);
      try {
        const [sRes, cRes] = await Promise.all([getStudents(), getClasses()]);
        if (!alive) return;
        if (sRes.success) setStudents(sRes.data);
        if (cRes.success) setClasses(cRes.data);
      } catch {
        message.error('Không tải được danh sách sinh viên');
      } finally {
        if (alive) setLoading(false);
      }
    };
    run();
    return () => { alive = false; };
  }, [open]);

  const existing = useMemo(() => new Set(existingIds), [existingIds]);
  const available = useMemo(() => students.filter(s => {
    if (existing.has(s.StudentID)) return false;
    if (classCodes.length > 0 && !classCodes.includes(s.ClassStudentID)) return false;
    return true;
  }), [students, classCodes, existing]);

  const add = async (classOnly = false) => {
    if (!sessionId) return;
    if (classOnly && classCodes.length === 0) { message.warning('Chọn lớp trước'); return; }
    if (!classOnly && selected.length === 0) { message.warning('Chọn ít nhất một sinh viên'); return; }
    setSaving(true);
    try {
      const res = await addSessionRegistrations(sessionId, classOnly
        ? { class_codes: classCodes }
        : { student_ids: selected.map(String) });
      if (res.success) {
        message.success(`Đã thêm ${res.added ?? 0} sinh viên`);
        onChanged();
        if (classOnly) { setClassCodes([]); setSelected([]); }
        else setSelected([]);
      } else message.error(res.message || 'Không thêm được sinh viên');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không thêm được sinh viên');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Thêm sinh viên vào đợt"
      open={open}
      onCancel={onClose}
      footer={null}
      width={900}
      destroyOnHidden
      afterOpenChange={(visible) => {
        if (visible) { setSelected([]); setClassCodes([]); }
      }}
    >
      <Space wrap style={{ marginBottom: 12 }}>
        <Select
          mode="multiple"
          style={{ width: 360 }}
          placeholder="Chọn lớp (có thể chọn nhiều lớp)"
          value={classCodes}
          onChange={setClassCodes}
          options={classes.map(c => ({ value: c.class_code, label: `${c.class_code} — ${c.class_name}` }))}
          allowClear
        />
        <Button onClick={() => add(true)} loading={saving} disabled={classCodes.length === 0}>
          Thêm cả lớp đã chọn
        </Button>
      </Space>
      <Table
        size="small"
        rowKey="StudentID"
        loading={loading}
        dataSource={available}
        pagination={{ pageSize: 10, showSizeChanger: true }}
        rowSelection={{ selectedRowKeys: selected, onChange: setSelected }}
        columns={[
          { title: 'MSSV', dataIndex: 'StudentID', width: 120 },
          { title: 'Họ tên', render: (_: unknown, r: StudentLite) => `${r.FirstName || ''} ${r.LastName || ''}`.trim() },
          { title: 'Lớp', dataIndex: 'ClassStudentID', width: 120 },
        ]}
        locale={{ emptyText: classCodes.length > 0 ? 'Không còn sinh viên phù hợp' : 'Chọn lớp hoặc chọn sinh viên bên dưới' }}
      />
      <div style={{ marginTop: 12, textAlign: 'right' }}>
        <Space>
          <Button onClick={onClose}>Đóng</Button>
          <Button type="primary" onClick={() => add(false)} loading={saving} disabled={selected.length === 0}>
            Thêm {selected.length > 0 ? selected.length : ''} sinh viên
          </Button>
        </Space>
      </div>
    </Modal>
  );
};

// ============================================================
// FORM ĐỢT TỔ CHỨC
// ============================================================
interface SessionFormModalProps {
  open: boolean;
  activityId: number | null;
  editing: ActivitySession | null;
  onClose: () => void;
  onSaved: () => void;
}

const SessionFormModal: React.FC<SessionFormModalProps> = ({ open, activityId, editing, onClose, onSaved }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      form.setFieldsValue({
        ...editing,
        registration_range: editing.registration_start || editing.registration_end
          ? [d(editing.registration_start), d(editing.registration_end)]
          : undefined,
        event_range: editing.start_time || editing.end_time
          ? [d(editing.start_time), d(editing.end_time)]
          : undefined,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ status: 'Nháp', credit_points: 0 });
    }
  }, [open, editing, form]);

  const submit = async () => {
    if (!activityId) return;
    try {
      const values = await form.validateFields();
      const [regStart, regEnd] = values.registration_range || [];
      const [start, end] = values.event_range || [];
      const payload = {
        ...values,
        registration_start: dt(regStart),
        registration_end: dt(regEnd),
        start_time: dt(start),
        end_time: dt(end),
      };
      setSaving(true);
      const res = editing
        ? await updateActivitySession(editing.id, payload)
        : await addActivitySession(activityId, payload);
      if (res.success) {
        message.success(editing ? 'Đã cập nhật đợt tổ chức' : 'Đã thêm đợt tổ chức');
        onSaved();
        onClose();
      } else message.error(res.message || 'Không lưu được đợt tổ chức');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? 'Sửa đợt tổ chức' : 'Thêm đợt tổ chức'}
      open={open}
      onCancel={onClose}
      onOk={submit}
      confirmLoading={saving}
      okText={editing ? 'Lưu thay đổi' : 'Thêm đợt'}
      width={760}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
        <Form.Item name="name" label="Tên đợt" rules={[{ required: true, message: 'Nhập tên đợt' }]}>
          <Input placeholder="VD: Đợt 1 — Đăng ký tham gia" />
        </Form.Item>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="registration_range" label="Thời gian đăng ký">
              <DatePicker.RangePicker showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="event_range" label="Thời gian diễn ra">
              <DatePicker.RangePicker showTime style={{ width: '100%' }} format="DD/MM/YYYY HH:mm" />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="capacity" label="Chỉ tiêu (SV)">
              <Input type="number" min={0} placeholder="Không giới hạn" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="credit_points" label="Điểm rèn luyện">
              <Input type="number" min={0} />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="status" label="Trạng thái">
              <Select options={SESSION_STATUSES.map(s => ({ value: s, label: s }))} />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="description" label="Mô tả đợt">
          <TextArea rows={3} placeholder="Yêu cầu, ghi chú cho đợt này..." />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ============================================================
// MODAL CHI TIẾT ĐỢT + ĐĂNG KÝ
// ============================================================
interface SessionDetailModalProps {
  session: ActivitySession | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const SessionDetailModal: React.FC<SessionDetailModalProps> = ({ session, open, onClose, onChanged }) => {
  const [rows, setRows] = useState<ActivityRegistration[]>([]);
  const [loading, setLoading] = useState(false);
  const [classes, setClasses] = useState<ClassLite[]>([]);
  const [classCode, setClassCode] = useState<string | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [search, setSearch] = useState('');
  const [savingId, setSavingId] = useState<number | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [evidenceReg, setEvidenceReg] = useState<ActivityRegistration | null>(null);
  const [resultReg, setResultReg] = useState<ActivityRegistration | null>(null);

  const loadRows = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const res = await getSessionRegistrations(session.id, {
        class_code: classCode,
        status,
        search: search || undefined,
      });
      if (res.success) setRows(res.data);
    } catch {
      message.error('Không tải được danh sách đăng ký');
    } finally {
      setLoading(false);
    }
  }, [session, classCode, status, search]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const run = async () => {
      const res = await getClasses();
      if (alive && res.success) setClasses(res.data);
    };
    run().catch(() => undefined);
    return () => { alive = false; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const run = async () => { if (alive) await loadRows(); };
    run();
    return () => { alive = false; };
  }, [open, loadRows]);

  const changeStatus = async (row: ActivityRegistration, next: string) => {
    setSavingId(row.id);
    try {
      const res = await updateActivityRegistration(row.id, { status: next });
      if (res.success) {
        message.success(`Đã cập nhật: ${next}`);
        loadRows();
        onChanged();
      } else message.error(res.message || 'Không cập nhật được');
    } catch {
      message.error('Không cập nhật được trạng thái');
    } finally {
      setSavingId(null);
    }
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const participated = rows.filter(r => r.status === 'Đã tham gia').length;
    const confirmed = rows.filter(r => r.status === 'Đã xác nhận').length;
    const absent = rows.filter(r => r.status === 'Vắng').length;
    return { total, participated, confirmed, absent, rate: total > 0 ? Math.round((participated / total) * 100) : 0 };
  }, [rows]);

  if (!session) return null;

  return (
    <>
      <Modal
        title={`Đợt: ${session.name}`}
        open={open}
        onCancel={onClose}
        footer={<Button onClick={onClose}>Đóng</Button>}
        width={1100}
        destroyOnHidden
        zIndex={1200}
        afterOpenChange={(visible) => {
          if (visible) { setClassCode(undefined); setStatus(undefined); setSearch(''); }
        }}
      >
        <Descriptions size="small" column={3} bordered style={{ marginBottom: 12 }}>
          <Descriptions.Item label="Đăng ký">
            {fmt(session.registration_start)} → {fmt(session.registration_end)}
          </Descriptions.Item>
          <Descriptions.Item label="Diễn ra">
            {fmt(session.start_time)} → {fmt(session.end_time)}
          </Descriptions.Item>
          <Descriptions.Item label="Trạng thái">
            <Tag color={sessionStatusColor(session.status)}>{session.status}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Chỉ tiêu">{session.capacity || 'Không giới hạn'}</Descriptions.Item>
          <Descriptions.Item label="Điểm rèn luyện">{session.credit_points || 0}</Descriptions.Item>
          <Descriptions.Item label="Đã đăng ký">{stats.total}</Descriptions.Item>
        </Descriptions>

        <Space size={[8, 4]} wrap style={{ marginBottom: 12 }}>
          <Tag color="default">Tổng: {stats.total}</Tag>
          <Tag color="processing">Đã xác nhận: {stats.confirmed}</Tag>
          <Tag color="success">Đã tham gia: {stats.participated}</Tag>
          <Tag color="error">Vắng: {stats.absent}</Tag>
          <Tag color="purple">Tỷ lệ tham gia: {stats.rate}%</Tag>
        </Space>

        <Space wrap style={{ marginBottom: 12 }}>
          <Button type="primary" icon={<TeamOutlined />} onClick={() => setAddOpen(true)}>Thêm sinh viên</Button>
          <Select
            style={{ width: 180 }}
            allowClear
            placeholder="Lọc lớp"
            value={classCode}
            onChange={setClassCode}
            options={classes.map(c => ({ value: c.class_code, label: c.class_code }))}
          />
          <Select
            style={{ width: 170 }}
            allowClear
            placeholder="Lọc trạng thái"
            value={status}
            onChange={setStatus}
            options={REGISTRATION_STATUSES.map(s => ({ value: s, label: s }))}
          />
          <Input.Search
            style={{ width: 230 }}
            placeholder="Tìm MSSV / họ tên..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            allowClear
          />
        </Space>

        <Table
          size="small"
          rowKey="id"
          loading={loading}
          dataSource={rows}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          locale={{ emptyText: 'Chưa có sinh viên đăng ký đợt này' }}
          columns={[
            { title: 'MSSV', dataIndex: 'student_id', width: 115 },
            {
              title: 'Họ tên',
              render: (_: unknown, r: ActivityRegistration) => `${r.FirstName || ''} ${r.LastName || ''}`.trim() || '—',
            },
            { title: 'Lớp', dataIndex: 'class_code', width: 95, render: (v: string, r: ActivityRegistration) => v || r.ClassStudentID || '—' },
            {
              title: 'Trạng thái', dataIndex: 'status', width: 165,
              render: (v: string, r: ActivityRegistration) => (
                <Select
                  size="small"
                  style={{ width: '100%' }}
                  value={v}
                  loading={savingId === r.id}
                  onChange={(next) => changeStatus(r, next)}
                  options={REGISTRATION_STATUSES.map(s => ({ value: s, label: s }))}
                />
              ),
            },
            {
              title: 'Minh chứng', width: 105,
              render: (_: unknown, r: ActivityRegistration) => (
                <Button size="small" icon={<FileTextOutlined />} onClick={() => setEvidenceReg(r)}>
                  {r.evidence_count ?? 0}
                </Button>
              ),
            },
            {
              title: 'Kết quả', width: 130,
              render: (_: unknown, r: ActivityRegistration) => (
                <Tooltip title={r.result_note || 'Chưa có kết quả'}>
                  <Button size="small" icon={<CheckCircleOutlined />} onClick={() => setResultReg(r)}>
                    {r.result_note ? 'Xem/Sửa' : 'Nhập'}
                  </Button>
                </Tooltip>
              ),
            },
            {
              title: '', width: 60,
              render: (_: unknown, r: ActivityRegistration) => (
                <Popconfirm
                  title="Xóa đăng ký này?"
                  onConfirm={async () => {
                    const res = await deleteActivityRegistration(r.id);
                    if (res.success) { message.success('Đã xóa đăng ký'); loadRows(); onChanged(); }
                    else message.error(res.message || 'Không xóa được');
                  }}
                >
                  <Button type="link" danger size="small" icon={<DeleteOutlined />} />
                </Popconfirm>
              ),
            },
          ]}
        />
      </Modal>

      <AddStudentsModal
        sessionId={session.id}
        open={addOpen}
        existingIds={rows.map(r => r.student_id)}
        onClose={() => setAddOpen(false)}
        onChanged={() => { loadRows(); onChanged(); }}
      />
      <EvidenceModal
        registration={evidenceReg}
        open={evidenceReg !== null}
        onClose={() => setEvidenceReg(null)}
        onChanged={() => { loadRows(); onChanged(); }}
      />
      <ResultModal
        registration={resultReg}
        open={resultReg !== null}
        onClose={() => setResultReg(null)}
        onChanged={() => { loadRows(); onChanged(); }}
      />
    </>
  );
};

// ============================================================
// DRAWER CHI TIẾT HOẠT ĐỘNG
// ============================================================
interface ActivityDetailDrawerProps {
  activityId: number | null;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const ActivityDetailDrawer: React.FC<ActivityDetailDrawerProps> = ({ activityId, open, onClose, onChanged }) => {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(false);
  const [sessionFormOpen, setSessionFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<ActivitySession | null>(null);
  const [selectedSession, setSelectedSession] = useState<ActivitySession | null>(null);

  const load = useCallback(async () => {
    if (!activityId) return;
    setLoading(true);
    try {
      const res = await getActivity(activityId);
      if (res.success) setActivity(res.data);
      else message.error(res.message || 'Không tải được hoạt động');
    } catch {
      message.error('Không tải được hoạt động');
    } finally {
      setLoading(false);
    }
  }, [activityId]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const run = async () => { if (alive) await load(); };
    run();
    return () => { alive = false; };
  }, [open, load]);

  const totalStats = useMemo(() => {
    const sessions = activity?.sessions || [];
    const registered = sessions.reduce((s, x) => s + Number(x.registration_count || 0), 0);
    const participated = sessions.reduce((s, x) => s + Number(x.participated_count || 0), 0);
    return { registered, participated, rate: registered > 0 ? Math.round((participated / registered) * 100) : 0 };
  }, [activity]);

  return (
    <>
      <Drawer
        title={activity ? `Hoạt động: ${activity.name}` : 'Chi tiết hoạt động'}
        open={open}
        onClose={onClose}
        size={980}
        destroyOnHidden
      >
        {!activity ? (
          <Empty description={loading ? 'Đang tải...' : 'Không có dữ liệu'} />
        ) : (
          <>
            <Descriptions column={2} bordered size="small">
              <Descriptions.Item label="Mã">{activity.code || '—'}</Descriptions.Item>
              <Descriptions.Item label="Trạng thái"><Tag color={activityStatusColor(activity.status)}>{activity.status}</Tag></Descriptions.Item>
              <Descriptions.Item label="Danh mục">{activity.category_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="Khoa">{activity.faculty_name || '—'}</Descriptions.Item>
              <Descriptions.Item label="Đơn vị tổ chức">{activity.organizer || '—'}</Descriptions.Item>
              <Descriptions.Item label="Địa điểm">{activity.location || '—'}</Descriptions.Item>
              <Descriptions.Item label="Thời gian">
                {activity.start_date ? dayjs(activity.start_date).format('DD/MM/YYYY') : '—'}
                {activity.end_date ? ` → ${dayjs(activity.end_date).format('DD/MM/YYYY')}` : ''}
              </Descriptions.Item>
              <Descriptions.Item label="Học kỳ">{activity.semester || '—'}</Descriptions.Item>
              <Descriptions.Item label="Mô tả" span={2}>
                <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                  {activity.description || '—'}
                </Typography.Paragraph>
              </Descriptions.Item>
            </Descriptions>

            <Space size={[8, 4]} wrap style={{ margin: '16px 0' }}>
              <Tag color="default">Đợt: {activity.sessions?.length || 0}</Tag>
              <Tag color="processing">Đăng ký: {totalStats.registered}</Tag>
              <Tag color="success">Đã tham gia: {totalStats.participated}</Tag>
              <Tag color="purple">Tỷ lệ: {totalStats.rate}%</Tag>
            </Space>

            <Divider>Đợt tổ chức & đăng ký</Divider>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              style={{ marginBottom: 12 }}
              onClick={() => { setEditingSession(null); setSessionFormOpen(true); }}
            >
              Thêm đợt tổ chức
            </Button>
            <Table
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={activity.sessions || []}
              pagination={false}
              onRow={(record) => ({ onClick: () => setSelectedSession(record), style: { cursor: 'pointer' } })}
              locale={{ emptyText: 'Chưa có đợt tổ chức — thêm đợt để bắt đầu đăng ký' }}
              columns={[
                { title: 'Đợt', dataIndex: 'name' },
                {
                  title: 'Đăng ký', width: 165,
                  render: (_: unknown, r: ActivitySession) => (
                    <span style={{ fontSize: 12 }}>{fmt(r.registration_start, 'DD/MM HH:mm')}<br />→ {fmt(r.registration_end, 'DD/MM HH:mm')}</span>
                  ),
                },
                {
                  title: 'Diễn ra', width: 165,
                  render: (_: unknown, r: ActivitySession) => (
                    <span style={{ fontSize: 12 }}>{fmt(r.start_time, 'DD/MM HH:mm')}<br />→ {fmt(r.end_time, 'DD/MM HH:mm')}</span>
                  ),
                },
                {
                  title: 'Đăng ký / Chỉ tiêu', width: 130,
                  render: (_: unknown, r: ActivitySession) => (
                    <span>{r.registration_count ?? 0}{r.capacity ? ` / ${r.capacity}` : ''}</span>
                  ),
                },
                { title: 'ĐRL', dataIndex: 'credit_points', width: 60, render: (v: number) => v || 0 },
                {
                  title: 'Trạng thái', dataIndex: 'status', width: 115,
                  render: (v: string) => <Tag color={sessionStatusColor(v)}>{v}</Tag>,
                },
                {
                  title: '', width: 100,
                  render: (_: unknown, r: ActivitySession) => (
                    <Space size={0} onClick={(e) => e.stopPropagation()}>
                      <Button type="link" size="small" icon={<EditOutlined />} onClick={() => { setEditingSession(r); setSessionFormOpen(true); }} />
                      <Popconfirm
                        title="Xóa đợt này?"
                        description="Toàn bộ đăng ký và minh chứng trong đợt sẽ bị xóa."
                        onConfirm={async () => {
                          const res = await deleteActivitySession(r.id);
                          if (res.success) { message.success('Đã xóa đợt'); load(); onChanged(); }
                          else message.error(res.message || 'Không xóa được');
                        }}
                      >
                        <Button type="link" danger size="small" icon={<DeleteOutlined />} />
                      </Popconfirm>
                    </Space>
                  ),
                },
              ]}
            />
          </>
        )}
      </Drawer>

      <SessionFormModal
        open={sessionFormOpen}
        activityId={activityId}
        editing={editingSession}
        onClose={() => setSessionFormOpen(false)}
        onSaved={() => { load(); onChanged(); }}
      />
      <SessionDetailModal
        session={selectedSession}
        open={selectedSession !== null}
        onClose={() => setSelectedSession(null)}
        onChanged={() => { load(); onChanged(); }}
      />
    </>
  );
};

export default ActivityDetailDrawer;
