import React, { useEffect, useState } from 'react';
import { Card, Col, Empty, Row, Spin, Statistic, Table, Tag, Typography } from 'antd';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip as ReTooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell,
} from 'recharts';
import dayjs from 'dayjs';
import { getDashboardOverview } from '../services/api';
import { sessionStatusColor } from '../types';

interface OverviewTotals {
  total_students?: number;
  total_activities?: number;
  completed_activities?: number;
  active_sessions?: number;
  total_registrations?: number;
  total_participated?: number;
  total_absent?: number;
  total_cancelled?: number;
  participating_students?: number;
  completion_rate?: number;
}

interface CategoryRow {
  id: number;
  name: string;
  color?: string | null;
  activities: number;
  registered: number;
  participated: number;
}

interface MonthlyRow {
  month: string;
  registered: number;
  participated: number;
}

interface TopActivityRow {
  id: number;
  name: string;
  category_name?: string | null;
  registered: number;
  participated: number;
}

interface UpcomingSession {
  id: number;
  name: string;
  activity_id: number;
  activity_name: string;
  start_time?: string | null;
  registration_end?: string | null;
  status: string;
}

interface OverviewData {
  totals: OverviewTotals;
  by_category: CategoryRow[];
  monthly: MonthlyRow[];
  top_activities: TopActivityRow[];
  upcoming_sessions: UpcomingSession[];
}

const cardStyle: React.CSSProperties = {
  borderRadius: 12,
  boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
};

const ActivityOverview: React.FC = () => {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDashboardOverview()
      .then(res => { if (res.success) setData(res.data); })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div style={{ textAlign: 'center', padding: 40 }}><Spin size="large" /></div>;
  }
  if (!data) return null;

  const t = data.totals || {};
  const kpis = [
    { label: 'Sinh viên', value: t.total_students ?? 0, color: '#237804' },
    { label: 'Hoạt động', value: t.total_activities ?? 0, color: '#1677ff' },
    { label: 'Đợt đang mở', value: t.active_sessions ?? 0, color: '#fa8c16' },
    { label: 'Lượt đăng ký', value: t.total_registrations ?? 0, color: '#13c2c2' },
    { label: 'Đã tham gia', value: t.total_participated ?? 0, color: '#52c41a' },
    { label: 'Tỷ lệ hoàn thành', value: `${t.completion_rate ?? 0}%`, color: '#722ed1' },
  ];

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>Điều hành hoạt động</h2>
        <Typography.Text type="secondary">
          {t.participating_students ?? 0} sinh viên đã tham gia · {t.completed_activities ?? 0} hoạt động đã kết thúc
        </Typography.Text>
      </div>

      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        {kpis.map(item => (
          <Col key={item.label} xs={12} sm={8} md={4}>
            <Card size="small" style={cardStyle}>
              <Statistic title={item.label} value={item.value} valueStyle={{ color: item.color, fontWeight: 700 }} />
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={16}>
          <Card size="small" title="Lượt đăng ký / tham gia theo tháng" style={cardStyle}>
            {data.monthly.length === 0 ? (
              <Empty description="Chưa có dữ liệu đợt tổ chức" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={data.monthly}>
                  <XAxis dataKey="month" tickFormatter={(v: string) => dayjs(`${v}-01`).format('MM/YYYY')} />
                  <YAxis allowDecimals={false} />
                  <ReTooltip labelFormatter={(v) => dayjs(`${v}-01`).format('MM/YYYY')} />
                  <Legend />
                  <Bar dataKey="registered" name="Đăng ký" fill="#1677ff" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="participated" name="Đã tham gia" fill="#52c41a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={8}>
          <Card size="small" title="Cơ cấu theo danh mục" style={cardStyle}>
            {data.by_category.length === 0 ? (
              <Empty description="Chưa có danh mục" />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <PieChart>
                  <Pie
                    data={data.by_category}
                    dataKey="registered"
                    nameKey="name"
                    cx="50%" cy="50%"
                    innerRadius={55} outerRadius={85}
                    label={(entry: { name?: string; registered?: number }) => `${entry.name || ''}: ${entry.registered ?? 0}`}
                  >
                    {data.by_category.map((entry, index) => (
                      <Cell key={entry.id} fill={entry.color || ['#237804', '#1677ff', '#fa8c16', '#722ed1', '#13c2c2', '#eb2f96'][index % 6]} />
                    ))}
                  </Pie>
                  <ReTooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} lg={14}>
          <Card size="small" title="Hoạt động có nhiều lượt tham gia" style={cardStyle}>
            <Table
              size="small"
              rowKey="id"
              pagination={false}
              dataSource={data.top_activities}
              locale={{ emptyText: 'Chưa có lượt tham gia' }}
              columns={[
                { title: 'Hoạt động', dataIndex: 'name' },
                { title: 'Danh mục', dataIndex: 'category_name', width: 150, render: (v: string) => v || '—' },
                { title: 'Đăng ký', dataIndex: 'registered', width: 90 },
                {
                  title: 'Tham gia', dataIndex: 'participated', width: 100,
                  render: (v: number, r: TopActivityRow) => (
                    <span>
                      <strong style={{ color: '#52c41a' }}>{v}</strong>
                      <span style={{ color: '#8c8c8c', fontSize: 12 }}>
                        {' '}({r.registered > 0 ? Math.round((v / r.registered) * 100) : 0}%)
                      </span>
                    </span>
                  ),
                },
              ]}
            />
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card size="small" title="Đợt sắp diễn ra / còn đăng ký" style={cardStyle}>
            {data.upcoming_sessions.length === 0 ? (
              <Empty description="Không có đợt sắp tới" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.upcoming_sessions.map(s => (
                  <div key={s.id} style={{ borderBottom: '1px solid var(--surface-border)', paddingBottom: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ color: '#237804' }}>{s.name}</strong>
                      <Tag color={sessionStatusColor(s.status)}>{s.status}</Tag>
                    </div>
                    <div style={{ color: '#8c8c8c', fontSize: 12 }}>
                      {s.activity_name} · {s.start_time ? dayjs(s.start_time).format('DD/MM/YYYY HH:mm') : 'Chưa có lịch'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default ActivityOverview;
