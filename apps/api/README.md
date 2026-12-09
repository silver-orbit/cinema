# api

Dịch vụ chính: tài khoản, phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo. Express 5, TypeScript, ESM, Knex. Cổng mặc định `3000`. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Biến đặt trên Render xem [Deploy](../../docs/workflow/deploy.md#secret-và-biến).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` (`server.js`, `db/cli.js`, migration) |
| `npm run db:setup` | Tạo schema `api`, chạy migration và seed (`db:migrate`, `db:seed`, `db:rollback` chạy riêng từng bước) |
| `npm run openapi:generate` | Sinh `openapi.json` từ schema zod |
| `npm run openapi:lint` | Kiểm tra spec bằng Redocly |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Chạy `npm run docker:infra` ở thư mục gốc để có Postgres, user `api` và Redis. `server.ts` kiểm tra Postgres bằng `select 1` và mở kết nối Redis trước khi listen. API dùng `DATABASE_URL` và `REDIS_URL` cho hai kết nối này. Điền `JWT_SECRET` theo [file mẫu](.env.example) trước khi chạy server.

`db:seed` và `db:setup` đọc `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` và `SEED_ADMIN_NAME` từ env để tạo admin local. Seed tạo tài khoản và mật khẩu trong cùng transaction, giữ nguyên mọi tài khoản đã có cùng email. CLI chỉ cần cấu hình Postgres và các biến seed tương ứng.

Server yêu cầu `SERVICE_PRIVATE_KEY` để cấu hình khóa ký token dịch vụ của API. Sinh cặp khóa và đặt khóa công khai tương ứng ở notification theo [hướng dẫn token dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ). `NotificationClient` (`src/modules/notification/`) dùng khóa này ký token Bearer cho từng lần gọi `POST /emails` tới `NOTIFICATION_URL` (mặc định `http://localhost:3002/api/v1`, timeout `NOTIFICATION_TIMEOUT_MS=5000`) và chuyển tiếp `x-request-id` theo hợp đồng template trong `@repo/backend`. Module cần gửi mail khai báo port trong `services/` của mình, `NotificationClient` thực thi và `app.module.ts` nối khi có luồng dùng; gọi gửi mail sau khi commit transaction, lỗi được ghi log và không làm hỏng kết quả của người dùng.

## Cấu trúc

- `src/server.ts`, `src/app.ts`, `src/app.module.ts`: khởi động server, dựng app và nối module.
- `src/config/`, `src/common/`, `src/types/`: cấu hình, phần dùng chung và khai báo kiểu toàn cục.
- `src/modules/`: các module nghiệp vụ. Xem [kiến trúc backend](../../docs/architecture/backend.md), [thêm module](../../docs/guides/add-module.md) và [thêm endpoint](../../docs/guides/add-endpoint.md).
- `src/db/`: CLI, migration và seed. Xem [schema API](../../docs/architecture/database.md#schema-api).
- `src/openapi/`: công cụ sinh spec.
- `test/`: xem [quy ước viết test](../../docs/conventions/testing.md).

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |
| GET | `/docs` | Swagger UI (`/docs/openapi.json` là spec) |
| POST | `/api/v1/auth/login` | Đăng nhập bằng email và mật khẩu, nhận access token và refresh cookie |
| POST | `/api/v1/auth/refresh` | Xoay vòng refresh cookie và cấp access token mới |
| POST | `/api/v1/auth/logout` | Thu hồi phiên của refresh cookie và xóa cookie, trả 204 |
| POST | `/api/v1/auth/logout-all` | Dùng Bearer token để thu hồi mọi phiên còn hiệu lực của người gọi, trả 204 |
| GET | `/api/v1/me` | Hồ sơ của người đang đăng nhập, có `hasPassword` để web chọn "đổi" hay "đặt" mật khẩu |
| PATCH | `/api/v1/me` | Sửa `fullName`, `phone`, `dateOfBirth` (gửi `null` để xóa). Chỉ trường có gửi được cập nhật, body rỗng trả 400 |
| GET | `/api/v1/users` | Danh sách người dùng (admin), có `q`, `role`, `status`, `page`, `limit`, `sort` |
| GET | `/api/v1/users/{id}` | Chi tiết người dùng (admin) |

`/me` chỉ cần đăng nhập (`access: 'authenticated'`), không cần quyền riêng vì là hồ sơ của chính người gọi. Số điện thoại là `0` hoặc `+84` rồi 9 chữ số. Ngày sinh dạng `YYYY-MM-DD`, từ 1900-01-01 đến hôm nay theo giờ Việt Nam. Body không được đổi email, vai trò hay trạng thái: các trường lạ bị bỏ qua.

Login trả `401 AUTH.INVALID_CREDENTIALS` cho thông tin đăng nhập sai. Nếu mật khẩu đúng, email chưa xác thực trả `403 AUTH.EMAIL_NOT_VERIFIED` và tài khoản bị khóa trả `403 AUTH.ACCOUNT_BANNED`. Vượt giới hạn thử trả `429 TOO_MANY_REQUESTS`. Xem [spec OpenAPI](openapi.json) và [quy tắc đăng nhập và phiên](../../docs/features/auth.md#đăng-nhập-và-phiên).

Refresh và logout yêu cầu `Origin` trong danh sách cho phép. Refresh token không hợp lệ, hết hạn hoặc đã dùng trả `401 AUTH.INVALID_REFRESH_TOKEN`. Quá giới hạn 30 lần/phút theo IP trả `429 TOO_MANY_REQUESTS`. Logout-all chỉ xóa refresh cookie nếu nó thuộc cùng user với Bearer token.

Các module khác nhận `AuthService` qua composition để gọi `createSession(trx, userId, { remember, client })` và `revokeSessions(trx, userId, reason, { exceptSessionId }?)`. Xem [thứ tự khóa](../../docs/architecture/backend.md#transaction-auth).

## Bảng dữ liệu (schema `api`)

| Bảng | Mô tả |
| --- | --- |
| `users` | Hồ sơ, email duy nhất, ngày sinh (`date`), vai trò và trạng thái `active`/`banned` |
| `auth_identities` | Phương thức đăng nhập và hash mật khẩu |
| `auth_sessions` | Phiên đăng nhập |
| `auth_refresh_tokens` | Chuỗi refresh token theo phiên |

Chi tiết cột và ràng buộc xem [Database](../../docs/architecture/database.md).

## Test

`npm test` chạy unit test bằng Vitest, gồm các test Supertest không cần Postgres hay Redis. Dùng `bearer(role)` từ `test/helpers.ts` để test route bảo vệ và `serve(app)` để dựng server HTTP giả khi test client gọi dịch vụ khác.

Chạy `npm run docker:infra` ở gốc repo rồi chạy `npm run test:int` trong thư mục API để kiểm tra các luồng cần hạ tầng. Test login, refresh, logout, session service, migration và seed dùng Postgres qua `TEST_DATABASE_URL` từ môi trường hoặc `apps/api/.env`. Mỗi file test tạo schema riêng và xóa sau khi chạy. Test route có truy vấn cũng dùng Postgres. Test rate limit login và refresh dùng Redis qua `TEST_REDIS_URL`.
