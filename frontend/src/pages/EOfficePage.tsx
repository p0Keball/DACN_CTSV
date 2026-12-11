import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Card, Input, Table, Button, Tag, Drawer, Descriptions, message, Space, Tooltip,
  Select, Segmented, Collapse, Empty, Alert, Spin, DatePicker,
} from 'antd';
import {
  FileTextOutlined, PlusOutlined, RightOutlined, FolderOutlined,
  UnorderedListOutlined, ReloadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { getEofficeDocs, getEofficeDoc, createTaskFromEoffice } from '../services/api';
import { statusColor } from '../types';

interface RelatedTask {
  id: number;
  title: string;
  status: string;
  deadline?: string | null;
  created_at?: string | null;
}

interface EofficeDoc {
  id: string;
  summaryText: string;
  senderName: string;
  senderUnit: string;
  createdAt: string;
  attachmentCount: number;
  related_task_count?: number;
}

interface EofficeDetail extends EofficeDoc {
  contentText?: string | null;
  documentNumber?: string | null;
  inboundNumber?: string | null;
  outboundNumber?: string | null;
  attachments?: Array<{
    id: string;
    fileName: string;
    extension: string;
    sizeBytes?: number | null;
    relationshipType: string;
    available: boolean;
  }>;
  related_tasks?: RelatedTask[];
}

type FileFilter = 'all' | 'has' | 'none';
type TaskFilter = 'all' | 'created' | 'none';
type ViewMode = 'folders' | 'list';

const PAGE_SIZE = 100; // API clone chặn pageSize > 100 (trả 422)

const trunc120 = (s: string) => (s && s.length > 120 ? `${s.slice(0, 120)}…` : s || '—');

// Tìm không dấu: "ke hoach" vẫn khớp "Kế hoạch"
const noAccent = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

const monthKeyOf = (d: EofficeDoc) => (d.createdAt ? dayjs(d.createdAt).format('YYYY-MM') : 'unknown');

const monthLabel = (key: string) =>
  key === 'unknown' ? 'Chưa rõ ngày ban hành' : `Tháng ${key.slice(5, 7)}/${key.slice(0, 4)}`;

interface MonthFolder {
  key: string;
  label: string;
  docs: EofficeDoc[];
  fileCount: number;
  taskCount: number;
}

// Gom văn bản thành "thư mục" theo tháng/năm ban hành, mới nhất lên đầu
const groupByMonth = (list: EofficeDoc[]): MonthFolder[] => {
  const map = new Map<string, EofficeDoc[]>();
  for (const d of list) {
    const key = monthKeyOf(d);
    const bucket = map.get(key);
    if (bucket) bucket.push(d);
    else map.set(key, [d]);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] === 'unknown' ? 1 : b[0] === 'unknown' ? -1 : b[0].localeCompare(a[0])))
    .map(([key, docs]) => {
      const sorted = [...docs].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return {
        key,
        label: monthLabel(key),
        docs: sorted,
        fileCount: sorted.reduce((n, d) => n + (d.attachmentCount || 0), 0),
        taskCount: sorted.filter(d => (d.related_task_count || 0) > 0).length,
      };
    });
};

// Trang eOffice (/eoffice, menu riêng): duyệt văn bản + 1 click tạo công việc.
// Văn bản được xếp vào "thư mục" theo tháng/năm ban hành, kèm tìm kiếm & lọc.
const EOfficePage: React.FC = () => {
  const navigate = useNavigate();
  const [docs, setDocs] = useState<EofficeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [keyword, setKeyword] = useState('');
  const [month, setMonth] = useState<string>('all');
  const [fileFilter, setFileFilter] = useState<FileFilter>('all');
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [view, setView] = useState<ViewMode>('folders');

  const [detail, setDetail] = useState<EofficeDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Tải toàn bộ văn bản (97 bản ~ 1 trang) rồi gom thư mục ở client.
  // Nhờ vậy đếm đúng số văn bản/tháng và lọc không bị lệch giữa các trang.
  const loadDocs = useCallback(async () => {
    try {
      let page = 1;
      let pageCount = 1;
      let acc: EofficeDoc[] = [];
      do {
        const res = await getEofficeDocs({ page, pageSize: PAGE_SIZE });
        if (!res.success) throw new Error(res.message || 'eOffice trả về lỗi');
        acc = acc.concat(Array.isArray(res.data) ? res.data : []);
        pageCount = Number(res.pageInfo?.pageCount) || 1;
        page += 1;
      } while (page <= pageCount && page <= 20);
      setDocs(acc);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message || 'Không kết nối được service eOffice');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const fetchDocs = async () => { if (isMounted) await loadDocs(); };
    fetchDocs();
    return () => { isMounted = false; };
  }, [loadDocs]);

  // Nút Tải lại / Thử lại: bật loading rồi gọi lại (setState trong handler, không trong effect)
  const reload = () => { setLoading(true); loadDocs(); };

  const months = useMemo(() => groupByMonth(docs), [docs]);
  const monthKeys = useMemo(() => new Set(months.map(m => m.key)), [months]);
  const unknownMonthCount = useMemo(
    () => docs.filter(d => monthKeyOf(d) === 'unknown').length,
    [docs]
  );

  const filtered = useMemo(() => {
    const kw = noAccent(keyword.trim());
    return docs.filter(d => {
      if (month !== 'all' && monthKeyOf(d) !== month) return false;
      if (fileFilter === 'has' && !(d.attachmentCount > 0)) return false;
      if (fileFilter === 'none' && (d.attachmentCount || 0) > 0) return false;
      if (taskFilter === 'created' && !((d.related_task_count || 0) > 0)) return false;
      if (taskFilter === 'none' && (d.related_task_count || 0) > 0) return false;
      if (kw) {
        const hay = noAccent(`${d.summaryText || ''} ${d.senderName || ''} ${d.senderUnit || ''}`);
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [docs, keyword, month, fileFilter, taskFilter]);

  const filteredMonths = useMemo(() => groupByMonth(filtered), [filtered]);

  const hasFilter = keyword.trim() !== '' || month !== 'all' || fileFilter !== 'all' || taskFilter !== 'all';

  // Thư mục mở sẵn: thư mục mới nhất, hoặc mở hết thư mục khớp khi đang lọc.
  // Dùng defaultActiveKey + key theo bộ lọc để Collapse tự reset, không cần effect setState.
  const folderOpenKeys = (hasFilter ? filteredMonths : months.slice(0, 1)).map(m => m.key);
  const collapseKey = `${loading ? 'loading' : 'ready'}|${month}|${keyword}|${fileFilter}|${taskFilter}`;

  const resetFilters = () => {
    setKeyword('');
    setMonth('all');
    setFileFilter('all');
    setTaskFilter('all');
  };

  const openDetail = async (id: string) => {
    try {
      const res = await getEofficeDoc(id);
      if (res.success) { setDetail(res.data); setDrawerOpen(true); }
    } catch { message.error('Không tải được chi tiết văn bản'); }
  };

  const handleCreateTask = async () => {
    if (!detail) return;
    setCreating(true);
    try {
      const res = await createTaskFromEoffice(detail.id);
      if (!res.success) throw new Error(res.message);
      const att = (res.attachments || {}) as {
        added?: number;
        existing?: number;
        skipped?: Array<{ fileName: string; reason: string }>;
      };
      const added = att.added ?? 0;
      const skipped = att.skipped ?? [];
      message.success(
        added > 0
          ? `Đã tạo công việc mới + tải ${added} file đính kèm`
          : 'Đã tạo công việc mới từ văn bản eOffice'
      );
      if (skipped.length > 0) {
        const detailText = skipped.slice(0, 5).map(s => `${s.fileName} (${s.reason})`).join('; ');
        message.warning(`Bỏ qua ${skipped.length} file: ${detailText}${skipped.length > 5 ? '…' : ''}`, 10);
      }
      setDocs(prev => prev.map(d => (d.id === detail.id ? { ...d, related_task_count: (d.related_task_count || 0) + 1 } : d)));
      setDrawerOpen(false);
      navigate('/cong-viec', { state: { openEditTaskId: res.data.id } });
    } catch (e) {
      message.error((e as Error).message || 'Không tạo được công việc');
    } finally { setCreating(false); }
  };

  const baseColumns = [
    {
      title: 'Trích yếu',
      dataIndex: 'summaryText',
      render: (v: string) => <Tooltip title={v}><span>{trunc120(v)}</span></Tooltip>,
    },
    { title: 'Nơi gửi', dataIndex: 'senderName', width: 180 },
    {
      title: 'Ngày BH', dataIndex: 'createdAt', width: 120,
      render: (v: string) => (v ? dayjs(v).format('DD/MM/YYYY') : '—'),
    },
    {
      title: 'File', dataIndex: 'attachmentCount', width: 80,
      render: (v: number) => (v > 0 ? <Tag icon={<FileTextOutlined />}>{v}</Tag> : <span style={{ color: '#bbb' }}>0</span>),
    },
    {
      title: 'Công việc liên quan',
      dataIndex: 'related_task_count',
      width: 175,
      render: (v?: number) => (
        v && v > 0
          ? <Tag color="green">{v} công việc liên quan</Tag>
          : <Tag color="default">Chưa tạo</Tag>
      ),
    },
  ];

  const folderColumns = baseColumns;
  const listColumns = [
    {
      title: 'Tháng', dataIndex: 'createdAt', width: 95,
      render: (v: string) => <Tag>{v ? dayjs(v).format('MM/YYYY') : '—'}</Tag>,
    },
    ...baseColumns,
  ];

  const rowProps = (r: EofficeDoc) => ({ onClick: () => openDetail(r.id), style: { cursor: 'pointer' } });

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ margin: 0 }}>eOffice — Văn bản đến</h2>
        <div style={{ color: '#8c8c8c', fontSize: 13, marginTop: 4 }}>
          {loading
            ? 'Đang tải văn bản…'
            : `${docs.length} văn bản trong ${months.length} tháng • đang hiển thị ${filtered.length}`}
        </div>
      </div>

      <Card style={{ borderRadius: '8px', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16, alignItems: 'center' }}>
          <Input.Search
            style={{ width: 340 }}
            placeholder="Tìm trích yếu / nơi gửi (không dấu cũng được)..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            allowClear
          />
          {/* Lọc tháng bằng lịch (tháng nào có văn bản mới chọn được), không dùng dropdown */}
          <DatePicker
            picker="month"
            format="MM/YYYY"
            placeholder="Chọn tháng"
            style={{ width: 150 }}
            value={month !== 'all' && month !== 'unknown' ? dayjs(`${month}-01`) : null}
            onChange={(v) => setMonth(v ? v.format('YYYY-MM') : 'all')}
            allowClear
            disabledDate={(d) => !monthKeys.has(d.format('YYYY-MM'))}
          />
          {unknownMonthCount > 0 && (
            <Button
              size="small"
              type={month === 'unknown' ? 'primary' : 'default'}
              onClick={() => setMonth(month === 'unknown' ? 'all' : 'unknown')}
            >
              Chưa rõ ngày ({unknownMonthCount})
            </Button>
          )}
          <Select
            style={{ width: 190 }}
            value={fileFilter}
            onChange={setFileFilter}
            options={[
              { value: 'all', label: 'File: tất cả' },
              { value: 'has', label: 'Có file đính kèm' },
              { value: 'none', label: 'Không có file' },
            ]}
          />
          <Select
            style={{ width: 205 }}
            value={taskFilter}
            onChange={setTaskFilter}
            options={[
              { value: 'all', label: 'Công việc: tất cả' },
              { value: 'created', label: 'Đã tạo công việc' },
              { value: 'none', label: 'Chưa tạo công việc' },
            ]}
          />
          <Button onClick={resetFilters} disabled={!hasFilter}>Xóa lọc</Button>
          <Segmented
            value={view}
            onChange={(v) => setView(v as ViewMode)}
            options={[
              { value: 'folders', icon: <FolderOutlined />, label: 'Theo tháng' },
              { value: 'list', icon: <UnorderedListOutlined />, label: 'Danh sách' },
            ]}
          />
          <Button icon={<ReloadOutlined />} onClick={reload} loading={loading} style={{ marginLeft: 'auto' }}>
            Tải lại
          </Button>
        </div>

        {loadError && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message="Không tải được văn bản eOffice"
            description={loadError}
            action={<Button size="small" onClick={reload}>Thử lại</Button>}
          />
        )}

        {loading && docs.length === 0 ? (
          <div style={{ padding: '48px 0', textAlign: 'center' }}><Spin /></div>
        ) : filtered.length === 0 ? (
          <Empty
            description={loadError ? 'Chưa có dữ liệu' : hasFilter ? 'Không có văn bản nào khớp bộ lọc' : 'Chưa có văn bản nào'}
            style={{ padding: '32px 0' }}
          >
            {hasFilter && <Button onClick={resetFilters}>Xóa bộ lọc</Button>}
          </Empty>
        ) : view === 'folders' ? (
          // Dạng thư mục: mỗi tháng 1 khung, bấm tiêu đề để thu gọn/mở
          <Collapse
            key={collapseKey}
            defaultActiveKey={folderOpenKeys}
            items={filteredMonths.map(m => ({
              key: m.key,
              label: (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <FolderOutlined style={{ color: '#237804' }} />
                  <strong style={{ fontSize: 15 }}>{m.label}</strong>
                  <Tag>{m.docs.length} văn bản</Tag>
                  {m.fileCount > 0 && <Tag icon={<FileTextOutlined />}>{m.fileCount} file</Tag>}
                  {m.taskCount > 0 && <Tag color="green">{m.taskCount} đã tạo việc</Tag>}
                </div>
              ),
              children: (
                <Table
                  rowKey="id"
                  size="small"
                  columns={folderColumns}
                  dataSource={m.docs}
                  pagination={false}
                  onRow={rowProps}
                  locale={{ emptyText: 'Không có văn bản' }}
                />
              ),
            }))}
            style={{ background: 'transparent' }}
          />
        ) : (
          <Table
            rowKey="id"
            loading={loading}
            pagination={{ defaultPageSize: 15, showSizeChanger: true, showTotal: (t) => `${t} văn bản` }}
            onRow={rowProps}
            columns={listColumns}
            dataSource={filtered}
            locale={{ emptyText: 'Không có văn bản nào' }}
          />
        )}
      </Card>

      <Drawer
        title="Chi tiết văn bản eOffice"
        size={720}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        destroyOnHidden
        extra={
          <Button type="primary" icon={<PlusOutlined />} loading={creating} onClick={handleCreateTask}>
            Tạo công việc
          </Button>
        }
      >
        {detail && (
          <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label="Trích yếu">{detail.summaryText}</Descriptions.Item>
              <Descriptions.Item label="Nơi gửi">{detail.senderName} — {detail.senderUnit}</Descriptions.Item>
              <Descriptions.Item label="Số văn bản">
                {[detail.outboundNumber, detail.documentNumber, detail.inboundNumber].filter(Boolean).join(' / ') || '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Ngày BH">
                {detail.createdAt ? dayjs(detail.createdAt).format('DD/MM/YYYY HH:mm') : '—'}
              </Descriptions.Item>
            </Descriptions>
            <div>
              <strong>File đính kèm ({detail.attachments?.length || 0})</strong>
              {(detail.attachments || []).map(a => (
                <div key={a.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--surface-border)', fontSize: 13 }}>
                  <FileTextOutlined style={{ marginRight: 8, color: '#1677ff' }} />
                  {a.fileName}
                  <Tag style={{ marginLeft: 8 }}>{a.relationshipType}</Tag>
                  {!a.available && <Tag color="warning">gốc không còn</Tag>}
                </div>
              ))}
              {(detail.attachments || []).length === 0 && <div style={{ color: '#999' }}>Văn bản không có file</div>}
            </div>
            <div>
              <strong>Công việc liên quan ({detail.related_tasks?.length || 0})</strong>
              {(detail.related_tasks || []).length === 0 ? (
                <div style={{ color: '#999', fontSize: 13, marginTop: 6 }}>
                  Chưa có công việc nào được tạo từ văn bản này
                </div>
              ) : (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(detail.related_tasks || []).map(t => (
                    <div
                      key={t.id}
                      onClick={() => {
                        setDrawerOpen(false);
                        navigate(`/cong-viec?taskId=${t.id}`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '8px 12px',
                        borderRadius: 6,
                        border: '1px solid var(--surface-border)',
                        background: 'var(--surface-alt)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 500, color: '#237804', wordBreak: 'break-word' }}>
                          {t.title}
                        </div>
                        <div style={{ fontSize: 12, color: '#8c8c8c', marginTop: 2 }}>
                          {t.deadline ? `Hạn: ${dayjs(t.deadline).format('DD/MM/YYYY HH:mm')}` : 'Chưa đặt hạn'}
                          {t.created_at ? ` • Tạo: ${dayjs(t.created_at).format('DD/MM/YYYY HH:mm')}` : ''}
                        </div>
                      </div>
                      <Space size={8} style={{ flexShrink: 0 }}>
                        <Tag color={statusColor(t.status)} style={{ margin: 0 }}>{t.status}</Tag>
                        <RightOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
                      </Space>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Space>
        )}
      </Drawer>
    </div>
  );
};

export default EOfficePage;
