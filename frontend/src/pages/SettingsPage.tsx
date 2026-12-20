import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Card, Tabs, Form, Input, InputNumber, Button, Table, Tag, Space, Modal, Select,
  Popconfirm, Typography, Alert, message,
} from 'antd';
import {
  LockOutlined, UserAddOutlined, EditOutlined, DeleteOutlined,
  SafetyOutlined, TeamOutlined, MailOutlined, CalendarOutlined,
  SyncOutlined, LinkOutlined, DisconnectOutlined, PlusOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  changePassword, getMe, getMySmtp, saveMySmtp, testMySmtp,
  getGoogleCalendarStatus, saveGoogleCalendarReminderRules,
  getGoogleCalendarAuthUrl, syncGoogleCalendarAll, disconnectGoogleCalendar,
  getUsers, addUser, updateUser, deleteUser,
} from '../services/api';
import type {
  CalendarReminderItem,
  CalendarReminderPriority,
  CalendarReminderRules,
  CalendarReminderUnit,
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
  { value: 'staff', label: 'Trợ lý CTSV (staff)' },
];

const roleLabel = (role?: string) => (role === 'admin' ? 'Quản trị viên' : 'Trợ lý CTSV');

const MAX_CALENDAR_REMINDERS = 5;
const DEFAULT_CALENDAR_RULES: CalendarReminderRules = {
  'Cao': [
    { value: 3, unit: 'days' },
    { value: 1, unit: 'days' },
    { value: 2, unit: 'hours' },
  ],
  'Bình thường': [
    { value: 1, unit: 'days' },
    { value: 2, unit: 'hours' },
  ],
  'Thấp': [
    { value: 1, unit: 'days' },
  ],
};
const PRIORITY_RULE_META: Array<{ key: CalendarReminderPriority; label: string; tagColor: string; colorDesc: string }> = [
  { key: 'Cao', label: 'Ưu tiên Cao', tagColor: 'red', colorDesc: 'Màu Đỏ' },
  { key: 'Bình thường', label: 'Bình thường', tagColor: 'green', colorDesc: 'Màu Xanh lá' },
  { key: 'Thấp', label: 'Ưu tiên Thấp', tagColor: 'default', colorDesc: 'Màu Xám' },
];

const cloneRules = (src: CalendarReminderRules): CalendarReminderRules => ({
  'Cao': src['Cao'].map((x) => ({ ...x })),
  'Bình thường': src['Bình thường'].map((x) => ({ ...x })),
  'Thấp': src['Thấp'].map((x) => ({ ...x })),
});

const SettingsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'smtp';
  const [me, setMe] = useState<{ id?: number; username: string; role: string }>({
    username: localStorage.getItem('ctsv_user') || 'admin',
    role: localStorage.getItem('ctsv_role') || 'admin',
  });

  // Tab Google Calendar (OAuth 2.0)
  const [gcalInfo, setGcalInfo] = useState<{
    configured: boolean;
    connected: boolean;
    google_email: string;
    connected_at: string | null;
    synced_count: number;
    redirect_uri: string;
  }>({
    configured: false,
    connected: false,
    google_email: '',
    connected_at: null,
    synced_count: 0,
    redirect_uri: '',
  });
  const [gcalLoading, setGcalLoading] = useState(false);
  const [gcalSyncing, setGcalSyncing] = useState(false);
  const [reminderRules, setReminderRules] = useState<CalendarReminderRules>(() => cloneRules(DEFAULT_CALENDAR_RULES));
  const [hasCustomRules, setHasCustomRules] = useState(false);
  const [rulesSaving, setRulesSaving] = useState(false);

  // Tab 1: Email gửi cá nhân (SMTP)
  const [smtpForm] = Form.useForm();
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpInfo, setSmtpInfo] = useState<{
    smtp_user: string;
    smtp_from: string;
    has_smtp_pass: boolean;
    fallback_email: string;
    gmail_api_connected?: boolean;
    gmail_api_email?: string;
  }>({
    smtp_user: '',
    smtp_from: '',
    has_smtp_pass: false,
    fallback_email: '',
    gmail_api_connected: false,
    gmail_api_email: '',
  });

  // Tab 2: Đổi mật khẩu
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

  const loadGcalStatus = useCallback(async () => {
    try {
      const res = await getGoogleCalendarStatus();
      if (res.success && res.data) {
        setGcalInfo(res.data);
        if (res.data.reminder_rules) setReminderRules(cloneRules(res.data.reminder_rules));
        setHasCustomRules(Boolean(res.data.has_custom_rules));
      }
    } catch {
      // bỏ qua
    }
  }, []);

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
    getMySmtp()
      .then((res) => {
        if (res.success && res.data) {
          setSmtpInfo(res.data);
          smtpForm.setFieldsValue({
            smtp_user: res.data.smtp_user || '',
            smtp_from: res.data.smtp_from || '',
            smtp_pass: '',
          });
        }
      })
      .catch(() => undefined);
    getGoogleCalendarStatus()
      .then((res) => {
        if (res.success && res.data) {
          setGcalInfo(res.data);
          if (res.data.reminder_rules) setReminderRules(cloneRules(res.data.reminder_rules));
          setHasCustomRules(Boolean(res.data.has_custom_rules));
        }
      })
      .catch(() => undefined);
  }, [smtpForm]);

  useEffect(() => {
    const gcalStatus = searchParams.get('gcal');
    if (gcalStatus === 'connected') {
      message.success('Đã kết nối Google Calendar thành công!');
      getGoogleCalendarStatus()
        .then((res) => {
          if (res.success && res.data) {
            setGcalInfo(res.data);
            if (res.data.reminder_rules) setReminderRules(cloneRules(res.data.reminder_rules));
            setHasCustomRules(Boolean(res.data.has_custom_rules));
          }
        })
        .catch(() => undefined);
      setSearchParams({ tab: 'calendar' }, { replace: true });
    } else if (gcalStatus === 'error') {
      const errMsg = searchParams.get('msg') || 'Kết nối Google Calendar thất bại';
      message.error(errMsg, 6);
      setSearchParams({ tab: 'calendar' }, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleConnectGcal = async () => {
    setGcalLoading(true);
    try {
      const res = await getGoogleCalendarAuthUrl();
      if (res.success && res.data?.url) {
        window.location.href = res.data.url;
      } else {
        message.error(res.message || 'Không lấy được liên kết đăng nhập Google');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Chưa cấu hình Google OAuth ở backend');
    } finally {
      setGcalLoading(false);
    }
  };

  const handleSyncAllGcal = async () => {
    setGcalSyncing(true);
    try {
      const res = await syncGoogleCalendarAll();
      if (res.success) {
        message.success(res.message || 'Đã đồng bộ công việc lên Google Calendar');
        loadGcalStatus();
      } else {
        message.error(res.message || 'Đồng bộ thất bại');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không đồng bộ được với Google Calendar');
    } finally {
      setGcalSyncing(false);
    }
  };

  const handleDisconnectGcal = async () => {
    setGcalLoading(true);
    try {
      const res = await disconnectGoogleCalendar();
      if (res.success) {
        message.success(res.message || 'Đã ngắt kết nối Google Calendar');
        loadGcalStatus();
      }
    } catch {
      message.error('Không ngắt được kết nối Google Calendar');
    } finally {
      setGcalLoading(false);
    }
  };

  const updateRuleItem = (priority: CalendarReminderPriority, idx: number, patch: Partial<CalendarReminderItem>) => {
    setReminderRules((prev) => ({
      ...prev,
      [priority]: prev[priority].map((item, i) => {
        if (i !== idx) return item;
        const nextUnit: CalendarReminderUnit = patch.unit ?? item.unit;
        const maxVal = nextUnit === 'days' ? 28 : 672;
        const rawVal = patch.value !== undefined ? patch.value : item.value;
        const nextVal = Math.min(maxVal, Math.max(1, Math.trunc(rawVal || 1)));
        return { value: nextVal, unit: nextUnit };
      }),
    }));
  };

  const addRuleItem = (priority: CalendarReminderPriority) => {
    setReminderRules((prev) => {
      if (prev[priority].length >= MAX_CALENDAR_REMINDERS) return prev;
      return {
        ...prev,
        [priority]: [...prev[priority], { value: 1, unit: 'hours' }],
      };
    });
  };

  const removeRuleItem = (priority: CalendarReminderPriority, idx: number) => {
    setReminderRules((prev) => ({
      ...prev,
      [priority]: prev[priority].filter((_, i) => i !== idx),
    }));
  };

  const handleSaveReminderRules = async () => {
    setRulesSaving(true);
    try {
      const res = await saveGoogleCalendarReminderRules({ rules: reminderRules });
      if (res.success && res.data) {
        setReminderRules(cloneRules(res.data.reminder_rules));
        setHasCustomRules(Boolean(res.data.has_custom_rules));
        message.success('Đã lưu mốc nhắc! Bấm "Đồng bộ lịch ngay" để cập nhật các công việc đã lên lịch trước đó.');
      } else {
        message.error(res.message || 'Không lưu được cấu hình nhắc hạn');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không lưu được cấu hình nhắc hạn');
    } finally {
      setRulesSaving(false);
    }
  };

  const handleResetReminderRules = async () => {
    setRulesSaving(true);
    try {
      const res = await saveGoogleCalendarReminderRules({ reset: true });
      if (res.success && res.data) {
        setReminderRules(cloneRules(res.data.reminder_rules));
        setHasCustomRules(false);
        message.success('Đã khôi phục mốc nhắc mặc định');
      } else {
        message.error(res.message || 'Không khôi phục được mặc định');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không khôi phục được mặc định');
    } finally {
      setRulesSaving(false);
    }
  };

  const handleSaveSmtp = async (values: { smtp_user?: string; smtp_pass?: string; smtp_from?: string }) => {
    setSmtpSaving(true);
    try {
      const res = await saveMySmtp({
        smtp_user: (values.smtp_user || '').trim(),
        smtp_pass: (values.smtp_pass || '').trim(),
        smtp_from: (values.smtp_from || '').trim(),
      });
      if (res.success) {
        message.success(res.message || 'Đã lưu cấu hình email');
        const fresh = await getMySmtp();
        if (fresh.success && fresh.data) {
          setSmtpInfo(fresh.data);
          smtpForm.setFieldsValue({
            smtp_user: fresh.data.smtp_user || '',
            smtp_from: fresh.data.smtp_from || '',
            smtp_pass: '',
          });
        }
      } else {
        message.error(res.message || 'Không lưu được cấu hình email');
      }
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Không lưu được cấu hình email');
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleClearSmtp = async () => {
    setSmtpSaving(true);
    try {
      const res = await saveMySmtp({ clear: true });
      if (res.success) {
        message.success(res.message || 'Đã chuyển về email mặc định của hệ thống');
        const fresh = await getMySmtp();
        if (fresh.success && fresh.data) {
          setSmtpInfo(fresh.data);
          smtpForm.setFieldsValue({ smtp_user: '', smtp_from: '', smtp_pass: '' });
        }
      }
    } catch {
      message.error('Không xóa được cấu hình email');
    } finally {
      setSmtpSaving(false);
    }
  };

  // Kiểm tra cấu hình ĐÃ LƯU: verify đăng nhập SMTP + gửi 1 mail thử (bỏ qua nếu MAIL_DRY_RUN)
  const handleTestSmtp = async () => {
    setSmtpTesting(true);
    try {
      const res = await testMySmtp(smtpInfo.smtp_user || undefined);
      message.success(res.message || 'Cấu hình SMTP đang hoạt động');
    } catch (err) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      message.error(msg || 'Gửi thử thất bại — kiểm tra lại Gmail/App Password');
    } finally {
      setSmtpTesting(false);
    }
  };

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
      key: 'smtp',
      label: <span><MailOutlined /> Email gửi cá nhân (SMTP)</span>,
      children: (
        <div style={{ maxWidth: 560 }}>
          {smtpInfo.gmail_api_connected && (
            <Alert
              type="success"
              showIcon
              style={{ marginBottom: 14 }}
              message={`Đang ưu tiên gửi mail bằng Gmail API (HTTPS 443): ${smtpInfo.gmail_api_email}`}
              description="Tài khoản này đã kết nối Google OAuth nên hệ thống tự ưu tiên gửi email qua Gmail REST API (hoạt động ổn định cả trên Render Free, không cần App Password). Cấu hình SMTP bên dưới đóng vai trò dự phòng (Fallback) khi chạy Local / VPS."
            />
          )}
          <Alert
            type={smtpInfo.smtp_user && smtpInfo.has_smtp_pass ? 'success' : 'info'}
            showIcon
            style={{ marginBottom: 16 }}
            message={
              smtpInfo.smtp_user && smtpInfo.has_smtp_pass
                ? `SMTP dự phòng (App Password): ${smtpInfo.smtp_user}`
                : `SMTP mặc định của hệ thống${smtpInfo.fallback_email ? ` (${smtpInfo.fallback_email})` : ' (chưa cấu hình)'}`
            }
            description="Nếu chạy trên Render Free (bị chặn cổng SMTP 587/465), hãy qua tab 'Google (Calendar & Gmail)' bấm Kết nối Google 1 lần để gửi mail qua Gmail API (HTTPS 443). Ở máy Local/VPS vẫn dùng được SMTP cá nhân bình thường."
          />
          <Form form={smtpForm} layout="vertical" onFinish={handleSaveSmtp}>
            <Form.Item
              name="smtp_user"
              label="Địa chỉ Gmail gửi đi"
              rules={[
                { required: true, message: 'Nhập địa chỉ Gmail' },
                { type: 'email', message: 'Email không hợp lệ' },
              ]}
            >
              <Input placeholder="vd: trolyctsv.a@gmail.com" />
            </Form.Item>
            <Form.Item
              name="smtp_pass"
              label={
                smtpInfo.has_smtp_pass
                  ? 'Mật khẩu ứng dụng (App Password — bỏ trống nếu giữ nguyên)'
                  : 'Mật khẩu ứng dụng (App Password Google)'
              }
              rules={smtpInfo.has_smtp_pass ? [] : [{ required: true, message: 'Nhập Mật khẩu ứng dụng Google' }]}
            >
              <Input.Password
                placeholder={smtpInfo.has_smtp_pass ? 'Đã lưu — nhập mới nếu muốn thay đổi' : '16 ký tự App Password'}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item name="smtp_from" label="Tên hiển thị khi gửi (không bắt buộc)">
              <Input placeholder="vd: Trợ lý CTSV - Nguyễn Văn A" />
            </Form.Item>
            <Space wrap>
              <Button type="primary" htmlType="submit" loading={smtpSaving}>
                Lưu cấu hình email
              </Button>
              <Button
                onClick={handleTestSmtp}
                loading={smtpTesting}
                disabled={!smtpInfo.gmail_api_connected && !smtpInfo.smtp_user && !smtpInfo.fallback_email}
                title="Kiểm tra gửi thử qua Gmail API (ưu tiên) hoặc SMTP đã lưu"
              >
                Gửi thử
              </Button>
              {smtpInfo.smtp_user && (
                <Popconfirm
                  title="Xóa cấu hình Gmail cá nhân và dùng lại email mặc định của hệ thống?"
                  onConfirm={handleClearSmtp}
                >
                  <Button danger loading={smtpSaving}>Dùng mặc định hệ thống</Button>
                </Popconfirm>
              )}
            </Space>
          </Form>
        </div>
      ),
    },
    {
      key: 'calendar',
      label: <span><CalendarOutlined /> Google (Calendar &amp; Gmail)</span>,
      children: (
        <div style={{ maxWidth: 620 }}>
          {!gcalInfo.configured ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message="Backend chưa cấu hình Google OAuth 2.0"
              description={
                <div>
                  <div>Để bật kết nối Google (Calendar + Gmail API), cần điền <code>GOOGLE_CLIENT_ID</code> và <code>GOOGLE_CLIENT_SECRET</code> trong <code>backend/.env</code> (lấy miễn phí từ Google Cloud Console).</div>
                  {gcalInfo.redirect_uri && (
                    <div style={{ marginTop: 6 }}>
                      Authorized Redirect URI cần khai báo: <code>{gcalInfo.redirect_uri}</code>
                    </div>
                  )}
                </div>
              }
            />
          ) : (
            <Alert
              type={gcalInfo.connected ? 'success' : 'info'}
              showIcon
              style={{ marginBottom: 16 }}
              message={
                gcalInfo.connected
                  ? `Đã kết nối Google: ${gcalInfo.google_email || 'Tài khoản Google'}`
                  : 'Chưa kết nối tài khoản Google'
              }
              description={
                gcalInfo.connected
                  ? `Kết nối lúc ${gcalInfo.connected_at ? dayjs(gcalInfo.connected_at).format('DD/MM/YYYY HH:mm') : '—'} • Đang đồng bộ ${gcalInfo.synced_count} công việc lên lịch điện thoại và ưu tiên gửi email công việc qua Gmail API (HTTPS 443, không cần App Password).`
                  : 'Kết nối tài khoản Google 1 lần để vừa nhận thông báo đẩy hạn chót trên điện thoại (Google Calendar), vừa gửi email công việc & nhắc hạn bằng Gmail API qua HTTPS 443 (chạy ổn định trên Render Free).'
              }
            />
          )}

          <Space wrap style={{ marginBottom: 20 }}>
            {!gcalInfo.connected ? (
              <Button
                type="primary"
                icon={<LinkOutlined />}
                loading={gcalLoading}
                disabled={!gcalInfo.configured}
                onClick={handleConnectGcal}
              >
                Kết nối Google (Calendar &amp; Gmail)
              </Button>
            ) : (
              <>
                <Button
                  type="primary"
                  icon={<SyncOutlined />}
                  loading={gcalSyncing}
                  onClick={handleSyncAllGcal}
                >
                  Đồng bộ lịch ngay
                </Button>
                <Button
                  onClick={handleTestSmtp}
                  loading={smtpTesting}
                >
                  Gửi mail thử (Gmail API)
                </Button>
                <Button
                  icon={<LinkOutlined />}
                  loading={gcalLoading}
                  onClick={handleConnectGcal}
                >
                  Kết nối lại / Đổi Gmail
                </Button>
                <Popconfirm
                  title="Ngắt kết nối Google Calendar? Các sự kiện đã tạo trên lịch của bạn vẫn được giữ nguyên."
                  onConfirm={handleDisconnectGcal}
                >
                  <Button danger icon={<DisconnectOutlined />} loading={gcalLoading}>
                    Ngắt kết nối
                  </Button>
                </Popconfirm>
              </>
            )}
          </Space>

          <Card size="small" title="Quy tắc đồng bộ & thông báo trên điện thoại" style={{ marginBottom: 16 }}>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
              <li><strong>Chỉ đồng bộ:</strong> Công việc ở trạng thái <Tag color="blue">Đã gửi</Tag> có hạn chót (bỏ qua <strong>Nháp</strong> và thông báo không có deadline).</li>
              <li><strong>Tự động cập nhật:</strong> Sửa hạn chót/tiêu đề → cập nhật tức thì; đánh dấu <Tag color="green">Kết thúc</Tag> → đổi thành <code>[Đã xong]</code> &amp; tắt chuông; xóa việc → tự xóa sự kiện trên lịch.</li>
              <li><strong>Giới hạn Google Calendar:</strong> Tối đa <strong>5 lần nhắc</strong> cho mỗi mức ưu tiên, nhắc sớm nhất là <strong>28 ngày</strong> (hoặc <strong>672 giờ</strong>) trước hạn.</li>
            </ul>
          </Card>

          <Card
            size="small"
            title={
              <Space size={8}>
                <span>Tùy chỉnh mốc nhắc trên điện thoại theo mức ưu tiên</span>
                <Tag color={hasCustomRules ? 'processing' : 'default'}>
                  {hasCustomRules ? 'Tùy chỉnh' : 'Mặc định'}
                </Tag>
              </Space>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {PRIORITY_RULE_META.map(({ key, label, tagColor, colorDesc }) => {
                const list = reminderRules[key] || [];
                return (
                  <div
                    key={key}
                    style={{
                      border: '1px solid var(--ant-color-border-secondary, #f0f0f0)',
                      borderRadius: 8,
                      padding: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                      <Space size={8}>
                        <Tag color={tagColor} style={{ margin: 0 }}>{label}</Tag>
                        <Text type="secondary" style={{ fontSize: 12 }}>{colorDesc} • {list.length} / {MAX_CALENDAR_REMINDERS} lần nhắc</Text>
                      </Space>
                      <Button
                        size="small"
                        icon={<PlusOutlined />}
                        disabled={list.length >= MAX_CALENDAR_REMINDERS}
                        onClick={() => addRuleItem(key)}
                      >
                        Thêm mốc nhắc
                      </Button>
                    </div>
                    {list.length === 0 ? (
                      <Text type="secondary" style={{ fontSize: 12, fontStyle: 'italic' }}>
                        Không đổ chuông (chỉ hiện sự kiện trên lịch)
                      </Text>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {list.map((item, idx) => (
                          <Space key={`${key}-${idx}`} size={8} wrap>
                            <Text style={{ fontSize: 13 }}>Nhắc trước</Text>
                            <InputNumber
                              min={1}
                              max={item.unit === 'days' ? 28 : 672}
                              precision={0}
                              value={item.value}
                              style={{ width: 90 }}
                              onChange={(v) => updateRuleItem(key, idx, { value: Number(v || 1) })}
                            />
                            <Select<CalendarReminderUnit>
                              value={item.unit}
                              style={{ width: 95 }}
                              onChange={(u) => updateRuleItem(key, idx, { unit: u })}
                              options={[
                                { value: 'days', label: 'Ngày' },
                                { value: 'hours', label: 'Giờ' },
                              ]}
                            />
                            <Button
                              type="text"
                              danger
                              size="small"
                              icon={<DeleteOutlined />}
                              title="Xóa mốc nhắc này"
                              onClick={() => removeRuleItem(key, idx)}
                            />
                          </Space>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <Space wrap>
                <Button type="primary" loading={rulesSaving} onClick={handleSaveReminderRules}>
                  Lưu cấu hình nhắc hạn
                </Button>
                <Popconfirm
                  title="Khôi phục toàn bộ mốc nhắc về mặc định (Cao: 3 ngày/1 ngày/2 giờ, Bình thường: 1 ngày/2 giờ, Thấp: 1 ngày)?"
                  onConfirm={handleResetReminderRules}
                >
                  <Button loading={rulesSaving}>Khôi phục mặc định</Button>
                </Popconfirm>
              </Space>
            </div>
          </Card>
        </div>
      ),
    },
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
                        <strong>Quản trị viên (admin):</strong> Toàn quyền nghiệp vụ giống Trợ lý CTSV và <strong>độc quyền quản lý tạo, sửa, xóa tài khoản</strong>.
                      </div>
                      <div>
                        <strong>Trợ lý CTSV (staff):</strong> Toàn quyền nghiệp vụ hằng ngày (soạn/gửi mail bằng SMTP cá nhân hoặc hệ thống, sửa danh bạ người nhận &amp; CC, quản lý SV/Lớp/GVCN, đồng bộ eOffice/DLU, xem hồ sơ &amp; báo cáo). <strong>Mỗi tài khoản có danh sách công việc riêng biệt</strong>, đồng bộ eOffice độc lập.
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
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setSearchParams({ tab: k }, { replace: true })}
          items={tabItems}
        />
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
