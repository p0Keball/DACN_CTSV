import React, { useState, useEffect, useMemo } from 'react';
import { Badge, Popover, Button, Tag, Empty, Typography, message } from 'antd';
import {
  BellOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CheckOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { getTasks } from '../services/api';
import type { Task } from '../types';

const { Text } = Typography;

type NotifKind = 'upcoming' | 'finished';

interface Notif {
  id: string;
  taskId: number;
  kind: NotifKind;
  title: string;
  deadline?: string;
  createdAt?: string;
  priority?: string;
  status?: string;
}

// ID đã đọc lưu ở trình duyệt (thông báo suy ra từ công việc nên không cần bảng DB).
const READ_KEY = 'ctsv_read_notifs';

const loadReadIds = (): Set<string> => {
  try {
    const raw = localStorage.getItem(READ_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
};

const KIND_META: Record<NotifKind, { label: string; color: string; icon: React.ReactNode }> = {
  upcoming: { label: 'Sắp đến hạn', color: 'orange', icon: <ClockCircleOutlined /> },
  finished: { label: 'Kết thúc', color: 'green', icon: <CheckCircleOutlined /> },
};

// Chuông thông báo công việc: chỉ báo việc sắp đến hạn (≤3 ngày) và việc đã Kết thúc khi qua deadline.
// Không báo các việc mới tạo (Nháp / Đã gửi thông thường); việc 'Đã gửi' qua deadline đã được backend tự chuyển 'Kết thúc'.
const NotificationBell: React.FC = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(loadReadIds);
  const [tab, setTab] = useState<'all' | 'unread'>('all');

  const persist = (ids: Set<string>) => {
    setReadIds(ids);
    try { localStorage.setItem(READ_KEY, JSON.stringify([...ids])); } catch { /* bỏ qua */ }
  };

  const reload = () => {
    getTasks()
      .then(res => { if (res.success) setTasks(res.data); })
      .catch(() => { message.error('Không tải được thông báo'); });
  };

  useEffect(() => { reload(); }, []);

  const handleOpenChange = (v: boolean) => {
    setOpen(v);
    if (v) reload();
  };

  const notifs = useMemo<Notif[]>(() => {
    const now = dayjs();
    const list: Notif[] = [];
    for (const t of tasks) {
      const dl = t.deadline ? dayjs(t.deadline) : null;
      if (!dl || !dl.isValid()) continue;
      const created = (t as Task & { created_at?: string }).created_at;

      if (t.status === 'Đã gửi' && !dl.isBefore(now) && !dl.isAfter(now.add(3, 'day'))) {
        list.push({
          id: `upcoming-${t.id}`,
          taskId: t.id,
          kind: 'upcoming',
          title: t.title,
          deadline: t.deadline,
          createdAt: created,
          priority: t.priority,
          status: t.status,
        });
      } else if (t.status === 'Kết thúc' && dl.isBefore(now)) {
        list.push({
          id: `finished-${t.id}`,
          taskId: t.id,
          kind: 'finished',
          title: t.title,
          deadline: t.deadline,
          createdAt: created,
          priority: t.priority,
          status: t.status,
        });
      }
    }
    return list
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'upcoming' ? -1 : 1;
        const ta = a.deadline ? dayjs(a.deadline).valueOf() : 0;
        const tb = b.deadline ? dayjs(b.deadline).valueOf() : 0;
        // Sắp đến hạn: gần nhất lên trước; Kết thúc (qua deadline): mới qua hạn nhất lên trước
        return a.kind === 'upcoming' ? ta - tb : tb - ta;
      })
      .slice(0, 30);
  }, [tasks]);

  const unreadCount = notifs.filter(n => !readIds.has(n.id)).length;
  const shown = tab === 'unread' ? notifs.filter(n => !readIds.has(n.id)) : notifs;

  const markAllRead = () => persist(new Set([...readIds, ...notifs.map(n => n.id)]));

  const openTask = (n: Notif) => {
    if (!readIds.has(n.id)) persist(new Set([...readIds, n.id]));
    setOpen(false);
    // Deep-link bằng taskId: Tasks.tsx tự mở Drawer chi tiết (bấm lại từ chuông vẫn mở được),
    // trước đây dùng ?search=<tên> chỉ lọc bảng, không mở được chi tiết.
    navigate(`/cong-viec?taskId=${n.taskId}`);
  };

  const panel = (
    <div style={{ width: 400, maxWidth: 'calc(100vw - 48px)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderBottom: '1px solid var(--surface-border)' }}>
        <Text strong style={{ fontSize: 15 }}>Thông báo công việc</Text>
        <Button type="link" size="small" icon={<CheckOutlined />} disabled={unreadCount === 0} onClick={markAllRead}>
          Đánh dấu tất cả đã đọc
        </Button>
      </div>
      <div style={{ display: 'flex', gap: 8, padding: '8px 16px 0' }}>
        <Button size="small" type={tab === 'all' ? 'primary' : 'text'} onClick={() => setTab('all')}>
          Tất cả ({notifs.length})
        </Button>
        <Button size="small" type={tab === 'unread' ? 'primary' : 'text'} onClick={() => setTab('unread')}>
          Chưa đọc ({unreadCount})
        </Button>
      </div>
      <div style={{ maxHeight: 420, overflowY: 'auto', padding: '8px 8px 12px' }}>
        {shown.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={tab === 'unread' ? 'Không còn thông báo chưa đọc' : 'Chưa có thông báo nào'} />
        ) : shown.map(n => {
          const unread = !readIds.has(n.id);
          const meta = KIND_META[n.kind];
          return (
            <div
              key={n.id}
              onClick={() => openTask(n)}
              style={{
                display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 8, cursor: 'pointer',
                background: unread ? 'var(--notif-unread)' : 'transparent',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = unread ? 'var(--notif-unread-hover)' : 'var(--notif-hover)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = unread ? 'var(--notif-unread)' : 'transparent'; }}
            >
              <span style={{ fontSize: 18, color: meta.color === 'green' ? '#52c41a' : '#fa8c16', marginTop: 2 }}>
                {meta.icon}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Tag color={meta.color} style={{ margin: 0 }}>{meta.label}</Tag>
                  {n.deadline && <Text type="secondary" style={{ fontSize: 12 }}>{dayjs(n.deadline).format('DD/MM HH:mm')}</Text>}
                </div>
                <div style={{ fontWeight: unread ? 600 : 400, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                  {n.title}
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {unread ? 'Chưa đọc' : 'Đã đọc'}{n.status ? ` • ${n.status}` : ''}
                  {n.createdAt ? ` • Tạo ${dayjs(n.createdAt).format('DD/MM/YYYY')}` : ''}
                </Text>
              </div>
              {unread && <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#1677ff', marginTop: 6, flexShrink: 0 }} />}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange} content={panel} trigger="click" placement="bottomRight" arrow={false}>
      <Badge count={unreadCount} size="small" offset={[-2, 2]}>
        <BellOutlined style={{ fontSize: '20px', cursor: 'pointer' }} />
      </Badge>
    </Popover>
  );
};

export default NotificationBell;
