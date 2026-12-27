# Kết quả kiểm thử bảo mật

Trang này đối chiếu từng yêu cầu ở mục 3.1 của đề với test trong repo. Lần chạy gần nhất là 2026-12-27, trên Postgres, Redis và stack Docker Compose local. Cột "Thực tế" chỉ ghi điều đã quan sát trong lần chạy đó.

## Bảng kết quả

| Vấn đề | Cách thử | Mong đợi | Thực tế | Test |
| --- | --- | --- | --- | --- |
| JWT giả | Sửa payload, hết hạn, sai `iss`, sai `aud`, `alg: none`, HS512 | 401 | 401 ở mọi ca | [access-token.service.test.ts](../../apps/api/test/common/auth/access-token.service.test.ts) |
| Dùng lại refresh token | Gửi lại token đã xoay vòng, hai lượt cùng lúc | 401, phiên bị thu hồi | Đúng mong đợi | [auth.routes.int.test.ts](../../apps/api/test/modules/auth/http/auth.routes.int.test.ts) |
| Thu hồi phiên khi đổi mật khẩu | Đổi và đặt lại mật khẩu rồi refresh từ thiết bị khác | Phiên khác bị thu hồi | Đúng mong đợi | [đổi](../../apps/api/test/modules/auth/http/auth-password.routes.int.test.ts), [đặt lại](../../apps/api/test/modules/auth/http/auth-password.routes.reset.int.test.ts) |
| Thu hồi phiên khi khóa tài khoản | Admin khóa tài khoản đang đăng nhập, kể cả lúc đang refresh | Refresh 401, đăng nhập 403 | Đúng mong đợi | [admin-users.routes.ban.int.test.ts](../../apps/api/test/modules/users/http/admin-users.routes.ban.int.test.ts) |
| Gọi API quản trị khi không có quyền | Gọi mọi route `/admin` trong OpenAPI bằng guest và customer | Guest 401, customer 403 | Đúng ở tất cả 94 route | [admin-access.test.ts](../../apps/api/test/security/admin-access.test.ts) |
| Rạp A xem dữ liệu rạp B | Staff và manager gọi suất, vé, khán giả, hoàn tiền, báo cáo của rạp khác | 404 hoặc không có dữ liệu | Đúng mong đợi | [suất](../../apps/api/test/modules/showtimes/http/admin-showtimes.routes.draft.int.test.ts), [vé](../../apps/api/test/modules/tickets/http/admin-tickets.routes.int.test.ts), [khán giả](../../apps/api/test/modules/tickets/http/admin-attendance.routes.int.test.ts), [hoàn tiền](../../apps/api/test/modules/refunds/http/admin-refunds.routes.int.test.ts), [báo cáo](../../apps/api/test/modules/reports/http/admin-reports.routes.int.test.ts) |
| Đổi mã đơn trên URL | Guest và customer mở, trả tiền, gửi lại vé, hoàn tiền đơn của người khác | 404 như mã không tồn tại | 404 ở mọi ca | [xem đơn](../../apps/api/test/modules/orders/http/orders.routes.checkout.int.test.ts), [trả tiền](../../apps/api/test/modules/orders/http/orders.routes.payment.int.test.ts), [gửi lại vé](../../apps/api/test/modules/orders/http/ticket-resend.int.test.ts), [hoàn tiền](../../apps/api/test/modules/refunds/http/refunds.routes.int.test.ts) |
| SQL injection | Gửi `' OR 1=1 --` vào `q` và `sort` của tám danh sách | `q` ra danh sách rỗng, `sort` ra 400 | Đúng ở cả tám danh sách | [search-injection.int.test.ts](../../apps/api/test/security/search-injection.int.test.ts) |
| XSS trên web | Đặt `<script>` vào tên phim, họ tên người đặt | Hiện thành chữ, không tạo thẻ `script` | Đúng mong đợi | [trang phim](../../apps/web/test/features/movies/public-movie-detail-page.test.tsx), [chi tiết đơn](../../apps/web/test/features/orders-admin/order-detail-page.test.tsx), [nhật ký](../../apps/web/test/features/audit-logs/audit-logs-page.test.tsx) |
| XSS trong email | Đặt `<script>` vào họ tên và nội dung thư | Đã escape | Đúng mong đợi | [emails.templates.test.ts](../../apps/notification/test/services/emails.templates.test.ts) |
| CSRF | Gọi `/auth/refresh`, `/auth/logout` và API ghi đơn từ origin lạ hoặc thiếu `Origin` | 403 | 403, phiên không đổi | [auth.routes.int.test.ts](../../apps/api/test/modules/auth/http/auth.routes.int.test.ts), [orders.routes.edit.int.test.ts](../../apps/api/test/modules/orders/http/orders.routes.edit.int.test.ts) |
| CORS | Gửi request từ origin ngoài danh sách | Không có `Access-Control-Allow-Origin` | Đúng mong đợi | [app.test.ts](../../apps/api/test/app.test.ts) |
| Nhúng trang web vào trang khác | Đọc header trang web qua Nginx | Có `X-Frame-Options: DENY` và `nosniff` | Đúng mong đợi | Kiểm tra manual với [nginx.conf](../../apps/web/nginx.conf). [vercel.json](../../apps/web/vercel.json) đặt cùng header |
| Quá tải | Body quá lớn, gọi liên tục, `limit=101` | 413, 429, 400 | Đúng mong đợi | [app.test.ts](../../apps/api/test/app.test.ts), [đăng nhập](../../apps/api/test/modules/auth/http/auth.routes.rate-limit.int.test.ts), [đơn](../../apps/api/test/modules/orders/http/orders.routes.rate-limit.int.test.ts), [soát vé](../../apps/api/test/modules/tickets/http/admin-tickets.routes.int.test.ts), [phân trang](../../apps/api/test/modules/movies/http/catalog-movies.routes.int.test.ts) |
| Callback thanh toán giả | Sai API key, thiếu API key, sai chữ ký, quá 5 phút | 401, không ghi gì | Đúng mong đợi | [payment-events.int.test.ts](../../apps/api/test/modules/orders/http/payment-events.int.test.ts) |
| Callback gửi lại | Gửi trùng sự kiện, trùng mã nhưng khác nội dung | Chỉ phát vé một lần, khác nội dung ra 409 | Đúng mong đợi | [payment-events.int.test.ts](../../apps/api/test/modules/orders/http/payment-events.int.test.ts) |
| Token dịch vụ | Sai `aud`, sai `scope`, sai khóa, HS256, quá 60 giây | 401 | 401 ở mọi ca | [service-token.test.ts](../../packages/backend/test/service-token.test.ts), [Payment](../../apps/payment/test/http/payments.routes.test.ts), [Notification](../../apps/notification/test/http/app.test.ts), [AI](../../apps/ai/test/http/chat.routes.test.ts) |
| Lộ mã băm | Đọc response đăng nhập, tài khoản, quản trị và đơn hàng, so với mã băm lưu trong DB | Không có tên trường hay giá trị băm | Đúng mong đợi | [response-secrets.int.test.ts](../../apps/api/test/security/response-secrets.int.test.ts) |
| Lộ lỗi nội bộ | Ném lỗi Postgres trong handler | Mã lỗi chung, không có tên bảng hay constraint | Đúng mong đợi | [error-handler.test.ts](../../packages/backend/test/error-handler.test.ts) |
| Bí mật trong bản build web | Tìm mẫu khóa phổ biến và khóa của stack trong `dist` | Không có | Không thấy | Kiểm tra manual |
| Bí mật trong lịch sử Git | Tìm mẫu khóa phổ biến trong mọi commit của mọi nhánh | Không có | Không thấy khóa thật, chỉ có giá trị mẫu và fixture | Kiểm tra manual |
| Thư viện có lỗ hổng | `npm audit --omit=dev --audit-level=high` | Không có mức high trở lên | Đạt | [CI](../../.github/workflows/ci.yml) |

## Giới hạn

- `admin-access.test.ts` đọc danh sách từ `openapi.json`, nên route quản trị mới tự được kiểm tra. Test chỉ kiểm guest và customer. Quyền của staff và manager nằm trong test của từng module.
- Tìm bí mật dựa trên mẫu của các loại khóa phổ biến, nên không chứng minh được là không còn bí mật dạng khác.
- Kết quả ghi cho bản chạy local. Header và HTTPS của staging, production chưa được kiểm tra ở đây.

## Chạy lại

```bash
npm test -w apps/api -- test/security
npm run test:int -w apps/api -- test/security
```

Test tích hợp cần Postgres và Redis, xem [Viết test](testing.md#tên-file-và-cách-chạy).
