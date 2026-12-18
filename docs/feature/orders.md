# Đơn hàng và giữ ghế

[Schema dùng chung](../../packages/contracts/src/orders.ts) · [Repository](../../apps/api/src/modules/orders/model/orders.repository.ts) · [Migration](../../apps/api/src/db/migrations/20261218000100_create_orders.ts)

## Nghiệp vụ

Khách chọn suất, ghế, bắp nước và điền thông tin nhận vé. Trước khi tạo đơn, lựa chọn chỉ nằm trên web. Nếu một ghế đã bị người khác đặt, giữ lại thông tin đã nhập và yêu cầu khách chọn lại ghế bị mất. Cập nhật thời gian thực chỉ giúp màn hình phản ánh thay đổi sớm hơn. Server kiểm tra lại khi ghi.

```mermaid
stateDiagram-v2
    [*] --> pending : Tạo đơn và giữ cả lô
    pending --> pending : Sửa hóa đơn
    pending --> cancelled : Khách hủy
    pending --> expired : Hết giờ xem hóa đơn
    pending --> pending_payment : Xác nhận
    pending_payment --> paid : Xác minh giao dịch
    pending_payment --> expired : Hết thời gian đối soát
    paid --> cancelled : Hủy theo chính sách
```

| Giai đoạn | Quy tắc |
| --- | --- |
| Xem hóa đơn | Tối đa 5 phút từ khi tạo. Chỉnh sửa ghế, bắp nước hoặc liên hệ giữ nguyên hạn |
| Xác nhận | Kiểm lại trạng thái suất, giá và phiên bản đơn. Nếu tổng thay đổi, hiển thị lại để khách xác nhận. Chưa hỗ trợ thanh toán đơn tổng 0 đồng |
| Thanh toán | Đóng băng nội dung. Link có hiệu lực tối đa 5 phút từ lần xác nhận đầu. Retry không gia hạn |
| Đối soát | Sau hạn link, giữ thêm 1 phút để nhận kết quả và đối chiếu giao dịch. Không mở link mới. Tối đa 11 phút từ lúc tạo đơn |
| Hết hạn hoặc hủy | Cập nhật trạng thái đơn và nhả tất cả ghế trong cùng transaction. Giữ các dòng cũ để tra cứu |
| Đã thanh toán | Ghế tiếp tục thuộc đơn kể cả khi thời điểm hết hạn đã qua. Không tự động nhả |

Ví dụ tạo lúc 10:00, đổi A1 sang B1 lúc 10:02 và xác nhận lúc 10:04. Hạn xem hóa đơn vẫn là 10:05. Link hết hạn lúc 10:09, hết thời gian đối soát lúc 10:10. [Quy tắc thời gian](../../apps/api/src/modules/orders/services/order.policy.ts) giới hạn cả bước xem hóa đơn và hạn link theo `salesCloseAt`. Khi đã đến giờ đóng bán, `billDeadline` trả `null` để service từ chối tạo đơn trước khi ghi DB. Phút đối soát có thể vượt giờ đóng bán, trong thời gian đó không nhận thanh toán mới.

Mỗi tài khoản hoặc phiên guest chỉ có một đơn đang mở trên một suất. Đã có đơn thì tiếp tục chỉnh sửa hoặc chủ động hủy khi còn pending. Khi đã xác nhận thì chỉ tiếp tục thanh toán. Không tự hủy đơn cũ khi khách mở tab mới.

### Quyền truy cập và retry

- Customer dùng user ID đã xác thực. Guest dùng token ngẫu nhiên 32 byte do server cấp trước khi tạo đơn. DB chỉ lưu SHA-256 của token. Khi nối HTTP, dùng cookie HttpOnly, Secure trên HTTPS, kiểm tra Origin khi ghi và giới hạn lượt theo IP và owner. Không gửi token qua URL, log hoặc metadata Payment.
- Mã đặt chỗ dùng để tra cứu. Biết mã hoặc UUID chưa đủ để đọc hay hủy đơn. Đọc sai owner trả 404. Luồng tra cứu sau khi mất phiên cần xác minh email.
- FE giữ một UUID trong header `Idempotency-Key` cho mỗi lần tạo đơn. Tìm đơn theo owner và key trước khi xử lý lại. Cùng hash của yêu cầu ban đầu thì trả đơn hiện có, kể cả khi đã sửa. Khác hash trả 409. [Hàm tính hash](../../apps/api/src/modules/orders/services/order-identity.ts) sắp xếp ID ghế và sản phẩm trước khi băm. Không băm lại từ giá hiện hành.
- Khi cập nhật, khóa đơn của đúng người và kiểm `version`. Sau khi ghi thành công tăng version một lần. Tab cũ phải tải lại hóa đơn khi xung đột. Xử lý trùng mã đặt chỗ bằng cách sinh mã mới, không đổi key của người mua.

## Dữ liệu và ràng buộc

```mermaid
erDiagram
    users o|--o{ orders : user_id
    showtimes ||--o{ orders : showtime_id
    orders ||--|{ order_seats : contains
    seats ||--o{ order_seats : seat_id
    showtimes ||--o{ order_seats : layout
    orders ||--o{ order_concessions : contains
    concessions ||--o{ order_concessions : concession_id
    orders {
        uuid id PK
        text booking_code UK
        uuid showtime_id FK
        uuid user_id FK "nullable"
        text guest_session_hash "nullable"
        text contact_name
        text contact_email
        text cinema_name
        text room_name
        text movie_title
        timestamptz start_at
        text status
        integer version
        integer total_amount
        uuid idempotency_key
        text request_hash
        timestamptz expires_at
        timestamptz confirmed_at "nullable"
        timestamptz payment_expires_at "nullable"
        timestamptz paid_at "nullable"
        timestamptz cancelled_at "nullable"
        timestamptz tickets_collected_at "nullable"
        uuid tickets_collected_by FK "nullable"
        timestamptz concessions_collected_at "nullable"
        uuid concessions_collected_by FK "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    order_seats {
        uuid order_id PK, FK
        uuid seat_id PK, FK
        uuid showtime_id FK
        uuid layout_id FK
        text seat_label
        text seat_type_code
        smallint max_occupancy
        integer unit_amount
        timestamptz released_at "nullable"
    }
    order_concessions {
        uuid order_id PK, FK
        uuid concession_id PK, FK
        text concession_name
        integer quantity
        integer unit_amount
    }
```

### Đơn và quyền chiếm ghế

- `orders` có đúng một owner. Hai cặp unique index theo customer hoặc guest lần lượt giới hạn đơn đang mở theo suất và bảo vệ khóa retry suốt lịch sử. Index theo hạn giúp tìm đơn cần dọn. Phạm vi rạp lấy từ suất. Tên phim, rạp, phòng và giờ chiếu đã lưu bảo toàn thông tin trên hóa đơn.
- FK ghép kiểm tra cùng lúc ba cặp `(order_id, showtime_id)`, `(showtime_id, layout_id)`, `(seat_id, layout_id)`. Ghế phải thuộc đúng layout của suất ngay cả khi phòng đã công bố sơ đồ mới.
- Unique index `order_seats_occupied_key` giới hạn mỗi cặp suất và ghế ở một dòng có `released_at IS NULL`. Khi sửa đơn pending, xóa trực tiếp ghế bỏ và thêm ghế mới trong cùng transaction. Nếu có xung đột, rollback để khách vẫn giữ ghế ban đầu.
- Thời gian trôi qua không tự loại dòng khỏi index. Khi đọc sơ đồ ghế, chỉ tính các đơn paid hoặc đang mở còn hạn và dòng chưa nhả. Trước khi cấp ghế, dùng `expireForShowtime` dưới khóa suất để xử lý cả đơn cũ của owner ở lô khác. Worker có thể dùng chung thao tác này. Hai lần dọn liên tiếp không được ảnh hưởng đơn mới.
- Tối đa 20 sản phẩm bắp nước khác nhau, mỗi sản phẩm tối đa 20 phần. Email liên hệ được bỏ khoảng trắng hai đầu và chuyển thành chữ thường trước khi tính hash. Tối đa 8 ghế, mỗi ghế đôi hoặc ba tính một đơn vị. Giá từ [Pricing](movies.md), bắp nước lấy giá theo [rạp](cinemas.md), kể cả giá 0. Tổng VND bằng tổng giá trọn ghế cộng số lượng nhân đơn giá từng sản phẩm. Repository tính từ dữ liệu server và từ chối tràn integer. Đọc hóa đơn từ các dòng đã lưu.

### Giao dịch đồng thời

Tạo, đổi, hủy và dọn đơn phải khóa cùng dòng suất trước khi khóa đơn, sau đó xử lý ghế theo thứ tự ID ổn định. Đọc lại trạng thái bán, giờ DB, layout, ghế hỏng và quy tắc ghế lẻ sau khi có khóa. Truyền cùng transaction qua các port. Hai lô không trùng ghế vẫn có thể tạo ghế lẻ ở giữa. DB bảo vệ ghế trùng, service chịu trách nhiệm kiểm toàn bộ lô. Chỉ giữ khóa trong lúc ghi.

Khi hủy suất, Showtimes đã gọi [OrderClaimsReader](../../apps/api/src/modules/orders/model/order-claims.reader.ts) dưới khóa. `activeHolds` đếm đơn pending còn hạn. `activeOrders` gồm pending_payment còn hạn và paid. Bất kỳ nhóm nào còn quyền sẽ chặn hủy với `409 SHOWTIME.HAS_BOOKINGS`.

## Hợp đồng API checkout

**Trạng thái triển khai**. #147 có schema, repository, hàm nghiệp vụ và fixture. `GET /orders/:id` đã có từ #150, các route còn lại là hợp đồng cho các PR tiếp theo. Chỉ các route đã đăng ký mới xuất hiện trong OpenAPI. Đường dẫn bỏ tiền tố `/api/v1`.

| Method | Route | Hành vi dự kiến |
| --- | --- | --- |
| POST | `/orders` | Nhận `createOrderSchema` và Idempotency-Key. Tạo đơn cùng các dòng, giữ ghế một lần. 201 khi tạo mới |
| GET | `/orders/:id` | **Đã có (#150).** Đọc đúng owner, trả `checkoutSchema` với trạng thái hiệu lực và `Cache-Control: no-store` |
| PATCH | `/orders/:id` | Nhận `editOrderSchema` gồm version, toàn bộ seatIds, concessions và contact tùy chọn. Bỏ contact để giữ thông tin cũ. Không cho đổi suất |
| DELETE | `/orders/:id` | Hủy đơn pending và nhả ghế. Giữ lịch sử đơn |
| POST | `/orders/:id/payment` | Xác nhận hóa đơn đúng phiên bản, dùng số tiền và hạn link từ server. Tiếp tục link cũ khi retry |

Ví dụ tạo đơn cho một ghế đôi và hai nước uống

```json
{
  "showtimeId": "fdb02719-bdc6-4855-b25c-71889da36724",
  "seatIds": ["c4651616-c596-427b-8837-623f9a476002"],
  "concessions": [
    { "concessionId": "a1a99e69-b99a-4ae6-a63e-71d08f93a60f", "quantity": 2 }
  ],
  "contact": { "name": "Demo Guest", "email": "guest@example.com" }
}
```

Ví dụ phần data của hóa đơn cho lựa chọn trên

```json
{
  "orderId": "4aade7a2-d45b-4a36-83df-f060bf1dbd5e",
  "bookingCode": "C8A3B4J5X2",
  "status": "pending",
  "version": 1,
  "expiresAt": "2026-12-20T03:05:00Z",
  "paymentExpiresAt": null,
  "currency": "VND",
  "totalAmount": 210000,
  "screening": {
    "showtimeId": "fdb02719-bdc6-4855-b25c-71889da36724",
    "cinemaName": "Cinema",
    "roomName": "Room",
    "movieTitle": "Movie",
    "startAt": "2026-12-20T12:00:00Z"
  },
  "items": [
    { "kind": "seat", "seatId": "c4651616-c596-427b-8837-623f9a476002", "label": "A1", "seatTypeCode": "COUPLE", "maxOccupancy": 2, "quantity": 1, "unitAmount": 150000, "lineAmount": 150000 },
    { "kind": "concession", "concessionId": "a1a99e69-b99a-4ae6-a63e-71d08f93a60f", "label": "Cola", "quantity": 2, "unitAmount": 30000, "lineAmount": 60000 }
  ]
}
```

Xử lý 400 cho payload sai, 404 ngoài quyền, 409 khi ghế bị chiếm, phiên bản cũ hoặc key bị dùng cho yêu cầu khác, 422 khi vi phạm quy tắc bán và 429 khi vượt giới hạn. Tải lại sơ đồ khi có xung đột. Không gửi owner, số tiền hay URL thanh toán từ web.

### Đọc hóa đơn hiện hành (#150)

- **Owner:** có Bearer token hợp lệ thì owner là user đó, cookie guest bị bỏ qua. Không có token thì đọc cookie `guest_session` (hằng `GUEST_SESSION_COOKIE`), băm SHA-256 bằng `guestOwner`. Không nhận owner từ URL hay query. #148 cần đặt cookie đúng tên này, HttpOnly và Secure; nên đặt `Path=/api/v1/orders` để cookie gửi kèm mọi route đơn hàng.
- **404 đồng nhất:** không có phiên, cookie sai dạng, đơn của người khác và ID không tồn tại đều trả `404 ORDER.NOT_FOUND` với cùng message. ID sai định dạng UUID trả 400. Mọi response, kể cả lỗi, có `Cache-Control: no-store`.
- **Đọc nhất quán:** [OrdersRepository.findCheckout](../../apps/api/src/modules/orders/model/orders.repository.ts) đọc đơn, dòng ghế, dòng bắp nước và `clock_timestamp()` trong cùng một transaction `repeatable read` chỉ đọc. `toCheckout` tính trạng thái theo giờ DB đó, nên đơn `pending` hoặc `pending_payment` quá `expiresAt` đọc là `expired` ngay cả khi cleanup chưa chạy. Đơn `paid` giữ nguyên. GET không ghi DB và không gọi Payment.
- **Snapshot:** số tiền và tên lấy từ dòng đã lưu, không đọc lại giá hiện hành.
- **Giới hạn:** 120 lần mỗi phút theo user hoặc IP.
- **Fixture cho #156:** `createOrderFixture` và `seedCheckout(db, order, 'pending' | 'expired')` tạo đơn guest; `guestCookie(token)` tạo header Cookie. Đơn ngoài quyền: dùng `guestCookie(newGuestSession())`. Xem [test route](../../apps/api/test/modules/orders/http/checkout.routes.int.test.ts).

## Tích hợp Payment và nhận tại quầy

Gọi Payment sau khi commit, dùng `paymentExpiresAt` cho hạn link. Khi timeout, đối soát giao dịch cũ trước khi tạo giao dịch khác. Webhook đã xác minh mới được xác nhận tiền. Kiểm tra số tiền, thời điểm thanh toán và quyền ghế dưới khóa. Callback lặp không phát hành vé lần hai. Tiền đến sau khi đã trả ghế phải được đối soát hoặc hoàn, không lấy ghế của khách mới.

Sprint 3 dùng mã hóa đơn để tra cứu tại quầy. Hai thao tác giao toàn bộ vé và giao toàn bộ bắp nước độc lập. Mỗi thao tác chỉ cho phép một lần trên đơn paid, đúng nhân viên thuộc rạp, ghi cùng lúc thời điểm và người giao. Check-in tại cửa phòng thuộc từng vé. Cách mã hóa QR hay barcode có thể chọn sau.

## Migration và kiểm thử

1. [Đổi danh mục](../../apps/api/src/db/migrations/20261218000000_rename_concessions.ts) giữ ID, giá riêng theo rạp, dữ liệu audit cũ và gán loại combo cho sản phẩm cũ. Không sửa migration đã chạy. Rollback bị chặn khi đã có sản phẩm lẻ hoặc audit mới.
2. Tạo ba bảng đơn cùng khóa ghép, kiểm tra trùng tên và layout của suất đã công bố. Không sinh trước dòng ghế. Rollback bị chặn khi đã có đơn. Hai migration cần chạy theo thứ tự, trong transaction và có thời gian bảo trì khi đổi tên bảng.
3. Chạy `npm run test:int -w apps/api -- test/modules/orders test/db/migrations/create_orders`. [Fixture](../../apps/api/test/support/factories/orders.ts) tạo catalog trên schema riêng. Dùng `seedCheckout` với cùng dữ liệu để tái sử dụng đơn pending hoặc expired. [Test repository](../../apps/api/test/modules/orders/model/orders.repository.int.test.ts) kiểm tra tranh ghế, nhả ghế, quyền đọc và rollback.
