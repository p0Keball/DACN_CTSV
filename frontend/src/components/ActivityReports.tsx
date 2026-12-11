import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Card, Col, DatePicker, Row, Select, Table, Tabs, Tag, message } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import {
  getActivityReport, getActivityParticipationByClass,
  getFaculties, getActivityCategories,
} from '../services/api';
import { exportToExcel } from '../utils/exportExcel';
import type { ActivityCategory, Faculty } from '../types';

interface ActivityReportRow {
  id: number;
  code?: string | null;
  name: string;
  start_date?: string | null;
  end_date?: string | null;
  semester?: string | null;
  status: string;
  category_name?: string | null;
  faculty_name?: string | null;
  session_count: number;
  registered: number;
  confirmed: number;
  participated: number;
  absent: number;
}

interface ClassReportRow {
  ClassCode: string;
  ClassName: string;
  FacultyName?: string | null;
  total_students: number;
  registered: number;
  confirmed: number;
  participated: number;
  absent: number;
}

const num = (v: unknown) => Number(v ?? 0) || 0;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

const summaryStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 140,
  background: 'var(--surface-alt)',
  padding: '12px 16px',
  borderRadius: 8,
  border: '1px solid var(--surface-border)',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const ActivityReports: React.FC = () => {
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [categories, setCategories] = useState<ActivityCategory[]>([]);
  const [facultyId, setFacultyId] = useState<number | undefined>();
  const [categoryId, setCategoryId] = useState<number | undefined>();
  const [status, setStatus] = useState<string | undefined>();
  const [semester, setSemester] = useState<string | undefined>();
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>([dayjs().subtract(6, 'month'), dayjs()]);

  const [activityRows, setActivityRows] = useState<ActivityReportRow[]>([]);
  const [classRows, setClassRows] = useState<ClassReportRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Promise.all([getFaculties(), getActivityCategories()])
      .then(([fRes, cRes]) => {
        if (fRes.success) setFaculties(fRes.data);
        if (cRes.success) setCategories(cRes.data);
      })
      .catch(() => undefined);
  }, []);

  const params = useMemo(() => ({
    from: range?.[0]?.format('YYYY-MM-DD'),
    to: range?.[1]?.format('YYYY-MM-DD'),
    faculty_id: facultyId,
    category_id: categoryId,
    status,
    semester,
  }), [range, facultyId, categoryId, status, semester]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, cRes] = await Promise.all([
        getActivityReport(params),
        getActivityParticipationByClass(params),
      ]);
      if (aRes.success) setActivityRows(aRes.data);
      if (cRes.success) setClassRows(cRes.data);
    } catch {
      message.error('Không tải được báo cáo hoạt động');
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    let alive = true;
    const run = async () => { if (alive) await load(); };
    run();
    return () => { alive = false; };
  }, [load]);

  const summary = useMemo(() => {
    const activities = activityRows.length;
    const registered = activityRows.reduce((s, r) => s + num(r.registered), 0);
    const participated = activityRows.reduce((s, r) => s + num(r.participated), 0);
    const absent = activityRows.reduce((s, r) => s + num(r.absent), 0);
    return { activities, registered, participated, absent, rate: pct(participated, registered) };
  }, [activityRows]);

  const semesterOptions = useMemo(() => {
    const values = new Set(activityRows.map(r => r.semester).filter((v): v is string => !!v));
    return Array.from(values).sort().reverse().map(v => ({ value: v, label: v }));
  }, [activityRows]);

  return (
    <Card
      title="Báo cáo hoạt động sinh viên"
      style={{ borderRadius: 12, marginBottom: 24 }}
      extra={
        <Button
          icon={<DownloadOutlined />}
          disabled={activityRows.length === 0 && classRows.length === 0}
          onClick={() => {
            if (activityRows.length > 0) {
              exportToExcel(
                activityRows.map(r => ({
                  ...r,
                  start_date: r.start_date ? dayjs(r.start_date).format('DD/MM/YYYY') : '',
                  end_date: r.end_date ? dayjs(r.end_date).format('DD/MM/YYYY') : '',
                  rate: `${pct(num(r.participated), num(r.registered))}%`,
                })),
                {
                  name: 'Hoạt động', category_name: 'Danh mục', faculty_name: 'Khoa',
                  start_date: 'Bắt đầu', end_date: 'Kết thúc', semester: 'Học kỳ',
                  session_count: 'Số đợt', registered: 'Đăng ký', confirmed: 'Đã xác nhận',
                  participated: 'Đã tham gia', absent: 'Vắng', rate: 'Tỷ lệ', status: 'Trạng thái',
                },
                'bao-cao-hoat-dong'
              );
            } else {
              exportToExcel(
                classRows.map(r => ({ ...r, rate: `${pct(num(r.participated), num(r.registered))}%` })),
                {
                  ClassCode: 'Lớp', ClassName: 'Tên lớp', FacultyName: 'Khoa',
                  total_students: 'Sĩ số', registered: 'Đăng ký', confirmed: 'Đã xác nhận',
                  participated: 'Đã tham gia', absent: 'Vắng', rate: 'Tỷ lệ',
                },
                'bao-cao-hoat-dong-theo-lop'
              );
            }
          }}
        >
          Xuất Excel
        </Button>
      }
    >
      <Row gutter={12} style={{ marginBottom: 16 }}>
        <Col>
          <DatePicker.RangePicker
            value={range}
            onChange={(v) => setRange(v as [Dayjs, Dayjs] | null)}
            format="DD/MM/YYYY"
            allowClear={false}
          />
        </Col>
        <Col>
          <Select
            style={{ width: 200 }}
            allowClear
            placeholder="Khoa"
            value={facultyId}
            onChange={setFacultyId}
            options={faculties.map(f => ({ value: f.id, label: f.name }))}
          />
        </Col>
        <Col>
          <Select
            style={{ width: 190 }}
            allowClear
            placeholder="Danh mục"
            value={categoryId}
            onChange={setCategoryId}
            options={categories.map(c => ({ value: c.id, label: c.name }))}
          />
        </Col>
        <Col>
          <Select
            style={{ width: 150 }}
            allowClear
            placeholder="Học kỳ"
            value={semester}
            onChange={setSemester}
            options={semesterOptions}
          />
        </Col>
        <Col>
          <Select
            style={{ width: 140 }}
            allowClear
            placeholder="Trạng thái"
            value={status}
            onChange={setStatus}
            options={['Nháp', 'Đang mở', 'Đã kết thúc', 'Hủy'].map(s => ({ value: s, label: s }))}
          />
        </Col>
      </Row>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <div style={summaryStyle}><span style={{ color: '#8c8c8c', fontSize: 13 }}>Hoạt động</span><strong style={{ fontSize: 22 }}>{summary.activities}</strong></div>
        <div style={summaryStyle}><span style={{ color: '#8c8c8c', fontSize: 13 }}>Lượt đăng ký</span><strong style={{ fontSize: 22, color: '#1677ff' }}>{summary.registered}</strong></div>
        <div style={summaryStyle}><span style={{ color: '#8c8c8c', fontSize: 13 }}>Đã tham gia</span><strong style={{ fontSize: 22, color: '#52c41a' }}>{summary.participated}</strong></div>
        <div style={summaryStyle}><span style={{ color: '#8c8c8c', fontSize: 13 }}>Vắng</span><strong style={{ fontSize: 22, color: '#f5222d' }}>{summary.absent}</strong></div>
        <div style={summaryStyle}><span style={{ color: '#8c8c8c', fontSize: 13 }}>Tỷ lệ tham gia</span><strong style={{ fontSize: 22, color: '#722ed1' }}>{summary.rate}%</strong></div>
      </div>

      <Tabs
        items={[
          {
            key: 'activity',
            label: 'Theo hoạt động',
            children: (
              <Table
                size="small"
                rowKey="id"
                loading={loading}
                dataSource={activityRows}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                locale={{ emptyText: 'Không có hoạt động trong khoảng thời gian này' }}
                columns={[
                  {
                    title: 'Hoạt động', dataIndex: 'name',
                    render: (v: string, r: ActivityReportRow) => (
                      <div>
                        <div style={{ fontWeight: 600 }}>{v}</div>
                        <div style={{ color: '#8c8c8c', fontSize: 12 }}>
                          {r.category_name || '—'}{r.faculty_name ? ` · ${r.faculty_name}` : ''}
                        </div>
                      </div>
                    ),
                  },
                  { title: 'Học kỳ', dataIndex: 'semester', width: 120, render: (v: string) => v || '—' },
                  { title: 'Số đợt', dataIndex: 'session_count', width: 80 },
                  { title: 'Đăng ký', dataIndex: 'registered', width: 85 },
                  { title: 'Đã xác nhận', dataIndex: 'confirmed', width: 105 },
                  { title: 'Đã tham gia', dataIndex: 'participated', width: 105, render: (v: number) => <span style={{ color: '#52c41a', fontWeight: 600 }}>{v}</span> },
                  { title: 'Vắng', dataIndex: 'absent', width: 75, render: (v: number) => <span style={{ color: '#f5222d' }}>{v}</span> },
                  {
                    title: 'Tỷ lệ', width: 85,
                    render: (_: unknown, r: ActivityReportRow) => <Tag color="purple">{pct(num(r.participated), num(r.registered))}%</Tag>,
                  },
                  { title: 'Trạng thái', dataIndex: 'status', width: 105, render: (v: string) => <Tag>{v}</Tag> },
                ]}
              />
            ),
          },
          {
            key: 'class',
            label: 'Theo lớp',
            children: (
              <Table
                size="small"
                rowKey="ClassCode"
                loading={loading}
                dataSource={classRows}
                pagination={{ pageSize: 10, showSizeChanger: true }}
                locale={{ emptyText: 'Không có dữ liệu lớp trong khoảng thời gian này' }}
                columns={[
                  { title: 'Lớp', dataIndex: 'ClassCode', render: (v: string, r: ClassReportRow) => <span><strong>{v}</strong><div style={{ color: '#8c8c8c', fontSize: 12 }}>{r.ClassName}</div></span> },
                  { title: 'Khoa', dataIndex: 'FacultyName', render: (v: string) => v || '—' },
                  { title: 'Sĩ số', dataIndex: 'total_students', width: 80 },
                  { title: 'Đăng ký', dataIndex: 'registered', width: 85 },
                  { title: 'Đã xác nhận', dataIndex: 'confirmed', width: 105 },
                  { title: 'Đã tham gia', dataIndex: 'participated', width: 105, render: (v: number) => <span style={{ color: '#52c41a', fontWeight: 600 }}>{v}</span> },
                  { title: 'Vắng', dataIndex: 'absent', width: 75, render: (v: number) => <span style={{ color: '#f5222d' }}>{v}</span> },
                  {
                    title: 'Tỷ lệ', width: 85,
                    render: (_: unknown, r: ClassReportRow) => <Tag color="purple">{pct(num(r.participated), num(r.registered))}%</Tag>,
                  },
                ]}
              />
            ),
          },
        ]}
      />
    </Card>
  );
};

export default ActivityReports;
