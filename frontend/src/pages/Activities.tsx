import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button, Card, Col, DatePicker, Form, Input, message, Modal, Popconfirm,
  Row, Select, Space, Table, Tag, Tooltip, ColorPicker,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, FolderOutlined, BankOutlined,
  CalendarOutlined, TeamOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import {
  getActivities, addActivity, updateActivity, deleteActivity,
  getActivityCategories, addActivityCategory, updateActivityCategory, deleteActivityCategory,
  getFaculties, addFaculty, updateFaculty, deleteFaculty,
} from '../services/api';
import type { Activity, ActivityCategory, Faculty } from '../types';
import { ACTIVITY_STATUSES, activityStatusColor } from '../types';
import ActivityDetailDrawer from '../components/ActivityDetailDrawer';

const { TextArea } = Input;

const dateToStr = (v?: Dayjs | null) => (v ? v.format('YYYY-MM-DD') : null);
const toDayjs = (v?: string | null) => (v ? dayjs(v) : undefined);

// ============================================================
// FORM THÊM / SỬA HOẠT ĐỘNG
// ============================================================
interface ActivityFormModalProps {
  open: boolean;
  editing: Activity | null;
  categories: ActivityCategory[];
  faculties: Faculty[];
  onClose: () => void;
  onSaved: () => void;
}

const ActivityFormModal: React.FC<ActivityFormModalProps> = ({ open, editing, categories, faculties, onClose, onSaved }) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      form.setFieldsValue({
        ...editing,
        start_date: toDayjs(editing.start_date),
        end_date: toDayjs(editing.end_date),
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ status: 'Nháp' });
    }
  }, [open, editing, form]);

  const submit = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const payload = {
        ...values,
        start_date: dateToStr(values.start_date),
        end_date: dateToStr(values.end_date),
      };
      const res = editing
        ? await updateActivity(editing.id, payload)
        : await addActivity(payload);
      if (res.success) {
        message.success(editing ? 'Đã cập nhật hoạt động' : 'Đã thêm hoạt động');
        onSaved();
        onClose();
      } else {
        message.error(res.message || 'Không lưu được hoạt động');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? 'Sửa hoạt động' : 'Thêm hoạt động'}
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText={editing ? 'Lưu thay đổi' : 'Thêm hoạt động'}
      confirmLoading={saving}
      width={760}
      destroyOnHidden
    >
      <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
        <Row gutter={16}>
          <Col span={16}>
            <Form.Item name="name" label="Tên hoạt động" rules={[{ required: true, message: 'Nhập tên hoạt động' }]}>
              <Input placeholder="VD: Chiến dịch Mùa hè xanh 2026" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="code" label="Mã hoạt động">
              <Input placeholder="VD: MHX2026" />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="category_id" label="Danh mục">
              <Select
                allowClear
                placeholder="Chọn danh mục"
                options={categories.map(c => ({ value: c.id, label: c.name }))}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="faculty_id" label="Khoa phụ trách">
              <Select
                allowClear
                placeholder="Chọn khoa"
                options={faculties.map(f => ({ value: f.id, label: f.name }))}
              />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="status" label="Trạng thái">
              <Select options={ACTIVITY_STATUSES.map(s => ({ value: s, label: s }))} />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={8}>
            <Form.Item name="organizer" label="Đơn vị tổ chức">
              <Input placeholder="VD: Phòng CTSV" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="location" label="Địa điểm">
              <Input placeholder="VD: Hội trường A32" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item name="semester" label="Học kỳ">
              <Input placeholder="VD: HK1 2026-2027" />
            </Form.Item>
          </Col>
        </Row>
        <Row gutter={16}>
          <Col span={12}>
            <Form.Item name="start_date" label="Ngày bắt đầu">
              <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item name="end_date" label="Ngày kết thúc">
              <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
            </Form.Item>
          </Col>
        </Row>
        <Form.Item name="description" label="Mô tả / nội dung">
          <TextArea rows={4} placeholder="Mục tiêu, đối tượng, yêu cầu tham gia..." />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ============================================================
// QUẢN LÝ DANH MỤC
// ============================================================
interface CategoryManagerProps {
  open: boolean;
  categories: ActivityCategory[];
  onClose: () => void;
  onChanged: () => void;
}

const CategoryManagerModal: React.FC<CategoryManagerProps> = ({ open, categories, onClose, onChanged }) => {
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<ActivityCategory | null>(null);
  const [saving, setSaving] = useState(false);
  const colorValue = Form.useWatch('color', form);

  const resetForm = useCallback(() => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({ color: '#237804' });
  }, [form]);

  const startEdit = (row: ActivityCategory) => {
    setEditing(row);
    form.setFieldsValue({ name: row.name, description: row.description, color: row.color || '#237804' });
  };

  const submit = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const payload = { ...values, color: typeof values.color === 'string' ? values.color : values.color?.toHexString?.() };
      const res = editing
        ? await updateActivityCategory(editing.id, payload)
        : await addActivityCategory(payload);
      if (res.success) {
        message.success(editing ? 'Đã cập nhật danh mục' : 'Đã thêm danh mục');
        setEditing(null);
        form.resetFields();
        form.setFieldsValue({ color: '#237804' });
        onChanged();
      } else {
        message.error(res.message || 'Không lưu được danh mục');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Danh mục hoạt động"
      open={open}
      onCancel={onClose}
      footer={null}
      width={760}
      destroyOnHidden
      afterOpenChange={(visible) => { if (visible) resetForm(); }}
    >
      <Form form={form} layout="vertical" initialValues={{ color: '#237804' }}>
        <Row gutter={12}>
          <Col span={9}>
            <Form.Item name="name" label="Tên danh mục" rules={[{ required: true, message: 'Nhập tên danh mục' }]}>
              <Input placeholder="VD: Học thuật" />
            </Form.Item>
          </Col>
          <Col span={11}>
            <Form.Item name="description" label="Mô tả">
              <Input placeholder="Mô tả ngắn" />
            </Form.Item>
          </Col>
          <Col span={4}>
            <Form.Item name="color" label="Màu">
              <ColorPicker value={colorValue} onChange={(c) => form.setFieldValue('color', c.toHexString())} />
            </Form.Item>
          </Col>
        </Row>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={submit} loading={saving}>
            {editing ? 'Lưu danh mục' : 'Thêm danh mục'}
          </Button>
          {editing && (
            <Button onClick={() => { setEditing(null); form.resetFields(); form.setFieldsValue({ color: '#237804' }); }}>
              Hủy sửa
            </Button>
          )}
        </Space>
      </Form>
      <Table
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={categories}
        columns={[
          { title: 'Tên', dataIndex: 'name', render: (v: string, r: ActivityCategory) => <Tag color={r.color || undefined}>{v}</Tag> },
          { title: 'Mô tả', dataIndex: 'description', render: (v: string) => v || '—' },
          { title: 'Số hoạt động', dataIndex: 'activity_count', width: 120, render: (v: number) => v ?? 0 },
          {
            title: '', width: 100,
            render: (_: unknown, r: ActivityCategory) => (
              <Space size={0}>
                <Button type="link" size="small" icon={<EditOutlined />} onClick={() => startEdit(r)} />
                <Popconfirm
                  title="Xóa danh mục này?"
                  description="Các hoạt động thuộc danh mục sẽ chuyển về chưa phân loại."
                  onConfirm={async () => {
                    const res = await deleteActivityCategory(r.id);
                    if (res.success) { message.success('Đã xóa danh mục'); onChanged(); }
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
// QUẢN LÝ KHOA
// ============================================================
interface FacultyManagerProps {
  open: boolean;
  faculties: Faculty[];
  onClose: () => void;
  onChanged: () => void;
}

const FacultyManagerModal: React.FC<FacultyManagerProps> = ({ open, faculties, onClose, onChanged }) => {
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<Faculty | null>(null);
  const [saving, setSaving] = useState(false);

  const resetForm = useCallback(() => {
    setEditing(null);
    form.resetFields();
  }, [form]);

  const startEdit = (row: Faculty) => {
    setEditing(row);
    form.setFieldsValue({ code: row.code, name: row.name, description: row.description });
  };

  const submit = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const res = editing
        ? await updateFaculty(editing.id, values)
        : await addFaculty(values);
      if (res.success) {
        message.success(editing ? 'Đã cập nhật khoa' : 'Đã thêm khoa');
        setEditing(null);
        form.resetFields();
        onChanged();
      } else message.error(res.message || 'Không lưu được khoa');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Quản lý khoa"
      open={open}
      onCancel={onClose}
      footer={null}
      width={760}
      destroyOnHidden
      afterOpenChange={(visible) => { if (visible) resetForm(); }}
    >
      <Form form={form} layout="vertical">
        <Row gutter={12}>
          <Col span={7}>
            <Form.Item name="code" label="Mã khoa" rules={[{ required: true, message: 'Nhập mã khoa' }]}>
              <Input placeholder="VD: CNTT" />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item name="name" label="Tên khoa" rules={[{ required: true, message: 'Nhập tên khoa' }]}>
              <Input placeholder="VD: Khoa Công nghệ Thông tin" />
            </Form.Item>
          </Col>
          <Col span={7}>
            <Form.Item name="description" label="Ghi chú">
              <Input placeholder="Không bắt buộc" />
            </Form.Item>
          </Col>
        </Row>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={submit} loading={saving}>
            {editing ? 'Lưu khoa' : 'Thêm khoa'}
          </Button>
          {editing && <Button onClick={() => { setEditing(null); form.resetFields(); }}>Hủy sửa</Button>}
        </Space>
      </Form>
      <Table
        size="small"
        rowKey="id"
        pagination={false}
        dataSource={faculties}
        columns={[
          { title: 'Mã', dataIndex: 'code', width: 100 },
          { title: 'Tên khoa', dataIndex: 'name' },
          { title: 'Số lớp', dataIndex: 'class_count', width: 90, render: (v: number) => v ?? 0 },
          { title: 'Số SV', dataIndex: 'student_count', width: 90, render: (v: number) => v ?? 0 },
          {
            title: '', width: 100,
            render: (_: unknown, r: Faculty) => (
              <Space size={0}>
                <Button type="link" size="small" icon={<EditOutlined />} onClick={() => startEdit(r)} />
                <Popconfirm
                  title="Xóa khoa này?"
                  description="Lớp và hoạt động liên quan sẽ được bỏ liên kết khoa."
                  onConfirm={async () => {
                    const res = await deleteFaculty(r.id);
                    if (res.success) { message.success('Đã xóa khoa'); onChanged(); }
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
// TRANG CHÍNH
// ============================================================
const ActivitiesPage: React.FC = () => {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [categoryId, setCategoryId] = useState<number | undefined>();
  const [facultyId, setFacultyId] = useState<number | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [facultyOpen, setFacultyOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);

  const loadLookups = useCallback(async () => {
    try {
      const [catRes, facRes] = await Promise.all([getActivityCategories(), getFaculties()]);
      if (catRes.success) setCategories(catRes.data);
      if (facRes.success) setFaculties(facRes.data);
    } catch {
      message.error('Không tải được danh mục / khoa');
    }
  }, []);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getActivities({
        search: search || undefined,
        category_id: categoryId,
        faculty_id: facultyId,
        status,
        from: range?.[0]?.format('YYYY-MM-DD'),
        to: range?.[1]?.format('YYYY-MM-DD'),
      });
      if (res.success) setActivities(res.data);
    } catch {
      message.error('Không tải được danh sách hoạt động');
    } finally {
      setLoading(false);
    }
  }, [search, categoryId, facultyId, status, range]);

  useEffect(() => {
    let alive = true;
    const run = async () => { if (alive) await loadLookups(); };
    run();
    return () => { alive = false; };
  }, [loadLookups]);

  useEffect(() => {
    let alive = true;
    const run = async () => { if (alive) await loadActivities(); };
    run();
    return () => { alive = false; };
  }, [loadActivities]);

  const openCreate = () => { setEditing(null); setFormOpen(true); };
  const openEdit = (record: Activity) => { setEditing(record); setFormOpen(true); };

  const summary = useMemo(() => {
    const total = activities.length;
    const open = activities.filter(a => a.status === 'Đang mở').length;
    const finished = activities.filter(a => a.status === 'Đã kết thúc').length;
    const registered = activities.reduce((s, a) => s + Number(a.registration_count || 0), 0);
    const participated = activities.reduce((s, a) => s + Number(a.participated_count || 0), 0);
    return { total, open, finished, registered, participated };
  }, [activities]);

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <h2 style={{ margin: 0 }}>Quản lý hoạt động</h2>
          <div style={{ color: '#8c8c8c', fontSize: 13, marginTop: 4 }}>
            Hoạt động → đợt tổ chức → đăng ký → minh chứng → xác nhận kết quả
          </div>
        </div>
        <Space wrap>
          <Button icon={<FolderOutlined />} onClick={() => setCategoryOpen(true)}>Danh mục</Button>
          <Button icon={<BankOutlined />} onClick={() => setFacultyOpen(true)}>Khoa</Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Thêm hoạt động</Button>
        </Space>
      </div>

      <Row gutter={12} style={{ marginBottom: 16 }}>
        {[
          { label: 'Tổng hoạt động', value: summary.total, color: '#237804' },
          { label: 'Đang mở', value: summary.open, color: '#1677ff' },
          { label: 'Đã kết thúc', value: summary.finished, color: '#52c41a' },
          { label: 'Lượt đăng ký', value: summary.registered, color: '#fa8c16' },
          { label: 'Đã tham gia', value: summary.participated, color: '#722ed1' },
        ].map((item) => (
          <Col key={item.label} xs={12} sm={8} md={4} style={{ marginBottom: 8 }}>
            <Card size="small" style={{ borderRadius: 10 }}>
              <div style={{ color: '#8c8c8c', fontSize: 12 }}>{item.label}</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: item.color }}>{item.value}</div>
            </Card>
          </Col>
        ))}
      </Row>

      <Card size="small" style={{ marginBottom: 16, borderRadius: 10 }}>
        <Space wrap>
          <Input.Search
            style={{ width: 260 }}
            placeholder="Tìm tên / mã hoạt động..."
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            onSearch={(v) => setSearch(v.trim())}
            allowClear
          />
          <Select
            style={{ width: 190 }}
            allowClear
            placeholder="Danh mục"
            value={categoryId}
            onChange={setCategoryId}
            options={categories.map(c => ({ value: c.id, label: c.name }))}
          />
          <Select
            style={{ width: 210 }}
            allowClear
            placeholder="Khoa"
            value={facultyId}
            onChange={setFacultyId}
            options={faculties.map(f => ({ value: f.id, label: f.name }))}
          />
          <Select
            style={{ width: 140 }}
            allowClear
            placeholder="Trạng thái"
            value={status}
            onChange={setStatus}
            options={ACTIVITY_STATUSES.map(s => ({ value: s, label: s }))}
          />
          <DatePicker.RangePicker
            value={range}
            onChange={(v) => setRange(v as [Dayjs, Dayjs] | null)}
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
          />
          <Button onClick={() => {
            setSearchInput(''); setSearch(''); setCategoryId(undefined); setFacultyId(undefined);
            setStatus(undefined); setRange(null);
          }}>Xóa lọc</Button>
        </Space>
      </Card>

      <Card style={{ borderRadius: 10 }}>
        <Table
          rowKey="id"
          loading={loading}
          dataSource={activities}
          pagination={{ pageSize: 10, showSizeChanger: true }}
          onRow={(record) => ({ onClick: () => setDetailId(record.id), style: { cursor: 'pointer' } })}
          columns={[
            {
              title: 'Hoạt động', dataIndex: 'name',
              render: (v: string, r: Activity) => (
                <div>
                  <div style={{ fontWeight: 600, color: '#237804' }}>{v}</div>
                  <div style={{ color: '#8c8c8c', fontSize: 12 }}>
                    {r.code ? `Mã: ${r.code}` : 'Chưa có mã'}
                    {r.organizer ? ` · ${r.organizer}` : ''}
                  </div>
                </div>
              ),
            },
            {
              title: 'Danh mục', dataIndex: 'category_name', width: 150,
              render: (v: string, r: Activity) => v ? <Tag color={r.category_color || undefined}>{v}</Tag> : '—',
            },
            { title: 'Khoa', dataIndex: 'faculty_name', width: 170, render: (v: string) => v || '—' },
            {
              title: 'Thời gian', width: 160,
              render: (_: unknown, r: Activity) => (
                <span style={{ fontSize: 12 }}>
                  {r.start_date ? dayjs(r.start_date).format('DD/MM/YYYY') : '—'}
                  {r.end_date ? ` → ${dayjs(r.end_date).format('DD/MM/YYYY')}` : ''}
                </span>
              ),
            },
            {
              title: 'Đợt', dataIndex: 'session_count', width: 70,
              render: (v: number) => <Tag icon={<CalendarOutlined />}>{v ?? 0}</Tag>,
            },
            {
              title: 'Đăng ký', width: 110,
              render: (_: unknown, r: Activity) => (
                <Tooltip title={`${r.registration_count ?? 0} lượt đăng ký`}>
                  <span><TeamOutlined /> {r.registration_count ?? 0}</span>
                </Tooltip>
              ),
            },
            {
              title: 'Đã tham gia', dataIndex: 'participated_count', width: 110,
              render: (v: number) => <span style={{ color: '#52c41a', fontWeight: 600 }}>{v ?? 0}</span>,
            },
            {
              title: 'Trạng thái', dataIndex: 'status', width: 120,
              render: (v: string) => <Tag color={activityStatusColor(v)}>{v}</Tag>,
            },
            {
              title: '', width: 100,
              render: (_: unknown, r: Activity) => (
                <Space size={0} onClick={(e) => e.stopPropagation()}>
                  <Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(r)} />
                  <Popconfirm
                    title="Xóa hoạt động này?"
                    description="Toàn bộ đợt, đăng ký và minh chứng liên quan cũng bị xóa."
                    onConfirm={async () => {
                      const res = await deleteActivity(r.id);
                      if (res.success) { message.success('Đã xóa hoạt động'); loadActivities(); }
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
      </Card>

      <ActivityFormModal
        open={formOpen}
        editing={editing}
        categories={categories}
        faculties={faculties}
        onClose={() => setFormOpen(false)}
        onSaved={() => { loadActivities(); loadLookups(); }}
      />
      <CategoryManagerModal
        open={categoryOpen}
        categories={categories}
        onClose={() => setCategoryOpen(false)}
        onChanged={() => { loadLookups(); loadActivities(); }}
      />
      <FacultyManagerModal
        open={facultyOpen}
        faculties={faculties}
        onClose={() => setFacultyOpen(false)}
        onChanged={() => { loadLookups(); loadActivities(); }}
      />
      <ActivityDetailDrawer
        activityId={detailId}
        open={detailId !== null}
        onClose={() => setDetailId(null)}
        onChanged={() => { loadActivities(); loadLookups(); }}
      />
    </div>
  );
};

export default ActivitiesPage;
