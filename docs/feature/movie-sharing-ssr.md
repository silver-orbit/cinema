# Trang chia sẻ phim render phía server (SSR)

Tài liệu mô tả luồng hoạt động, lý do kiến trúc và phương pháp đo đạc so sánh giữa trang chi tiết phim CSR (`/movies/<slug>`) và trang chia sẻ phim SSR (`/share/movies/<slug>`).

## 1. Mục tiêu và luồng sử dụng

Ứng dụng web chính (`apps/web`) là SPA nên mọi đường dẫn đều trả về cùng một tệp `index.html` với `<div id="root"></div>` rỗng. Các trình thu thập metadata của Zalo, Facebook, Messenger không chạy JavaScript nên không đọc được tên phim, mô tả và poster.

Route `GET /share/movies/:slug` ở `apps/api` giải quyết vấn đề này mà không phải chuyển toàn bộ SPA sang SSR:

1. Người dùng mở `/movies/<slug>` trên web và bấm nút **Share** (**Chia sẻ**).
2. Link chia sẻ nằm trên domain web: `https://<domain>/share/movies/<slug>`. Thiết bị có bảng chia sẻ thì web mở bảng đó, còn lại thì copy link và hiện thông báo. Nếu trình duyệt chặn copy, thông báo lỗi kèm link để copy bằng tay.
   Vercel, Nginx và Vite chuyển `/share/` sang API.
3. Khi gửi link qua ứng dụng chat, crawler nhận về HTML hoàn chỉnh có đủ thẻ `<title>`, `description`, `canonical`, `og:type`, `og:title`, `og:description`, `og:image`, `og:url` và `twitter:card`.
4. Người nhận mở link và thấy ngay poster, tên phim, phân loại tuổi, thời lượng, thể loại, ngày khởi chiếu và tóm tắt mà không cần trình duyệt chạy JavaScript.
5. Người nhận bấm **Đặt vé** để chuyển sang `<WEB_URL>/movies/<slug>` trên web SPA và chọn suất chiếu.

**Ví dụ.** An mở phim Dune, bấm **Share** rồi gửi link qua Zalo. Bình thấy khung xem trước có poster Dune, bấm vào đọc tóm tắt, sau đó bấm **Đặt vé** để chọn suất trên web.

## 2. Lý do chọn SSR cho riêng trang này

- **Đúng nhu cầu:** Chỉ trang chia sẻ phim cần HTML tĩnh giàu metadata cho crawler và hiển thị tức thì trước khi đặt vé; các màn hình tương tác phức tạp (chọn ghế, giữ chỗ, thanh toán, quản trị) giữ nguyên mô hình CSR.
- **Chi phí và độ phức tạp thấp:** Dùng `renderToStaticMarkup` từ `react-dom/server` ngay trong `apps/api`, tái sử dụng trực tiếp `CatalogMoviesService` (cùng rule chỉ trả phim `published`, trả `404` cho phim `draft`, `archived` hoặc slug sai/không tồn tại). Không cần thêm Next.js, không hydrate ở client, không để API tự gọi HTTP vào chính nó.
- **An toàn mặc định:**
  - React tự escape dữ liệu người dùng nhập (`<script>`, dấu ngoặc kép) trong cả `<body>` lẫn thuộc tính thẻ `<meta>`.
  - Trang không tải JavaScript (`script-src 'none'`), chỉ dùng CSS nội tuyến đáp ứng các mốc màn hình `360px`, `768px`, `1280px`.
  - CSP trên route `/share/movies/:slug` chỉ mở `img-src` cho đúng origin của poster (nếu có); các route khác giữ nguyên CSP mặc định của `helmet`.
  - Gắn `createRateLimit` riêng (`movie-share`) và `Cache-Control: public, max-age=300` cho phản hồi `200` (`no-store` cho trang lỗi). Giới hạn là 1200 request mỗi phút cho một IP, cao hơn API vì request đi qua Vercel có thể dùng chung IP.
  - `og:url` và `canonical` trỏ về chính link chia sẻ, vì crawler đọc lại `og:url` và trang SPA không có nội dung cho crawler. Domain lấy từ `WEB_URL`, không lấy từ request, vì trang được cache và request qua Vercel mang host của API.
  - Vượt giới hạn hoặc lỗi bất ngờ cũng trả trang HTML tiếng Việt, không lộ chi tiết lỗi.

### Cấu hình

| Nơi | Cấu hình |
| --- | --- |
| API | `WEB_URL` là địa chỉ web, ví dụ `https://staging.<domain>`. Mặc định `http://localhost:5173`. Đặt trên Render trước khi deploy, nếu không link trong trang trỏ về localhost |
| Vercel | [vercel.json](../../apps/web/vercel.json) chuyển `/share/*` theo host: `staging.<domain>` sang `api-staging.<domain>`, `<domain>` sang `api.<domain>`. URL `*.vercel.app` không khớp host nào nên vẫn mở SPA |
| Vite, Nginx | Chuyển `/share/` sang API giống `/api/` |

## 3. So sánh CSR và SSR

So `/movies/dune-438631` (CSR) với `/share/movies/dune-438631` (SSR), lấy trung vị của 5 lần chạy.

| Chỉ số | CSR | SSR |
| --- | --- | --- |
| TTFB | 0,5 ms | 5,3 ms |
| FCP | 196 ms | 44 ms |
| LCP | 556 ms (ảnh nền) | 288 ms (poster) |
| JavaScript tải về, đã nén | 260 KB, 26 file | 0 KB |
| JavaScript sau giải nén | 806 KB | 0 KB |
| Tổng dung lượng tải | 487 KB | 55 KB |
| HTML đầu tiên, sau giải nén | 851 byte | 8668 byte |
| HTML đầu tiên có tên phim | Không | Có |
| Đọc được khi tắt JavaScript | Không, trang trắng | Có |
| Đo trên staging | Chưa đo | Chưa đo |

**Cách đo.** Ngày 27/12/2026 trên máy Apple M4 10 nhân, load average từ 2 đến 3. Chromium 159 headless qua Playwright, màn hình 1280×800, không giả lập mạng chậm. Web là bản build production chạy bằng `vite preview`, API là bản build với `NODE_ENV=production`, dữ liệu từ seed. Cả hai trang đi qua cùng địa chỉ web. Mỗi lần dùng một context mới nên trình duyệt không có cache, thứ tự hai trang được đổi luân phiên. Ảnh và font tải từ Internet. 1 KB là 1000 byte.

**Đọc kết quả.**

- SSR có TTFB chậm hơn vì server phải đọc database và render, còn CSR chỉ trả một file tĩnh. Bù lại, nội dung hiện sớm hơn.
- Hai trang không có cùng số tính năng. Trang CSR còn có lịch chiếu, trailer, ảnh nền và cả bundle ứng dụng, nên chênh lệch không chỉ do cách render.
- Server và trình duyệt nằm cùng một máy nên số trên staging sẽ khác. Render Free có thể đang ngủ, hãy gọi thử một lần trước khi đo.

### Lệnh `curl` kiểm tra nhanh

```bash
curl -i "http://localhost:5173/share/movies/<slug>"
```
