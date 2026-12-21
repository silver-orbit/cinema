# Tạo link thanh toán

[Chạy Payment](../../apps/payment/README.md) · [Luồng xác nhận đơn](orders.md) · [Khóa dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ)

## API nội bộ

API chính gọi `POST /api/v1/payments` sau khi xác nhận hóa đơn. Payment kiểm tra chữ ký Ed25519 bằng `API_SERVICE_PUBLIC_KEY`, với `aud=payment` và `scope=payments:create`. Web gọi qua API chính.

| Trường | Giá trị |
| --- | --- |
| `orderId` | UUID đơn hàng |
| `amount` | Số nguyên từ 1 đến 2.000.000.000 VND |
| `expiresAt` | Hạn link theo ISO 8601 có múi giờ. Không cộng phút đối soát |

Adapter PayOS lấy URL quay về từ `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`. Xem `createPaymentBodySchema` và `createPaymentDtoSchema` trong `@repo/backend`. Thành công trả HTTP 200 với `data` gồm `paymentId`, `status`, `checkoutUrl` và `qr` (`null` khi provider không trả QR; `format` `vietqr` = chuỗi EMV chuyển khoản kèm `bankBin`/`accountNumber`/`accountName`/`transferNote`, `url` = link mở trang thanh toán). QR chỉ trả khi tạo link; lookup GET không có nên bản ghi cũ giữ nguyên QR đã lưu. Core chỉ trả qr ra web khi PAYMENT_QR_ENABLED=true (mặc định tắt cho tới khi kết quả thanh toán về Core).

| Lỗi | Kiểm tra |
| --- | --- |
| 400 VALIDATION hoặc BAD_REQUEST | Body, số tiền và định dạng hạn |
| 401 UNAUTHORIZED | Token, chữ ký, audience và scope |
| 409 PAYMENT.AMOUNT_MISMATCH | Số tiền khác giao dịch đang hoạt động |
| 422 PAYMENT.ORDER_EXPIRED | Hạn đã qua hoặc vượt miền Int32 của PayOS |
| 503 SERVICE_UNAVAILABLE | Cấu hình kênh hoặc phản hồi từ PayOS |
| 504 GATEWAY_TIMEOUT | Vượt `PAYOS_TIMEOUT_MS`. Đối soát trước khi thử lại |

## Dữ liệu và retry

Dịch vụ ghi giao dịch pending vào `payments` trước khi gọi gateway. Mỗi lần thử có `provider_order_code` duy nhất trong phạm vi provider. PayOS dùng 13 chữ số sinh từ orderId và số lần thử. Mock dùng chuỗi có tiền tố `mock-`. Khi có kết quả, lưu `provider_ref` và `checkout_url` để dùng lại link còn hạn. Với PayOS, nếu timeout trước khi lưu kết quả, retry cùng orderId để dịch vụ tra `GET /v2/payment-requests/{orderCode}` trước khi tạo link mới. Bảng `provider_events` dành cho sự kiện từ cổng thanh toán, khóa theo ID sự kiện.

## Thử tích hợp

Với `PAYMENT_PROVIDER=mock`, tạo đơn qua Core hoặc tạo giao dịch riêng bằng Postman. Token nội bộ có hạn 60 giây. Từ thư mục gốc, dùng khóa **local** của API để tạo token trong biến môi trường của shell. Khi chạy bằng Compose, dùng khóa tương ứng trong `docker/.env` thay cho `apps/api/.env` và đọc biến `API_SERVICE_PRIVATE_KEY`.

```bash
SERVICE_JWT=$(cd apps/api && node_modules/.bin/tsx --env-file=.env --eval '
  const {createServiceTokenSigner,importServicePrivateKey}=require("@repo/backend");
  const sign=createServiceTokenSigner("api",importServicePrivateKey(process.env.SERVICE_PRIVATE_KEY));
  sign("payment","payments:create").then(value=>process.stdout.write(value));
')
order_id=$(node -p 'crypto.randomUUID()')
expires_at=$(node -p 'new Date(Date.now()+300000).toISOString()')
curl -sS http://localhost:3001/api/v1/payments \
  -H "Authorization: Bearer $SERVICE_JWT" -H 'Content-Type: application/json' \
  -d "{\"orderId\":\"$order_id\",\"amount\":2000,\"expiresAt\":\"$expires_at\"}"
```

Trong Postman, chọn Bearer Token, dùng token vừa ký và body JSON. Không chia sẻ token, khóa hoặc lưu chúng vào collection. Lấy `data.paymentId` từ kết quả. `data.checkoutUrl` mở JSON trạng thái qua GET, không yêu cầu token và chỉ tồn tại ở mock. Để thử kết quả, gửi POST tới URL này kèm hậu tố `/result` với cùng quyền `payments:create`.

```bash
payment_id='<paymentId>'
url="http://localhost:3001/api/v1/mock/payments/$payment_id"
curl -sS "$url/result" -H "Authorization: Bearer $SERVICE_JWT" \
  -H 'Content-Type: application/json' -d '{"status":"succeeded"}'
curl -sS "$url"
```

Dùng `failed` trên một giao dịch mới để thử thất bại. Gửi lại cùng kết quả trả 200. Đổi kết quả đã chốt hoặc chốt khi quá hạn trả 409. ID không tồn tại hoặc thuộc cổng khác trả 404. Thao tác này chỉ cập nhật Payment. Đơn ở Core chưa được đồng bộ và chưa phát vé.

Với PayOS, cấu hình `PAYMENT_PROVIDER=payos`, `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`. Xem [fixture PayOS](../../apps/payment/test/fixtures). Luôn đối soát đúng provider đã lưu. Nếu provider chưa được cấu hình, giữ nguyên giao dịch và trả 503. Không ghi credential, chữ ký hoặc payload thanh toán vào log.
