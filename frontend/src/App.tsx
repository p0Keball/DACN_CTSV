import React, { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useParams, useNavigate } from 'react-router-dom';
import { Layout, ConfigProvider, theme } from 'antd';
import Header from './components/Header';
import Dashboard from './pages/Dashboard';
import Students from './pages/Students';
import TasksWorkspace from './pages/TasksWorkspace';
import ReportsPage from './pages/ReportsPage';
import RecordsPage from './pages/RecordsPage';
import EOfficePage from './pages/EOfficePage';
import Activities from './pages/Activities';
import SettingsPage from './pages/SettingsPage';
import LoginPage from './pages/LoginPage';
import { isDarkMode, syncDarkModeClass } from './utils/themeMode';

const { Content } = Layout;

// Mục Công việc dùng full-width (tối đa ~1600px): vừa cho bảng danh sách,
// vừa cho trang Soạn 2 cột thấy tổng thể; các trang còn lại giữ 1200px.
const isWidePath = (pathname: string) =>
  pathname === '/cong-viec' ||
  pathname === '/cong-viec/moi' ||
  pathname === '/bao-cao' ||
  pathname === '/ho-so' ||
  pathname === '/eoffice' ||
  pathname === '/hoat-dong' ||
  /\/cong-viec\/\d+\/sua$/.test(pathname);

// Deep-link soạn/sửa cũ → dồn về tab workspace (giữ nháp khi chuyển mục).
// Mọi đường mở soạn (danh sách, eOffice, URL) đều qua workspace, không còn trang lẻ.
const ComposeRedirectNew: React.FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/cong-viec', { replace: true, state: { openNew: true } });
  }, [navigate]);
  return null;
};

const ComposeRedirectEdit: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  useEffect(() => {
    navigate('/cong-viec', { replace: true, state: { openEditTaskId: Number(id) } });
  }, [navigate, id]);
  return null;
};

const PageContent: React.FC = () => {
  const location = useLocation();
  const wide = isWidePath(location.pathname);
  // Workspace Công việc mount thường trực (Gói 2d): sang mục khác chỉ ẩn CSS,
  // tab soạn + nháp không mất. Route /cong-viec chỉ giữ chỗ.
  const onTasks = location.pathname === '/cong-viec';
  const loggedIn = !!localStorage.getItem('ctsv_token');
  // Gói 7: chưa đăng nhập → chỉ được ở trang đăng nhập (giữ lại đích đến để mở thẳng sau khi đăng nhập, vd link từ Google Calendar)
  if (!loggedIn && location.pathname !== '/dang-nhap') {
    const target = `${location.pathname}${location.search || ''}`;
    return (
      <Content className="ctsv-main-content" style={{ padding: '24px', background: 'var(--surface-layout)', display: 'flex', justifyContent: 'center' }}>
        <Navigate to="/dang-nhap" replace state={{ from: target }} />
      </Content>
    );
  }
  return (
    <Content className="ctsv-main-content" style={{
      padding: '24px',
      background: 'var(--surface-layout)',
      display: 'flex',
      justifyContent: 'center'
    }}>
      <div style={{ width: '100%', maxWidth: wide ? '1600px' : '1200px' }}>
        <div style={{ display: onTasks ? 'block' : 'none' }}>
          <TasksWorkspace active={onTasks} />
        </div>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/sinh-vien" element={<Students />} />
          <Route path="/cong-viec" element={<></>} />
          <Route path="/cong-viec/moi" element={<ComposeRedirectNew />} />
          <Route path="/cong-viec/:id/sua" element={<ComposeRedirectEdit />} />
          <Route path="/bao-cao" element={<ReportsPage />} />
          <Route path="/ho-so" element={<RecordsPage />} />
          <Route path="/eoffice" element={<EOfficePage />} />
          <Route path="/hoat-dong" element={<Activities />} />
          <Route path="/cai-dat" element={<SettingsPage />} />
          <Route path="/dang-nhap" element={<LoginPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </Content>
  );
};

const App: React.FC = () => {
  // Chế độ tối do menu tài khoản ở Header bật/tắt (lưu localStorage)
  const [dark, setDark] = useState<boolean>(isDarkMode);

  useEffect(() => {
    const onChange = () => setDark(isDarkMode());
    window.addEventListener('ctsv-theme-change', onChange);
    return () => window.removeEventListener('ctsv-theme-change', onChange);
  }, []);

  useEffect(() => {
    syncDarkModeClass(dark);
  }, [dark]);

  return (
    // Ghi đè tông màu chủ đạo thành Xanh lá (giống E-Office DLU) + đổi theme sáng/tối
    <ConfigProvider
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: '#237804',
          colorInfo: '#237804',
          colorBgLayout: dark ? '#0a0a0a' : '#f4f7fb',
        },
      }}
    >
      <Router>
        {/* Layout tổng không còn Sidebar nên không cần Layout lồng nhau hay marginLeft */}
        <Layout style={{ minHeight: '100vh', background: 'var(--surface-layout)' }}>

          {/* Header đã được cấu hình position: sticky bên trong component */}
          <Header />

          <PageContent />
        </Layout>
      </Router>
    </ConfigProvider>
  );
};

export default App;