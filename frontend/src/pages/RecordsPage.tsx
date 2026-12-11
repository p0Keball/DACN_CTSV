import React, { useMemo, useState, useEffect } from 'react';
import { Card, Input, Select, Collapse, Table, Button, Modal, Tag, Tooltip, message, Popconfirm, Space, DatePicker } from 'antd';
import {
  FilePdfOutlined, FileWordOutlined, FileExcelOutlined, FileImageOutlined,
  FileOutlined, LinkOutlined, DownloadOutlined, DeleteOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import {
  getFilesLibrary, searchFiles, getTaskAttachments, deleteAttachment, resolveFileUrl, resolveDownloadUrl,
} from '../services/api';

interface LibraryTask {
  id: number;
  title: string;
  created_at: string;
  source: string;
  file_count: string;
}

interface LibraryMonth {
  month: string; // YYYY-MM
  tasks: LibraryTask[];
}

interface FileRow {
  id: number;
  file_name: string;
  file_url: string;
  file_type: string;
  file_size: string;
  task_id: number;
  task_title: string;
  task_created: string;
  source: string;
  file_exists?: boolean;
}

const SOURCE_OPTIONS = [
  { value: '', label: 'Mọi nguồn' },
  { value: 'Thủ công', label: 'Thủ công' },
  { value: 'E-Office', label: 'E-Office' },
];

const trunc50 = (s: string) => (s && s.length > 50 ? `${s.slice(0, 50)}…` : s || '—');

const monthLabel = (ym: string) => {
  const d = dayjs(`${ym}-01`);
  return d.isValid() ? `Tháng ${d.format('MM/YYYY')}` : ym;
};

const formatSize = (v: string | null) => {
  const n = Number(v);
  if (!v || Number.isNaN(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

const fileIcon = (t: string) => {
  if (t === 'link') return <LinkOutlined style={{ color: '#1677ff' }} />;
  if (/pdf/i.test(t)) return <FilePdfOutlined style={{ color: '#f5222d' }} />;
  if (/word|doc/i.test(t)) return <FileWordOutlined style={{ color: '#1677ff' }} />;
  if (/sheet|xls/i.test(t)) return <FileExcelOutlined style={{ color: '#237804' }} />;
  if (/image/i.test(t)) return <FileImageOutlined style={{ color: '#722ed1' }} />;
  return <FileOutlined />;
};

// Tab Hồ sơ (/ho-so): tủ file trung tâm thay thư mục local theo tháng.
// File từ tab Công việc (upload tay, link Drive, sau này sync eOffice)
// đã nằm trong task_attachments nên tự hiện ở đây.
const RecordsPage: React.FC = () => {
  const [months, setMonths] = useState<LibraryMonth[]>([]);
  const [loading, setLoading] = useState(true);

  const [keyword, setKeyword] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [source, setSource] = useState('');
  // Lọc theo tháng bằng lịch ('' = tất cả tháng)
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [results, setResults] = useState<FileRow[]>([]);
  const [searching, setSearching] = useState(false);

  const [fileModal, setFileModal] = useState<{ taskId: number; taskTitle: string } | null>(null);
  const [modalFiles, setModalFiles] = useState<FileRow[]>([]);

  useEffect(() => {
    getFilesLibrary()
      .then(res => { if (res.success) setMonths(res.data); })
      .catch(() => { message.error('Không tải được tủ hồ sơ'); })
      .finally(() => { setLoading(false); });
  }, []);

  const reloadLibrary = () => {
    getFilesLibrary()
      .then(res => { if (res.success) setMonths(res.data); })
      .catch(() => undefined);
  };

  // Debounce từ khóa 300ms: gõ trực tiếp hoặc bấm Enter/Xóa đều tự tìm ngay
  useEffect(() => {
    const trimmed = keyword.trim();
    const timer = window.setTimeout(() => {
      setSubmitted(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  const searching_mode = submitted !== '' || source !== '';

  useEffect(() => {
    if (!searching_mode) return;
    let alive = true;
    Promise.resolve().then(() => {
      if (!alive) return;
      setSearching(true);
      searchFiles({ q: submitted || undefined, source: source || undefined })
        .then(res => { if (alive && res.success) setResults(res.data); })
        .catch(() => { if (alive) message.error('Không tìm được file'); })
        .finally(() => { if (alive) setSearching(false); });
    });
    return () => { alive = false; };
  }, [searching_mode, submitted, source]);

  const submitSearch = (val: string) => {
    setKeyword(val);
    setSubmitted(val.trim());
  };

  const openFiles = async (taskId: number, taskTitle: string) => {
    setFileModal({ taskId, taskTitle });
    try {
      const res = await getTaskAttachments(taskId);
      if (res.success) setModalFiles(res.data);
    } catch { message.error('Không tải được file đính kèm'); }
  };

  const handleDeleteFile = async (id: number) => {
    const res = await deleteAttachment(id);
    if (res.success) {
      message.success('Đã xóa file');
      setModalFiles(prev => prev.filter(f => f.id !== id));
      setResults(prev => prev.filter(f => f.id !== id));
      reloadLibrary();
    } else message.error('Lỗi khi xóa file');
  };

  const fileColumns = (showTask = false) => [
    {
      title: 'File', render: (_: unknown, r: FileRow) => (
        <Space>
          {fileIcon(`${r.file_type || ''} ${r.file_name || ''}`)}
          {r.file_exists === false
            ? <Tooltip title="Dòng này còn trong DB nhưng file đã mất trên máy — cần upload lại"><span style={{ color: '#cf1322' }}>{r.file_name} <Tag color="error">Thiếu file</Tag></span></Tooltip>
            : <a href={resolveFileUrl(r.file_url)} target="_blank" rel="noreferrer">{r.file_name}</a>}
        </Space>
      ),
    },
    ...(showTask ? [{
      title: 'Công việc', render: (_: unknown, r: FileRow) => (
        <Tooltip title={r.task_title}>
          <Button type="link" style={{ padding: 0, height: 'auto' }} onClick={() => openFiles(r.task_id, r.task_title)}>
            {trunc50(r.task_title)}
          </Button>
        </Tooltip>
      ),
    }] : []),
    { title: 'Dung lượng', dataIndex: 'file_size', width: 110, render: (v: string) => formatSize(v) },
    {
      title: '', width: 110,
      render: (_: unknown, r: FileRow) => (
        <Space>
          <Button type="link" size="small" icon={<DownloadOutlined />} href={resolveDownloadUrl(r.file_url, r.file_name)} target="_blank" disabled={r.file_exists === false}>Tải</Button>
          <Popconfirm title="Xóa file này?" onConfirm={() => handleDeleteFile(r.id)}>
            <Button type="link" danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  // Lọc tháng: áp cho cả tủ theo tháng lẫn kết quả tìm kiếm (client-side)
  const monthKeys = useMemo(() => new Set(months.map(m => m.month)), [months]);
  const visibleMonths = useMemo(
    () => (monthFilter ? months.filter(m => m.month === monthFilter) : months),
    [months, monthFilter]
  );
  const visibleResults = useMemo(
    () => (monthFilter
      ? results.filter(r => r.task_created && dayjs(r.task_created).format('YYYY-MM') === monthFilter)
      : results),
    [results, monthFilter]
  );
  return (
    <div>
      <h2 style={{ marginBottom: '20px' }}>Hồ sơ — Tủ file tập trung</h2>

      <Card size="small" style={{ marginBottom: 16, borderRadius: '8px' }}>
        <Space wrap>
          <Input.Search
            style={{ width: 320 }}
            placeholder="Tìm theo tên công việc / tên file..."
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            onSearch={submitSearch}
            allowClear
          />
          {/* Lọc tháng bằng lịch — chỉ chọn được tháng đang có file */}
          <DatePicker
            picker="month"
            format="MM/YYYY"
            placeholder="Chọn tháng"
            style={{ width: 150 }}
            value={monthFilter ? dayjs(`${monthFilter}-01`) : null}
            onChange={v => setMonthFilter(v ? v.format('YYYY-MM') : '')}
            allowClear
            disabled={months.length === 0}
            title="Lọc hồ sơ theo tháng tạo công việc"
            disabledDate={d => !monthKeys.has(d.format('YYYY-MM'))}
          />
          <Select style={{ width: 150 }} value={source} onChange={setSource} options={SOURCE_OPTIONS} />
          {searching_mode && (
            <Button onClick={() => { setKeyword(''); setSubmitted(''); setSource(''); }}>
              Về xem theo tháng
            </Button>
          )}
        </Space>
      </Card>

      {searching_mode ? (
        <Card style={{ borderRadius: '8px' }}>
          <Table
            rowKey="id"
            loading={searching}
            pagination={{ pageSize: 15 }}
            columns={fileColumns(true)}
            dataSource={visibleResults}
            locale={{ emptyText: monthFilter ? `Không có file nào trong ${monthLabel(monthFilter)}` : 'Không tìm thấy file nào' }}
          />
        </Card>
      ) : (
        <Collapse
          key={monthFilter || 'all'}
          defaultActiveKey={visibleMonths.length > 0 ? [visibleMonths[0].month] : []}
          items={visibleMonths.map(m => {
            const totalFiles = m.tasks.reduce((s, t) => s + Number(t.file_count), 0);
            return {
              key: m.month,
              label: <strong>{monthLabel(m.month)} <Tag style={{ marginLeft: 8 }}>{totalFiles} file</Tag></strong>,
              children: (
                <Table
                  size="small"
                  rowKey="id"
                  pagination={false}
                  columns={[
                    {
                      title: 'STT', width: 60,
                      render: (_: unknown, _r: LibraryTask, i: number) => String(i + 1).padStart(2, '0'),
                    },
                    {
                      title: 'Công việc',
                      render: (_: unknown, r: LibraryTask) => (
                        <Tooltip title={r.title}>
                          <Button type="link" style={{ padding: 0, height: 'auto' }} onClick={() => openFiles(r.id, r.title)}>
                            {trunc50(r.title)}
                          </Button>
                        </Tooltip>
                      ),
                    },
                    {
                      title: 'Ngày tạo', width: 120,
                      render: (_: unknown, r: LibraryTask) => r.created_at ? dayjs(r.created_at).format('DD/MM/YYYY') : '—',
                    },
                    { title: 'Số file', dataIndex: 'file_count', width: 90 },
                  ]}
                  dataSource={m.tasks}
                  locale={{ emptyText: 'Tháng này chưa có file' }}
                />
              ),
            };
          })}
        />
      )}
      {!searching_mode && !loading && visibleMonths.length === 0 && (
        <Card style={{ borderRadius: '8px', textAlign: 'center', color: '#999' }}>
          {monthFilter
            ? `${monthLabel(monthFilter)} chưa có file nào`
            : 'Chưa có file nào — thêm file đính kèm ở tab Công việc để file tự hiện ở đây'}
        </Card>
      )}

      <Modal
        title={fileModal ? `File đính kèm — ${trunc50(fileModal.taskTitle)}` : 'File đính kèm'}
        open={!!fileModal}
        onCancel={() => setFileModal(null)}
        footer={[<Button key="close" onClick={() => setFileModal(null)}>Đóng</Button>]}
        width={720}
      >
        <Table rowKey="id" pagination={false} columns={fileColumns(false)} dataSource={modalFiles} locale={{ emptyText: 'Công việc này chưa có file' }} />
      </Modal>
    </div>
  );
};

export default RecordsPage;
