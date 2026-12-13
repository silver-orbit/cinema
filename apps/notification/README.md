# notification

Dịch vụ thông báo: nhận yêu cầu từ `api` (token Ed25519), ghi vào outbox rồi gửi email qua SMTP (Mailpit khi chạy local, Resend trên cloud). Cổng mặc định `3002`.

Express 5, TypeScript, ESM, Knex. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Xem [env của Notification trên Render](../../docs/workflow/deploy.md#notification-render).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` |
| `npm run db:setup` | Tạo schema `notification`, chạy migration và seed |
| `npm run mail:test -- [người nhận]` | Gửi thử cả 3 mẫu email; local xem ở Mailpit `http://localhost:8025` |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cấu trúc thư mục giống [`api`](../api/README.md#cấu-trúc). Dịch vụ chỉ nhận request từ dịch vụ khác nên không bật CORS.

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |
| POST | `/api/v1/emails` | Nhận yêu cầu gửi email theo template (`202` kèm `{ id }` trong envelope thành công) |

Guard của `POST /api/v1/emails` kiểm tra token Ed25519 do `api` ký, với `aud=notification` và `scope=emails:send`. Đặt khóa công khai của `api` ở `API_SERVICE_PUBLIC_KEY`. Thiếu token hoặc token sai trả `401 UNAUTHORIZED` kèm `WWW-Authenticate: Bearer`. Xem [cách tạo khóa và ký token](../../packages/backend/README.md#token-giữa-các-dịch-vụ).

Body của `POST /api/v1/emails` gồm `{ template, to, data, idempotencyKey }` theo hợp đồng dùng chung trong `@repo/backend`. Ba template hiện có (`email-verification`, `password-reset`, `email-change`) nhận `data: { fullName, code, expiresInMinutes }`; template lạ hoặc `data` sai trả `400 VALIDATION`. Mỗi template render HTML có layout chung (escape dữ liệu người dùng) kèm bản plain-text.

Khi nhận request mới, dịch vụ lưu bản ghi `pending` vào `outbox_messages` (giữ lease 60 giây) rồi gửi ngay qua SMTP (giới hạn `connectionTimeout`, `greetingTimeout`, `socketTimeout` mỗi pha 10 giây để không vượt quá lease). Gửi thành công thì đổi trạng thái `sent`, ghi `email_logs` và xóa `code` khỏi `payload`. Các request trùng `idempotencyKey` (kể cả đến đồng thời) nhận lại cùng `id` và không gửi lần hai. Khi SMTP lỗi, dịch vụ tăng `attempts`, đặt `available_at` theo lịch backoff `1, 5, 15, 60` phút và chuyển `failed` sau lần thử thứ 5; trước khi gửi lại, nếu `created_at + expiresInMinutes` đã qua thì bản ghi được đánh dấu `failed` với lý do `expired` thay vì gửi mã đã hết hạn. Job nền trong `src/jobs/` chạy bằng `setInterval`, lấy việc đến hạn bằng `FOR UPDATE SKIP LOCKED`; đặt `JOBS_ENABLED=false` khi muốn tắt scheduler.

## Bảng dữ liệu (schema `notification`)

| Bảng | Mô tả |
| --- | --- |
| `outbox_messages` | Email chờ gửi, `idempotency_key` (`UNIQUE`), trạng thái `pending`/`sent`/`failed`, số lần thử, thời điểm thử tiếp theo và lỗi gần nhất (`code` được xóa khỏi `payload` khi kết thúc) |
| `email_logs` | Nhật ký kết quả gửi (`sent`/`failed`), `message_id` (`UNIQUE` tham chiếu `outbox_messages`), `template`, `to_email`, `provider_message_id`, `error` |

## Test

`npm test` chạy unit test bằng Vitest với repository và mailer giả trong bộ nhớ (`test/fakes/`), không cần khởi động Postgres hay Mailpit.

Để xem trực tiếp 3 mẫu email trong Mailpit khi chạy local, bật `npm run docker:infra` ở thư mục gốc rồi chạy `npm run mail:test` (hoặc truyền địa chỉ nhận `npm run mail:test -- user@cinema.local`) và mở `http://localhost:8025`.
