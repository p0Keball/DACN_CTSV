import React from 'react';
import { Card, Row, Col } from 'antd';
import {
  SendOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  FormOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';

interface TaskStats {
  processing?: number;
  pending?: number;
  completed?: number;
}

interface StatisticCardProps {
  stats?: TaskStats | null;
  draftCount?: number;
}

const StatisticCard: React.FC<StatisticCardProps> = ({ stats, draftCount = 0 }) => {
  const navigate = useNavigate();

  const cards = [
    {
      title: 'Đang theo dõi (Đã gửi)',
      value: Number(stats?.processing ?? 0),
      color: '#1677ff',
      bg: '#e6f4ff',
      icon: <SendOutlined style={{ fontSize: 20, color: '#1677ff' }} />,
      hint: 'Đang chờ phản hồi / thực hiện',
      to: `/cong-viec?status=${encodeURIComponent('Đã gửi')}`,
    },
    {
      title: 'Sắp đến hạn (3 ngày)',
      value: Number(stats?.pending ?? 0),
      color: '#fa8c16',
      bg: '#fff7e6',
      icon: <ClockCircleOutlined style={{ fontSize: 20, color: '#fa8c16' }} />,
      hint: 'Cần đôn đốc hoặc nhắc hạn',
      to: '/cong-viec?upcoming=1',
    },
    {
      title: 'Bản nháp chưa gửi',
      value: draftCount,
      color: '#722ed1',
      bg: '#f9f0ff',
      icon: <FormOutlined style={{ fontSize: 20, color: '#722ed1' }} />,
      hint: 'Đang soạn, chưa phát hành',
      to: `/cong-viec?status=${encodeURIComponent('Nháp')}`,
    },
    {
      title: 'Đã kết thúc',
      value: Number(stats?.completed ?? 0),
      color: '#237804',
      bg: '#f6ffed',
      icon: <CheckCircleOutlined style={{ fontSize: 20, color: '#237804' }} />,
      hint: 'Hoàn thành / đã đóng',
      to: `/cong-viec?status=${encodeURIComponent('Kết thúc')}`,
    },
  ];

  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
      {cards.map((c) => (
        <Col key={c.title} xs={24} sm={12} lg={6}>
          <Card
            hoverable
            onClick={() => navigate(c.to)}
            style={{ borderRadius: 12, border: '1px solid var(--surface-border)', height: '100%' }}
            styles={{ body: { padding: '18px 20px' } }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ color: '#595959', fontSize: 13, fontWeight: 500 }}>{c.title}</div>
                <div style={{ fontSize: 30, fontWeight: 700, color: c.color, lineHeight: 1.2, margin: '8px 0 4px' }}>
                  {c.value}
                </div>
                <div style={{ color: '#8c8c8c', fontSize: 12 }}>{c.hint}</div>
              </div>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 10,
                  background: c.bg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {c.icon}
              </div>
            </div>
          </Card>
        </Col>
      ))}
    </Row>
  );
};

export default StatisticCard;
