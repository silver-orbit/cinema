# Redis

Redis giữ dữ liệu ngắn hạn, tự hết hạn: bộ đếm rate limit và mã OTP. Dữ liệu cần giữ lâu, cần transaction hay cần tra cứu lại thì để ở [Postgres](database.md).

## Môi trường

| Môi trường | Redis | Ghi chú |
| --- | --- | --- |
| Local | Service `redis` trong `docker/compose.yaml`, chạy cùng `npm run docker:infra` | `REDIS_URL=redis://localhost:6379` trong `.env.example` |
| CI | Service container Redis trên cổng 6379 | Cho test rate limit và OTP |
| Staging, production | Upstash (vùng Singapore, cùng vùng với Render), mỗi môi trường một database | Chỉ lead cấu hình |

- Kết nối bằng thư viện `redis` (node-redis) qua `REDIS_URL`. Upstash dùng URL `rediss://` (TLS).
- `@repo/backend/redis` có `createRedis(env, logger)`. `server.ts` của API mở kết nối trước khi listen, truyền `redisRateLimitStore` cho `createApp` rồi đóng kết nối khi tắt.
- Local chạy `redis-server --maxmemory-policy noeviction`, giống Upstash.
- Tắt eviction trên Upstash. Mọi key đều có TTL, nên Redis không đầy.
- Gói miễn phí của Upstash giới hạn số lệnh mỗi tháng, nên chỉ đưa vào Redis những gì cần. Giới hạn toàn cục cho mọi request vẫn đếm trong bộ nhớ.

## Đặt tên key

`<service>:<module>:<việc>:<định danh>`, viết thường, nối bằng dấu hai chấm. Ví dụ `api:otp:email_verification:<userId>`. Thêm loại key mới thì ghi vào bảng dưới đây.

| Key | Kiểu | TTL | Dùng cho |
| --- | --- | --- | --- |
| `api:rl:<name>:<khóa>` | string (bộ đếm) | Bằng cửa sổ của limit | Rate limit theo route (`register-ip`, `register-email`, `verify-email`, `verify-resend-ip`, `verify-resend-email`, `login-ip`, `login-email`, `google-ip`, `refresh`, `password-change`, `password-forgot-ip`, `password-forgot-email`, `password-reset-email`) |
| `api:otp:<purpose>:<userId>` | hash `{ codeHash, attempts, target? }` | 600 giây | Mã OTP đang hiệu lực |
| `api:otp:cooldown:<purpose>:<userId>` | string | 60 giây | Chờ trước khi gửi lại mã |

`purpose` là `email_verification`, `password_reset`, `email_change`. `target` giữ email nhận mã cho `email_change` và `password_reset`, hoặc dấu phiên bản mật khẩu cho `email_verification`.

## Rate limit

`redisRateLimitStore` tạo store theo tên limit. Instance dùng cùng prefix, tên và khóa sẽ đếm chung. Khi Redis lỗi, middleware cho request đi tiếp và ghi log `warn`. Giới hạn toàn cục của API vẫn đếm trong bộ nhớ. Login dùng `login-ip` (20 lượt/15 phút theo IP) và `login-email` (5 lượt/15 phút theo SHA-256 của email chuẩn hóa kết hợp IP). Refresh dùng `refresh` (30 lượt/phút theo IP), chỉ đếm request đã qua kiểm `Origin`.

Forgot password dùng `password-forgot-ip` (10 lần/15 phút theo IP) và `password-forgot-email` (5 lần/15 phút theo email); reset password dùng `password-reset-email` (10 lần/15 phút theo email). Xem ví dụ cấu hình trong [README của backend](../../packages/backend/README.md#rate-limit).

## OTP

Phần này mô tả thiết kế OTP.

Quy tắc nghiệp vụ ở [Auth](../feature/auth.md#đăng-ký-và-xác-thực-email). Module OTP đi qua một interface `OtpStore`, bản chính dùng Redis, unit test dùng bản giả trong bộ nhớ.

**Gửi mã**

1. `SET api:otp:cooldown:<purpose>:<userId> 1 NX EX 60`. Lệnh trả rỗng nghĩa là chưa đủ 60 giây: trả `AUTH.OTP_RESEND_TOO_SOON`, số giây chờ lấy từ `TTL` của key.
2. Ghi đè `api:otp:<purpose>:<userId>` bằng `{ codeHash, attempts: 0, target? }` và `EXPIRE 600` trong một `MULTI`. Mã cũ mất hiệu lực vì bị ghi đè.

**Nhập mã**: một Lua script chạy nguyên tử:

1. Không có key (hết hạn, đã dùng, chưa gửi): trả `INVALID`.
2. Khớp `codeHash`: `DEL` key, trả `target`.
3. Sai `codeHash`: `HINCRBY attempts 1`. Từ lần sai thứ 5 (`attempts >= 5`) thì `DEL` key, trả `ATTEMPTS_EXCEEDED`; bốn lần sai đầu trả `INVALID`, giữ key.

Hai request cùng gửi một mã đúng thì chỉ một request qua; hai request sai cùng lúc vẫn được đếm đủ.

- `codeHash` là HMAC-SHA256 của mã với `AUTH_OTP_SECRET`. Redis không giữ mã gốc.
- Redis không nằm trong transaction của Postgres. Luồng dùng OTP kiểm mã trước, rồi mới mở transaction để ghi Postgres. Transaction lỗi thì mã đã bị xóa, người dùng xin mã mới.
- Tạo mã sau khi transaction tạo user đã commit, rồi gửi mail.
- Redis không phản hồi khi gửi hoặc kiểm mã: trả `SERVICE_UNAVAILABLE` (503).
- Gửi lại mã đặt `attempts` về 0. Thời gian chờ 60 giây và rate limit trên endpoint nhập mã giữ cho việc đoán mã không khả thi.

### Giới hạn đặt vé

Trong cửa sổ 5 phút, `orders-guest-ip` cho phép 10 lần cấp hoặc kiểm tra phiên guest mỗi IP. `orders-create-ip` giới hạn 10 lần gửi đơn mỗi IP, `orders-create-owner` giới hạn 5 lần theo ID customer hoặc hash phiên guest. Middleware chạy trước validation nên yêu cầu sai cũng có thể bị tính. Không dùng token thô làm khóa Redis. PostgreSQL chịu trách nhiệm chống trùng ghế kể cả khi bộ đếm không khả dụng. Xem [luồng đặt vé](../feature/orders.md#tạo-đơn-148).
