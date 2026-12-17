# payment

Dịch vụ thanh toán: tạo thanh toán cho đơn qua PayOS (hoặc adapter giả lập trong local/CI), nhận kết quả thanh toán rồi báo về `api`. Cổng mặc định `3001`.

Express 5, TypeScript, ESM, Knex. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Xem [env của Payment trên Render](../../docs/workflow/deploy.md#payment-render).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` |
| `npm run db:setup` | Tạo schema `payment`, chạy migration và seed |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cấu trúc thư mục giống [`api`](../api/README.md#cấu-trúc). Dịch vụ chỉ nhận request từ dịch vụ khác nên không bật CORS.

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |
| POST | `/api/v1/payments` | Tạo link checkout PayOS cho một `orderId` (`200` kèm `{ paymentId, status, checkoutUrl }`) |

### `POST /api/v1/payments` (hợp đồng nội bộ cho `api`)

- **Xác thực:** Guard `requireServiceToken` kiểm tra Bearer JWT Ed25519 do `api` ký với `aud=payment` và `scope=payments:create`, dùng `API_SERVICE_PUBLIC_KEY`. Thiếu token, sai chữ ký hoặc sai audience/scope trả `401 UNAUTHORIZED` kèm `WWW-Authenticate: Bearer`.
- **Request body (`createPaymentBodySchema` trong `@repo/backend`):**
  - `orderId`: UUID đơn hàng.
  - `amount`: Số nguyên dương VND (`1 .. 2_000_000_000`).
  - `expiresAt`: Chuỗi ISO-8601 có offset múi giờ (ví dụ `2026-12-17T03:15:00.000Z`).
  - `returnUrl` và `cancelUrl` luôn lấy từ cấu hình server (`PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`), không nhận từ caller.
- **Response (`200 OK`, `createPaymentDtoSchema`):**
  - `{ success: true, data: { paymentId, status, checkoutUrl }, message, timestamp }`.
- **Mã lỗi chính:**
  - `400 VALIDATION` / `BAD_REQUEST`: body sai định dạng hoặc `amount` không phải số nguyên VND.
  - `401 UNAUTHORIZED`: thiếu/sai service token hoặc sai scope.
  - `409 PAYMENT.AMOUNT_MISMATCH`: `orderId` đã có giao dịch đang hoạt động nhưng `amount` khác.
  - `422 PAYMENT.ORDER_EXPIRED`: `expiresAt` đã quá hạn hoặc vượt giới hạn Int32 của PayOS.
  - `503 SERVICE_UNAVAILABLE`: lỗi cấu hình kênh PayOS hoặc PayOS từ chối giao dịch.
  - `504 GATEWAY_TIMEOUT`: quá `PAYOS_TIMEOUT_MS`.

### Đối soát timeout & retry

Trước khi gọi PayOS, dịch vụ lưu bản ghi `pending` với `provider_order_code` ổn định (số nguyên dương 13 chữ số dẫn xuất tất định từ `orderId` + số lần thử). Nếu lần gọi trước bị timeout mà chưa kịp lưu `provider_ref` (`paymentLinkId`), lần gọi lại cùng `orderId` sẽ truy vấn `GET /v2/payment-requests/{orderCode}` để đối soát trước khi tạo link mới, tránh tạo trùng giao dịch. Credential (`PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`) và payload ký không bao giờ được ghi vào log hay trả trong lỗi.

### cURL mẫu (dữ liệu giả) & Fixtures bàn giao cho `#152`

Fixtures mẫu nằm tại `test/fixtures/`:
- `test/fixtures/payos-checkout.success.json`
- `test/fixtures/payos-checkout.timeout.json`
- `test/fixtures/payos-checkout.duplicate.json`

Ví dụ gọi thử bằng cURL (thay `<SERVICE_JWT>` bằng token Ed25519 có `aud=payment`, `scope=payments:create`):

```bash
curl -X POST http://localhost:3001/api/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <SERVICE_JWT>" \
  -d '{
    "orderId": "0194f0c2-7e3a-7b8a-9c1d-1234567890ab",
    "amount": 150000,
    "expiresAt": "2026-12-17T03:15:00.000Z"
  }'
```

### Smoke test link thật (khi có cấu hình của lead)

1. Đặt `PAYOS_ADAPTER=payos` và điền `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`, `API_SERVICE_PUBLIC_KEY` trong `.env`.
2. Chạy `npm run db:setup -w apps/payment` và `npm run dev -w apps/payment`.
3. Gửi request `POST /api/v1/payments` với `amount` nhỏ (ví dụ `2000` VND) và mở `checkoutUrl` trả về để xác nhận trang PayOS hiển thị đúng số tiền và nội dung `DH...`.

## Bảng dữ liệu (schema `payment`)

| Bảng | Mô tả |
| --- | --- |
| `payments` | Thanh toán của từng đơn: `order_id`, `amount`, `provider`, `provider_order_code` (`UNIQUE`), `provider_ref` (`paymentLinkId`), `checkout_url`, `status` (`CHECK`: `pending`/`succeeded`/`failed`/`expired`), `expires_at` |
| `provider_events` | Sự kiện đã nhận từ cổng thanh toán, khóa theo id để chống xử lý trùng |

## Test

- `npm test`: chạy unit/HTTP test bằng Vitest với repository giả lập trong bộ nhớ (`test/fakes/`) và `FakePayosAdapter` / mock HTTP client, không cần Postgres hay mạng ngoài.
- `npm run test:int`: chạy integration test trên PostgreSQL thật (`TEST_DATABASE_URL`, tạo schema riêng `payment_test_*` cho mỗi file test) với `FakePayosAdapter`, kiểm tra `payments_status_check`, retry cùng `orderId` và chống ghi đè khi cập nhật đồng thời.
