# Tạo link thanh toán PayOS

[Chạy Payment](../../apps/payment/README.md) · [Luồng xác nhận đơn](orders.md) · [Khóa dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ)

## API nội bộ

API chính gọi `POST /api/v1/payments` sau khi xác nhận hóa đơn. Payment kiểm tra chữ ký Ed25519 bằng `API_SERVICE_PUBLIC_KEY`, với `aud=payment` và `scope=payments:create`. Web gọi qua API chính.

| Trường | Giá trị |
| --- | --- |
| `orderId` | UUID đơn hàng |
| `amount` | Số nguyên từ 1 đến 2.000.000.000 VND |
| `expiresAt` | Hạn link theo ISO 8601 có múi giờ. Không cộng phút đối soát |

Server lấy URL quay về từ `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`. Xem `createPaymentBodySchema` và `createPaymentDtoSchema` trong `@repo/backend`. Thành công trả HTTP 200 với `data` gồm `paymentId`, `status` và `checkoutUrl`.

| Lỗi | Kiểm tra |
| --- | --- |
| 400 VALIDATION hoặc BAD_REQUEST | Body, số tiền và định dạng hạn |
| 401 UNAUTHORIZED | Token, chữ ký, audience và scope |
| 409 PAYMENT.AMOUNT_MISMATCH | Số tiền khác giao dịch đang hoạt động |
| 422 PAYMENT.ORDER_EXPIRED | Hạn đã qua hoặc vượt miền Int32 của PayOS |
| 503 SERVICE_UNAVAILABLE | Cấu hình kênh hoặc phản hồi từ PayOS |
| 504 GATEWAY_TIMEOUT | Vượt `PAYOS_TIMEOUT_MS`. Đối soát trước khi thử lại |

## Dữ liệu và retry

Dịch vụ ghi giao dịch pending vào `payments` trước khi gọi PayOS. Mỗi lần thử có `provider_order_code` duy nhất, gồm 13 chữ số sinh từ orderId và số lần thử. Khi có kết quả, lưu `provider_ref` và `checkout_url` để dùng lại link còn hạn. Nếu timeout trước khi lưu kết quả, retry cùng orderId để dịch vụ tra `GET /v2/payment-requests/{orderCode}` trước khi tạo link mới. Bảng `provider_events` dành cho sự kiện từ cổng thanh toán, khóa theo ID sự kiện.

## Thử tích hợp

Dùng [fixture](../../apps/payment/test/fixtures) và adapter fake trước. Lệnh dưới dùng Bash, Node.js và token ngắn hạn trong biến môi trường `SERVICE_JWT`. Mỗi lần chạy tạo một ID đơn thử. Giữ nguyên ID, số tiền và hạn khi kiểm tra retry.

```bash
order_id=$(node -p 'crypto.randomUUID()')
expires_at=$(node -p 'new Date(Date.now() + 300000).toISOString()')
curl -X POST http://localhost:3001/api/v1/payments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${SERVICE_JWT}" \
  -d "{\"orderId\":\"$order_id\",\"amount\":2000,\"expiresAt\":\"$expires_at\"}"
```

Để thử link thật, cấu hình `PAYOS_ADAPTER=payos`, `PAYOS_CLIENT_ID`, `PAYOS_API_KEY` và `PAYOS_CHECKSUM_KEY` rồi khởi động lại dịch vụ. Mở `checkoutUrl`, kiểm tra số tiền và nội dung giao dịch. Không ghi token, credential hoặc payload ký vào log.
