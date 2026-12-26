# Tạo link thanh toán

[Chạy Payment](../../apps/payment/README.md) · [Luồng xác nhận đơn](orders.md) · [Khóa dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ)

> Theo [3–5–1–1](orders.md), sau khi khách xác nhận, Payment cho mở link trong 5 phút và cổng nhận tiền tối đa 6 phút. Core giữ ghế thêm một phút để chờ kết quả. Khi cổng báo đang xử lý, nhận một phần tiền hoặc chưa rõ kết quả, Payment phải tra cứu lại trước khi cấp link. Chỉ được tạo giao dịch mới nếu lần trước đã thất bại hoặc hết hạn, chưa nhận tiền và vẫn còn trong hạn gốc. Kiểm lại hạn sau khi chờ DB và cổng thanh toán.

## API nội bộ

API chính gọi `POST /api/v1/internal/payments` sau khi xác nhận hóa đơn. Payment kiểm tra chữ ký Ed25519 bằng `API_SERVICE_PUBLIC_KEY`, với `aud=payment` và `scope=payments:create`. Web gọi qua API chính.

| Trường | Giá trị |
| --- | --- |
| `orderId` | UUID đơn hàng |
| `amount` | Trần kỹ thuật của Payment là 2.000.000.000 VND để xử lý cả dữ liệu cũ. Core chỉ xác nhận hóa đơn mới từ 1 đến 10.000.000 VND |
| `expiresAt` | Hạn cấp và mở lại link, ISO 8601 có múi giờ |
| `providerExpiresAt` | Hạn nhận tiền có thể trùng `expiresAt` hoặc muộn hơn tối đa 60 giây. Bỏ qua trường này thì hai hạn bằng nhau |

`payments.expires_at` lưu hạn cấp link. `payments.provider_expires_at` ghi hạn cổng sau khi chuẩn hóa. Dòng cũ để null và dùng hạn cũ theo độ chính xác của cổng. Từ lần thử thứ hai, Payment lấy cả hai hạn từ lịch sử, kể cả khi client cũ bỏ qua hạn cổng hoặc gửi mốc khác. Nếu lịch sử cũ có nhiều giá trị, ưu tiên mốc sớm nhất của từng loại. Mock GET trả `expiresAt` theo hạn cổng, POST kết quả dùng cùng hạn này dưới khóa. Cả hai mốc đều loại trừ thời điểm bằng hạn.

Adapter PayOS lấy URL quay về từ `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`. Xem `createPaymentBodySchema` và `createPaymentDtoSchema` trong `@repo/backend`. Thành công trả HTTP 200 với `data` gồm `paymentId`, `status`, `checkoutUrl` và `qr` (`null` khi provider không trả QR; `format` `vietqr` = chuỗi EMV chuyển khoản kèm `bankBin`/`accountNumber`/`accountName`/`transferNote`, `url` = link mở trang thanh toán). QR chỉ trả khi tạo link; lookup GET không có nên bản ghi cũ giữ nguyên QR đã lưu, còn ghi `checkout_url` về null thì xóa luôn QR. Core chỉ trả qr ra web khi PAYMENT_QR_ENABLED=true (mặc định tắt cho tới khi kết quả thanh toán về Core). Nếu hạn thực tế sớm hơn hạn yêu cầu, response pending có thêm `checkoutExpiresAt`. PayOS làm tròn xuống giây, mock giữ độ chính xác millisecond. Core giữ nguyên hạn hóa đơn và hạn đối soát.

| Lỗi | Kiểm tra |
| --- | --- |
| 400 VALIDATION hoặc BAD_REQUEST | Body, số tiền và định dạng hạn |
| 401 UNAUTHORIZED | Token, chữ ký, audience và scope |
| 409 CONFLICT | Giao dịch đang xử lý hoặc đã nhận một phần tiền |
| 409 PAYMENT.AMOUNT_MISMATCH | Số tiền khác giao dịch đang hoạt động |
| 422 PAYMENT.ORDER_EXPIRED | Hạn đã qua hoặc vượt miền Int32 của PayOS |
| 503 SERVICE_UNAVAILABLE | Cấu hình kênh hoặc phản hồi từ PayOS |
| 504 GATEWAY_TIMEOUT | Vượt `PAYOS_TIMEOUT_MS`. Đối soát trước khi thử lại |

## Dữ liệu và retry

Dịch vụ ghi giao dịch pending vào `payments` trước khi gọi gateway. Mỗi lần thử có `provider_order_code` duy nhất trong phạm vi provider. PayOS dùng 13 chữ số sinh từ orderId và số lần thử. Mock dùng chuỗi có tiền tố `mock-`. Khi tiếp tục một giao dịch pending, luôn tra cứu lại provider dù DB đã có `checkout_url`. Nếu kết quả chưa rõ hoặc đã nhận một phần tiền, giữ `provider_ref` đã xác minh và đặt URL về null. Với PayOS, nếu timeout trước khi lưu kết quả, retry cùng orderId để dịch vụ tra `GET /v2/payment-requests/{orderCode}` trước khi tạo link mới. Bảng `provider_events` lưu sự kiện chuẩn hóa từ cổng thanh toán, khóa duy nhất theo `(provider, provider_event_id)` và tách riêng `occurred_at` (thời điểm giao dịch phía provider) với `received_at` (thời điểm Payment tiếp nhận). Xem [contract chuyển kết quả](ticket-delivery.md).

## Webhook PayOS (`POST /webhooks/payos`)

Khi `PAYMENT_PROVIDER=payos`, Payment mở route ngoài `POST /webhooks/payos` (không yêu cầu service token hay header nội bộ, không tin tham số `returnUrl`/`cancelUrl` từ trình duyệt).

- **Xác minh chữ ký:** Adapter PayOS kiểm tra HMAC-SHA256 của `data` bằng `PAYOS_CHECKSUM_KEY` theo chuẩn sắp xếp key tăng dần của PayOS và đối chiếu `code`/`success` với dữ liệu đã ký. Payload sai chữ ký trả `401`, thiếu/sai cấu trúc trả `400`, đều dừng trước khi ghi DB.
- **Phân biệt probe và giao dịch thật:** Thông báo kiểm tra kết nối từ PayOS (`orderCode=123` kèm dấu hiệu mẫu `VQRIO123` hoặc link/reference mẫu) trả `200` (`kind: "probe"`) và không ghi/đổi trạng thái `payments`.
- **Chống phát lại & đối soát:** `ProviderEventsService.ingest` thực hiện trong một transaction PostgreSQL (không gọi mạng trong transaction):
  - Cùng `(provider, provider_event_id)` và cùng `fingerprint`: trả `200` (`kind: "duplicate"`), không tạo hiệu ứng lặp.
  - Cùng `(provider, provider_event_id)` nhưng khác `fingerprint`: tăng `conflict_count`, lưu `last_conflict_fingerprint`/`last_conflict_payload` và trả `409`.
  - Đối chiếu `provider`, `provider_order_code`/`provider_ref`, `amount`, `currency=VND` để phân loại `reconciliation_status` (`verified`, `missing_data`, `partial_payment`, `needs_reconciliation`, `ignored_stale`) và mở hồ sơ `reconciliations` (`openReconciliation`) trong cùng transaction cho các ca cần xử lý. Không hạ `succeeded` bởi sự kiện cũ; khoản chuyển thứ hai trên cùng link đã `succeeded` (`late_payment_after_succeeded`) hoặc sai tiền/sai mã vẫn mở hồ sơ `needs_reconciliation`.
  - Web ngừng mở link ở phút thứ 5. Khoản thu đủ tiền trong phút dung sai vẫn hợp lệ. Từ đúng hạn nhận tiền của provider (`paid_after_expiry`) hoặc khi lần thanh toán đã ở `expired`/`failed` (`late_payment_after_terminal`), nếu đủ tiền, đúng mã và đúng loại tiền thì giữ nguyên trạng thái đã đóng của dòng `payments` (không vi phạm `payments_active_order_id_idx`), đánh dấu `verified`, xếp gửi sự kiện `succeeded` sang Core (để Core quyết định nhận vào đơn hay hoàn 100% và trả `refund_pending`), đồng thời chặn cấp thêm link mới cho đơn đó (`hasUnresolvedReceipt`).
  - Giao dịch hợp lệ trên lần thanh toán `pending` còn hạn chuyển `payments.status` sang `succeeded` và đặt `relay_status='pending'` cùng `next_payment_status` để bộ chuyển tiếp xử lý sau restart.
  - Chỉ trả `200` sau khi commit DB; lỗi ghi DB trả `500` và rollback toàn bộ để PayOS gửi lại an toàn.

| Kết quả tra cứu | Hành vi |
| --- | --- |
| Pending còn hạn, mã và số tiền khớp | Trả link sau khi kiểm tra lại hạn hiệu lực |
| Chưa rõ hoặc đang xử lý | Chặn cấp link và tạo giao dịch mới |
| Paid hợp lệ (hoặc link `EXPIRED`/`CANCELLED` nhưng đã nhận đủ tiền) | Giữ `succeeded` nếu còn hạn hoặc giữ trạng thái đóng nếu đã quá hạn/terminal, gửi sự kiện `succeeded` sang Core và chặn cấp link mới cho đơn đó |
| Failed hoặc expired, xác minh đã nhận 0 đồng | Chỉ tạo lần thử mới khi còn trong hạn gốc |
| Provider xác nhận chưa có link và chưa lưu ref | Gửi lại cùng mã khi còn hạn |
| Có ref nhưng không tra được, sai mã, sai tiền hoặc phản hồi không đáng tin | Dừng để đối soát |

Khi tra cứu PayOS, `FAILED`, `CANCELLED` hoặc `EXPIRED` chỉ cho phép thử giao dịch mới nếu `amountPaid` bằng 0 và số tiền còn lại (nếu có) khớp tổng. Nếu `amountPaid` thiếu hoặc là `null` và không có dấu hiệu đã nhận tiền, Payment coi kết quả là `unknown`, trả 503 và tra cứu lại khi retry. Không suy ra đã nhận 0 đồng chỉ từ trạng thái hay `amountRemaining`.

Adapter PayOS chỉ coi GET HTTP 200 với mã nghiệp vụ `101` là không tìm thấy. HTTP 404 và timeout không đủ căn cứ. Khi gặp mã trùng, tra cứu lại cùng mã. Mỗi lần thử bị giới hạn bởi hạn sớm nhất của đơn đã lưu tại Payment. Chỉ ghi vào dòng pending đúng phiên bản đã đọc, kiểm tra lại khi có phản hồi cạnh tranh. Trước khi ghi lần thử mới, Payment khóa theo đơn trong một transaction ngắn và kiểm tra lại số lần thử. Nếu đã có giao dịch đang hoạt động, dùng giao dịch đó. Nếu một lần thử khác vừa kết thúc, trả 503 để lần retry tiếp theo đối soát lại lịch sử. Không giữ khóa DB trong lúc chờ gateway. Phản hồi đến muộn không được hạ trạng thái succeeded hay tự động khôi phục quyền ghế.

## Hồ sơ đối soát

`provider_events` lưu bằng chứng từ provider. `api.payment_events` ghi quyết định công nhận đơn của Core. [payment.reconciliations](../architecture/database.md#hồ-sơ-đối-soát) theo dõi việc cần người xử lý riêng với hai kết quả trên.

- Khi đối chiếu thấy tiền thiếu, thừa, muộn hoặc không khớp giao dịch, #218 gọi [openReconciliation](../../apps/payment/src/model/reconciliations.repository.ts) sau khi ghi sự kiện trong cùng transaction. #220 dùng cùng hàm khi Core trả ACK review hoặc callback hết lượt retry cần can thiệp.
- Ví dụ đơn 230.000đ chỉ nhận 200.000đ. Hồ sơ pending có expected_amount 230000 và received_amount 200000. Nếu chưa tìm được payment thì giữ expected_amount null. Gọi lại cùng event_id trả ID hồ sơ cũ, kể cả sau khi đóng.
- #214 cung cấp bảng, hàm mở hồ sơ và schema nội bộ. Webhook và worker callback dùng chung hàm này. Nếu bổ sung được bằng chứng từ tra cứu, hồ sơ cũ vẫn giữ nguyên cho người phụ trách đối chiếu với kết quả callback trước khi kết luận. Quyền admin, thao tác đóng hồ sơ và hoàn tiền thuộc Sprint 4. Đóng hồ sơ không tự chuyển paid hay tạo giao dịch hoàn.

### Admin xem và đóng hồ sơ

Admin liên hệ khách, xử lý ngoài hệ thống rồi ghi kết quả và đóng hồ sơ. Đóng hồ sơ không tự đổi đơn và không tự hoàn tiền. Nếu lần thanh toán đó đã có khoản được Core xử lý (`applied` hoặc `refund_pending`) thì trả `settledPaymentOutcome` để cảnh báo admin không hoàn lần hai.

**Sai số tiền** thì khách không có vé, nên trả lại đúng số khách đã chuyển, không trừ phí. Ví dụ đơn 230.000đ mà khách chuyển 200.000đ thì trả 200.000đ, chuyển 250.000đ thì trả 250.000đ. Mức 80% chỉ áp dụng khi khách [tự hủy vé](cancellation-refund.md#khách-hủy-vé).

#### Giao dịch và đối soát · `payments:reconcile`

**`GET /admin/orders/{id}/payments`** · các lần thanh toán, mới nhất trước

```json
[{ "paymentId": "5d7e0b1a-1f55-4b1c-9f58-4f0a5e9f1b22", "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "amount": 230000, "status": "succeeded", "provider": "payos", "providerRefSuffix": "a1b2c3", "transferNote": "DH7890123", "createdAt": "2026-12-24T02:52:00.000Z", "expiresAt": "2026-12-24T02:57:00.000Z" }]
```

Dùng lại `paymentAttemptSchema`. `transferNote` là nội dung chuyển khoản in trên biên lai, dùng để đối chiếu với sao kê. API này chỉ dành cho admin. Staff [nhập hộ tài khoản](cancellation-refund.md#put-adminrefundsidaccount) phải hỏi khách. 503 khi Payment không trả lời.

**`GET /admin/reconciliations`** · query `status` (mặc định `pending`), `orderId`, `page`, `limit`. Mới nhất trước.

```json
[{ "reconciliationId": "3e1b7d40-9c0f-4b9e-8a55-7f0e2d4c6b10", "status": "pending", "reason": "partial_amount", "expectedAmount": 230000, "receivedAmount": 200000, "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "bookingCode": "K7M2P9XQ4T", "cinemaName": "Cinema Q1", "createdAt": "2026-12-24T02:58:00.000Z" }]
```

Core lấy trang từ Payment rồi ghép `bookingCode`, `cinemaName` theo lô. Khoản chưa khớp đơn thì `orderId`, `bookingCode`, `cinemaName` là `null`.

**`GET /admin/reconciliations/{id}`** · các trường trên, thêm:

```json
{ "paymentId": "5d7e0b1a-1f55-4b1c-9f58-4f0a5e9f1b22", "occurredAt": "2026-12-24T02:57:30.000Z", "providerRefSuffix": "a1b2c3", "customerName": "Nguyen Van An", "customerEmail": "an@example.com", "settledPaymentOutcome": null, "resolution": null, "note": null, "resolvedBy": null, "resolvedAt": null }
```

Trả email đầy đủ vì admin phải liên hệ khách. `settledPaymentOutcome` là `applied`, `refund_pending` hoặc `null`. `resolvedBy` là tên đầy đủ của admin đã đóng (`null` khi đang chờ). Không trả chữ ký, link thanh toán hay payload gốc.

**`POST /admin/reconciliations/{id}/close`**

```json
{ "status": "resolved", "resolution": "refunded", "note": "Customer called, transferred 200,000 VND back, ref FT26358999" }
```

- `status`: `resolved` (đã xử lý) hoặc `dismissed` (không phải lỗi).
- `resolution`: `refunded`, `customer_contacted`, `no_action`.
- `note`: 1 đến 1000 ký tự, bắt buộc.

**200** trả như API chi tiết. 404 `RECONCILIATION.NOT_FOUND`, 409 `RECONCILIATION.ALREADY_CLOSED`. Đóng hồ sơ không tự đổi đơn, không tự hoàn tiền. Người xử lý lấy từ phiên đăng nhập. Core ghi audit sau khi Payment xác nhận.

**Gửi lại an toàn.** Payment có thể đóng xong nhưng Core hết giờ chờ, khi đó admin thấy lỗi và nhật ký chưa được ghi. Cùng admin gửi lại đúng nội dung cũ thì nhận 200 và Core ghi bù, mỗi hồ sơ chỉ có một dòng nhật ký. Admin khác hoặc nội dung khác vẫn nhận 409. Nếu admin không gửi lại thì nhật ký thiếu dòng đó, nhưng Payment vẫn lưu người đóng, thời điểm và ghi chú.

**Ca test:** hai admin cùng đóng; khoản không có đơn vẫn mở được; Payment lỗi thì không ghi audit; response không chứa payload.

#### Hồ sơ đối soát

| API | Scope | Ghi chú |
| --- | --- | --- |
| `GET /internal/reconciliations` | `payments:read` | Query `status`, `orderId`, `page`, `limit` |
| `GET /internal/reconciliations/{id}` | `payments:read` | Không có thông tin khách, Core tự ghép |
| `POST /internal/reconciliations/{id}/close` | `reconciliations:close` | Body như `POST /admin/reconciliations/{id}/close`, thêm `resolvedBy` là ID admin |

## Hủy link thanh toán

Core gọi trước khi [hủy đơn đang thanh toán](cancellation-refund.md#hủy-khi-đang-thanh-toán).

### `POST /internal/payments/cancel` · scope `payments:cancel`

```json
{ "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21" }
```

**200**:

```json
{ "outcome": "cancelled" }
```

| `outcome` | Nghĩa |
| --- | --- |
| `cancelled` | Link đã hủy và xác nhận nhận 0 đồng, hoặc chưa từng có link |
| `paid` | Đã nhận tiền |
| `unknown` | Cổng lỗi, timeout, có dấu hiệu tiền chưa rõ, link đã cấp nhưng cổng báo không có, hoặc link mới vừa được cấp trong lúc hủy |

Khóa theo đơn. Gọi payOS hủy link rồi tra lại trước khi trả lời. Gọi lặp cho cùng kết quả. Lần thanh toán đã hủy lưu `expired`. Mock làm theo cùng quy tắc.

Một lần hủy gọi payOS ít nhất hai lượt, mỗi lượt tối đa 5 giây, nên Core đặt timeout riêng cho lời gọi này là 15 giây thay vì 5 giây mặc định. Core timeout thì xử lý như `unknown`.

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
curl -sS http://localhost:3001/api/v1/internal/payments \
  -H "Authorization: Bearer $SERVICE_JWT" -H 'Content-Type: application/json' \
  -d "{\"orderId\":\"$order_id\",\"amount\":2000,\"expiresAt\":\"$expires_at\"}"
```

Trong Postman, chọn Bearer Token, dùng token vừa ký và body JSON. Không chia sẻ token, khóa hoặc lưu chúng vào collection. Lấy `data.paymentId` từ kết quả. `data.checkoutUrl` mở JSON trạng thái qua GET, không yêu cầu token và chỉ tồn tại ở mock. JSON có `transferNote`, đóng vai nội dung chuyển khoản trên biên lai. Để thử kết quả, gửi POST tới URL này kèm hậu tố `/result` với cùng quyền `payments:create`.

```bash
payment_id='<paymentId>'
url="http://localhost:3001/api/v1/mock/payments/$payment_id"
curl -sS "$url/result" -H "Authorization: Bearer $SERVICE_JWT" \
  -H 'Content-Type: application/json' -d '{"status":"succeeded"}'
curl -sS "$url"
```

Dùng `failed` trên một giao dịch mới để thử thất bại. Với `succeeded`, có thể truyền thêm `occurredAt` (ISO 8601, tùy chọn; không đi cùng `failed`) để giả lập tiền về trước hoặc sau hạn nhận tiền của provider — khi sau hạn hoặc trên giao dịch đã `expired`/`failed`, Payment giữ nguyên trạng thái đóng của dòng `payments` và vẫn xếp sự kiện `succeeded` gửi sang Core. Gửi lại cùng kết quả trả 200. Đổi kết quả đã chốt hoặc chốt khi quá hạn (không kèm `occurredAt`) trả 409. ID không tồn tại hoặc thuộc cổng khác trả 404. Mock chỉ mount ở `development`/`test` (bị chặn trên `production`), lưu kết quả và sự kiện cùng transaction. Khi có cấu hình callback, worker gửi sang Core. Dùng đơn đã xác nhận qua Core để kiểm tra vé. Giao dịch thử với UUID đơn tự tạo sẽ nhận ACK review nếu báo thành công.

### Chạy xuyên Payment → Core giả

Đặt cùng `PAYMENT_CALLBACK_KEY`, `PAYMENT_CALLBACK_SECRET` và `CORE_URL=http://localhost:3999/api/v1` trong `apps/payment/.env` (với `JOBS_ENABLED=true`). Có thể bật nhanh một Core giả bằng Node để quan sát `eventId` giữ nguyên và HMAC ký lại mỗi lần retry khi mất ACK:

```bash
node -e '
  const http = require("node:http");
  let count = 0;
  http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => body += c);
    req.on("end", () => {
      count++;
      console.log("Attempt", count, req.headers["x-event-id"], req.headers["x-timestamp"], body);
      if (count === 1) return req.socket.destroy(); // Giả lập mất ACK sau khi nhận
      const { eventId } = JSON.parse(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        success: true, message: "OK",
        data: { eventId, outcome: "applied", duplicate: true },
        timestamp: new Date().toISOString()
      }));
    });
  }).listen(3999, "127.0.0.1", () => console.log("Fake Core listening on 3999"));
'
```

Lần 1 mất ACK -> worker giữ nguyên `eventId` và raw JSON body, ký lại `x-signature` theo `x-timestamp` mới khi retry; Core giả nhận lần 2 trả `duplicate: true` và Payment đánh dấu `relay_status=relayed` (`relay_outcome=applied`), không sinh giao dịch thứ hai.

### Tra lịch sử và danh sách cần đối soát

Core dùng token Ed25519 có `aud=payment` và `scope=payments:read` (không dùng token `payments:create`, không để Web gọi thẳng Payment). Các response chỉ trả projection an toàn, không có `payload` gốc, `checkoutUrl`, chữ ký hay tài khoản ngân hàng. Mỗi lần thử có `transferNote`, tính lại từ mã đã lưu nên đọc được cả khi link đã đóng:

```bash
READ_JWT=$(cd apps/api && node_modules/.bin/tsx --env-file=.env --eval '
  const {createServiceTokenSigner,importServicePrivateKey}=require("@repo/backend");
  const sign=createServiceTokenSigner("api",importServicePrivateKey(process.env.SERVICE_PRIVATE_KEY));
  sign("payment","payments:read").then(value=>process.stdout.write(value));
')

# Lịch sử các lần thử theo đơn
curl -sS "http://localhost:3001/api/v1/internal/payments?orderId=$order_id&page=1&limit=20" \
  -H "Authorization: Bearer $READ_JWT"

# Sự kiện chưa khớp đơn, sai tiền hoặc quá hạn (reconciliationStatus=needs_reconciliation)
curl -sS "http://localhost:3001/api/v1/internal/payment-events?reconciliationStatus=needs_reconciliation&page=1&limit=20" \
  -H "Authorization: Bearer $READ_JWT"

# Sự kiện thiếu dữ liệu hoặc nhận thiếu tiền (missing_data / partial_payment)
curl -sS "http://localhost:3001/api/v1/internal/payment-events?reconciliationStatus=missing_data&page=1&limit=20" \
  -H "Authorization: Bearer $READ_JWT"
curl -sS "http://localhost:3001/api/v1/internal/payment-events?reconciliationStatus=partial_payment&page=1&limit=20" \
  -H "Authorization: Bearer $READ_JWT"

# Callback hỏng hoặc hết lượt retry (relayStatus=failed; reconciliationStatus vẫn là verified và reconciliationReason là null vì lý do lỗi nằm ở bảng reconciliations)
curl -sS "http://localhost:3001/api/v1/internal/payment-events?relayStatus=failed&page=1&limit=20" \
  -H "Authorization: Bearer $READ_JWT"
```

Với PayOS, cấu hình `PAYMENT_PROVIDER=payos`, `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`. Xem [fixture PayOS](../../apps/payment/test/fixtures). Luôn đối soát đúng provider đã lưu. Nếu provider chưa được cấu hình, giữ nguyên giao dịch và trả 503. Không ghi credential, chữ ký hoặc payload thanh toán vào log.

### Các ca cần thử trên staging với PayOS thật

1. Đăng ký webhook URL `https://<staging-host>/webhooks/payos` trên kênh PayOS (`confirm-webhook`) và xác nhận probe trả `200` mà không tạo bản ghi `provider_events`.
2. Thanh toán thành công một đơn thật qua QR sandbox/staging: kiểm tra `payments.status='succeeded'`, `provider_events.reconciliation_status='verified'`, `relay_status='pending'`.
3. Gửi lại cùng webhook (hoặc kích hoạt retry từ dashboard PayOS) và xác nhận không nhân đôi hiệu ứng.
4. Thử đóng/chỉnh query trên URL `returnUrl`/`cancelUrl` ở trình duyệt để xác nhận trạng thái đơn không bị thay đổi bởi trình duyệt.
