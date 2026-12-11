import React, { useState, useEffect, useMemo } from 'react';
import { Card, Select, DatePicker, Table, Button, message, Row, Col, Empty } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import dayjs from 'dayjs';
import { getTaskReport } from '../services/api';
import { exportToExcel } from '../utils/exportExcel';

const { RangePicker } = DatePicker;

interface TaskRow {
  period: string;
  total: string;
  completed: string;
  processing: string;
  draft?: string;
  high_priority?: string;
}

const GROUP_OPTIONS = [
  { value: 'month', label: 'Theo tháng' },
  { value: 'quarter', label: 'Theo quý' },
  { value: 'year', label: 'Theo năm' },
];

const SEMESTER_OPTIONS = [
  { value: '', label: 'Tất cả học kỳ' },
  { value: 'HK1', label: 'Học kỳ I' },
  { value: 'HK2', label: 'Học kỳ II' },
];

// period backend trả về dạng YYYY-MM-DD (đầu bucket) → hiển thị gọn theo kỳ
const formatPeriod = (period: string, group: string) => {
  const d = dayjs(period);
  if (!d.isValid()) return period;
  if (group === 'month') return d.format('MM/YYYY');
  if (group === 'quarter') return `Q${Math.floor(d.month() / 3) + 1}/${d.year()}`;
  if (group === 'year') return d.format('YYYY');
  return d.format('DD/MM/YYYY');
};

const num = (v: string | number | null | undefined) => Number(v ?? 0) || 0;
const rate = (done: string | number, total: string | number) => {
  const t = num(total);
  if (t === 0) return 0;
  return Math.round((num(done) / t) * 100);
};

const summaryCardStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 150,
  background: 'var(--surface-alt)',
  padding: '12px 16px',
  borderRadius: '8px',
  border: '1px solid var(--surface-border)',
  display: 'flex',
  flexDirection: 'column',
  gap: '4px',
};

const Reports: React.FC = () => {
  const [group, setGroup] = useState('month');
  const [semester, setSemester] = useState<string>('');
  const [range, setRange] = useState<[dayjs.Dayjs, dayjs.Dayjs] | null>([dayjs().subtract(6, 'month'), dayjs()]);
  const [taskRows, setTaskRows] = useState<TaskRow[]>([]);
  const [taskLoading, setTaskLoading] = useState(true);

  useEffect(() => {
    getTaskReport({
      group,
      from: range?.[0]?.format('YYYY-MM-DD'),
      to: range?.[1]?.format('YYYY-MM-DD'),
      ...(semester ? { semester } : {}),
    })
      .then(res => { if (res.success) setTaskRows(res.data); })
      .catch(() => { message.error('Không tải được báo cáo công việc'); })
      .finally(() => { setTaskLoading(false); });
  }, [group, range, semester]);

  const handleGroupChange = (v: string) => { setTaskLoading(true); setGroup(v); };
  const handleSemesterChange = (v: string) => { setTaskLoading(true); setSemester(v); };
  const handleRangeChange = (v: [dayjs.Dayjs, dayjs.Dayjs] | null) => {
    setTaskLoading(true);
    setRange(v);
  };

  // Tóm tắt công việc từ các kỳ đang hiển thị
  const taskSummary = useMemo(() => {
    const total = taskRows.reduce((s, r) => s + num(r.total), 0);
    const completed = taskRows.reduce((s, r) => s + num(r.completed), 0);
    const processing = taskRows.reduce((s, r) => s + num(r.processing), 0);
    const draft = taskRows.reduce((s, r) => s + num(r.draft), 0);
    const highPriority = taskRows.reduce((s, r) => s + num(r.high_priority), 0);
    return { total, completed, processing, draft, highPriority, doneRate: rate(completed, total) };
  }, [taskRows]);

  const chartData = useMemo(
    () => taskRows.map(r => ({
      name: formatPeriod(r.period, group),
      'Kết thúc': num(r.completed),
      'Đã gửi': num(r.processing),
      'Nháp': num(r.draft),
    })),
    [taskRows, group]
  );

  const semesterLabel = semester === 'HK1' ? 'Học kỳ I' : semester === 'HK2' ? 'Học kỳ II' : '';
  const rangeLabel = range
    ? `${range[0].format('DD/MM/YYYY')} – ${range[1].format('DD/MM/YYYY')}`
    : 'toàn bộ thời gian';
  const reportSubtitle = [semesterLabel, rangeLabel].filter(Boolean).join(' • ');

  return (
    <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <Card style={{ borderRadius: '12px', background: 'var(--surface-alt)' }} styles={{ body: { padding: '16px' } }}>
        <Row gutter={[12, 12]} align="middle">
          <Col>
            <Select style={{ width: 140 }} value={group} onChange={handleGroupChange} options={GROUP_OPTIONS} />
          </Col>
          <Col>
            <Select
              style={{ width: 155 }}
              value={semester}
              onChange={handleSemesterChange}
              options={SEMESTER_OPTIONS}
            />
          </Col>
          <Col>
            <RangePicker value={range} onChange={(v) => handleRangeChange(v as [dayjs.Dayjs, dayjs.Dayjs] | null)} format="DD/MM/YYYY" allowClear />
          </Col>
          <Col>
            <span style={{ color: '#8c8c8c', fontSize: 13 }}>Áp dụng cho báo cáo công việc theo kỳ</span>
          </Col>
        </Row>
      </Card>

      <Card
        title={`Báo cáo công việc theo kỳ (${reportSubtitle})`}
        style={{ borderRadius: '12px' }}
        extra={
          <Button
            icon={<DownloadOutlined />}
            disabled={taskRows.length === 0}
            onClick={() => exportToExcel(
              taskRows.map(r => ({
                period: formatPeriod(r.period, group),
                semester: semesterLabel || 'Tất cả học kỳ',
                total: r.total,
                completed: r.completed,
                processing: r.processing,
                draft: r.draft ?? '0',
                high_priority: r.high_priority ?? '0',
              })),
              {
                period: 'Kỳ',
                semester: 'Học kỳ',
                total: 'Tổng',
                completed: 'Kết thúc',
                processing: 'Đã gửi',
                draft: 'Nháp',
                high_priority: 'Ưu tiên cao',
              },
              `bao-cao-cong-viec-${group}${semester ? `-${semester.toLowerCase()}` : ''}`
            )}
          >
            Xuất Excel
          </Button>
        }
      >
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: 20 }}>
          <div style={summaryCardStyle}>
            <span style={{ color: '#8c8c8c', fontSize: '13px' }}>Tổng công việc</span>
            <span style={{ fontSize: '24px', fontWeight: 600 }}>{taskSummary.total}</span>
          </div>
          <div style={summaryCardStyle}>
            <span style={{ color: '#8c8c8c', fontSize: '13px' }}>Kết thúc ({taskSummary.doneRate}%)</span>
            <span style={{ fontSize: '24px', fontWeight: 600, color: '#52c41a' }}>{taskSummary.completed}</span>
          </div>
          <div style={summaryCardStyle}>
            <span style={{ color: '#8c8c8c', fontSize: '13px' }}>Đã gửi</span>
            <span style={{ fontSize: '24px', fontWeight: 600, color: '#1677ff' }}>{taskSummary.processing}</span>
          </div>
          <div style={summaryCardStyle}>
            <span style={{ color: '#8c8c8c', fontSize: '13px' }}>Bản nháp</span>
            <span style={{ fontSize: '24px', fontWeight: 600, color: '#faad14' }}>{taskSummary.draft}</span>
          </div>
          <div style={summaryCardStyle}>
            <span style={{ color: '#8c8c8c', fontSize: '13px' }}>Ưu tiên cao</span>
            <span style={{ fontSize: '24px', fontWeight: 600, color: '#f5222d' }}>{taskSummary.highPriority}</span>
          </div>
        </div>

        <div style={{ marginBottom: 24 }}>
          {chartData.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu để vẽ biểu đồ trong khoảng thời gian này" />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={chartData} barSize={28}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Kết thúc" stackId="a" fill="#52c41a" />
                <Bar dataKey="Đã gửi" stackId="a" fill="#1677ff" />
                <Bar dataKey="Nháp" stackId="a" fill="#faad14" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <Table
          size="small"
          rowKey="period"
          loading={taskLoading}
          pagination={false}
          columns={[
            { title: 'Kỳ', dataIndex: 'period', render: (v: string) => formatPeriod(v, group) },
            { title: 'Tổng', dataIndex: 'total' },
            { title: 'Kết thúc', dataIndex: 'completed' },
            { title: 'Đã gửi', dataIndex: 'processing' },
            { title: 'Nháp', dataIndex: 'draft', render: (v?: string) => v ?? 0 },
            { title: 'Ưu tiên cao', dataIndex: 'high_priority', render: (v?: string) => v ?? 0 },
          ]}
          dataSource={taskRows}
          locale={{ emptyText: 'Không có công việc trong khoảng thời gian này' }}
        />
      </Card>
    </div>
  );
};

export default Reports;
