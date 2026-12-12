# notification

Dịch vụ thông báo: nhận yêu cầu từ `api` (token Ed25519), ghi vào outbox rồi gửi email qua SMTP (Mailpit khi chạy local, Resend trên cloud). Cổng mặc định `3002`.

Express 5, TypeScript, ESM, Knex. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Biến đặt trên Render xem [Deploy](../../docs/workflows/deploy.md#secret-và-biến).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` |
| `npm run db:setup` | Tạo schema `notification`, chạy migration và seed |
| `npm run mail:test -- [người nhận]` | Gửi một email thử; local xem ở Mailpit `http://localhost:8025` |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cấu trúc thư mục giống [`api`](../api/README.md#cấu-trúc). Dịch vụ chỉ nhận request từ dịch vụ khác nên không bật CORS.

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |

Guard của `POST /api/v1/emails` kiểm tra token Ed25519 do `api` ký, với `aud=notification` và `scope=emails:send`. Đặt khóa công khai của `api` ở `API_SERVICE_PUBLIC_KEY`. Thiếu token hoặc token sai trả `401 UNAUTHORIZED` kèm `WWW-Authenticate: Bearer`. Trong #41, token hợp lệ đi tiếp đến handler `404`. Phần nhận và gửi email thuộc #43. Xem [cách tạo khóa và ký token](../../packages/backend/README.md#token-giữa-các-dịch-vụ).

## Bảng dữ liệu (schema `notification`)

| Bảng | Mô tả |
| --- | --- |
| `outbox_messages` | Email chờ gửi, số lần thử, lỗi gần nhất |
