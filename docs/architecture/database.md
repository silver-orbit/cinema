# Database

Thiết kế dữ liệu của Core, Payment, Notification và AI. Xem [vé và kết quả thanh toán](#vé-và-kết-quả-thanh-toán) và [hồ sơ đối soát](#hồ-sơ-đối-soát). Trạng thái nghiệp vụ nằm ở [Bản đồ nghiệp vụ](../feature/README.md), luồng auth ở [Auth](../feature/auth.md), dữ liệu ngắn hạn (rate limit, OTP) ở [Redis](redis.md).


## Quy ước

- Mỗi dịch vụ một schema (`api`, `payment`, `notification`, `ai`), một user DB riêng. Bảng đặt tên `snake_case` số nhiều.
- Khóa chính `uuid` (`gen_random_uuid()`). Bảng tra cứu nhỏ có thể dùng `code` làm khóa.
- Thời điểm dùng `timestamptz`, lưu UTC. Ngày thuần (ngày khởi chiếu, ngày chiếu) dùng `date`.
- Bảng có `created_at`, `updated_at` (trừ bảng chỉ ghi thêm).
- Giá trị liệt kê dùng `text` + `CHECK`, không dùng `ENUM` của Postgres (đổi giá trị bằng migration dễ hơn). Giá trị web cũng cần dùng cho logic, như vai trò, khai báo trong `@repo/contracts`. Các trạng thái riêng của module nằm trong model.
- Tiền lưu `integer` theo đồng (VND không có số lẻ).
- Ràng buộc nghiệp vụ quan trọng đặt cả trong DB (unique, check, exclusion), không chỉ trong code.
- Không xóa mềm trừ khi có lý do. Dữ liệu đã được tham chiếu (phim, phòng, ghế) thì đổi trạng thái thay vì xóa.

Xem [cách viết migration và seed](../feature/guide.md#viết-migration).

## Schema API

Bảng `users` tạo ở migration `20261129000000_create_users.ts` (Sprint 0, giữ nguyên); thay đổi của Sprint 1 và các bảng `auth_*` nằm ở `20261206000000_add_auth.ts` (#37), kèm chuyển dữ liệu cũ (mật khẩu sang `auth_identities`, `locked` → `banned`). Login dùng các bảng này để tra password identity, mở phiên và lưu digest refresh token đầu tiên. Dưới đây là tóm tắt schema và các phần thiết kế còn lại.

| Bảng | Schema | Ai viết migration |
| --- | --- | --- |
| `users` (sửa), `auth_identities`, `auth_sessions`, `auth_refresh_tokens` | `api` | #37 |
| `cinemas`, `users.cinema_id` | `api` | `20261215000000_create_cinemas.ts` (lead) |
| `audit_logs` | `api` | `20261213000000_create_audit_logs.ts` (#53) |
| `orders`, `order_seats`, `order_concessions` | `api` | `20261218000100_create_orders.ts` |
| `orders.timing_policy` | `api` | `20261222000300_add_order_timing_policy.ts` |
| `payments.provider_expires_at` | `payment` | `20261222000300_add_provider_deadline.ts` |
| `tickets`, `payment_events`, `ticket_email_requests` | `api` | `20261222000100_booking_delivery.ts` |
| `provider_events` (mở rộng) | `payment` | `20261221232000_expand_provider_events.ts` |
| `reconciliations` | `payment` | `20261222000200_create_reconciliations.ts` |
| `refunds`, thêm kết quả `refund_pending` và email hoàn tiền | `api` | `20261224000000_create_refunds.ts` |
| `tickets.checked_in_*`, bỏ `orders.tickets_collected_*` | `api` | `20261224000100_replace_ticket_collection_with_check_in.ts` |
| `orders.cinema_id` | `api` | `20261224000200_add_order_cinema.ts` |
| `orders.cancellation_tiers` | `api` | `20261224000300_add_order_cancellation_tiers.ts` |
| `audit_logs.action` nhận `refund.complete`, `refund.fail`, `reconciliation.close` | `api` | `20261224000400_add_refund_audit_actions.ts` |
| `audit_logs.action` nhận `refund.account_change` | `api` | `20261224000500_add_refund_account_audit_action.ts` |
| `provider_events.relay_outcome` nhận `refund_pending` | `payment` | `20261224000000_add_refund_pending_outcome.ts` |
| `outbox_messages` | `notification` | Đã có từ #8 |
| `email_logs` | `notification` | Người làm gửi mail (#43) |

Xem [hướng dẫn phân rạp cho nhân viên đang có](../feature/auth.md#nâng-cấp-phạm-vi-rạp) trước khi chạy migration #105.

### Quan hệ giữa các bảng


Sơ đồ thể hiện các khóa ngoại trong schema `api`. Đọc từ `showtimes` sang phòng và sơ đồ ghế để biết chỗ ngồi của suất, sang phiên bản phim để biết nội dung chiếu. Giá vé được tính khi đọc theo ngày kinh doanh, rạp, loại ghế và phiên bản phim.

```mermaid
erDiagram
    cinemas o|--o{ users : cinema_id
    cinemas o|--o{ audit_logs : cinema_id
    users ||--o{ auth_identities : user_id
    users ||--o{ auth_sessions : user_id
    auth_sessions ||--o{ auth_refresh_tokens : session_id
    users ||--o{ audit_logs : actor_id
    cinemas ||--o{ rooms : cinema_id
    rooms ||--o{ room_layouts : room_id
    room_layouts ||--o{ seats : layout_id
    seat_types ||--o{ seats : seat_type_code
    movies ||--o{ movie_versions : movie_id
    cinemas ||--o{ showtimes : cinema_id
    rooms ||--o{ showtimes : "room_id + cinema_id"
    room_layouts ||--o{ showtimes : "layout_id + room_id"
    movies ||--o{ showtimes : movie_id
    movie_versions ||--o{ showtimes : "movie_version_id + movie_id"
    cinemas o|--o{ price_lists : cinema_id
    price_lists ||--o{ seat_prices : price_list_id
    seat_types ||--o{ seat_prices : seat_type_code
    price_lists ||--o{ dimension_surcharges : price_list_id
    price_lists ||--o{ experience_surcharges : price_list_id
    price_lists ||--o{ weekday_surcharges : price_list_id
    cinemas ||--o{ cinema_concessions : cinema_id
    concessions ||--o{ cinema_concessions : concession_id
    users o|--o{ orders : user_id
    showtimes ||--o{ orders : showtime_id
    orders ||--|{ order_seats : "order_id + showtime_id"
    seats ||--o{ order_seats : "seat_id + layout_id"
    showtimes ||--o{ order_seats : "showtime_id + layout_id"
    orders ||--o{ order_concessions : order_id
    concessions ||--o{ order_concessions : concession_id
    order_seats ||--o| tickets : "order_id + seat_id"
    orders ||--o{ ticket_email_requests : order_id
    cinemas ||--o{ orders : cinema_id
    orders ||--o{ refunds : order_id
    cinemas ||--o{ refunds : cinema_id
    payment_events o|--o| refunds : payment_event_id
    refunds o|--o{ ticket_email_requests : refund_id
    users o|--o{ refunds : processed_by
    users o|--o{ tickets : checked_in_by
```

### Thời hạn đặt vé online

[Chính sách 3–5–1–1](../feature/orders.md) áp dụng cho đơn `standard`. Migration giữ nguyên deadline cũ và gán `legacy` cho các đơn đã tồn tại. Chặn rollback khi còn đơn standard đang mở. Payment lưu riêng hạn nhận tiền đã chuẩn hóa trong `provider_expires_at`. Khi cột này null, dùng hạn cũ của giao dịch theo độ chính xác của cổng. Chặn rollback nếu đã ghi hạn mới.

### Vé và kết quả thanh toán

[Migration Core](../../apps/api/src/db/migrations/20261222000100_booking_delivery.ts) bổ sung index lịch sử guest theo `(contact_email, created_at DESC, id DESC)` cho dòng có hash phiên guest. Email được chuẩn hóa giống lúc tạo đơn. Dữ liệu mới dùng UUID và timestamptz. Dấu `?` biểu thị cột nullable.

| Bảng | Dữ liệu và ràng buộc |
|---|---|
| `tickets` | id, order_id, seat_id, ticket_code unique, issued_at, checked_in_at?, checked_in_by?. Hai cột check-in cùng có hoặc cùng trống. FK và unique trên (order_id, seat_id). Mỗi dòng ghế có tối đa một vé. Service kiểm tra đủ một vé cho mỗi ghế khi phát hành |
| `payment_events` | event_id PK, payment_id, order_id, fingerprint SHA-256, status, amount, currency, occurred_at, received_at, processed_at, outcome, reason?. Hai partial unique riêng theo đơn và payment khi applied. Không ép FK trên ID đầu vào để lưu được khoản chưa khớp. Index theo đơn, payment và các dòng review |
| `ticket_email_requests` | id, order_id FK, kind initial/resend hoặc một trong ba loại `refund-*`, refund_id? và data? chỉ có ở thư hoàn tiền, idempotency_key unique, status, attempts, next_attempt_at, lease_until?, notification_message_id?, accepted_at?, last_error?, created_at. Unique một yêu cầu initial mỗi đơn. Index theo đơn và hạn gửi của dòng pending |
| `refunds` | id, order_id FK, cinema_id FK chép từ đơn để lọc theo rạp, source, payment_event_id? unique, status, method, amount, percent, bank_bin?, account_number?, account_name?, account_issue?, transaction_ref?, note?, processed_by?, completed_at?. Unique một dòng `cancellation` mỗi đơn. Đủ tài khoản mới rời `awaiting_account`, đủ mã giao dịch và người xử lý mới `succeeded`. Xem [quy tắc](../feature/cancellation-refund.md) |

`orders.cinema_id` và `orders.cancellation_tiers` bắt buộc và không có giá trị mặc định, nên lúc tạo đơn phải ghi rõ. `cancellation_tiers` là danh sách mốc như `[{"hours":24,"percent":80}]`, xem [cách tính](../feature/cancellation-refund.md#khách-hủy-vé).

Khi nâng cấp, không phát vé hay gửi thư cho các đơn cũ. `down()` chỉ chạy khi cả ba bảng mới trống. Cần tính thời gian tạo index trên orders khi triển khai. Không xóa lịch sử để ép rollback.

## Schema payment

Migration `20261221000000_scope_payment_references` chuyển mã giao dịch sang chuỗi, giữ giá trị PayOS cũ và cho phép null. `provider_order_code` và `provider_ref` dài tối đa 255 ký tự, mỗi cột unique theo provider. Index partial trên `order_id` bảo đảm chỉ có một giao dịch pending hoặc succeeded trên mọi cổng cho cùng đơn.

Migration lấy khóa độc quyền và viết lại bảng. Chạy trong thời gian bảo trì khi có nhiều dữ liệu. Chỉ rollback về image cũ khi dữ liệu vẫn tương thích PayOS và không có giao dịch mock. `down()` từ chối mã vượt miền bigint, mã mất định dạng khi chuyển kiểu, ref dài hơn 100 ký tự hoặc giá trị trùng xuyên provider. Không xóa dữ liệu để ép rollback.

[Migration sự kiện](../../apps/payment/src/db/migrations/20261221232000_expand_provider_events.ts) giữ PK text của provider_events. Dòng mới dùng UUID v4 làm eventId. Khóa unique (provider, provider_event_id) chống lặp đầu vào. ID cũ giữ nguyên, fingerprint chưa biết để null, sự kiện cũ không xếp gửi. Chỉ downgrade nếu bảng trống. Migration khóa và cập nhật bảng cũ trong transaction.

- Dữ liệu đối chiếu gồm provider, payload, received_at, event_state, fingerprint?, provider_order_code?, provider_ref?, transaction_ref?, payment_id?, order_id? (FK ghép cùng provider để không ghép nhầm đơn khi đã khớp payment), amount?, currency?, occurred_at?, reconciliation_status, reconciliation_reason?, next_payment_status?. Lưu số lần xung đột và dấu vết xung đột gần nhất.
- Chuyển tiếp dùng relay_status, relay_attempts, next_attempt_at, lease_until?, relayed_at?, relay_outcome?, last_error? và updated_at. Index theo payment, mã đơn provider, trạng thái đối soát và hạn chuyển tiếp. Xem [quy tắc retry và dữ liệu callback](../feature/ticket-delivery.md).
- Nét đứt là liên kết logic giữa các service qua REST. Mỗi service chỉ truy vấn schema của mình.

```mermaid
erDiagram
    orders ||..o{ payments : order_id
    payments o|--o{ provider_events : payment_id
    provider_events ||--o| reconciliations : event_id
    provider_events ||..o| payment_events : eventId
    ticket_email_requests ||..o| outbox_messages : idempotencyKey
```

### Hồ sơ đối soát

[Migration reconciliations](../../apps/payment/src/db/migrations/20261222000200_create_reconciliations.ts) bổ sung bảng trong schema Payment, sau migration mở rộng provider_events. Mỗi sự kiện cần can thiệp có tối đa một hồ sơ. Không tự mở hồ sơ cho dữ liệu cũ. Không downgrade khi còn lịch sử xử lý.

| Cột | Ý nghĩa |
|---|---|
| id, event_id | UUID hồ sơ và khóa duy nhất tới provider_events.id, tương thích ID sự kiện cũ dạng chuỗi |
| payment_id?, order_id? | Hai FK ghép riêng với event_id kiểm từng ID có giá trị. Khi chưa có payment_id, order_id vẫn phải khớp sự kiện. Không FK sang Core |
| reason, expected_amount?, received_amount? | Lý do ban đầu, số tiền cần trả và số tiền ghi nhận trên sự kiện. Null là chưa rõ, khác với đã xác minh số tiền bằng 0 |
| status, resolution?, note? | pending khi chờ, resolved khi đã xử lý, dismissed khi xác minh không cần xử lý thêm. Cả hai trạng thái đóng cần kết luận |
| resolved_by?, resolved_at?, created_at | ID admin do Core xác thực, thời điểm kết luận và thời điểm phát sinh. Hai trường xử lý phải có khi đóng, để trống khi pending |

FK đơn trên `event_id` vẫn kiểm tra sự kiện tồn tại khi cả hai ID còn lại đều null. Nếu biết `payment_id` thì phải có `order_id`. Khi chỉ biết `order_id`, PostgreSQL vẫn từ chối ghi hoặc sửa thành ID đơn khác với sự kiện.

Index theo trạng thái, thời điểm và ID để phân trang, thêm index theo payment_id và order_id. Xem [quy tắc mở hồ sơ](../feature/payment.md#hồ-sơ-đối-soát).

Xem [đơn hàng](../feature/orders.md), [rạp, phòng và sản phẩm](../feature/cinemas.md), [phim, lịch và giá](../feature/movies.md) và [hướng dẫn migration, reader](../feature/guide.md#triển-khai-catalog).

### Transaction auth

- Service mở transaction (`db.transaction(async (trx) => …)`). Repository chạy trong transaction bằng cách truyền `trx`. Repository và hàm dùng chung nhận `Knex | Knex.Transaction` làm tham số đầu (`auth.revokeSessions(trx, userId, reason)`).
- Thứ tự khóa khi đổi trạng thái đăng nhập: dòng `users` → `auth_identities` → `auth_sessions` → `auth_refresh_tokens`. Login áp dụng thứ tự này. Các luồng tiếp theo dùng cùng quy tắc khi ghi phiên hoặc identity. Xem [transaction auth](backend.md#transaction-auth).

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
| `cinema_id` | uuid null → `cinemas` | FK `ON DELETE RESTRICT`, có giá trị khi và chỉ khi `role` là `staff` hoặc `manager` |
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
| `revoked_at`, `revoked_reason` | `logout`, `logout_all`, `session_deleted`, `session_limit`, `replay`, `password_changed`, `password_reset`, `account_banned`, `google_linked`, `role_changed`, `cinema_changed` |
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

Nhật ký thao tác của nhân viên, chỉ thêm, không sửa hay xóa. Dùng chung cho quản trị tài khoản và catalog. Xem [danh sách action](../../apps/api/src/modules/audit-logs/model/audit-logs.model.ts).

| Cột | Ghi chú |
| --- | --- |
| `id` | |
| `actor_id` | User thực hiện (→ `users`) |
| `action` | `user.create`, `user.update`, `user.role_change`, `user.ban`, `user.unban`, `user.password_reset`… |
| `cinema_id` | Rạp của tài nguyên nếu có. Với thao tác trên rạp draft còn được phép xóa, lưu ID ở `target_id` và để `cinema_id` trống để tránh tạo FK chặn xóa. |
| `target_type`, `target_id`, `target_key` | Đúng một khóa có giá trị. Dùng `target_key` cho `seat_type` (mã loại ghế) và `cinema_concession` (`cinemaId:concessionId`). Các loại khác dùng `target_id` UUID. |
| `changes` | jsonb, giá trị trước và sau của các trường đã đổi. Không ghi mật khẩu hay hash. Null khi không có gì để so (đặt lại mật khẩu) |
| `reason` | Lý do, hiện chỉ dùng cho `user.ban`. Null nếu không nhập |
| `ip_address`, `request_id` | Đối chiếu với log |
| `created_at` | |

Có partial index theo rạp và theo khóa text khi có giá trị. Các index còn lại gồm `(target_type, target_id, created_at)`, `(actor_id, created_at)` và `(created_at)`. Ghi trong cùng transaction với thao tác.

### Schema notification

Bảng đã có từ #8. Worker lấy các bản ghi đến hạn theo index `(status, available_at)`.

| Cột | Kiểu | Ghi chú |
| --- | --- | --- |
| `id` | uuid | Khóa chính |
| `idempotency_key` | text unique | Khóa chống tạo trùng việc gửi |
| `type`, `recipient` | varchar(50), varchar(255) | Loại thông báo và người nhận |
| `payload` | jsonb | Dữ liệu để gửi (xóa `code` khi kết thúc) |
| `status`, `attempts` | varchar(20), integer | `pending`, `sent`, `failed`; mặc định `pending` và 0 |
| `last_error` | text null | Lỗi gần nhất |
| `available_at` | timestamptz | Thời điểm được phép gửi |
| `sent_at` | timestamptz null | Thời điểm gửi thành công |
| `created_at`, `updated_at` | timestamptz | |

### Gửi email

Core gọi `POST /api/v1/internal/emails` của Notification bằng token Ed25519. Notification lưu yêu cầu vào `outbox_messages` và trả 202 kèm ID. Nếu gọi lại cùng `idempotencyKey`, Notification trả ID cũ. Khi SMTP lỗi, Notification [thử lại theo lịch](../feature/notification.md).

- Với OTP tài khoản, Core gọi trực tiếp. Notification ngừng thử khi OTP hết hạn và xóa mã khỏi payload khi kết thúc.
- Với vé, [contract gửi vé](../feature/ticket-delivery.md) yêu cầu Core lưu `ticket_email_requests` cùng transaction phát vé. Sau commit, Core chuyển yêu cầu sang Notification và dùng lại khóa cũ nếu mất phản hồi.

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

### Khôi phục giao dịch và giao vé

Payment dùng `payments.next_lookup_at` và `lookup_attempts` để nhận lại việc tra cứu sau restart. Worker callback khóa ngắn các dòng `provider_events` đến hạn bằng `FOR UPDATE SKIP LOCKED`, rồi gửi HTTP ngoài transaction. Mỗi lần nhận việc tăng `relay_attempts`. Kết quả trả muộn chỉ được ghi khi số lần nhận vẫn khớp. Worker gửi thư đầu ở Core dùng cùng nguyên tắc với `ticket_email_requests.attempts`. Rollback migration tra cứu sẽ bỏ lịch tra cứu hiện có, không xóa giao dịch hay lịch sử callback.

## Schema ai

[Migration](../../apps/ai/src/db/migrations/20261225000000_create_conversations.ts) tạo hai bảng. Hiện chưa có code đọc hoặc ghi.

| Bảng | Cột |
| --- | --- |
| `conversations` | `id`, `user_id`, `title`, `created_at`, `updated_at`. `user_id` là ID ở Core, không có khóa ngoại. Index `(user_id, updated_at)` |
| `messages` | `id`, `conversation_id` FK, `role` (`user`, `assistant`), `parts` jsonb, `status` (`completed`, `stopped`, `failed`), `model?`, `input_tokens?`, `output_tokens?`, `created_at`. Index `(conversation_id, created_at)` |
