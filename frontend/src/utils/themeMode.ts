// Chế độ tối: lưu lựa chọn vào localStorage, áp class lên <html>/<body>
// rồi phát sự kiện để App đổi theme Ant Design (darkAlgorithm).
export const DARK_MODE_KEY = 'ctsv_dark_mode';

export const isDarkMode = (): boolean => {
  try {
    return localStorage.getItem(DARK_MODE_KEY) === '1';
  } catch {
    return false;
  }
};

// Gọi 1 lần khi khởi động để không bị nháy trắng trước khi React render
export const syncDarkModeClass = (on: boolean = isDarkMode()) => {
  document.documentElement.classList.toggle('dark', on);
  document.body.classList.toggle('dark-mode', on);
};

export const applyDarkMode = (on: boolean) => {
  try {
    localStorage.setItem(DARK_MODE_KEY, on ? '1' : '0');
  } catch {
    // localStorage bị chặn: vẫn đổi theme trong phiên hiện tại
  }
  syncDarkModeClass(on);
  window.dispatchEvent(new Event('ctsv-theme-change'));
};
