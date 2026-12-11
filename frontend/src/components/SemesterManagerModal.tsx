import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal, Table, Form, Select, Input, Button, Space, Popconfirm, Tag, message,
} from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import {
  getManagedSemesters, addSemester, updateSemester, deleteSemester,
} from '../services/api';
import type { SemesterItem } from '../types';

interface SemesterManagerModalProps {
  open: boolean;
  onClose: () => void;
  onChanged?: (list: SemesterItem[]) => void;
}

const TERM_OPTIONS = [
  { value: 'HK1', label: 'HK1' },
  { value: 'HK2', label: 'HK2' },
  { value: 'HK3', label: 'HK3' },
];

const validateAcademicYear = (raw?: string): string | null => {
  const v = String(raw ?? '').trim();
  const m = v.match(/^(\d{4})-(\d{4})$/);
  if (!m) return 'Nhập lại niên khóa (vd: 2027-2028)';
  const y1 = Number(m[1]);
  const y2 = Number(m[2]);
  if (y1 < 2000 || y1 > 2100 || y2 !== y1 + 1) {
    return 'Nhập lại niên khóa (vd: 2027-2028)';
  }
  return null;
};

const SemesterManagerModal: React.FC<SemesterManagerModalProps> = ({ open, onClose, onChanged }) => {
  const [rows, setRows] = useState<SemesterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<SemesterItem | null>(null);
  const [form] = Form.useForm<{ term: string; academic_year: string }>();

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getManagedSemesters();
      if (res.success && Array.isArray(res.data)) {
        setRows(res.data);
        return res.data as SemesterItem[];
      }
    } catch {
      message.error('Không tải được danh sách học kỳ');
    } finally {
      setLoading(false);
    }
    return null;
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    Promise.resolve().then(() => {
      if (!alive) return;
      setEditing(null);
      form.setFieldsValue({ term: 'HK1', academic_year: '' });
      loadList();
    });
    return () => { alive = false; };
  }, [open, form, loadList]);

  const notifySync = (nextList: SemesterItem[] | null) => {
    window.dispatchEvent(new Event('ctsv-semesters-change'));
    if (nextList) onChanged?.(nextList);
  };

  const startEdit = (row: SemesterItem) => {
    setEditing(row);
    form.setFieldsValue({ term: row.term, academic_year: row.academic_year });
  };

  const cancelEdit = () => {
    setEditing(null);
    form.setFieldsValue({ term: 'HK1', academic_year: '' });
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      const academicYear = values.academic_year.trim();
      const errMsg = validateAcademicYear(academicYear);
      if (errMsg) {
        message.error(errMsg);
        return;
      }
      setSaving(true);
      const payload = { term: values.term, academic_year: academicYear };
      const res = editing
        ? await updateSemester(editing.id, payload)
        : await addSemester(payload);
      if (res.success) {
        message.success(editing ? 'Đã cập nhật học kỳ' : 'Đã thêm học kỳ');
        setEditing(null);
        form.setFieldsValue({ term: 'HK1', academic_year: '' });
        const nextList = await loadList();
        notifySync(nextList);
      } else {
        message.error(res.message || 'Không lưu được học kỳ');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await deleteSemester(id);
      if (res.success) {
        message.success('Đã xóa học kỳ');
        if (editing?.id === id) cancelEdit();
        const nextList = await loadList();
        notifySync(nextList);
      } else {
        message.error(res.message || 'Không xóa được học kỳ');
      }
    } catch {
      message.error('Không xóa được học kỳ');
    }
  };

  return (
    <Modal
      title="Quản lý danh sách học kỳ"
      open={open}
      onCancel={onClose}
      footer={<Button onClick={onClose}>Đóng</Button>}
      width={620}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="inline"
        style={{ marginBottom: 16, rowGap: 8, alignItems: 'flex-start' }}
        initialValues={{ term: 'HK1', academic_year: '' }}
      >
        <Form.Item
          name="term"
          rules={[{ required: true, message: 'Chọn học kỳ' }]}
        >
          <Select style={{ width: 95 }} options={TERM_OPTIONS} />
        </Form.Item>
        <Form.Item
          name="academic_year"
          rules={[
            { required: true, message: 'Nhập niên khóa' },
            {
              validator: (_, val) => {
                if (!val) return Promise.resolve();
                const err = validateAcademicYear(val);
                return err ? Promise.reject(new Error(err)) : Promise.resolve();
              },
            },
          ]}
        >
          <Input placeholder="Niên khóa (vd: 2027-2028)" style={{ width: 210 }} />
        </Form.Item>
        <Space>
          <Button
            type="primary"
            icon={editing ? <EditOutlined /> : <PlusOutlined />}
            loading={saving}
            onClick={handleSubmit}
          >
            {editing ? 'Lưu' : 'Thêm học kỳ'}
          </Button>
          {editing && <Button onClick={cancelEdit}>Hủy</Button>}
        </Space>
      </Form>

      <Table
        rowKey="id"
        size="small"
        loading={loading}
        dataSource={rows}
        pagination={false}
        locale={{ emptyText: 'Chưa có học kỳ nào' }}
        columns={[
          {
            title: 'Tên học kỳ',
            dataIndex: 'name',
            render: (v: string) => <Tag color="green">{v}</Tag>,
          },
          { title: 'Kỳ', dataIndex: 'term', width: 80 },
          { title: 'Niên khóa', dataIndex: 'academic_year', width: 130 },
          {
            title: 'Thao tác',
            width: 110,
            render: (_: unknown, r: SemesterItem) => (
              <Space size="small">
                <Button
                  type="link"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => startEdit(r)}
                />
                <Popconfirm
                  title={`Xóa học kỳ "${r.name}"?`}
                  onConfirm={() => handleDelete(r.id)}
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

export default SemesterManagerModal;
