# Trang chia sẻ phim render phía server (SSR)

Tài liệu mô tả luồng hoạt động, lý do kiến trúc và phương pháp đo đạc so sánh giữa trang chi tiết phim CSR (`/movies/<slug>`) và trang chia sẻ phim SSR (`/share/movies/<slug>`).

## 1. Mục tiêu và luồng sử dụng

Ứng dụng web chính (`apps/web`) là SPA nên mọi đường dẫn đều trả về cùng một tệp `index.html` với `<div id="root"></div>` rỗng. Các trình thu thập metadata của Zalo, Facebook, Messenger không chạy JavaScript nên không đọc được tên phim, mô tả và poster.

Route `GET /share/movies/:slug` ở `apps/api` giải quyết vấn đề này mà không phải chuyển toàn bộ SPA sang SSR:

1. Người dùng mở `/movies/<slug>` trên web và bấm nút **Share** (**Chia sẻ**).
2. Web sao chép đường dẫn `<API_ORIGIN>/share/movies/<slug>` (khi chạy local qua Vite hoặc Nginx proxy, đường dẫn giữ cùng origin với web và được proxy `/share/` sang API).
3. Khi gửi link qua ứng dụng chat, crawler nhận về HTML hoàn chỉnh có đủ thẻ `<title>`, `description`, `canonical`, `og:type`, `og:title`, `og:description`, `og:image`, `og:url` và `twitter:card`.
4. Người nhận mở link và thấy ngay poster, tên phim, phân loại tuổi, thời lượng, thể loại, ngày khởi chiếu và tóm tắt mà không cần trình duyệt chạy JavaScript.
5. Người nhận bấm **Đặt vé** để chuyển sang `<WEB_URL>/movies/<slug>` trên web SPA và chọn suất chiếu.

## 2. Lý do chọn SSR cho riêng trang này

- **Đúng nhu cầu:** Chỉ trang chia sẻ phim cần HTML tĩnh giàu metadata cho crawler và hiển thị tức thì trước khi đặt vé; các màn hình tương tác phức tạp (chọn ghế, giữ chỗ, thanh toán, quản trị) giữ nguyên mô hình CSR.
- **Chi phí và độ phức tạp thấp:** Dùng `renderToStaticMarkup` từ `react-dom/server` ngay trong `apps/api`, tái sử dụng trực tiếp `CatalogMoviesService` (cùng rule chỉ trả phim `published`, trả `404` cho phim `draft`, `archived` hoặc slug sai/không tồn tại). Không cần thêm Next.js, không hydrate ở client, không để API tự gọi HTTP vào chính nó.
- **An toàn mặc định:**
  - React tự escape dữ liệu người dùng nhập (`<script>`, dấu ngoặc kép) trong cả `<body>` lẫn thuộc tính thẻ `<meta>`.
  - Trang không tải JavaScript (`script-src 'none'`), chỉ dùng CSS nội tuyến đáp ứng các mốc màn hình `360px`, `768px`, `1280px`.
  - CSP trên route `/share/movies/:slug` chỉ mở `img-src` cho đúng origin của poster (nếu có); các route khác giữ nguyên CSP mặc định của `helmet`.
  - Gắn `createRateLimit` riêng (`movie-share`) và `Cache-Control: public, max-age=300` cho phản hồi `200` (`no-store` cho `404`).

## 3. So sánh CSR và SSR

So `/movies/<slug>` (CSR) với `/share/movies/<slug>` (SSR), cùng một phim, cùng môi trường và cùng cấu hình mạng.

> **Lưu ý điều kiện đo:**
> - Hai trang không có cùng số tính năng (`/movies/<slug>` có thêm dữ liệu lịch chiếu, trailer nhúng, thanh điều hướng SPA và bundle ứng dụng), nên cần ghi rõ điều này khi kết luận.
> - Nếu đo trên môi trường Render Free, dịch vụ có thể ngủ khi không dùng; hãy gọi thử một lần làm nóng trước khi bắt đầu đo 5 lần.

| Chỉ số | Cách đo | `/movies/<slug>` (CSR) | `/share/movies/<slug>` (SSR) |
| --- | --- | --- | --- |
| TTFB (trung vị 5 lần) | Lighthouse hoặc tab Performance, chạy 5 lần rồi lấy trung vị | `[Điền số liệu ms]` | `[Điền số liệu ms]` |
| FCP (trung vị 5 lần) | Lighthouse hoặc tab Performance, chạy 5 lần rồi lấy trung vị | `[Điền số liệu ms]` | `[Điền số liệu ms]` |
| LCP (trung vị 5 lần) | Lighthouse hoặc tab Performance, chạy 5 lần rồi lấy trung vị | `[Điền số liệu ms]` | `[Điền số liệu ms]` |
| Dung lượng JavaScript | Tab Network, tắt cache, lọc JS | `[Điền số liệu KB]` | `0 KB` |
| Tổng dung lượng tải | Tab Network, tắt cache | `[Điền số liệu KB]` | `[Điền số liệu KB]` |
| HTML đầu tiên có tên phim hay không | `curl` rồi tìm tên phim | Không (`<div id="root"></div>` rỗng) | Có |
| Trang còn đọc được khi tắt JavaScript hay không | Tắt JavaScript trong DevTools | Không | Có |

### Lệnh `curl` kiểm tra nhanh

```bash
curl -i "http://localhost:5173/share/movies/<slug>"
```
