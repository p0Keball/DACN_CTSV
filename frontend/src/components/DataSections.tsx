import React, { useMemo, useState } from 'react';
import { Tag, Popover, Button, List, Typography } from 'antd';
import { LeftOutlined, RightOutlined, PushpinFilled, PushpinOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';

interface TaskItem {
  id: number;
  title: string;
  deadline: string;
  priority: string;
  status: string;
  [key: string]: unknown;
}

interface DataSectionsProps {
  tasks?: TaskItem[];
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const toDayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const fmtDate = (y: number, m: number, d: number) =>
  `${String(d).padStart(2, '0')}/${String(m + 1).padStart(2, '0')}/${y}`;
const fmtTime = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
};

const priorityColor = (p: string) =>
  p === 'Cao' ? 'red' : p === 'Bình thường' ? 'orange' : 'green';
const statusColor = (s: string) =>
  s === 'Kết thúc' ? 'success' : s === 'Đã gửi' ? 'processing' : 'default';

// Khối "Công việc gần đây": 2 cột — trái là lịch tháng này,
// di chuột / bấm vào ô ngày thì cột phải hiện công việc của ngày đó.
const DataSections: React.FC<DataSectionsProps> = ({ tasks = [] }) => {
  const navigate = useNavigate();
  const today = new Date();
  // Bấm tên công việc → sang tab Công việc và mở Drawer chi tiết
  const openTaskDetail = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    navigate(`/cong-viec?taskId=${id}`);
  };
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [active, setActive] = useState({ y: today.getFullYear(), m: today.getMonth(), d: today.getDate() });
  // Ghim ngày: khi đã ghim, di chuột sang ngày khác không làm đổi danh sách bên dưới
  const [pinned, setPinned] = useState(false);

  // Gom công việc theo ngày deadline
  const tasksByDay = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    tasks.forEach((t) => {
      if (!t.deadline) return;
      const d = new Date(t.deadline);
      if (Number.isNaN(d.getTime())) return;
      const k = toDayKey(d);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    });
    map.forEach((list) =>
      list.sort((a, b) => +new Date(a.deadline) - +new Date(b.deadline))
    );
    return map;
  }, [tasks]);

  // Ô lưới lịch (null = ô trống đầu/cuối tháng), tuần bắt đầu T2
  const cells = useMemo(() => {
    const offset = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    const arr: (number | null)[] = [
      ...Array<number | null>(offset).fill(null),
      ...Array.from({ length: days }, (_, i) => i + 1),
    ];
    while (arr.length % 7 !== 0) arr.push(null);
    return arr;
  }, [viewYear, viewMonth]);

  const shift = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setPinned(false); // sang tháng khác thì bỏ ghim để hover xem ngày bình thường
  };
  const goToday = () => {
    const n = new Date();
    setViewYear(n.getFullYear());
    setViewMonth(n.getMonth());
    setActive({ y: n.getFullYear(), m: n.getMonth(), d: n.getDate() });
    setPinned(false);
  };

  // Bấm 1 ngày = ghim ngày đó; bấm lại đúng ngày đang ghim = bỏ ghim
  const togglePin = (y: number, m: number, d: number) => {
    if (pinned && active.y === y && active.m === m && active.d === d) {
      setPinned(false);
      return;
    }
    setActive({ y, m, d });
    setPinned(true);
  };

  const activeKey = `${active.y}-${active.m}-${active.d}`;
  const activeTasks = tasksByDay.get(activeKey) ?? [];

  const dayPopover = (day: number) => {
    const list = tasksByDay.get(`${viewYear}-${viewMonth}-${day}`) ?? [];
    if (list.length === 0) return <span style={{ color: '#999' }}>Không có công việc nào</span>;
    return (
      <List
        size="small"
        style={{ maxWidth: 280 }}
        dataSource={list}
        renderItem={(t) => (
          <List.Item key={t.id} style={{ padding: '4px 0' }}>
            <div>
              <Typography.Link onClick={(e) => openTaskDetail(e, t.id)} title="Xem chi tiết công việc">
                {t.title}
              </Typography.Link>
              <div style={{ marginTop: 2 }}>
                <Tag color={priorityColor(t.priority)}>{t.priority || '—'}</Tag>
                <Tag color={statusColor(t.status)}>{t.status || '—'}</Tag>
                <span style={{ color: '#888', fontSize: 12 }}>{fmtTime(t.deadline)}</span>
              </div>
            </div>
          </List.Item>
        )}
      />
    );
  };

  return (
    <div style={{ background: 'var(--surface-card)', padding: '24px', borderRadius: '12px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
      <h3 style={{ marginBottom: '20px' }}>Công việc gần đây</h3>
      <div>
        {/* BÊN TRÊN: lịch tháng này (full width cột trái) */}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
            <strong>Lịch tháng {viewMonth + 1}/{viewYear}</strong>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <Button size="small" icon={<LeftOutlined />} onClick={() => shift(-1)} />
              <Button size="small" onClick={goToday}>Hôm nay</Button>
              <Button size="small" icon={<RightOutlined />} onClick={() => shift(1)} />
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
            {WEEKDAYS.map((w) => (
              <div key={w} style={{ textAlign: 'center', color: '#8c8c8c', fontSize: 12, fontWeight: 600, padding: '4px 0' }}>
                {w}
              </div>
            ))}
            {cells.map((day, i) => {
              if (day === null) return <div key={i} />;
              const list = tasksByDay.get(`${viewYear}-${viewMonth}-${day}`) ?? [];
              const isToday =
                today.getFullYear() === viewYear && today.getMonth() === viewMonth && today.getDate() === day;
              const isActive = active.y === viewYear && active.m === viewMonth && active.d === day;
              const isPinned = pinned && isActive;
              return (
                <Popover
                  key={i}
                  title={`${fmtDate(viewYear, viewMonth, day)} (${list.length} việc)`}
                  content={dayPopover(day)}
                  trigger="hover"
                  mouseEnterDelay={0.3}
                >
                  <div
                    onMouseEnter={() => { if (!pinned) setActive({ y: viewYear, m: viewMonth, d: day }); }}
                    onClick={() => togglePin(viewYear, viewMonth, day)}
                    title={isPinned ? 'Đang ghim — bấm lần nữa để bỏ ghim' : 'Bấm để ghim ngày này'}
                    style={{
                      minHeight: 64,
                      minWidth: 0, // khóa ô không dãn theo chữ dài (lưới 7 cột cố định)
                      overflow: 'hidden',
                      border: isActive ? '2px solid #237804' : '1px solid var(--surface-border)',
                      borderRadius: 8,
                      padding: 4,
                      cursor: 'pointer',
                      background: isToday ? 'var(--surface-tint)' : 'var(--surface-card)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: isToday || isActive ? 700 : 400, color: isToday ? '#237804' : 'inherit' }}>
                      {day}
                      {isPinned && <PushpinFilled style={{ fontSize: 10, color: '#237804' }} />}
                    </div>
                    <div style={{ display: 'flex', gap: 3, marginTop: 2, flexWrap: 'wrap' }}>
                      {list.slice(0, 3).map((t) => (
                        <span
                          key={t.id}
                          title={t.title}
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            display: 'inline-block',
                            background: t.priority === 'Cao' ? '#f5222d' : t.priority === 'Trung bình' ? '#faad14' : '#52c41a',
                          }}
                        />
                      ))}
                    </div>
                    {list.length > 0 && (
                      <Typography.Link
                        ellipsis
                        onClick={(e) => openTaskDetail(e, list[0].id)}
                        title={`${list[0].title} — xem chi tiết`}
                        style={{ fontSize: 10, maxWidth: '100%' }}
                      >
                        {list[0].title}
                      </Typography.Link>
                    )}
                    {list.length > 1 && <div style={{ fontSize: 10, color: '#8c8c8c' }}>+{list.length - 1} nữa</div>}
                  </div>
                </Popover>
              );
            })}
          </div>
          <div style={{ color: '#999', fontSize: 12, marginTop: 8 }}>
            Di chuột qua ngày để xem nhanh — bấm để <strong>ghim</strong> ngày, bấm lại lần nữa để bỏ ghim.
          </div>
        </div>

        {/* BÊN DƯỚI: công việc của ngày đang trỏ tới (hoặc ngày đã ghim) */}
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--surface-border)' }}>
          <h4 style={{ marginBottom: 12, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span>Công việc ngày {fmtDate(active.y, active.m, active.d)}</span>
            <Tag style={{ margin: 0 }}>{activeTasks.length} việc</Tag>
            {pinned && <Tag color="green" icon={<PushpinFilled />} style={{ margin: 0 }}>Đã ghim</Tag>}
            {pinned && (
              <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setPinned(false)}>
                <PushpinOutlined /> Bỏ ghim
              </Button>
            )}
          </h4>
          {activeTasks.length === 0 ? (
            <div style={{ color: '#999', fontSize: 13, padding: '10px 0' }}>Ngày này chưa có công việc nào</div>
          ) : (
            <List
              dataSource={activeTasks}
              renderItem={(t) => (
                <List.Item key={t.id}>
                  <div style={{ width: '100%' }}>
                    <Typography.Link onClick={(e) => openTaskDetail(e, t.id)} title="Xem chi tiết công việc" style={{ fontWeight: 600 }}>
                      {t.title}
                    </Typography.Link>
                    <div style={{ marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Tag color={priorityColor(t.priority)}>{t.priority || '—'}</Tag>
                      <Tag color={statusColor(t.status)}>{t.status || '—'}</Tag>
                      <span style={{ color: '#888', fontSize: 12 }}>Hạn: {fmtTime(t.deadline)}</span>
                    </div>
                  </div>
                </List.Item>
              )}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default DataSections;
