# api

Dịch vụ chính: tài khoản, phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo. Express 5, TypeScript, ESM, Knex. Cổng mặc định `3000`. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Xem [env của API trên Render](../../docs/workflow/deploy.md#api-render).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` (`server.js`, `db/cli.js`, migration) |
| `npm run db:setup` | Tạo schema `api`, chạy migration và seed (`db:migrate`, `db:seed`, `db:rollback` chạy riêng từng bước) |
| `npm run openapi:generate` | Sinh `openapi.json` từ schema zod |
| `npm run openapi:lint` | Kiểm tra spec bằng Redocly |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Chạy `npm run docker:infra` ở thư mục gốc để có Postgres, user `api` và Redis. `server.ts` kiểm tra Postgres bằng `select 1` và mở kết nối Redis trước khi listen. API dùng `DATABASE_URL` và `REDIS_URL` cho hai kết nối này. Điền `JWT_SECRET` và `AUTH_OTP_SECRET` theo [file mẫu](.env.example) trước khi chạy server.

`db:seed` và `db:setup` đọc `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` và `SEED_ADMIN_NAME` từ env để tạo admin local. Seed tạo tài khoản và mật khẩu trong cùng transaction, giữ nguyên mọi tài khoản đã có cùng email. CLI chỉ cần cấu hình Postgres và các biến seed tương ứng.

`db:seed` cũng tạo mỗi vai trò một tài khoản demo, dùng chung mật khẩu trong `SEED_DEMO_PASSWORD` (local: `demo12345` theo [file mẫu](.env.example)). Không đặt biến này thì seed bỏ qua. Staging truy cập công khai và có tài khoản admin demo, nên **phải đặt mật khẩu riêng ở staging và không đặt biến này ở production**.

| Vai trò | Email |
| --- | --- |
| `customer` | `demo-customer@cinema.local` |
| `staff` | `demo-staff@cinema.local` |
| `manager` | `demo-manager@cinema.local` |
| `admin` | `demo-admin@cinema.local` |

Server yêu cầu `SERVICE_PRIVATE_KEY` để cấu hình khóa ký token dịch vụ của API. Sinh cặp khóa và đặt khóa công khai tương ứng ở notification theo [hướng dẫn token dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ). `NotificationClient` (`src/modules/notification/`) dùng khóa này ký token Bearer cho từng lần gọi `POST /emails` tới `NOTIFICATION_URL` (mặc định `http://localhost:3002/api/v1`, timeout `NOTIFICATION_TIMEOUT_MS=5000`) và chuyển tiếp `x-request-id` theo hợp đồng template trong `@repo/backend`. Module cần gửi mail khai báo port trong `services/` của mình, `NotificationClient` thực thi và `app.module.ts` nối khi có luồng dùng; gọi gửi mail sau khi commit transaction, lỗi được ghi log và không làm hỏng kết quả của người dùng.

### Google sign-in trên máy

`POST /auth/google` cần `GOOGLE_CLIENT_ID`. Thiếu biến này thì route trả `503`, các route khác vẫn chạy. Mỗi người tự tạo một OAuth client cho localhost:

1. Vào [Google Cloud Console](https://console.cloud.google.com/), tạo hoặc chọn một project.
2. **Google Auth Platform → Branding**: điền tên app và email hỗ trợ. Ở **Audience**, chọn **External** và để trạng thái **Testing**, rồi thêm email Google dùng để thử vào **Test users**.
3. **Clients → Create client**, Application type **Web application**.
4. **Authorized JavaScript origins**: thêm `http://localhost:5173` (thêm `http://localhost:8080` nếu chạy web bằng Docker). Nút Google không dùng redirect, nên bỏ trống **Authorized redirect URIs**.
5. Bấm **Create**, chép **Client ID** (dạng `<số>-<chuỗi>.apps.googleusercontent.com`) vào `GOOGLE_CLIENT_ID` trong `apps/api/.env`. Web dùng cùng Client ID này cho nút Google.

API chỉ cần Client ID. Không chép client secret vào `.env`, code hay chat; nếu secret bị lộ, vào client đó tạo secret mới rồi xóa secret cũ. Client cho domain thật do lead tạo và đặt trên Render.

## Cấu trúc

- `src/server.ts`, `src/app.ts`, `src/app.module.ts`: khởi động server, dựng app và nối module.
- `src/config/`, `src/common/`, `src/types/`: cấu hình, phần dùng chung và khai báo kiểu toàn cục.
- `src/modules/`: các module nghiệp vụ. Xem [kiến trúc backend](../../docs/architecture/backend.md), [thêm module](../../docs/feature/guide.md#thêm-module-backend) và [thêm endpoint](../../docs/feature/guide.md#thêm-endpoint).
- `src/db/`: CLI, migration và seed. Xem [schema API](../../docs/architecture/database.md#schema-api).
- `src/openapi/`: công cụ sinh spec.
- `test/`: xem [quy ước viết test](../../docs/convention/testing.md).

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |
| GET | `/docs` | Swagger UI (`/docs/openapi.json` là spec) |
| POST | `/api/v1/auth/register` | Đăng ký tài khoản `customer` (hoặc cập nhật tài khoản chưa xác thực) và gửi mã OTP, trả 201 `{ email }` |
| POST | `/api/v1/auth/verify-email` | Xác thực email bằng mã OTP, cấp access token và refresh cookie |
| POST | `/api/v1/auth/verify-email/resend` | Gửi lại mã xác thực email (nếu chưa xác thực), trả 202 |
| POST | `/api/v1/auth/login` | Đăng nhập bằng email và mật khẩu, nhận access token và refresh cookie |
| POST | `/api/v1/auth/google` | Đăng nhập hoặc đăng ký bằng ID token của nút Google, nhận access token và refresh cookie |
| POST | `/api/v1/auth/refresh` | Xoay vòng refresh cookie và cấp access token mới |
| POST | `/api/v1/auth/logout` | Thu hồi phiên của refresh cookie và xóa cookie, trả 204 |
| POST | `/api/v1/auth/logout-all` | Dùng Bearer token để thu hồi mọi phiên còn hiệu lực của người gọi, trả 204 |
| POST | `/api/v1/auth/password/change` | Đổi mật khẩu bằng mật khẩu hiện tại và thu hồi các thiết bị khác, trả 204 |
| GET | `/api/v1/auth/password/options` | Chọn hành động mật khẩu cho tài khoản hiện tại: `change` hoặc `set_via_email` |
| POST | `/api/v1/auth/password/forgot` | Yêu cầu mã OTP đặt lại mật khẩu, luôn trả 202 với email hợp lệ |
| POST | `/api/v1/auth/password/reset` | Đặt mật khẩu mới bằng email và mã OTP, trả 204 |
| GET | `/api/v1/me` | Hồ sơ của người đang đăng nhập |
| PATCH | `/api/v1/me` | Sửa `fullName`, `phone`, `dateOfBirth` (gửi `null` để xóa). Chỉ trường có gửi được cập nhật, body rỗng trả 400 |
| POST | `/api/v1/me/email` | Gửi mã OTP đổi email tới địa chỉ mới (chỉ `customer`), trả 202 |
| POST | `/api/v1/me/email/confirm` | Xác nhận mã OTP để đổi email và trả hồ sơ mới |
| GET | `/api/v1/me/sessions` | Danh sách phiên còn hiệu lực của người đang đăng nhập (mới dùng gần đây nhất trước) |
| DELETE | `/api/v1/me/sessions/{id}` | Thu hồi một phiên khác của người đang đăng nhập (`session_deleted`), trả 204 |
| GET | `/api/v1/catalog/cinemas` | Danh sách rạp `active` công khai trên toàn chuỗi (không giới hạn theo scope JWT của nhân viên), hỗ trợ `q`, `province`, `page`, `limit`, `sort` (`name`, `province`) |
| GET | `/api/v1/catalog/cinemas/{slug}` | Chi tiết rạp `active` công khai (địa chỉ, liên hệ, `id`, `slug` và tóm tắt phòng `active`, không nhúng layout/suất); rạp `draft`/`inactive`/`closed` hoặc thiếu trả `404 CINEMA.NOT_FOUND` |
| GET | `/api/v1/cinemas` | Danh sách rạp theo phạm vi của người gọi (`staff`/`manager` chỉ thấy rạp được gán, `admin` thấy tất cả), hỗ trợ `q`, `status`, `province`, `page`, `limit`, `sort` |
| POST | `/api/v1/cinemas` | Admin tạo rạp mới ở trạng thái `draft`, trả `201`. Trùng slug trả `409 CINEMA.SLUG_TAKEN` |
| GET | `/api/v1/cinemas/{id}` | Chi tiết rạp theo phạm vi (`404 CINEMA.NOT_FOUND` nếu không tồn tại hoặc ngoài scope) |
| PATCH | `/api/v1/cinemas/{id}` | Admin cập nhật thông tin hoặc đổi `status` (`draft → active ↔ inactive → closed`). Rạp `closed` trả `422 CINEMA.CLOSED`; ngừng/đóng khi có suất đang chạy/sắp tới trả `409 CINEMA.SCHEDULED` |
| DELETE | `/api/v1/cinemas/{id}` | Admin xóa rạp `draft` chưa có tham chiếu, trả `204`. Khác `draft` trả `422 CINEMA.NOT_DRAFT`; có phòng/nhân viên/suất/sản phẩm tham chiếu trả `409 CINEMA.IN_USE` |
| GET | `/api/v1/rooms/{id}/layouts` | Danh sách version layout của phòng theo phạm vi rạp (`staff`/`manager`/`admin`, quyền `layouts:read`), mới nhất trước, kèm `status`, `publishedAt`, kích thước lưới, `seatCount` và `capacity` |
| GET | `/api/v1/room-layouts/{id}` | Chi tiết một version layout kèm danh sách ghế đầy đủ cho viewer theo phạm vi rạp (`layouts:read`) |
| GET | `/api/v1/rooms/{id}/layout-draft` | Admin đọc `data.draft`. Trả null khi chưa có draft |
| PUT | `/api/v1/rooms/{id}/layout-draft` | Lưu toàn bộ lưới và ghế. Trả layout đã đánh nhãn |
| DELETE | `/api/v1/rooms/{id}/layout-draft` | Admin gửi query `expectedDraftId` và `expectedUpdatedAt` (UTC, chính xác đến mili giây) để xóa draft và ghế của nó (`204`). Nếu ID hoặc thời điểm cập nhật đã đổi, API trả `409 LAYOUT.CHANGED`. Bản published và retired được giữ nguyên. |
| POST | `/api/v1/rooms/{id}/layout-draft/copy` | Admin copy từ `{ sourceLayoutId }` của cùng phòng sang draft mới (`201`), giữ nguyên nguồn; trả `409 LAYOUT.DRAFT_EXISTS` nếu đã có draft |
| POST | `/api/v1/rooms/{id}/layout-draft/publish` | Gửi expectedDraftId và expectedUpdatedAt của draft đã lưu. Bản cũ trả 409 LAYOUT.CHANGED nếu draft đã thay đổi |
| GET | `/api/v1/seat-types` | Danh sách loại ghế (`staff`/`manager`/`admin`, quyền `seat-types:read`), hỗ trợ `q`, `width`, `maxOccupancy`, `page`, `limit`, `sort` |
| POST | `/api/v1/seat-types` | Admin tạo loại ghế mới (`code` chuẩn hóa chữ hoa, `width` và `maxOccupancy` nguyên 1–4 độc lập), trả `201`. Trùng mã trả `409 SEAT_TYPE.CODE_TAKEN` |
| PATCH | `/api/v1/seat-types/{code}` | Admin sửa tên hoặc kích thước/sức chứa (`code` bất biến). Chặn đổi `width`/`maxOccupancy` khi đã có ghế dùng (`409 SEAT_TYPE.IN_USE`), vẫn cho đổi `name` |
| DELETE | `/api/v1/seat-types/{code}` | Admin xóa loại ghế chưa được ghế hoặc bảng giá tham chiếu, trả `204`. Đang dùng trả `409 SEAT_TYPE.IN_USE` |
| GET | `/api/v1/concessions` | Danh sách danh mục sản phẩm (`staff`/`manager`/`admin`, quyền `concessions:read`), hỗ trợ `q`, `type`, `status`, `page`, `limit`, `sort` |
| POST | `/api/v1/concessions` | Admin tạo sản phẩm mới (`code` chuẩn hóa chữ hoa, `price` nguyên VND ≥ 0, `status` mặc định `active`), trả `201`. Trùng mã trả `409 CONCESSION.CODE_TAKEN` |
| GET | `/api/v1/concessions/{id}` | Chi tiết sản phẩm (`concessions:read`), không tồn tại trả `404 CONCESSION.NOT_FOUND` |
| PATCH | `/api/v1/concessions/{id}` | Admin sửa thông tin danh mục hoặc `status` (`active`/`inactive`), trả `200`. Trùng mã trả `409 CONCESSION.CODE_TAKEN` |
| DELETE | `/api/v1/concessions/{id}` | Admin xóa sản phẩm chưa có tham chiếu, trả `204`. Đang được cấu hình rạp/lịch sử tham chiếu trả `409 CONCESSION.IN_USE` |
| GET | `/api/v1/cinemas/{id}/concessions` | Danh sách cấu hình sản phẩm của rạp theo phạm vi (`concessions:read`, ngoài scope trả `404 CONCESSION.NOT_FOUND`), hỗ trợ `page`, `limit` |
| GET | `/api/v1/cinemas/{id}/concessions/{concessionId}` | Chi tiết cấu hình sản phẩm tại rạp theo phạm vi (`concessions:read`), trả `CinemaConcessionDto` kèm `priceOverride` và `effectivePrice` |
| PUT | `/api/v1/cinemas/{id}/concessions/{concessionId}` | Admin cấu hình idempotent `{ active, priceOverride }` (`null` kế thừa giá gốc, `0` là giá hợp lệ); rạp `closed` trả `422 CONCESSION.CINEMA_CLOSED` |
| DELETE | `/api/v1/cinemas/{id}/concessions/{concessionId}` | Admin gỡ liên kết sản phẩm khỏi rạp (`204`, không xóa sản phẩm gốc); đang bị tham chiếu trả `409 CONCESSION.IN_USE` |
| GET | `/api/v1/catalog/cinemas/{id}/concessions` | Public catalog sản phẩm đang bán tại rạp `active` (cả sản phẩm gốc và offering đều `active`), trả `effectivePrice` do BE tính |
| GET | `/api/v1/users` | Danh sách người dùng (admin), có `q`, `role`, `status`, `emailVerified`, `page`, `limit`, `sort`. Mỗi user kèm `providers` và `hasPassword` |
| GET | `/api/v1/users/{id}` | Chi tiết người dùng (admin) |
| POST | `/api/v1/users` | Admin tạo tài khoản `staff`, `manager` hoặc `admin` với `email`, `fullName`, `role`, `password`. Gửi thêm `cinemaId` cho staff/manager. Email coi như đã xác thực, không gửi mail, trả 201. Trùng trả `409 USER.EMAIL_TAKEN` |
| POST | `/api/v1/users/{id}/password` | Admin đặt lại mật khẩu (`newPassword`) và thu hồi mọi phiên của `staff`, `manager` hoặc `admin`, trả 204. Với `customer`, trả `403 FORBIDDEN` |
| PATCH | `/api/v1/users/{id}` | Admin sửa `fullName`, `email`, `phone`, `dateOfBirth`. Email mới coi như đã xác thực, trùng trả `409 USER.EMAIL_TAKEN` |
| PATCH | `/api/v1/users/{id}/role` | Admin đổi vai trò với `{ role, cinemaId? }` và thu hồi mọi phiên nếu có thay đổi. `422 USER.CANNOT_CHANGE_OWN_ROLE` khi tự đổi, `422 USER.LAST_ADMIN` khi hạ admin cuối cùng |
| PUT | `/api/v1/users/{id}/cinema` | Admin đổi rạp cho staff/manager bằng `{ cinemaId }`. Rạp thiếu hoặc đã đóng trả `404 USER.CINEMA_NOT_FOUND`. Sai vai trò trả `422 USER.INVALID_CINEMA`. Gán lại cùng rạp trả 200 và giữ phiên. |
| POST | `/api/v1/users/{id}/ban` | Admin ban user, body `{ reason? }` (tối đa 500 ký tự, lưu vào audit log), thu hồi mọi phiên. `409 USER.ALREADY_BANNED`, `422 USER.CANNOT_BAN_SELF`, `422 USER.LAST_ADMIN` |
| POST | `/api/v1/users/{id}/unban` | Admin gỡ ban, user tự đăng nhập lại. `409 USER.ALREADY_ACTIVE` |
| GET | `/api/v1/audit-logs` | Nhật ký thao tác của nhân viên (admin), mới nhất trước, có `actorId`, `action`, `targetType`, `targetId`, `from`, `to`, `page`, `limit` |

`/me` chỉ cần đăng nhập (`access: 'authenticated'`), không cần quyền riêng vì là hồ sơ của chính người gọi. Số điện thoại là `0` hoặc `+84` rồi 9 chữ số. Ngày sinh dạng `YYYY-MM-DD`, từ 1900-01-01 đến hôm nay theo giờ Việt Nam. Body không được đổi email, vai trò hay trạng thái: các trường lạ bị bỏ qua.

Đổi email bằng OTP (`POST /api/v1/me/email`, `POST /api/v1/me/email/confirm`) chỉ cho phép vai trò `customer` (`staff`, `manager`, `admin` nhận `403 FORBIDDEN` ở cả hai bước). Bước gửi mã trả `202` khi `notification` xác nhận đã nhận yêu cầu gửi template `email-change` tới `newEmail`. Redis lỗi hoặc `notification` chưa xác nhận thì trả `503 SERVICE_UNAVAILABLE`. Email trùng email hiện tại trả `422 USER.EMAIL_UNCHANGED`. Bước xác nhận mới kiểm tra email đã được dùng (`409 USER.EMAIL_TAKEN` nếu đã có người dùng), cập nhật email, giữ nguyên `email_verified_at` và trả về `MeDto`.

`/me/sessions` cũng dùng `access: 'authenticated'`. `GET /api/v1/me/sessions` chỉ trả các phiên còn hiệu lực của người gọi (sắp từ `lastUsedAt` mới nhất trước), kèm tên thiết bị rút gọn từ `User-Agent` (chuỗi lạ trả `"Unknown device"`), `ipAddress`, `createdAt`, `lastUsedAt` và cờ `current`. `DELETE /api/v1/me/sessions/{id}` thu hồi phiên theo ID với lý do `session_deleted`; phiên của người khác, không tồn tại hoặc không còn hiệu lực trả `404 AUTH.SESSION_NOT_FOUND`, xóa phiên hiện tại trả `422 AUTH.CANNOT_REVOKE_CURRENT_SESSION` (web dùng `POST /api/v1/auth/logout` để đăng xuất thiết bị hiện tại).

Login trả `401 AUTH.INVALID_CREDENTIALS` cho thông tin đăng nhập sai. Nếu mật khẩu đúng, email chưa xác thực trả `403 AUTH.EMAIL_NOT_VERIFIED` và tài khoản bị khóa trả `403 AUTH.ACCOUNT_BANNED`. Vượt giới hạn thử trả `429 TOO_MANY_REQUESTS`. Xem [spec OpenAPI](openapi.json) và [quy tắc đăng nhập và phiên](../../docs/feature/auth.md#đăng-nhập-và-phiên).

Google sign-in nhận `credential` (ID token) từ nút Google Identity Services ở web. API kiểm tra chữ ký bằng khóa công khai của Google, `iss`, `aud` bằng `GOOGLE_CLIENT_ID`, hạn dùng và `email_verified`, rồi xử lý theo thứ tự: tài khoản đã liên kết với Google `sub` này thì đăng nhập; có tài khoản cùng email thì liên kết vào; chưa có thì tạo khách hàng mới với email đã xác thực và không có mật khẩu. Nếu tài khoản cùng email chưa xác thực email, API xóa mật khẩu và thu hồi mọi phiên của nó (lý do `google_linked`) trước khi liên kết, vì người đăng ký trước có thể không phải chủ email. Token sai trả `422 AUTH.GOOGLE_TOKEN_INVALID`, email Google chưa xác thực trả `422 AUTH.GOOGLE_EMAIL_NOT_VERIFIED`, tài khoản bị khóa trả `403 AUTH.ACCOUNT_BANNED`, request khác đổi cùng tài khoản đồng thời trả `409 CONFLICT` (web thử lại), thiếu `GOOGLE_CLIENT_ID` trả `503`. Giới hạn 20 lần mỗi 15 phút theo IP.

Refresh và logout yêu cầu `Origin` trong danh sách cho phép. Refresh token không hợp lệ, hết hạn hoặc đã dùng trả `401 AUTH.INVALID_REFRESH_TOKEN`. Quá giới hạn 30 lần/phút theo IP trả `429 TOO_MANY_REQUESTS`. Logout-all chỉ xóa refresh cookie nếu nó thuộc cùng user với Bearer token.

Đổi mật khẩu (`POST /api/v1/auth/password/change`) dùng `access: 'authenticated'`. Mật khẩu mới dài 8–72 byte UTF-8. Sai mật khẩu hiện tại trả `422 AUTH.CURRENT_PASSWORD_INVALID`, tài khoản chưa có mật khẩu (chỉ đăng nhập Google) trả `422 AUTH.PASSWORD_NOT_SET`, mật khẩu mới trùng mật khẩu cũ trả `422 AUTH.PASSWORD_UNCHANGED`. Đổi thành công thu hồi các phiên khác của người gọi (`password_changed`) và giữ nguyên phiên hiện tại; giới hạn 5 lần mỗi 15 phút theo người dùng (`password-change`).

`GET /api/v1/auth/password/options` chỉ đọc và yêu cầu đăng nhập. API trả `data.action: "change"` nếu tài khoản có password identity, hoặc `"set_via_email"` nếu chưa có (ví dụ tài khoản chỉ đăng nhập Google); `/me` không chứa `hasPassword`.

Quên mật khẩu (`POST /api/v1/auth/password/forgot`) nhận `{ email }` và luôn trả `202` với email hợp lệ, dù email chưa có tài khoản, thuộc tài khoản bị ban hoặc đang trong cooldown. Chỉ tài khoản `active` đã hết cooldown được cấp OTP mục đích `password_reset` và gửi template `password-reset`. Lỗi Redis trả `503 SERVICE_UNAVAILABLE`. Rate limit là 10 lần/15 phút theo IP (`password-forgot-ip`) và 5 lần/15 phút theo email (`password-forgot-email`).

Đặt lại mật khẩu (`POST /api/v1/auth/password/reset`) nhận `{ email, code, newPassword }`, trong đó mật khẩu mới theo `passwordSchema` (8–72 byte UTF-8). Mã OTP hợp lệ sẽ tạo hoặc cập nhật password identity, đánh dấu email đã xác thực nếu cần và thu hồi mọi phiên (`password_reset`) trong cùng transaction. Tài khoản không tồn tại, bị ban hoặc mã sai trả `422 AUTH.OTP_INVALID`; nhập sai 5 lần trả `422 AUTH.OTP_ATTEMPTS_EXCEEDED`; Redis lỗi trả `503 SERVICE_UNAVAILABLE`. Rate limit là 10 lần/15 phút theo email (`password-reset-email`). Người dùng chỉ đăng nhập Google cũng có thể dùng luồng này để đặt mật khẩu lần đầu.

Đăng ký (`POST /api/v1/auth/register`) dùng `passwordSchema` (8–72 byte UTF-8) từ `@repo/contracts` và tạo tài khoản `customer` chưa xác thực. Khi đăng ký lại, API cấp OTP trước khi đổi tên và mật khẩu. Lỗi cooldown `429` giữ thông tin cũ, email đã xác thực trả `409 USER.EMAIL_TAKEN`. API gửi yêu cầu gửi OTP sau khi commit, trả `201` khi `notification` xác nhận và `503` khi Redis lỗi hoặc `notification` chưa xác nhận.

Xác thực email (`POST /api/v1/auth/verify-email`) kiểm mã trước, rồi đối chiếu phiên bản mật khẩu, đánh dấu `email_verified_at` và tạo phiên (`remember: false`) trong cùng transaction. Email không tồn tại hoặc đã xác thực trả `422 AUTH.OTP_INVALID`, tài khoản bị khóa trả `403 AUTH.ACCOUNT_BANNED`. Gửi lại mã (`POST /api/v1/auth/verify-email/resend`) luôn trả `202` với email không tồn tại hoặc đã xác thực. Rate limit: `register-ip` (10/15m), `register-email` (5/15m), `verify-email` (10/15m), `verify-resend-ip` (10/15m), `verify-resend-email` (5/15m).

Các module khác nhận `AuthService` qua composition để gọi `createSession(trx, userId, { remember, client })` và `revokeSessions(trx, userId, reason, { exceptSessionId }?)`. Xem [thứ tự khóa](../../docs/architecture/backend.md#transaction-auth).

Module `auth` còn cung cấp `OtpService` và `RedisOtpStore` (dùng chung cho xác thực email, quên mật khẩu và đổi email; không có endpoint riêng). Mã OTP gồm 6 chữ số, băm bằng HMAC-SHA256 với `AUTH_OTP_SECRET` và chỉ lưu trong Redis (`ttl = 600s`, `cooldown = 60s`, tối đa 5 lần nhập sai); kiểm mã trước khi mở transaction Postgres và cấp mã sau khi commit. Lỗi dùng chung gồm `422 AUTH.OTP_INVALID`, `422 AUTH.OTP_ATTEMPTS_EXCEEDED`, `429 AUTH.OTP_RESEND_TOO_SOON` (kèm `Retry-After`) và `503 SERVICE_UNAVAILABLE` khi Redis không phản hồi. Xem [thiết kế OTP trong Redis](../../docs/architecture/redis.md#otp).

Thao tác ghi của nhân viên phải gọi `AuditLogsService.record(trx, { actorId, action, targetType, targetId, changes, reason, ipAddress, requestId })` (module `audit-logs`) trong cùng transaction: ghi log lỗi thì thao tác cũng rollback. Tạo `changes` bằng `diffChanges(before, after, fields)`, hàm này chỉ giữ trường đã đổi và luôn bỏ mật khẩu, hash. Thêm `action` hoặc `targetType` mới thì sửa `audit-logs.model.ts` và viết migration đổi `CHECK`.

Quản lý rạp (`/api/v1/cinemas`): `GET` dùng quyền `cinemas:read` và tự lọc theo `scopeToCinema` / `inCinemaScope` (nhân viên ngoài scope nhận `404 CINEMA.NOT_FOUND`). `POST`, `PATCH`, `DELETE` yêu cầu quyền `cinemas:manage` (chỉ `admin`), kiểm tra chuyển trạng thái hợp lệ (`draft → active ↔ inactive → closed`, `closed` là terminal), chặn ngừng/đóng khi còn suất chiếu đang chạy hoặc sắp tới qua `CinemaShowtimeUsage`, chặn đóng khi còn nhân viên được gán (`409 CINEMA.IN_USE`), chặn xóa rạp khác `draft` hoặc đang bị tham chiếu (`409 CINEMA.IN_USE`) và ghi audit (`cinema.create`, `cinema.update`, `cinema.status_change`, `cinema.delete`) trong cùng transaction. Catalog rạp công khai (`/api/v1/catalog/cinemas`, `/api/v1/catalog/cinemas/{slug}`) chỉ expose rạp và phòng `active` trên toàn chuỗi, bỏ qua scope rạp trong JWT nhân viên, không trả dữ liệu vận hành hay sơ đồ ghế.

Quản lý loại ghế (`/api/v1/seat-types`): `GET` dùng quyền `seat-types:read`; `POST`, `PATCH`, `DELETE` yêu cầu quyền `seat-types:manage` (chỉ `admin`). `code` được chuẩn hóa chữ hoa theo `seatTypeCodeSchema` và bất biến sau khi tạo; `width` (số ô trên lưới) và `maxOccupancy` (sức chứa người) là hai số nguyên `1–4` độc lập. Không cho đổi `width`/`maxOccupancy` khi đã có bản ghi trong `seats` và không cho xóa khi đang bị `seats` hoặc `seat_prices` tham chiếu (`409 SEAT_TYPE.IN_USE`). Mọi thao tác ghi đều ghi audit (`seat_type.create`, `seat_type.update`, `seat_type.delete`) bằng `targetKey: code` trong cùng transaction.

Quản lý danh mục sản phẩm (`/api/v1/concessions`): `GET` dùng quyền `concessions:read`; `POST`, `PATCH`, `DELETE` yêu cầu quyền `concessions:manage` (chỉ `admin`). `code` được chuẩn hóa chữ hoa và duy nhất (`409 CONCESSION.CODE_TAKEN`), `price` là số nguyên VND không âm (0–2.147.483.647), `imageUrl` kiểm tra URL `http`/`https`. Chuyển `status` sang `inactive` sẽ ngừng bán mới mà không làm mất cấu hình riêng theo rạp ở `cinema_concessions`; xóa sản phẩm đang có tham chiếu bị chặn với `409 CONCESSION.IN_USE`. Mọi thao tác ghi đều whitelist trường cho phép và ghi audit (`concession.create`, `concession.update`, `concession.status_change`, `concession.delete`) trong cùng transaction.

Cấu hình sản phẩm theo rạp (`/api/v1/cinemas/{id}/concessions...` và `/api/v1/catalog/cinemas/{id}/concessions`): `GET` dùng quyền `concessions:read` và kiểm tra `inCinemaScope` (ngoài scope trả `404 CONCESSION.NOT_FOUND`); `PUT` và `DELETE` yêu cầu quyền `concessions:manage` (chỉ `admin`), khóa rạp và sản phẩm cha trong transaction, ghi audit (`cinema_concession.create`, `cinema_concession.update`, `cinema_concession.delete`) với `targetKey: "${cinemaId}:${concessionId}"`. `priceOverride: null` kế thừa giá danh mục, `0` là giá hợp lệ. Public catalog chỉ trả sản phẩm khi rạp `active`, sản phẩm `active` và offering `active = true`, kèm `effectivePrice` do BE tính. `db:seed` (`04_demo_concessions.ts`) tự tạo sẵn các sản phẩm và cấu hình demo cho `cinema-demo` khi đặt `SEED_DEMO_PASSWORD`.

## Bảng dữ liệu (schema `api`)

| Bảng | Mô tả |
| --- | --- |
| `users` | Hồ sơ, email duy nhất, ngày sinh (`date`), vai trò và trạng thái `active`/`banned` |
| `auth_identities` | Phương thức đăng nhập và hash mật khẩu |
| `auth_sessions` | Phiên đăng nhập |
| `auth_refresh_tokens` | Chuỗi refresh token theo phiên |
| `audit_logs` | Nhật ký thao tác của nhân viên, chỉ thêm |

Chi tiết cột và ràng buộc xem [Database](../../docs/architecture/database.md).

### Phân rạp cho nhân viên

`Me` và `UserAdmin` có `cinemaId` nullable. Khi cập nhật từ Sprint 1, xem [các bước backfill](../../docs/feature/auth.md#nâng-cấp-phạm-vi-rạp) trước khi migrate. Sau hai migration catalog, migration thứ ba siết quyền và mở rộng audit. Xem [quy tắc role, JWT và scope](../../docs/feature/auth.md#vai-trò-và-quyền). Test bằng `npm run test:int -- test/modules/users/http/admin-users.routes.cinema.int.test.ts`.

### Catalog

Chạy `npm run db:migrate` trong `apps/api` trên PostgreSQL 17. Hai migration catalog tạo 15 bảng và ba loại ghế mặc định. Xem [preflight và quyền cài btree_gist](../../docs/feature/guide.md#migration-và-dữ-liệu-nền) trước khi chạy trên DB dùng chung.

Trong `cinemas` và `movies`, service dùng repository của module. Khi cần kiểm tra suất đã tham chiếu tài nguyên, truyền `ShowtimeUsageReader` qua port của module nhận. Xem [repository, thứ tự khóa và ví dụ theo transaction](../../docs/feature/guide.md#repository-catalog).

Xem [contract editor và cách tái sử dụng layout](../../docs/feature/cinemas.md#api-sơ-đồ-phòng). Chạy `npm run test:int -- test/modules/cinemas/http/layout.routes.int.test.ts` để kiểm tra lưu đồng thời, publish và rollback khi ghi audit thất bại.

### Suất chiếu

Xem [API lập lịch và mở bán](../../docs/feature/movies.md#api-lập-lịch-và-mở-bán). Chạy `npm run test:int -- test/modules/showtimes` để kiểm tra quyền theo rạp, xung đột lịch, giá, layout và audit. Bộ test tự tạo dữ liệu bằng [fixture catalog](test/support/factories/catalog.ts) trên schema riêng.

## Test

Test của API đặt theo cấu trúc `src/`, ví dụ `test/modules/movies/http/movies.routes.int.test.ts`. Dùng alias `@test/support/` cho helper và fixture. Chạy `npm run test:e2e` cho các file `*.e2e.test.ts` khi có. Xem [quy ước test](../../docs/convention/testing.md).

`npm test` chạy unit test bằng Vitest, gồm các test Supertest không cần Postgres hay Redis. Dùng `bearer(role)` từ `test/support/helpers.ts` để test route bảo vệ và `serve(app)` để dựng server HTTP giả khi test client gọi dịch vụ khác.

`npm test` chạy độc lập với Postgres và Redis; unit test luồng đặt lại mật khẩu nằm trong `test/modules/auth/services/password.service.test.ts`. Chạy `npm run docker:infra` ở gốc repo rồi chạy `npm run test:int` trong thư mục API để kiểm tra các luồng cần hạ tầng, bao gồm `test/modules/auth/http/auth.routes.password-reset.int.test.ts`. Test login, refresh, logout, session service, migration và seed dùng Postgres qua `TEST_DATABASE_URL` từ môi trường hoặc `apps/api/.env`. Mỗi file test tạo schema riêng và xóa sau khi chạy. Test route có truy vấn cũng dùng Postgres. Test rate limit và OTP dùng Redis qua `TEST_REDIS_URL`; unit test `OtpService` (`test/modules/auth/services/otp.service.test.ts`) dùng `FakeOtpStore` trong bộ nhớ và đồng hồ giả.

### Giá vé theo suất

[Hai API giá công khai và xem thử](../../docs/feature/movies.md#api-giá-vé-theo-suất) dùng cùng công thức với bước công bố suất. Chạy `npm run test:int -- test/modules/pricing test/modules/showtimes test/db/seeds` trong thư mục API để kiểm tra.

`npm run db:seed` tạo bảng giá nền toàn chuỗi từ 01/01/2026 cho các mã đang tồn tại gồm STANDARD 75.000, VIP 90.000 và COUPLE 150.000 đồng. Chạy lại chỉ bổ sung dòng thiếu, giữ nguyên giá đã sửa, kể cả 0. Seed bỏ qua nếu đã có bảng toàn chuỗi khác. Loại ghế tự tạo cần được cấu hình giá trước khi công bố suất.

### Chuyển danh mục combo sang concessions

API quản trị và catalog đổi đoạn đường dẫn `combos` thành `concessions`, tham số `comboId` thành `concessionId`. Cập nhật quyền và mã lỗi theo bảng endpoint ở trên. GET danh mục quản trị lọc theo `type` và mỗi DTO sản phẩm trả `food`, `drink` hoặc `combo`. POST mặc định `combo` khi bỏ trống. PATCH có thể sửa loại. Các sự kiện audit cũ giữ nguyên tên để tra cứu. Chạy migration trước khi khởi động API mới và đồng bộ client trong cùng đợt triển khai.

### Nền dữ liệu đơn hàng

[Thiết kế và hợp đồng API](../../docs/feature/orders.md) mô tả trạng thái đơn, khóa và cách kiểm hạn. #147 cung cấp repository, schema, fixture và kiểm tra đơn khi hủy suất. Các route checkout sẽ được nối sau. Chạy `npm run db:migrate` trong ứng dụng API. Không cần tạo sẵn dữ liệu cho từng ghế của suất cũ.

Chạy `npm run test:int -- test/db/migrations/create_orders test/modules/orders test/modules/concessions` trên DB test. Dùng [createOrderFixture và seedCheckout](test/support/factories/orders.ts) cho checkout pending hoặc expired trong schema test riêng. Không seed giao dịch giả lên production.
