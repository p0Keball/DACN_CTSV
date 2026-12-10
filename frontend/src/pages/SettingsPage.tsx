import React, { useCallback, useEffect, useState } from 'react';
import {
  Card, Tabs, Form, Input, Button, Table, Tag, Space, Modal, Select,
  Popconfirm, Typography, Alert, message,
} from 'antd';
import {
  LockOutlined, UserAddOutlined, EditOutlined, DeleteOutlined,
  SafetyOutlined, TeamOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  changePassword, getMe, getUsers, addUser, updateUser, deleteUser,
} from '../services/api';

const { Title, Text } = Typography;

interface UserRow {
  id: number;
  username: string;
  role: string;
  created_at?: string;
}

const ROLE_OPTIONS = [
  { value: 'admin', label: 'Quản trị viên (admin)' },
  { value: 'staff', label: 'Cán bộ CTSV (staff)' },
];

const roleLabel = (role?: string) => (role === 'admin' ? 'Quản trị viên' : 'Cán bộ CTSV');

const SettingsPage: React.FC = () => {
  const [me, setMe] = useState<{ id?: number; username: string; role: string }>({
    username: localStorage.getItem('ctsv_user') || 'admin',
    role: localStorage.getItem('ctsv_role') || 'admin',
  });

  // Tab 1: Đổi mật khẩu
  const [pwForm] = Form.useForm();
  const [pwSaving, setPwSaving] = useState(false);

  // Tab 2: Quản lý tài khoản (chỉ admin)
  const [users, setUsers] = useState<UserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [userForm] = Form.useForm();
  const [userSaving, setUserSaving] = useState(false);

  const isAdmin = me.role === 'admin';

  useEffect(() => {
    getMe()
      .then((res) => {
        if (res.success && res.data) {
          setMe(res.data);
          localStorage.setItem('ctsv_user', res.data.username);
          localStorage.setItem('ctsv_role', res.data.role);
        }
      })
      .catch(() => undefined);
  }, []);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setUsersLoading(true);
    try {
      const res = await getUsers();
      if (res.success) setUsers(res.data);
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không tải được danh sách tài khoản');
    } finally {
      setUsersLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    getUsers()
      .then((res) => {
        if (alive && res.success) setUsers(res.data);
      })
      .catch((err) => {
        if (!alive) return;
        const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        message.error(msg || 'Không tải được danh sách tài khoản');
      });
    return () => { alive = false; };
  }, [isAdmin]);

  const handleChangePassword = async (values: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => {
    if (values.newPassword !== values.confirmPassword) {
      message.error('Mật khẩu xác nhận không khớp');
      return;
    }
    setPwSaving(true);
    try {
      const res = await changePassword(values.currentPassword, values.newPassword);
      if (res.success) {
        message.success('Đổi mật khẩu thành công!');
        pwForm.resetFields();
      } else {
        message.error(res.message || 'Không đổi được mật khẩu');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không đổi được mật khẩu');
    } finally {
      setPwSaving(false);
    }
  };

  const openAddModal = () => {
    setEditing(null);
    userForm.resetFields();
    userForm.setFieldsValue({ role: 'staff' });
    setModalOpen(true);
  };

  const openEditModal = (row: UserRow) => {
    setEditing(row);
    userForm.resetFields();
    userForm.setFieldsValue({ username: row.username, role: row.role, password: '' });
    setModalOpen(true);
  };

  const handleSaveUser = async () => {
    try {
      const values = await userForm.validateFields();
      setUserSaving(true);
      if (editing) {
        const payload: { role?: string; password?: string } = { role: values.role };
        if (values.password && values.password.trim()) payload.password = values.password.trim();
        const res = await updateUser(editing.id, payload);
        if (res.success) {
          message.success('Đã cập nhật tài khoản');
          setModalOpen(false);
          loadUsers();
        } else {
          message.error(res.message || 'Không cập nhật được tài khoản');
        }
      } else {
        const res = await addUser({
          username: values.username.trim(),
          password: values.password,
          role: values.role,
        });
        if (res.success) {
          message.success('Đã tạo tài khoản mới');
          setModalOpen(false);
          loadUsers();
        } else {
          message.error(res.message || 'Không tạo được tài khoản');
        }
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      if (msg) message.error(msg);
    } finally {
      setUserSaving(false);
    }
  };

  const handleDeleteUser = async (id: number) => {
    try {
      const res = await deleteUser(id);
      if (res.success) {
        message.success('Đã xóa tài khoản');
        loadUsers();
      } else {
        message.error(res.message || 'Không xóa được tài khoản');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không xóa được tài khoản');
    }
  };

  const tabItems = [
    {
      key: 'password',
      label: <span><LockOutlined /> Đổi mật khẩu</span>,
      children: (
        <div style={{ maxWidth: 460 }}>
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              Đang đăng nhập với tài khoản: <strong>{me.username}</strong>{' '}
              <Tag color={isAdmin ? 'green' : 'blue'}>{roleLabel(me.role)}</Tag>
            </Text>
          </div>
          <Form form={pwForm} layout="vertical" onFinish={handleChangePassword}>
            <Form.Item
              name="currentPassword"
              label="Mật khẩu hiện tại"
              rules={[{ required: true, message: 'Vui lòng nhập mật khẩu hiện tại' }]}
            >
              <Input.Password placeholder="Nhập mật khẩu hiện tại" autoComplete="current-password" />
            </Form.Item>
            <Form.Item
              name="newPassword"
              label="Mật khẩu mới"
              rules={[
                { required: true, message: 'Vui lòng nhập mật khẩu mới' },
                { min: 6, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' },
              ]}
            >
              <Input.Password placeholder="Ít nhất 6 ký tự" autoComplete="new-password" />
            </Form.Item>
            <Form.Item
              name="confirmPassword"
              label="Xác nhận mật khẩu mới"
              dependencies={['newPassword']}
              rules={[
                { required: true, message: 'Vui lòng nhập lại mật khẩu mới' },
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                    return Promise.reject(new Error('Mật khẩu xác nhận không khớp'));
                  },
                }),
              ]}
            >
              <Input.Password placeholder="Nhập lại mật khẩu mới" autoComplete="new-password" />
            </Form.Item>
            <Button type="primary" htmlType="submit" loading={pwSaving}>
              Cập nhật mật khẩu
            </Button>
          </Form>
        </div>
      ),
    },
    ...(isAdmin
      ? [
          {
            key: 'users',
            label: <span><TeamOutlined /> Quản lý tài khoản & Phân quyền</span>,
            children: (
              <div>
                <Alert
                  type="info"
                  showIcon
                  icon={<SafetyOutlined />}
                  style={{ marginBottom: 16 }}
                  message="Phân quyền theo vai trò"
                  description={
                    <div style={{ fontSize: 13 }}>
                      <div>
                        <strong>Quản trị viên (admin):</strong> Toàn quyền hệ thống, bao gồm quản lý tài khoản & phân quyền và xóa dữ liệu (công việc, GVCN, lớp học, sinh viên, danh bạ CC).
                      </div>
                      <div>
                        <strong>Cán bộ CTSV (staff):</strong> Được dùng toàn bộ nghiệp vụ hằng ngày (soạn/gửi mail, đồng bộ DLU & eOffice, phân công SV, xem hồ sơ, xuất báo cáo, đổi mật khẩu cá nhân), không được quản lý tài khoản hay xóa dữ liệu gốc.
                      </div>
                    </div>
                  }
                />

                <div style={{ marginBottom: 16 }}>
                  <Button type="primary" icon={<UserAddOutlined />} onClick={openAddModal}>
                    Thêm tài khoản
                  </Button>
                </div>

                <Table
                  rowKey="id"
                  size="middle"
                  loading={usersLoading}
                  dataSource={users}
                  pagination={false}
                  columns={[
                    { title: 'ID', dataIndex: 'id', width: 70 },
                    {
                      title: 'Tên đăng nhập',
                      dataIndex: 'username',
                      render: (v: string, r: UserRow) => (
                        <Space>
                          <strong>{v}</strong>
                          {r.id === me.id && <Tag color="default">Bạn</Tag>}
                        </Space>
                      ),
                    },
                    {
                      title: 'Vai trò',
                      dataIndex: 'role',
                      width: 180,
                      render: (v: string) => (
                        <Tag color={v === 'admin' ? 'green' : 'blue'}>{roleLabel(v)}</Tag>
                      ),
                    },
                    {
                      title: 'Ngày tạo',
                      dataIndex: 'created_at',
                      width: 180,
                      render: (v?: string) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—'),
                    },
                    {
                      title: 'Thao tác',
                      width: 130,
                      render: (_: unknown, r: UserRow) => (
                        <Space size="small">
                          <Button
                            type="link"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={() => openEditModal(r)}
                          >
                            Sửa
                          </Button>
                          {r.id === me.id ? (
                            <Button type="link" size="small" danger disabled icon={<DeleteOutlined />} />
                          ) : (
                            <Popconfirm
                              title={`Xóa tài khoản "${r.username}"?`}
                              onConfirm={() => handleDeleteUser(r.id)}
                            >
                              <Button type="link" size="small" danger icon={<DeleteOutlined />} />
                            </Popconfirm>
                          )}
                        </Space>
                      ),
                    },
                  ]}
                />
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <Title level={3} style={{ marginTop: 0, marginBottom: 20 }}>
        Cài đặt & Tài khoản
      </Title>
      <Card style={{ borderRadius: 12 }}>
        <Tabs items={tabItems} />
      </Card>

      <Modal
        title={editing ? `Cập nhật tài khoản: ${editing.username}` : 'Thêm tài khoản mới'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={handleSaveUser}
        confirmLoading={userSaving}
        okText={editing ? 'Lưu thay đổi' : 'Tạo tài khoản'}
        destroyOnHidden
      >
        <Form form={userForm} layout="vertical" style={{ marginTop: 12 }}>
          <Form.Item
            name="username"
            label="Tên đăng nhập"
            rules={editing ? [] : [
              { required: true, message: 'Nhập tên đăng nhập' },
              { min: 3, message: 'Tối thiểu 3 ký tự' },
            ]}
          >
            <Input disabled={!!editing} placeholder="vd: ctsv_khoa" />
          </Form.Item>
          <Form.Item
            name="role"
            label="Vai trò"
            rules={[{ required: true, message: 'Chọn vai trò' }]}
          >
            <Select options={ROLE_OPTIONS} />
          </Form.Item>
          <Form.Item
            name="password"
            label={editing ? 'Đặt lại mật khẩu (bỏ trống nếu giữ nguyên)' : 'Mật khẩu'}
            rules={editing
              ? [{ min: 6, message: 'Tối thiểu 6 ký tự' }]
              : [
                  { required: true, message: 'Nhập mật khẩu' },
                  { min: 6, message: 'Tối thiểu 6 ký tự' },
                ]}
          >
            <Input.Password placeholder={editing ? 'Để trống nếu không đổi' : 'Ít nhất 6 ký tự'} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default SettingsPage;
