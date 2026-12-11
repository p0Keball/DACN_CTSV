import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { syncDarkModeClass } from './utils/themeMode.ts'

// Áp chế độ tối đã lưu trước khi render để không nháy trắng
syncDarkModeClass()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
