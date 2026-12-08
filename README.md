# DACN_CTSV

Xây dựng website số hóa quy trình làm việc của công tác sinh viên.

- Sản phẩm: https://dacn-ctsv.netlify.app
- Backend: Node.js + Express (`backend/`, cổng 5000)
- Frontend: React 19 + TypeScript + Vite + Ant Design (`frontend/`, cổng 5173)
- Database: PostgreSQL trên Supabase
- Schema chi tiết: [`database-script.md`](./database-script.md)

## Danh sách thành viên

| STT | MSSV | Họ và tên | Email |
|-----|------|-----------| ------|
| 1 | 2312637 | Trần Gia Huy| 2312637@dlu.edu.vn|
| 2 | 2312646 | Trần Quốc Khánh| 2312646@dlu.edu.vn|
| 3 | 2312690 | Nguyễn Nhất Minh| 2312690@dlu.edu.vn|

## Yêu cầu môi trường

- **Node.js 20.19+** (hoặc 22.12+) và npm — do Vite 8 / React 19 yêu cầu.
- **Git**.
- Một project **Supabase** (PostgreSQL online) và chuỗi kết nối dạng pooler:
  `postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`
- Mạng Internet (frontend tải gói `xlsx` từ CDN SheetJS khi `npm install`; backend gọi API DLU/eOffice).

> `backend/` và `frontend/` là **hai project npm độc lập**. `package-lock.json` ở thư mục gốc rỗng — luôn chạy `npm install` bên trong từng thư mục, không chạy ở gốc repo.

## Setup sau khi pull code

### 1. Lấy code

```bash
git clone <URL_REPO> DACN_CTSV
cd DACN_CTSV
```

### 2. Khởi tạo Database (chỉ làm 1 lần)

1. Tạo project trên [Supabase](https://supabase.com) → **Project Settings → Database → Connection string → Pooler** (`:6543`) và lấy `DATABASE_URL`.
2. Mở **SQL Editor** của Supabase, chạy lần lượt các đoạn SQL trong [`database-script.md`](./database-script.md) (mục 1 → 10) để tạo các bảng và dữ liệu danh mục. Có thể chạy thêm mục **Dữ liệu mẫu** nếu muốn dữ liệu demo.
3. Nếu database đã có dữ liệu từ phiên bản cũ, chạy thêm phần migration ở cuối file `database-script.md`.

### 3. Thiết lập Backend (`backend/`)

```bash
cd backend
npm install
```

Tạo file cấu hình từ mẫu:

```bash
# Windows (PowerShell)
copy .env.example .env
# macOS / Linux
cp .env.example .env
```

Mở `backend/.env` và điền tối thiểu các biến sau (xem chú thích ngay trong file mẫu):

| Biến | Bắt buộc | Ghi chú |
|------|----------|---------|
| `PORT` | Không | Mặc định `5000` |
| `DATABASE_URL` | **Có** | Chuỗi kết nối Supabase pooler `:6543/postgres` |
| `DLU_API_KEY` | Có (nếu đồng bộ SV) | API key DLU Proxy, gửi qua header `X-API-KEY` |
| `JWT_SECRET` | **Có** (production) | Chuỗi ngẫu nhiên dài để ký token đăng nhập |
| `EOFFICE_PROVIDER` | Không | `mock` = dữ liệu mẫu, `http` = gọi API thật |
| `EOFFICE_BASE_URL` | Không | URL API eOffice |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Không | Bật tính năng AI soạn email từ file |
| `SMTP_*` | Không | Gửi mail thật qua Gmail (cần "Mật khẩu ứng dụng") |
| `MAIL_DRY_RUN` | Không | `true` = chỉ log, không gửi mail thật — nên dùng khi test |
| `REMIND_CRON` | Không | Lịch nhắc hạn, mặc định `*/30 * * * *` |
| `CORS_ORIGIN` | Không | Danh sách origin được gọi API, mặc định đã có `http://localhost:5173` |
| `LOGIN_MAX_ATTEMPTS` | Không | Số lần sai mật khẩu tối đa / 15 phút, mặc định `8` |

> Không commit file `.env`.

Tạo tài khoản admin đăng nhập (mặc định `admin` / `admin123`):

```bash
node setup-admin.js
```

Khởi động server:

```bash
npm run dev
# hoặc: npm start
# hoặc: node src/server.js
```

Khi chạy thành công, terminal hiển thị:

```
✅ Kết nối thành công tới PostgreSQL Online!
🚀 Server Backend running on http://localhost:5000
```

Kiểm tra nhanh API (PowerShell):

```powershell
curl.exe -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" -d '{\"username\":\"admin\",\"password\":\"admin123\"}'
```

Kết quả mong đợi: JSON `{ "success": true, "data": { "token": "...", ... } }`.

### 4. Thiết lập Frontend (`frontend/`)

Mở **một terminal mới** (giữ backend đang chạy):

```bash
cd frontend
npm install
npm run dev
```

Vite sẽ in ra địa chỉ dạng `http://localhost:5173` — mở trình duyệt và đăng nhập bằng tài khoản admin ở bước 3.

Mặc định frontend gọi `http://localhost:5000/api`. Nếu backend chạy ở địa chỉ khác, tạo `frontend/.env`:

```
VITE_API_URL=http://localhost:5000/api
```

rồi khởi động lại `npm run dev`. Khi đó nhớ cập nhật `CORS_ORIGIN` trong `backend/.env` cho khớp cổng frontend.

## Một số thao tác thường dùng

```bash
# Backend — kiểm tra file đính kèm trên đĩa có khớp DB không (exit 1 nếu thiếu)
cd backend && npm run check:uploads

# Frontend — kiểm tra lint và build production
cd frontend && npm run lint
cd frontend && npm run build      # kết quả ở frontend/dist/
cd frontend && npm run preview    # xem thử bản build
```

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân / Cách xử lý |
|-----------|--------------------------|
| `Lỗi kết nối PostgreSQL` | Sai `DATABASE_URL`, chưa dùng cổng pooler `6543`, hoặc chưa chạy SQL trong `database-script.md` |
| Frontend báo lỗi CORS / Network Error | Backend chưa chạy, sai `VITE_API_URL`, hoặc cổng frontend không có trong `CORS_ORIGIN` |
| `npm install` ở `frontend/` lỗi tải `xlsx` | Gói `xlsx` cài từ CDN SheetJS (không phải npm registry) — kiểm tra mạng/proxy |
| Mở file đính kèm bị 404 | File trong `backend/src/uploads/` bị thiếu (clone/deploy không kèm thư mục) — chạy `npm run check:uploads` để rà soát |
| Đăng nhập báo sai tài khoản | Chưa chạy `node setup-admin.js` trong `backend/` |
| Trạng thái công việc sai sau khi nâng cấp | Chạy migration ở cuối `database-script.md` (chỉ còn 3 trạng thái: `Nháp` → `Đã gửi` → `Kết thúc`) |

## Cấu trúc thư mục

```
DACN_CTSV/
├─ backend/                 # API Express (server.js là toàn bộ route)
│  ├─ src/server.js         # API + cron nhắc hạn
│  ├─ src/config/db.js      # Pool PostgreSQL (Supabase)
│  ├─ src/services/         # eOffice, mail, AI
│  ├─ src/uploads/          # File đính kèm (served tại /uploads)
│  ├─ scripts/              # check-uploads.js
│  ├─ setup-admin.js        # Tạo/cập nhật tài khoản admin
│  └─ .env.example          # Mẫu cấu hình (copy thành .env)
├─ frontend/                # Vite + React + Ant Design
│  └─ src/                  # pages/, components/, services/api.ts
├─ database-script.md       # Schema + migration

```
