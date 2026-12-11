import React, { useMemo } from 'react';
import { Card, Progress, Row, Col } from 'antd';

interface Task {
  id: number;
  title: string;
  deadline: string;
  priority: string;
  status: string;
  [key: string]: unknown;
}

interface MonthlyReportProps {
  tasks?: Task[];
}

const MonthlyReport: React.FC<MonthlyReportProps> = ({ tasks = [] }) => {
  const now = useMemo(() => new Date(), []);
  const monthLabel = `Tháng ${now.getMonth() + 1}/${now.getFullYear()}`;

  const stats = useMemo(() => {
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const tasksThisMonth = tasks.filter(task => {
      if (!task.deadline) return false;
      const d = new Date(task.deadline);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });

    const total = tasksThisMonth.length;
    const completed = tasksThisMonth.filter(t => t.status === 'Kết thúc').length;
    const processing = tasksThisMonth.filter(t => t.status === 'Đã gửi').length;
    const draft = tasksThisMonth.filter(t => t.status === 'Nháp').length;
    const highPriority = tasksThisMonth.filter(t => t.priority === 'Cao').length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    return { total, completed, processing, draft, highPriority, completionRate };
  }, [tasks, now]);

  const items = [
    { label: 'Tổng công việc', value: stats.total, color: '#262626' },
    { label: 'Kết thúc', value: stats.completed, color: '#237804' },
    { label: 'Đã gửi', value: stats.processing, color: '#1677ff' },
    { label: 'Bản nháp', value: stats.draft, color: '#8c8c8c' },
    { label: 'Ưu tiên cao', value: stats.highPriority, color: '#cf1322' },
  ];

  return (
    <Card
      title={`Thống kê nhanh ${monthLabel}`}
      style={{ marginTop: 20, borderRadius: 12 }}
      extra={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 200 }}>
          <span style={{ fontSize: 12, color: '#8c8c8c', whiteSpace: 'nowrap' }}>Tỷ lệ hoàn thành:</span>
          <Progress
            percent={stats.completionRate}
            size="small"
            strokeColor="#237804"
            style={{ margin: 0, width: 120 }}
          />
        </div>
      }
    >
      <Row gutter={[12, 12]}>
        {items.map((item) => (
          <Col key={item.label} xs={12} sm={8} md={4} flex="1">
            <div
              style={{
                background: 'var(--surface-alt)',
                padding: '14px 16px',
                borderRadius: 10,
                border: '1px solid var(--surface-border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <span style={{ color: '#8c8c8c', fontSize: 13 }}>{item.label}</span>
              <span style={{ fontSize: 24, fontWeight: 700, color: item.color }}>{item.value}</span>
            </div>
          </Col>
        ))}
      </Row>
    </Card>
  );
};

export default MonthlyReport;
