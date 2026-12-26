# Gửi email và xử lý lỗi SMTP

[Chạy Notification và xem Mailpit](../../apps/notification/README.md) · [Khóa dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ)

## API nội bộ

API chính gọi `POST /api/v1/internal/emails` bằng Bearer token Ed25519 có `aud=notification` và `scope=emails:send`. Notification xác minh bằng `API_SERVICE_PUBLIC_KEY`. Thiếu hoặc sai token trả 401 kèm `WWW-Authenticate: Bearer`.

Body gồm `template`, `to`, `data` và `idempotencyKey`. Ba mẫu OTP (`email-verification`, `password-reset`, `email-change`) nhận `data` gồm `fullName`, `code` và `expiresInMinutes`. Mẫu vé điện tử `booking-ticket` dùng schema chung `bookingTicketEmailSchema` với `data` gồm `bookingCode`, `screening` (`movieTitle`, `cinemaName`, `roomName`, `startsAt`) và `tickets[]` (`seatLabel`, `ticketCode`, `qrPayload?`). Mẫu lạ hoặc dữ liệu sai trả 400 VALIDATION. Mỗi email có bản HTML đã escape dữ liệu người dùng và bản văn bản thuần; riêng `booking-ticket` định dạng giờ chiếu theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`), đính kèm ảnh QR PNG nội tuyến (`cid:`) riêng cho từng vé và hiển thị sẵn `ticketCode` để đọc khi ảnh không tải.

HTTP 202 kèm `data.id` xác nhận đã tiếp nhận yêu cầu. Khi gửi lại cùng `idempotencyKey`, kể cả đồng thời, dịch vụ trả cùng ID và không tạo thêm lần gửi mới.

Xem [contract vé và OTP tra cứu](ticket-delivery.md). API nhận thêm `booking-lookup-otp` cho guest với `code` 6 số và `expiresInMinutes` từ 1 đến 10. Không cần họ tên. Worker bỏ qua OTP hết hạn và xóa mã khi kết thúc.

Ba mẫu email hoàn tiền (`refund-requested`, `refund-completed`, `refund-account-needed`) dùng schema strict trong [refund-emails.ts](../../packages/backend/src/refund-emails.ts) (trường thừa trả 400 VALIDATION), hiển thị tiền VND, giờ Việt Nam (`Asia/Ho_Chi_Minh`), luôn dùng số tài khoản đã che và không kèm link. Xem chi tiết dữ liệu từng mẫu ở [Email hoàn tiền](cancellation-refund.md#email-hoàn-tiền).

## Outbox và retry

1. Dịch vụ ghi `outbox_messages` ở trạng thái pending, giữ quyền xử lý trong 60 giây và thử gửi ngay. Ba pha kết nối, chào và truyền dữ liệu SMTP có timeout 10 giây mỗi pha.
2. Nếu lỗi, tăng `attempts` và đặt `available_at` để thử lại sau 1, 5, 15 rồi 60 phút. [Job nền](../../apps/notification/src/jobs) lấy các bản ghi đến hạn bằng `FOR UPDATE SKIP LOCKED`.
3. Dừng với trạng thái failed sau lần thử thứ năm hoặc khi mã OTP đã hết hạn. Trường hợp hết hạn ghi lý do expired.
4. Khi kết thúc, xóa mã OTP (`code`) hoặc thông tin vé nhạy cảm (`ticketCode`, `qrPayload`) khỏi payload. Bảng `email_logs` lưu kết quả theo `message_id` duy nhất, gồm mẫu, người nhận, mã nhà cung cấp và lỗi nếu có.

## Ghi kết quả

Worker claim tối đa 20 dòng theo hạn và ID bằng `FOR UPDATE SKIP LOCKED`, dời hạn 60 giây rồi commit trước khi gửi tuần tự. Hết lease trong lúc gửi có thể dẫn đến giao trùng. Trạng thái cuối và email log được ghi trong cùng transaction. Nếu ghi sent lỗi sau khi SMTP đã nhận, dịch vụ vẫn lên lịch thử lại.

`last_error` và log dùng lý do `invalid_payload`, `render`, `smtp`, `mark_sent` hoặc `expired` để tránh lưu nội dung thư từ lỗi gốc. Hết hạn không tăng attempts. Client Core trả undefined khi chưa xác nhận tiếp nhận. Đăng ký và đổi email kiểm tra kết quả này, còn gửi lại mã và quên mật khẩu giữ phản hồi hiện hành.
