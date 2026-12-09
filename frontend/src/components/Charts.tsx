import React, { useMemo } from 'react';
import { Card, Row, Col, Empty } from 'antd';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, Legend, PieChart, Pie, Cell,
  ResponsiveContainer, CartesianGrid,
} from 'recharts';

interface Task {
  id: number;
  title: string;
  deadline: string;
  priority: string;
  status: string;
  [key: string]: unknown;
}

interface MonthCount {
  name: string;
  yearMonthKey: number;
  'Kết thúc': number;
  'Đã gửi': number;
  'Nháp': number;
}

interface ChartsProps {
  tasks?: Task[];
}

const STATUS_COLORS: Record<string, string> = {
  'Kết thúc': '#52c41a',
  'Đã gửi': '#1677ff',
  'Nháp': '#faad14',
};

const Charts: React.FC<ChartsProps> = ({ tasks = [] }) => {
  const pieChartData = useMemo(() => {
    if (!tasks || tasks.length === 0) return [];
    const statusCounts = tasks.reduce((acc: Record<string, number>, task) => {
      const status = task.status || 'Chưa xác định';
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, {});
    return Object.keys(statusCounts).map(key => ({
      name: key,
      value: statusCounts[key],
    }));
  }, [tasks]);

  const barChartData = useMemo(() => {
    if (!tasks || tasks.length === 0) return [];
    const monthCounts = tasks.reduce((acc: Record<string, MonthCount>, task) => {
      if (!task.deadline) return acc;
      const date = new Date(task.deadline);
      if (Number.isNaN(date.getTime())) return acc;
      const monthYear = `T${date.getMonth() + 1}/${date.getFullYear()}`;
      if (!acc[monthYear]) {
        acc[monthYear] = {
          name: monthYear,
          yearMonthKey: date.getFullYear() * 100 + (date.getMonth() + 1),
          'Kết thúc': 0, 'Đã gửi': 0, 'Nháp': 0,
        };
      }
      if (task.status === 'Kết thúc') acc[monthYear]['Kết thúc'] += 1;
      else if (task.status === 'Đã gửi') acc[monthYear]['Đã gửi'] += 1;
      else acc[monthYear]['Nháp'] += 1;
      return acc;
    }, {});
    return Object.values(monthCounts).sort((a, b) => a.yearMonthKey - b.yearMonthKey);
  }, [tasks]);

  return (
    <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
      <Col xs={24} lg={15}>
        <Card title="Tiến độ công việc theo tháng" style={{ borderRadius: 12, height: '100%' }}>
          {barChartData.length === 0 ? (
            <Empty description="Chưa có dữ liệu công việc có thời hạn" style={{ padding: '48px 0' }} />
          ) : (
            <ResponsiveContainer width="100%" height={290}>
              <BarChart data={barChartData} barSize={28}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Kết thúc" stackId="a" fill="#52c41a" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Đã gửi" stackId="a" fill="#1677ff" radius={[0, 0, 0, 0]} />
                <Bar dataKey="Nháp" stackId="a" fill="#faad14" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Card>
      </Col>

      <Col xs={24} lg={9}>
        <Card title="Cơ cấu trạng thái" style={{ borderRadius: 12, height: '100%' }}>
          {pieChartData.length === 0 ? (
            <Empty description="Chưa có công việc nào" style={{ padding: '48px 0' }} />
          ) : (
            <ResponsiveContainer width="100%" height={290}>
              <PieChart>
                <Pie
                  data={pieChartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={86}
                  paddingAngle={3}
                  label
                >
                  {pieChartData.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={STATUS_COLORS[entry.name] || ['#1677ff', '#52c41a', '#faad14', '#f5222d'][index % 4]}
                    />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </Card>
      </Col>
    </Row>
  );
};

export default Charts;
