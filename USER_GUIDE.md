# Tài liệu hướng dẫn sử dụng — Website Trợ lý CTSV

Hệ thống hỗ trợ số hóa toàn bộ quy trình làm việc của Trợ lý Công tác sinh viên (CTSV): tiếp nhận văn bản từ eOffice, soạn và gửi email công việc, phân công sinh viên tham gia sự kiện, nhắc hạn tự động, lưu trữ hồ sơ tập trung và xuất báo cáo thống kê.

---

## 1. Đăng nhập hệ thống

1. Truy cập địa chỉ web của hệ thống (ví dụ: `http://localhost:5173` hoặc trang deploy).
2. Nhập **Tên đăng nhập** và **Mật khẩu** (mặc định sau khi chạy `setup-admin.js` là `admin` / `admin123`).
3. Bấm **Đăng nhập** để vào trang Tổng quan.

---

## 2. Tổng quan (Dashboard)

Trang **Tổng quan** (`/`) cung cấp cái nhìn nhanh về tiến độ công việc hiện tại:
- **Thẻ số liệu:** Hiển thị số công việc *Đã gửi*, *Công việc đến hạn* (trong 3 ngày tới) và *Kết thúc*.
- **Biểu đồ:** Biểu đồ tiến độ công việc theo tuần và cơ cấu trạng thái công việc.
- **Danh sách nhanh:** Các công việc gần đây, sắp đến hạn cần chú ý.
- **Báo cáo nhanh tháng này:** Thống kê tổng số việc, việc đã kết thúc, đã gửi, bản nháp và việc ưu tiên cao trong tháng hiện tại.

---

## 3. Quản lý Công việc (`/cong-viec`)

Mục **Công việc** hoạt động theo dạng nhiều tab song song (tab *Danh sách* và các tab *Soạn / Sửa*), giúp bạn chuyển qua lại giữa các trang mà không mất nội dung đang soạn dở.

### 3.1. Xem, lọc và cập nhật trạng thái
- Dùng thanh công cụ phía trên để lọc theo **từ khóa tiêu đề**, **tháng deadline**, hoặc **trạng thái phân công sinh viên**.
- Bấm vào một dòng công việc để mở ngăn kéo **Chi tiết** (xem nội dung email, file đính kèm, danh sách người nhận, lịch sử gửi mail và danh sách sinh viên được phân công).
- Có thể điểm danh nhanh trạng thái sinh viên (*Được phân công* → *Đã xác nhận* → *Đã tham gia* / *Vắng*) ngay trong ngăn kéo chi tiết.
- Bấm biểu tượng **Kết thúc / Mở lại** hoặc **Sửa / Xóa** ở cột Thao tác. *(Lưu ý: công việc đang ở trạng thái Đã gửi sẽ tự động chuyển sang Kết thúc khi quá deadline).*

### 3.2. Soạn công việc mới & Gửi email
1. Bấm **Soạn công việc mới**.
2. Điền **Tiêu đề (Subject email)**, **Loại công việc** (*Thông báo đơn* hoặc *Chiến dịch phân công*), **Học kỳ**, **Mức độ ưu tiên**, **Thời hạn (Deadline)** và **Nhắc trước (ngày)**.
3. **Đính kèm tài liệu:** Tải lên file từ máy (PDF, Word, Excel, ảnh, ZIP dưới 20MB) hoặc dán link Google Drive/Docs.
4. **AI soạn email (tùy chọn):** Nếu đã cấu hình `GEMINI_API_KEY`, bấm nút soạn email từ file đính kèm để hệ thống tự gợi ý nội dung, sau đó chỉnh sửa lại theo ý muốn.
5. **Chọn người nhận (To / Cc):** Chọn GVCN theo lớp, Ban cán sự lớp, nhóm định sẵn, danh bạ CC hoặc nhập email thủ công.
6. **Phân công sinh viên (với Chiến dịch phân công):** Chọn lớp và thêm sinh viên tham gia. Khi gửi email, có thể bật tùy chọn **Kèm bảng phân công** (tự động chèn bảng hoặc đính kèm file Excel nếu > 50 sinh viên).
7. Bấm **Lưu nháp** để lưu lại, hoặc **Gửi email** để gửi ngay và chuyển trạng thái sang *Đã gửi*. Hệ thống sẽ tự động gửi email nhắc hạn 1 lần trước deadline theo số ngày đã cài đặt.

---

## 4. Đồng bộ văn bản từ eOffice (`/eoffice`)

1. Mở mục **eOffice** trên thanh menu để xem danh sách văn bản đến (có hỗ trợ tìm kiếm theo trích yếu).
2. Bấm vào một văn bản để xem chi tiết số văn bản, nơi gửi, ngày ban hành và danh sách file đính kèm.
3. Bấm **Tạo công việc** (1 click): hệ thống tự động tạo công việc với nguồn `E-Office`, tải các file đính kèm về tủ hồ sơ và mở ngay tab **Sửa** để bạn chọn người nhận và gửi email.

---

## 5. Quản lý đào tạo (`/sinh-vien`)

Gồm 3 phần quản lý chính:
- **Danh sách Sinh viên:** Lọc theo lớp/từ khóa, bấm **Đồng bộ từ DLU** và nhập mã lớp (ví dụ `ITK47C`) để lấy danh sách sinh viên mới nhất từ API nhà trường; bấm vào từng sinh viên để xem hồ sơ và lịch sử tham gia công việc/sự kiện.
- **Lớp học:** Thêm/sửa/xóa lớp, gán Giáo viên chủ nhiệm phụ trách và email lớp.
- **Giáo viên chủ nhiệm (GVCN):** Thêm/sửa/xóa thông tin GVCN (họ tên, email, SĐT) để dùng khi gửi thông báo công việc.

---

## 6. Tủ Hồ sơ tập trung (`/ho-so`)

- Mặc định hiển thị toàn bộ file đính kèm của các công việc được gom theo từng tháng (thay thế thư mục lưu trữ rời rạc trên máy cá nhân).
- Hỗ trợ **tìm kiếm** theo tên công việc/tên file, **lọc theo loại file** (PDF, Word, Excel, Ảnh, Link) và **nguồn** (Thủ công / E-Office).
- Cho phép bấm xem trực tiếp, tải xuống đúng tên gốc tiếng Việt hoặc xóa file không còn sử dụng.

---

## 7. Báo cáo & Thống kê (`/bao-cao`)

Sử dụng bộ lọc **Kỳ báo cáo** và **Khoảng thời gian** ở đầu trang để xem và xuất báo cáo:
- **Công việc theo kỳ:** Tổng hợp số lượng công việc, số việc đã kết thúc, tỷ lệ hoàn thành và số việc đã gửi theo *Ngày / Tuần / Tháng / Quý / Năm*.
- Bấm **Xuất Excel** để tải về file `.xlsx`.
