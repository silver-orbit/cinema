# Database

Thiết kế bảng của các dịch vụ. Phạm vi Sprint 1 gồm auth, người dùng, gửi mail và audit log. Trạng thái nghiệp vụ nằm ở [Bản đồ nghiệp vụ](domain.md), luồng auth ở [Auth](auth.md), dữ liệu ngắn hạn (rate limit, OTP) ở [Redis](redis.md).


## Quy ước

- Mỗi dịch vụ một schema (`api`, `payment`, `notification`), một user DB riêng. Bảng đặt tên `snake_case` số nhiều.
- Khóa chính `uuid` (`gen_random_uuid()`). Bảng tra cứu nhỏ có thể dùng `code` làm khóa.
- Thời điểm dùng `timestamptz`, lưu UTC. Ngày thuần (ngày khởi chiếu, ngày chiếu) dùng `date`.
- Bảng có `created_at`, `updated_at` (trừ bảng chỉ ghi thêm).
- Giá trị liệt kê dùng `text` + `CHECK`, không dùng `ENUM` của Postgres (đổi giá trị bằng migration dễ hơn). Danh sách giá trị khai báo một lần trong `@repo/contracts`.
- Tiền lưu `integer` theo đồng (VND không có số lẻ).
- Ràng buộc nghiệp vụ quan trọng đặt cả trong DB (unique, check, exclusion), không chỉ trong code.
- Không xóa mềm trừ khi có lý do. Dữ liệu đã được tham chiếu (phim, phòng, ghế) thì đổi trạng thái thay vì xóa.

## Viết migration

1. Tạo file `<UTC YYYYMMDDHHMMSS>_<tên>.ts` trong `src/db/migrations/` của app, viết `up` và `down`.
2. `npm run db:migrate`, thử `npm run db:rollback` rồi migrate lại để chắc `down` chạy được.
3. Repository map Row (snake_case) → Model (camelCase); lấy module `users` làm mẫu.

- Migration đã merge thì không sửa, thay đổi tiếp theo là migration mới. Migration chưa merge thì sửa thẳng.
- Mỗi migration một việc; `down` phải đảo được `up`, kể cả dữ liệu đã chuyển.
- Không khóa ngoại chéo schema: dịch vụ khác cần dữ liệu thì gọi API.
- Với bảng đang phục vụ traffic, ưu tiên thêm trước và bỏ ở lần release sau để hai bản app có thể chạy cùng lúc. `add_auth` chuyển dữ liệu từ schema mẫu Sprint 0 trong một transaction và bỏ `users.password_hash`.
- Seed chỉ cho local và demo, chạy lại không tạo trùng, dữ liệu hiển thị viết tiếng Việt. Dữ liệu mọi môi trường đều cần (danh mục cố định) đưa vào migration, vì staging và production chỉ chạy `migrate`.
- Không đưa tài khoản hay bí mật vào migration; admin đầu tiên tạo bằng seed đọc env.

## Auth, người dùng, gửi mail, audit log

Bảng `users` tạo ở migration `20261129000000_create_users.ts` (Sprint 0, giữ nguyên); thay đổi của Sprint 1 và các bảng `auth_*` nằm ở `20261206000000_add_auth.ts` (#37), kèm chuyển dữ liệu cũ (mật khẩu sang `auth_identities`, `locked` → `banned`). Các thay đổi tiếp theo dùng migration mới sau khi #37 merge. Dưới đây là tóm tắt.

| Bảng | Schema | Ai viết migration |
| --- | --- | --- |
| `users` (sửa), `auth_identities`, `auth_sessions`, `auth_refresh_tokens` | `api` | #37 |
| `cinemas`, `users.cinema_id` | `api` | `20261207000000_create_cinemas.ts` (lead) |
| `audit_logs` | `api` | Người làm quản lý user của admin, cùng PR với endpoint đầu tiên ghi log |
| `outbox_messages` | `notification` | Đã có từ #8 |
| `email_logs` | `notification` | Người làm gửi mail (#43) |

### Transaction

- Service mở transaction (`db.transaction(async (trx) => …)`). Repository chạy trong transaction bằng cách truyền `trx`. Repository và hàm dùng chung nhận `Knex | Knex.Transaction` làm tham số đầu (`auth.revokeAllSessions(trx, userId, reason)`).
- Thứ tự khóa khi đổi trạng thái đăng nhập: dòng `users` → `auth_identities` → `auth_sessions` → `auth_refresh_tokens`. Mọi luồng (login, refresh, logout-all, đổi mật khẩu, ban) khóa theo đúng thứ tự này để không deadlock.

### `users`

Hồ sơ và trạng thái tài khoản. Không chứa mật khẩu, không xóa cứng.

| Cột | Kiểu | Ghi chú |
| --- | --- | --- |
| `id` | uuid | |
| `email` | varchar(255) unique | Luôn chữ thường (`CHECK (email = lower(email))`) |
| `email_verified_at` | timestamptz null | Null là chưa xác thực |
| `full_name` | varchar(100) | |
| `phone` | varchar(20) null | Điền sẵn khi đặt vé |
| `date_of_birth` | date null | |
| `role` | varchar(20) | `customer`, `staff`, `manager`, `admin` |
| `cinema_id` | uuid null → `cinemas` | Bổ sung ở migration rạp sau #37. `CHECK`: có giá trị khi và chỉ khi `role` là `staff` hoặc `manager` |
| `status` | varchar(20) | `active`, `banned`. Bị ban thì không đăng nhập được bằng cách nào và mọi phiên bị thu hồi |
| `created_at`, `updated_at` | timestamptz | |

Index `(role, status)` cho danh sách user của admin.

### `auth_identities`

Mỗi cách đăng nhập của một user là một dòng.

| Cột | Ghi chú |
| --- | --- |
| `id`, `user_id` | Xóa theo user |
| `provider` | `password`, `google` |
| `subject` | `password`: chính `user_id`. `google`: claim `sub` |
| `secret_hash` | Bcrypt (cost 12), chỉ có ở `password` (`CHECK`) |
| `created_at`, `updated_at`, `last_used_at` | |

Unique `(provider, subject)` và `(user_id, provider)`.

### `auth_sessions`

Mỗi lần đăng nhập là một dòng. Phiên còn hiệu lực khi `revoked_at` null và chưa qua cả hai mốc hết hạn.

| Cột | Ghi chú |
| --- | --- |
| `id`, `user_id` | Xóa theo user |
| `created_at` | Thời điểm mở phiên |
| `remember` | boolean. Có: idle 7 ngày, absolute 30 ngày. Không: cả hai 1 ngày |
| `last_refreshed_at`, `idle_expires_at` | Mỗi lần refresh: `idle_expires_at = min(now + idle, absolute_expires_at)` |
| `absolute_expires_at` | Không đổi sau khi tạo |
| `revoked_at`, `revoked_reason` | `logout`, `logout_all`, `session_deleted`, `session_limit`, `replay`, `password_changed`, `password_reset`, `account_banned` |
| `user_agent`, `ip_address` | Cho danh sách thiết bị |

Index `(user_id, revoked_at)` và `(idle_expires_at)` (cho job dọn phiên hết hạn). Tối đa 5 phiên mỗi user: đăng nhập thêm thì thu hồi phiên refresh lâu nhất (`session_limit`).

### `auth_refresh_tokens`

Chuỗi xoay vòng của một phiên. Token đã dùng vẫn giữ lại để phát hiện bị gửi lại.

| Cột | Ghi chú |
| --- | --- |
| `id`, `session_id` | Xóa theo phiên |
| `token_digest` | SHA-256 của token, unique |
| `created_at` | Thời điểm phát token |
| `consumed_at` | Null là token hiện hành |

Partial unique index `(session_id) WHERE consumed_at IS NULL`: mỗi phiên chỉ có một token hiện hành, nên không thể phát hai token từ một token.

### Mã OTP

Không có bảng. Mã OTP và thời gian chờ gửi lại nằm trong Redis, xem [Redis](redis.md#otp).

### `audit_logs`

Nhật ký thao tác của nhân viên, chỉ thêm, không sửa hay xóa. Dùng chung cho mọi module; hiện ghi thao tác của admin trên user.

| Cột | Ghi chú |
| --- | --- |
| `id` | |
| `actor_id` | User thực hiện |
| `action` | `user.create`, `user.update`, `user.role_change`, `user.ban`, `user.unban`, `user.password_reset`… |
| `target_type`, `target_id` | Đối tượng bị tác động (hiện là `user`) |
| `changes` | jsonb, giá trị trước và sau của các trường đã đổi. Không ghi mật khẩu hay hash |
| `ip_address`, `request_id` | Đối chiếu với log |
| `created_at` | |

Index `(target_type, target_id, created_at)` và `(actor_id, created_at)`. Ghi trong cùng transaction với thao tác.

### Schema `notification` — `outbox_messages`

Bảng đã có từ #8. Worker lấy các bản ghi đến hạn theo index `(status, available_at)`.

| Cột | Kiểu | Ghi chú |
| --- | --- | --- |
| `id` | uuid | Khóa chính |
| `type`, `recipient` | varchar(50), varchar(255) | Loại thông báo và người nhận |
| `payload` | jsonb | Dữ liệu để gửi |
| `status`, `attempts` | varchar(20), integer | Mặc định `pending` và 0 |
| `last_error` | text null | Lỗi gần nhất |
| `available_at` | timestamptz | Thời điểm được phép gửi |
| `sent_at` | timestamptz null | Thời điểm gửi thành công |
| `created_at`, `updated_at` | timestamptz | |

### Gửi mail (đề xuất)

`api` không có outbox riêng. `api` gọi `POST /emails` của `notification` (token dịch vụ Ed25519, có timeout), `notification` lưu vào bảng `outbox_messages` có sẵn từ #8 rồi gửi ngay.
- `notification` nhận được request là coi như đã nhận việc; gửi lỗi thì job của `notification` gửi lại.
- `notification` đang ngủ hoặc timeout: `api` vẫn trả thành công cho đăng ký, ghi log lỗi; người dùng bấm "gửi lại mã".
- Request có `idempotencyKey` để gọi lại không gửi trùng.
- `payload` chứa mã OTP; gửi xong thì xóa mã khỏi `payload`.

### Job nền (đề xuất)

Đây là đề xuất, có thể đổi sang cách gọn hơn khi làm.

- Không tách service worker riêng. Job chạy ngay trong tiến trình của dịch vụ bằng `setInterval`: Background Worker của Render là bản trả phí, còn thêm một web service thì cũng bị ngủ như các service khác.
- Một scheduler nhỏ trong `src/jobs/` của dịch vụ cần job (`api`, `notification`), mỗi job một file đăng ký `{ name, intervalMs, run }`.
  - `server.ts` khởi động scheduler sau khi listen. `app.ts` không đụng tới, nên test không tự chạy job.
  - Biến `JOBS_ENABLED` để tắt job khi cần.
  - Lần chạy trước chưa xong thì bỏ lần này.
  - Nhiều instance chạy cùng lúc vẫn an toàn nhờ `SKIP LOCKED` hoặc `pg_try_advisory_lock`.
  - Khi tắt app thì dừng scheduler và chờ job đang chạy xong.
- Render Free tắt service sau khoảng 15 phút không có request, lúc đó job cũng dừng. Vì vậy **đúng sai của nghiệp vụ không được phụ thuộc vào job**, job chỉ để dọn dẹp và gửi lại:

| Việc | Đúng ngay cả khi job không chạy | Job dùng để |
| --- | --- | --- |
| Gửi mail | `notification` nhận request thì gửi ngay | Gửi lại tin lỗi (provider lỗi, timeout) |
| Phiên hết hạn | Kiểm hạn khi refresh | Xóa dòng cũ |

### Schema `notification`: `email_logs`

| Cột | Ghi chú |
| --- | --- |
| `id` | |
| `message_id` | Id của `outbox_messages`, unique (chống gửi trùng) |
| `template`, `to_email` | |
| `status` | `sent`, `failed` |
| `provider_message_id`, `error` | |
| `created_at` | |

Không lưu nội dung email.
