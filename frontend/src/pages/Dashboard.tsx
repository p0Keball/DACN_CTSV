import React, { useEffect, useState, useMemo } from 'react';
import { Spin, Card, Button, Space, Row, Col, List, Tag, Empty, Typography } from 'antd';
import {
  PlusOutlined,
  InboxOutlined,
  BarChartOutlined,
  TeamOutlined,
  ClockCircleOutlined,
  FormOutlined,
  ArrowRightOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import StatisticCard from '../components/StatisticCard';
import DataSections from '../components/DataSections';
import MonthlyReport from '../components/MonthlyReport';
import { getTasks, getTaskStats } from '../services/api';

const { Title, Text } = Typography;

export interface Task {
  id: number;
  title: string;
  deadline: string;
  priority: string;
  status: string;
  [key: string]: unknown;
}

export interface TaskStats {
  processing?: number;
  pending?: number;
  completed?: number;
}

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<TaskStats | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const username = localStorage.getItem('ctsv_user') || 'Trợ lý CTSV';

  useEffect(() => {
    Promise.all([getTasks(), getTaskStats()])
      .then(([tasksRes, statsRes]) => {
        if (tasksRes.success) setTasks(tasksRes.data);
        if (statsRes.success) setStats(statsRes.data);
      })
      .catch((err: Error) => console.error('Lỗi kết nối Backend:', err.message))
      .finally(() => setLoading(false));
  }, []);

  const { drafts, upcoming } = useMemo(() => {
    const now = dayjs();
    const in3Days = now.add(3, 'day');

    const draftList = tasks.filter(t => t.status === 'Nháp');
    const upcomingList = tasks
      .filter(t => {
        if (t.status !== 'Đã gửi' || !t.deadline) return false;
        const d = dayjs(t.deadline);
        return d.isValid() && !d.isBefore(now) && !d.isAfter(in3Days);
      })
      .sort((a, b) => dayjs(a.deadline).valueOf() - dayjs(b.deadline).valueOf());

    return { drafts: draftList, upcoming: upcomingList };
  }, [tasks]);

  if (loading) {
    return (
      <div style={{ textAlign: 'center', padding: '60px' }}>
        <Spin size="large" description="Đang tải dữ liệu tổng quan..." />
      </div>
    );
  }

  return (
    <div>
      {/* Header chào mừng & thao tác nhanh */}
      <Card
        style={{
          marginBottom: 20,
          borderRadius: 12,
          background: 'linear-gradient(135deg, #237804 0%, #389e0d 100%)',
          border: 'none',
        }}
        styles={{ body: { padding: '20px 24px' } }}
      >
        <Row gutter={[16, 16]} align="middle" justify="space-between">
          <Col xs={24} md={13}>
            <Title level={4} style={{ color: '#fff', margin: 0 }}>
              Xin chào, {username}
            </Title>
            <Text style={{ color: 'rgba(255,255,255,0.88)', fontSize: 14, display: 'block', marginTop: 4 }}>
              Hôm nay ({dayjs().format('DD/MM/YYYY')}) — Bạn có{' '}
              <strong>{upcoming.length}</strong> việc sắp đến hạn trong 3 ngày và{' '}
              <strong>{drafts.length}</strong> bản nháp chưa gửi.
            </Text>
          </Col>
          <Col xs={24} md={11} style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Space wrap>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => navigate('/cong-viec/moi')}
                style={{ background: '#fff', color: '#237804', borderColor: '#fff', fontWeight: 600 }}
              >
                Soạn công việc
              </Button>
              <Button
                ghost
                icon={<InboxOutlined />}
                onClick={() => navigate('/eoffice')}
                style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.65)' }}
              >
                eOffice
              </Button>
              <Button
                ghost
                icon={<TeamOutlined />}
                onClick={() => navigate('/sinh-vien')}
                style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.65)' }}
              >
                Đào tạo
              </Button>
              <Button
                ghost
                icon={<BarChartOutlined />}
                onClick={() => navigate('/bao-cao')}
                style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.65)' }}
              >
                Báo cáo
              </Button>
            </Space>
          </Col>
        </Row>
      </Card>

      {/* 4 thẻ KPI chính */}
      <StatisticCard stats={stats} draftCount={drafts.length} />

      {/* Hàng trên: lịch công việc (2/3 bên trái) + Sắp đến hạn / Bản nháp xếp dọc (1/3 bên phải) */}
      <Row gutter={[16, 16]} align="stretch">
        <Col xs={24} lg={16}>
          <DataSections tasks={tasks} />
        </Col>

        <Col xs={24} lg={8}>
          <Space orientation="vertical" size={16} style={{ width: '100%' }}>
            <Card
              title={<Space><ClockCircleOutlined style={{ color: '#fa8c16' }} /><span>Sắp đến hạn (3 ngày tới)</span></Space>}
              style={{ borderRadius: 12 }}
              extra={<Button type="link" size="small" onClick={() => navigate('/cong-viec?upcoming=1')}>Xem tất cả <ArrowRightOutlined /></Button>}
            >
              {upcoming.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công việc nào sắp đến hạn trong 3 ngày tới" />
              ) : (
                <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                  <List
                    size="small"
                    dataSource={upcoming.slice(0, 5)}
                    renderItem={(t) => {
                      const daysLeft = dayjs(t.deadline).diff(dayjs(), 'day');
                      return (
                        <List.Item
                          style={{ cursor: 'pointer', padding: '8px 4px' }}
                          onClick={() => navigate(`/cong-viec?taskId=${t.id}`)}
                          actions={[
                            <Tag key="due" color={daysLeft <= 1 ? 'red' : 'orange'}>
                              {daysLeft === 0 ? 'Hôm nay' : `Còn ${daysLeft} ngày`}
                            </Tag>,
                          ]}
                        >
                          <List.Item.Meta
                            title={<Text strong style={{ color: '#237804' }}>{t.title}</Text>}
                            description={<Text type="secondary" style={{ fontSize: 12 }}>Hạn: {dayjs(t.deadline).format('DD/MM/YYYY HH:mm')} • Ưu tiên: {t.priority || 'Bình thường'}</Text>}
                          />
                        </List.Item>
                      );
                    }}
                  />
                </div>
              )}
            </Card>

            <Card
              title={<Space><FormOutlined style={{ color: '#722ed1' }} /><span>Bản nháp chưa gửi</span></Space>}
              style={{ borderRadius: 12 }}
              extra={<Button type="link" size="small" onClick={() => navigate('/cong-viec/moi')}>Tạo mới <ArrowRightOutlined /></Button>}
            >
              {drafts.length === 0 ? (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có bản nháp nào đang chờ gửi" />
              ) : (
                <div style={{ maxHeight: 290, overflowY: 'auto' }}>
                  <List
                    size="small"
                    dataSource={drafts.slice(0, 5)}
                    renderItem={(t) => (
                      <List.Item
                        style={{ cursor: 'pointer', padding: '8px 4px' }}
                        onClick={() => navigate(`/cong-viec/${t.id}/sua`)}
                        actions={[
                          <Button key="edit" type="link" size="small">Soạn tiếp</Button>,
                        ]}
                      >
                        <List.Item.Meta
                          title={<Text strong>{t.title}</Text>}
                          description={
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {t.deadline ? `Hạn: ${dayjs(t.deadline).format('DD/MM/YYYY HH:mm')}` : 'Chưa đặt hạn'} • Ưu tiên: {t.priority || 'Bình thường'}
                            </Text>
                          }
                        />
                      </List.Item>
                    )}
                  />
                </div>
              )}
            </Card>
          </Space>
        </Col>
      </Row>

      {/* Thống kê nhanh tháng này */}
      <MonthlyReport tasks={tasks} />
    </div>
  );
};

export default Dashboard;
