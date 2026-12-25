# Từ thanh toán đến nhận vé

**Trạng thái #214** đã có [migration và ERD](../architecture/database.md#vé-và-kết-quả-thanh-toán), [schema nội bộ](../../packages/backend/src/payment-events.ts), [schema Web](../../packages/contracts/src/tickets.ts) và [fixture chung](../../packages/backend/test/booking.fixture.ts). Đã nối callback, lịch sử nội bộ, hai GET checkout, phát vé, gửi email đầu tiên và gửi lại vé (#254). Tra cứu OTP và lịch sử tài khoản thuộc các issue riêng.

[Trần đơn hàng](orders.md#giới-hạn-10000000đ-mỗi-đơn) là 10 triệu VND. Receipt của provider vẫn phải ghi nhận được số tiền bất thường hoặc giao dịch cũ. [Hồ sơ đối soát](payment.md#hồ-sơ-đối-soát) lưu kết quả xử lý riêng cho từng sự kiện.

**Ví dụ xuyên suốt.** Khách mua A1 giá 80.000đ và D5 ghế đôi giá 150.000đ. Hóa đơn có hai dòng ghế, tổng 230.000đ. Khách nhận **2 vé, 2 QR cho 3 chỗ ngồi**. A1 có một mã, D5 có một mã dùng chung cho cả hai người. Ghế đôi, ghế ba hay ghế bốn đều chỉ quét một lần cho cả ghế. Tối đa 8 ghế và 8 vé mỗi đơn.

Số vé bán là số ghế vật lý đã bán. Số chỗ đã bán là tổng `max_occupancy` của các ghế đó theo snapshot lúc mua. Dùng số chỗ đã bán để tính tỷ lệ lấp đầy. Một lần quét ghế đôi không cho biết thực tế có bao nhiêu người đến.

## 1. Điều kiện phát vé

| Trạng thái | Ai quyết định | Kết quả |
|---|---|---|
| Payment pending → succeeded, failed hoặc expired | Payment | Đối chiếu số tiền, mã lần thử, giao dịch và thời gian. Failed hoặc expired của một lần thử không làm hết hạn cả đơn |
| Order pending → pending_payment | Core | Đóng băng hóa đơn và các hạn theo [3–5–1–1](orders.md). Đơn mở có thể expired. Chỉ đơn pending cho phép khách hủy tại checkout |
| Order pending_payment → paid | Core | Khóa suất → đơn → dòng ghế. Kiểm đúng tiền và còn đủ ghế. Ghi sự kiện, tăng version, chuyển paid, phát đủ vé và lưu yêu cầu email trong cùng transaction |
| Ticket issued | Tickets | Mỗi cặp (order_id, seat_id) có đúng một vé khi phát hành thành công. Thiếu vé thì rollback. Gửi lại không phát mã mới |
| Email pending → accepted hoặc failed | Core | Chỉ gọi Notification sau commit. Khách xem được vé dù thư đến chậm |

Xác nhận lúc 19:02, Web ngừng mở link lúc 19:07. Core nhận tiền vào đơn khi giờ DB lúc ghi còn trước `expiresAt`, tức 19:09, và giờ giao dịch không lệch quá 60 giây so với khoảng từ `confirmedAt` tới giờ DB. Core ghi từ 19:09 thì [hoàn 100%](cancellation-refund.md#tiền-về-muộn). Payment kiểm hạn thực tế của cổng, khoản về từ 19:08 vẫn nằm ở đối soát cho tới khi xong #268. Đơn legacy chỉ nhận tiền trước `paymentExpiresAt`. Không tính lại giá hoặc lấy lại ghế đã nhả.

## 2. Payment → Core

Các path dưới đây tính từ `/api/v1`, ngoại trừ `POST /webhooks/payos` ở root của Payment. Web chỉ gọi Core cho nghiệp vụ. Dùng [envelope chung](../architecture/api-contract.md), UUID, tiền nguyên VND và giờ ISO có múi giờ. Danh sách dùng page từ 1, limit mặc định 20 và tối đa 100, mới nhất trước với ID làm khóa phụ. Dấu `?` là trường có thể bỏ, nullable là trường có mặt nhưng có thể null.

| Service và route | Xác thực | Input → kết quả |
|---|---|---|
| Payment `POST /internal/payments` đã có | Token payments:create | orderId, amount, expiresAt, providerExpiresAt? → 200 paymentId, status, checkoutUrl, checkoutExpiresAt? |
| Payment `POST /webhooks/payos` (#218) | Chữ ký provider | Tách probe, xác minh trước khi ghi. Giao dịch thật chỉ trả 200 sau commit |
| Payment `POST /mock/payments/:id/result` đã có, local/test | Token payments:create | succeeded hoặc failed → 200. #220 đưa mock vào cùng luồng sự kiện |
| Core `POST /internal/payment-events` (#253) | API key và HMAC | paymentEventSchema → 200 paymentEventAckSchema sau commit |
| Payment `GET /internal/payments` (#220) | Token payments:read | orderId bắt buộc → 200 danh sách paymentAttemptSchema, gồm `transferNote` là nội dung chuyển khoản của từng lần |
| Payment `GET /internal/payment-events` (#220) | Token payments:read | eventId?, paymentId?, reconciliationStatus?, relayStatus? → 200 danh sách paymentEventHistorySchema |

**Cùng path, khác dịch vụ.** Payment gửi kết quả bằng `POST /api/v1/internal/payment-events` tới Core. Khi cần tra lịch sử, Core gọi `GET /api/v1/internal/payment-events` trên Payment. Dùng `eventId` để tra lại quyết định sau khi mất ACK.

**Định danh.** Một orderId có nhiều paymentId. Mỗi sự kiện có khóa ngoài theo provider và providerEventId, cùng một eventId nội bộ ổn định. Webhook và tra cứu cùng khoản thu phải quy về cùng giao dịch. Không lấy mã link làm mã cho mọi khoản thu. Nếu thiếu bằng chứng, lưu lý do đối soát. Không lấy giờ nhận webhook thay giờ giao dịch.

**Ví dụ callback** dùng số tiền đã nhận. Contract callback succeeded hỗ trợ 1–2.000.000.000 VND để tương thích dữ liệu cũ. Core chỉ áp dụng khi khớp số tiền đã xác nhận. Failed và expired chỉ chuyển khi xác minh nhận 0 đồng.

```json
{
  "eventId": "643682a3-ec53-45bd-9e50-60254a98bc41",
  "paymentId": "fc34aeab-c748-4488-9f30-9c138fa232c6",
  "orderId": "e9a25399-ca49-4b36-aebd-74aebcb21181",
  "status": "succeeded",
  "amount": 230000,
  "currency": "VND",
  "occurredAt": "2026-12-21T12:06:30.000Z"
}
```

**Chữ ký nội bộ.** Dùng x-api-key và secret HMAC riêng cho Payment → Core. x-event-id trùng ID trong body, x-timestamp là Unix giây của lần gửi. x-signature là hex thường của HMAC-SHA256 trên tiền tố UTF-8 `timestamp.eventId.` nối đúng bytes body. So sánh khóa và chữ ký an toàn thời gian. Lệch quá 300 giây trả 401. Dùng eventId làm x-request-id khi worker gửi, che chữ ký, không log body. [Vector kiểm thử](../../packages/backend/test/booking.test.ts) dùng JSON.stringify(event) không xuống dòng. Xác thực PayOS chỉ diễn ra ở adapter.

| Kết quả | Xử lý |
|---|---|
| 200 với data gồm eventId khớp, outcome và duplicate | Dừng gửi. applied đã ghi paid, ignored không đổi đơn, review cần đối soát. refund_pending nghĩa là Core đã tạo yêu cầu [hoàn 100%](cancellation-refund.md#tiền-về-muộn). Khi mất ACK, cùng ID và nội dung trả kết quả cũ với duplicate true kể cả sau hạn |
| 400 VALIDATION, 401 UNAUTHORIZED, 409 PAYMENT.EVENT_CONFLICT | Dừng tự gửi. Cùng ID khác fingerprint giữ bản gốc, ghi nhận xung đột |
| Timeout, 408, 429, 5xx hoặc ACK sai | Timeout 5 giây, chờ lần lượt 2, 5, 10, 20, 60 giây rồi 5 và 15 phút. Tôn trọng Retry-After. Ký lại mỗi lần, giữ nguyên bytes body |
| Sai tiền, sai đơn | Giữ lý do review tại service phát hiện. Không tự cấp vé. Khoản chưa khớp có thể thiếu paymentId và orderId |

Payment lưu kết quả và trạng thái chờ trong cùng transaction. Callback được dựng cố định từ id, payment_id, order_id, next_payment_status, amount, currency, occurred_at của sự kiện đã xác minh. Chuẩn hóa thời gian UTC và giữ nguyên thứ tự như ví dụ. Khi đã xếp gửi, chỉ cập nhật trạng thái chuyển tiếp và dấu vết xung đột. Worker nhận việc có lease, không giữ transaction khi gọi mạng. Hết lượt thử chuyển failed. Khi mất webhook, #218 tra cứu chủ động, kể cả succeeded chưa có sự kiện.

## 3. Khách xem và nhận lại vé

| Route Core | Quyền và dữ liệu | Kết quả |
|---|---|---|
| `GET /orders/:id` đã có | Chủ đơn checkout | 200 hóa đơn. #253 bổ sung ticketAccessSchema gồm ticketsIssuedAt nullable và availableActions |
| `POST /orders/:id/payment` đã có | Chủ đơn, version | 200 paymentId, checkoutUrl, paymentExpiresAt, checkoutExpiresAt?. #245 bổ sung qr nullable |
| `GET /orders/:id/tickets` (#253) | Chủ đơn xem kết quả ngay sau thanh toán | 200 orderTicketsSchema gồm screening, ticketsIssuedAt nullable và tickets |
| `POST /orders/lookup` đã có (#224) | email, bookingCode?, Origin hợp lệ | 202 không body kể cả không có đơn hoặc Notification lỗi. Luôn tạo OTP nên chờ 60 giây áp dụng cho mọi email, 429 AUTH.OTP_RESEND_TOO_SOON. Chỉ gửi thư khi có đơn guest khớp, gửi nền để thời gian phản hồi không lộ kết quả. Gửi lại OTP dùng cùng route |
| `POST /orders/lookup/verify` đã có (#224) | email, code, Origin hợp lệ | 200 expiresAt và Set-Cookie `booking_lookup`. OTP sai, hết hạn hay đã bị hủy đều trả cùng 422 AUTH.OTP_INVALID, dù email có đơn hay không. Sai 5 lần thì mã bị hủy mà không báo riêng, khách phải xin mã mới |
| `GET /orders/lookup/results` và `GET /orders/lookup/results/:id` đã có (#224) | Cookie tra cứu | 200 danh sách bookingSummarySchema hoặc chi tiết bookingDetailSchema. Thiếu hoặc hết hạn cookie trả 401. Đơn email khác, đơn customer trùng email, đơn ngoài mã đã lọc và ID lạ cùng trả 404 |
| `POST /orders/lookup/logout` | Origin hợp lệ | 204 kể cả khi không còn phiên. Thu hồi phiên tra cứu và xóa cookie, dùng khi khách bấm bắt đầu lại trên máy chung |
| `GET /me/orders` và `GET /me/orders/:id` đã có (#225) | Access token customer, phiên chưa logout hoặc thu hồi | 200 danh sách bookingSummarySchema mới nhất trước, không có vé và QR, hoặc chi tiết bookingDetailSchema theo userId. Không ghép guest theo email. Đơn người khác, đơn guest và ID lạ cùng trả 404. Có đủ vé thì availableActions gồm view_tickets và resend_tickets |
| `POST /orders/:id/tickets/resend` (#254) đã có | Origin hợp lệ. Access token customer đúng chủ, hoặc cookie `booking_lookup` khi không đăng nhập. Idempotency-Key UUID, mỗi lần khách bấm gửi lại là một khóa mới. Không nhận email đích | 202 ticketEmailReceiptSchema với requestId của yêu cầu gửi. Retry cùng khóa trả lại đúng requestId. Thiếu quyền tra cứu 401, staff/admin 403. Đơn người khác, ngoài email hoặc mã đã xác minh, và ID lạ cùng trả 404 `ORDER.NOT_FOUND`. Chưa đủ vé hoặc mọi vé đã quét 409 `ORDER.TICKETS_NOT_ISSUED`. Thư chỉ gồm vé chưa quét. Khóa đã dùng cho đơn khác hoặc thư đầu 409 `ORDER.IDEMPOTENCY_CONFLICT`. Mỗi đơn tối đa 3 lần trong 15 phút, quá lượt 429 kèm Retry-After |

- **Checkout.** QR thanh toán có format vietqr/url, data và thông tin chuyển khoản tùy cổng. Chỉ dùng đến hạn sớm nhất của link. Không suy trạng thái tiền từ URL quay về. Chưa có bộ vé thì ticketsIssuedAt null, tickets rỗng. Dùng availableActions để hiển thị view_tickets và resend_tickets khi được phép.
- **Vé.** Mã gồm 16 ký tự ngẫu nhiên từ `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`. QR mang đúng mã. Khi nhập tay bỏ khoảng trắng và gạch nối, đổi sang chữ hoa. Mã và QR cùng null khi vé vô hiệu hoặc thiếu quyền. Danh sách không trả QR. Không log OTP, mã vé, email hoặc thông tin xác thực.
- **Guest.** Cookie `guest_session` chỉ phục vụ đặt vé, thanh toán và kết quả ngay sau đó. Tìm lại đơn luôn xác minh email. OTP 6 số, hạn 10 phút, gửi lại sau 60 giây, tối đa 5 lần sai. Lưu mục đích, email chuẩn hóa và bộ lọc bookingCode tùy chọn trong phiên xác minh. Sau xác minh cấp cookie riêng HttpOnly, Secure, SameSite=Strict, Path=/api/v1/orders trong 10 phút. Chỉ đọc dòng guest đúng email. Nếu nhập mã thì lọc thêm theo mã. Không cấp quyền sửa đơn. Che liên hệ và kiểm quyền từng lần đọc hoặc gửi lại.
- **Lỗi.** Dùng no-store, kiểm Origin khi ghi bằng cookie. 400 VALIDATION, 401 thiếu phiên bắt buộc, 403 sai quyền, 404 ORDER.NOT_FOUND sai chủ, 409 ORDER.PAYMENT_EXPIRED hết hạn link, 409 ORDER.EXPIRED hết quyền giữ. Giới hạn theo IP và email đã băm, quá lượt trả 429.

Ví dụ lỗi khi đọc đơn người khác

```json
{"success":false,"code":"ORDER.NOT_FOUND","message":"Order not found","timestamp":"2026-12-21T12:08:00.000Z"}
```

## 4. Core → Notification

#253 lưu yêu cầu gửi đầu trong transaction thanh toán cùng bộ vé #222. #254 lưu yêu cầu gửi lại (`kind = resend`) trong transaction khóa dòng đơn. Cùng một worker gửi cả hai loại. Gửi sau commit tới `POST /internal/emails` bằng token emails:send, gồm to, idempotencyKey, template và data. #221 đăng ký hai [schema dữ liệu](../../packages/backend/src/booking-emails.ts) khi có renderer.

| Template | data |
|---|---|
| booking-ticket | bookingCode, screening (movieTitle, cinemaName, roomName, startsAt), tickets[] (seatLabel, ticketCode, qrPayload?). Dùng nguyên nhãn ghế, ví dụ D5 chỉ xuất hiện một lần. Thiếu ảnh vẫn có mã nhập tay |
| booking-lookup-otp | code, expiresInMinutes. Không cần tài khoản |

Core chỉ gửi tới email snapshot. Cùng thao tác dùng lại khóa, khi trùng khóa phải đối chiếu đúng đơn và loại yêu cầu. Khách chủ động gửi lại dùng khóa mới, cùng mã vé hợp lệ. Mất phản hồi hoặc restart thì Core thử lại tới khi nhận 202 và data.id, hoặc lưu failed khi hết lượt. Từ lúc tiếp nhận, [Notification](notification.md) xử lý retry SMTP. 202 không bảo đảm thư đã đến hộp thư.

## 5. Phát và kiểm mã vé (#222)

[TicketsService](../../apps/api/src/modules/tickets/services/tickets.service.ts) phát vé, [TicketVerificationService](../../apps/api/src/modules/tickets/services/ticket-verification.service.ts) soát vé. Cả hai chỉ dùng bảng `tickets`. Trạng thái đơn và ghế lấy qua port `TicketHolders` do Orders cài, rạp và giờ của suất lấy qua `TicketScreenings` do Showtimes cài.

- **Phát.** `issueForOrder` nhận 1–8 ghế không trùng. Chỉ phát khi đơn đã paid, không ghế nào đã nhả và danh sách ghế khớp đủ các dòng ghế của đơn, sai thì ném lỗi trước khi ghi. Sinh mã bằng `crypto.randomInt`, chèn một lần bỏ qua trùng rồi đọc lại trong cùng transaction. Gọi lại hoặc chạy song song trả đúng mã đã lưu. Thiếu ghế nào thì ném lỗi để #253 rollback cả đơn.
- **Hiển thị.** Lưu 16 ký tự liền. Khi in hoặc gửi email có thể chia nhóm 4, ví dụ `ABCD-EFGH-2345-6789`. Ô nhập và máy quét nhận cả hai dạng.
- **Kiểm.** `verify` chỉ đọc, không đánh dấu đã dùng. Thứ tự: sai định dạng → mã đặt chỗ hoặc mã đơn thay vì mã vé → không tìm thấy → khác rạp của nhân viên → đơn không còn paid hoặc ghế đã nhả → đã quét → khác suất đang soát → quá sớm hoặc đã hết suất → hợp lệ. Khác rạp chỉ trả kết quả, không lộ thông tin vé. Admin toàn chuỗi dùng cinemaId null.

| Kết quả | Trả thêm |
|---|---|
| invalid_format, not_found, wrong_cinema | Không |
| not_a_ticket | kind là booking hoặc order |
| cancelled, already_used, wrong_showtime, too_early, ended, valid | ticket gồm mã, ghế, suất chiếu, status, issuedAt và checkedInAt |

Bảng trên là kết quả trong service. API trả gì và cách ghi nhận khách vào phòng xem [Soát vé](cinema-operations.md#soát-vé) (#276).
