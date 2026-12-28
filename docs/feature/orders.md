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

> **Thời hạn 3–5–1–1.** Chỉ tạo đơn online trước `orderCreationDeadline`, tức 10 phút trước `salesCloseAt`. Suất vẫn hiển thị sau mốc này. Khi đã có đơn, khách tiếp tục sửa, hủy hoặc xác nhận theo trạng thái và hạn trên đơn. Gửi lại cùng yêu cầu với cùng khóa vẫn lấy được đơn cũ. Web dùng timestamp của API danh sách và chi tiết suất để canh hạn tạo đơn. Nếu server từ chối tạo với 422, Web bỏ khóa của lần gửi đó. Khi mất phản hồi, Web giữ khóa để khôi phục đơn.
>
> Ví dụ tạo lúc 19:00, hạn xem hóa đơn là 19:03. Nếu xác nhận lúc 19:02, Web ngừng mở link lúc 19:07, cổng ngừng nhận thanh toán lúc 19:08 và Core hết giữ ghế lúc 19:09. Thời gian xem hóa đơn chưa dùng không cộng sang giai đoạn sau.

**Quy tắc theo giai đoạn**

| Giai đoạn | Quy tắc |
| --- | --- |
| Xem hóa đơn | Tối đa 3 phút từ khi tạo. Chỉnh sửa ghế, bắp nước hoặc liên hệ giữ nguyên hạn |
| Xác nhận | Kiểm lại trạng thái suất, giá và phiên bản đơn. Nếu giá từng dòng thay đổi, kể cả khi tổng giữ nguyên, hiển thị lại để khách xác nhận. Chưa hỗ trợ thanh toán đơn tổng 0 đồng |
| Thanh toán | Đóng băng nội dung. Web cho mở hoặc lấy lại link trong 5 phút từ lần xác nhận đầu. Retry không gia hạn |
| Dung sai | Trong phút thứ 6, Web ẩn QR và link. Cổng vẫn có thể nhận tiền cho giao dịch đã mở |
| Đối soát | Phút thứ 7 dành cho kết quả tới trễ. Core giữ ghế và nhận tiền vào đơn đến trước `expiresAt`. Từ đó tiền về được [hoàn 100%](cancellation-refund.md#tiền-về-muộn) |
| Hết hạn hoặc hủy | Cập nhật trạng thái đơn và nhả tất cả ghế trong cùng transaction. Giữ các dòng cũ để tra cứu |
| Đã thanh toán | Ghế tiếp tục thuộc đơn kể cả khi thời điểm hết hạn đã qua. Không tự động nhả |

Ví dụ rạp đóng bán lúc 20:15. Từ đúng 20:05, tạo đơn mới trả 422 `ORDER.SALES_CLOSED`. Khách đã tạo đơn lúc 20:04:59 vẫn có thể xác nhận trước 20:07:59. Tổng thời gian giữ ghế tối đa 10 phút.

`orders.timing_policy` phân biệt đơn mới (`standard`) và đơn cũ (`legacy`). Đơn cũ giữ chính sách 4–5–1, kể cả khi đang pending lúc chuyển phiên bản. Hạn mở link của đơn cũ bị giới hạn bởi giờ đóng bán và không có phút dung sai. Khi triển khai cần cập nhật Payment trước Core để nhận đủ cả hai hạn, sau đó cập nhật Web.

Sau khi khóa tài nguyên, Core kiểm tra lại [thời gian](../../apps/api/src/modules/orders/services/order.policy.ts) và giá. [Repository](../../apps/api/src/modules/orders/model/orders.repository.ts) lấy một mốc `clock_timestamp()` trong từng câu ghi. INSERT dùng cùng mốc cho thời điểm tạo và hạn hóa đơn. UPDATE xác nhận kiểm tra hạn cũ rồi tính cả hai hạn mới từ thời điểm ghi. Đúng deadline là hết hạn.

| Trạng thái thực tế | GET hóa đơn | Sửa | Hủy | Mở link |
| --- | --- | --- | --- | --- |
| Đang thanh toán, link còn hạn | `pending_payment` | `ORDER.INVALID_STATUS` | [Qua Payment](cancellation-refund.md#hủy-khi-đang-thanh-toán) | Tra cứu lại giao dịch |
| Hết hạn mở link nhưng còn giữ ghế | `pending_payment` | `ORDER.INVALID_STATUS` | Qua Payment, Web không hiện nút | `ORDER.PAYMENT_EXPIRED` |
| Hết quyền giữ ghế của đơn chưa trả tiền | `expired` | `ORDER.EXPIRED` | `ORDER.EXPIRED` | `ORDER.EXPIRED` |

Khi đọc hoặc sửa hóa đơn, `timestamp` trong response là giờ PostgreSQL dùng để xét trạng thái đơn. Web lấy mốc này cộng thời gian trôi qua từ lúc nhận hóa đơn để đếm ngược, kiểm tra quyền sửa và mở link. Mỗi lần tải lại hóa đơn sẽ đồng bộ lại giờ. Trước khi chuyển trang, Web kiểm tra cả thời gian đã chờ xác nhận và tải lại hóa đơn để tránh dùng link hết hạn giữa chừng. Không cộng thêm dung sai vào deadline.

Các lỗi trong bảng trả 409 kể cả khi job chưa dọn đơn. Sai chủ đơn luôn trả 404. Hủy lại đơn đã hủy trả 204. Đơn paid tiếp tục giữ ghế. Core kiểm tra lại đơn sau khi gọi Payment, kể cả khi bị timeout. Trước khi chuyển trang, Web đọc lại hóa đơn và kiểm tra thời điểm hiện tại với cả `paymentExpiresAt` và `checkoutExpiresAt` nếu có. Khi chưa tải được hóa đơn mới, Web dừng chuyển trang.

Mỗi tài khoản hoặc phiên guest chỉ có một đơn đang mở trên một suất. Đơn còn pending thì sửa hoặc hủy được. Khi đã xác nhận thì chỉ thanh toán tiếp hoặc hủy. Không tự hủy đơn cũ khi khách mở tab mới.

### Quyền truy cập và retry

- Customer dùng user ID đã xác thực. Guest dùng token ngẫu nhiên 32 byte do server cấp trước khi tạo đơn. DB chỉ lưu SHA-256 của token. API dùng cookie HttpOnly, Secure, kiểm tra Origin khi ghi và giới hạn lượt theo IP và chủ đơn. Không gửi token qua URL, log hoặc metadata Payment.
- Mã đặt chỗ dùng để tra cứu. Biết mã hoặc UUID chưa đủ để đọc hay hủy đơn. Đọc sai owner trả 404. Luồng tra cứu sau khi mất phiên cần xác minh email.
- FE giữ một UUID trong header `Idempotency-Key` cho mỗi lần tạo đơn. Tìm đơn theo owner và key trước khi xử lý lại. Cùng hash của yêu cầu ban đầu thì trả đơn hiện có, kể cả khi đã sửa. Khác hash trả 409. [Hàm tính hash](../../apps/api/src/modules/orders/services/order-identity.ts) sắp xếp ID ghế và sản phẩm trước khi băm. Không băm lại từ giá hiện hành.
- Khi cập nhật, khóa đơn của đúng người và kiểm `version`. Sau khi ghi thành công tăng version một lần. Tab cũ phải tải lại hóa đơn khi xung đột. Xử lý trùng mã đặt chỗ bằng cách sinh mã mới, không đổi key của người mua.

## State đặt vé trên web

Trang chọn ghế và trang bắp nước dùng chung một state theo mẫu Flux, viết bằng Context và `useReducer`. Code nằm trong [features/booking](../../apps/web/src/features/booking). `BookingLayout` bọc hai route và tạo state riêng cho từng suất chiếu.

```mermaid
flowchart LR
  A["Trang ghế<br/>Trang bắp nước"] -->|action| B["bookingReducer"]
  B --> C["BookingState"]
  C -->|Context| A
  B -->|"lưu ngay"| D["sessionStorage"]
  D -->|"khôi phục khi mở trang"| C
```

Ví dụ An đặt vé:

1. An chọn A1, A2. Ghế được lưu ngay khi bấm, tải lại trang vẫn còn.
2. An thêm hai bắp, nhập liên hệ rồi bấm **Create order**. Web lưu khóa chống tạo trùng trước khi gửi request.
3. Mạng rớt, An bấm lại. Nội dung không đổi nên Web gửi khóa cũ và nhận lại đúng đơn đã tạo.
4. Nếu An quay lại đổi A2 thành A3, Web bỏ khóa cũ, giữ nguyên bắp nước và liên hệ.
5. Tạo đơn xong, Web xóa bản nháp và mở trang checkout.

| Action | Khi nào | State thay đổi |
| --- | --- | --- |
| `flowEntered` | Bấm Continue, hoặc sửa lần đầu trong một luồng khác | Ghi `orderId`, `version`. Khác đơn thì xóa lựa chọn của luồng cũ |
| `seatsChanged` | Bấm chọn hoặc bỏ ghế | Thay danh sách ghế. Tập ghế khác đi thì bỏ khóa |
| `seatsLost` | Server báo ghế đã có người lấy | Bỏ các ghế đó và khóa |
| `concessionChanged` | Đổi số lượng một món | Cập nhật món đó, số lượng 0 thì xóa |
| `concessionsLost` | Server báo món ngừng bán | Bỏ các món đó |
| `contactChanged` | Nhập tên hoặc email | Thay thông tin liên hệ |
| `idempotencyKeySet` | Ngay trước khi gửi yêu cầu tạo đơn | Lưu khóa và hash nội dung |
| `idempotencyKeyDropped` | Server từ chối khóa, hoặc đã tạo đơn xong | Bỏ khóa nếu vẫn là khóa vừa gửi |

State chỉ giữ những gì khách đã chọn. Phần để `null` là khách chưa đụng tới, trang tự hiển thị ghế và bắp nước của đơn đang sửa, hoặc liên hệ của customer đang đăng nhập. Vì vậy khi đơn bị sửa ở tab khác, phần chưa đụng tới sẽ theo đơn mới.

| Loại state | Lưu ở đâu |
| --- | --- |
| Ghế, bắp nước, liên hệ, khóa chống trùng | `BookingState`, kèm bản nháp trong `sessionStorage` của từng tab |
| Sơ đồ ghế, giá, danh mục bắp nước, đơn hàng | TanStack Query |
| Mã suất, mã đơn ở trang ghế | URL |
| Mã đơn ở trang bắp nước | Router state, nếu không có thì lấy từ `BookingState` |
| Lỗi, đang gửi, cảnh báo quá 8 ghế, ghế vừa mất trên sơ đồ | `useState` trong trang |
| Tổng tiền, ghế lẻ | Tính khi render |

## Dữ liệu và ràng buộc

```mermaid
erDiagram
    users o|--o{ orders : user_id
    showtimes ||--o{ orders : showtime_id
    cinemas ||--o{ orders : cinema_id
    orders ||--|{ order_seats : contains
    seats ||--o{ order_seats : seat_id
    showtimes ||--o{ order_seats : layout
    orders ||--o{ order_concessions : contains
    concessions ||--o{ order_concessions : concession_id
    orders {
        uuid id PK
        text booking_code UK
        uuid showtime_id FK
        uuid cinema_id FK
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
        jsonb cancellation_tiers
        uuid idempotency_key
        text request_hash
        timestamptz expires_at
        timestamptz confirmed_at "nullable"
        text timing_policy
        timestamptz payment_expires_at "nullable"
        timestamptz paid_at "nullable"
        timestamptz cancelled_at "nullable"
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

- `orders` có đúng một owner. Hai cặp unique index theo customer hoặc guest lần lượt giới hạn đơn đang mở theo suất và bảo vệ khóa retry suốt lịch sử. Index theo hạn giúp tìm đơn cần dọn. `cinema_id` chép từ suất lúc tạo đơn, dùng để lọc đơn theo rạp. `cancellation_tiers` giữ [mức hoàn](cancellation-refund.md#khách-hủy-vé) đã báo cho khách. Tên phim, rạp, phòng và giờ chiếu đã lưu bảo toàn thông tin trên hóa đơn.
- FK ghép kiểm tra cùng lúc ba cặp `(order_id, showtime_id)`, `(showtime_id, layout_id)`, `(seat_id, layout_id)`. Ghế phải thuộc đúng layout của suất ngay cả khi phòng đã công bố sơ đồ mới.
- Unique index `order_seats_occupied_key` giới hạn mỗi cặp suất và ghế ở một dòng có `released_at IS NULL`. Khi sửa đơn pending, xóa trực tiếp ghế bỏ và thêm ghế mới trong cùng transaction. Nếu có xung đột, rollback để khách vẫn giữ ghế ban đầu.
- Thời gian trôi qua không tự loại dòng khỏi index. Khi đọc sơ đồ ghế, chỉ tính các đơn paid hoặc đang mở còn hạn và dòng chưa nhả. Trước khi cấp ghế, dùng `expireForShowtime` dưới khóa suất để xử lý cả đơn cũ của owner ở lô khác. Worker có thể dùng chung thao tác này. Hai lần dọn liên tiếp không được ảnh hưởng đơn mới.
- Tổng quantity của tất cả sản phẩm tối đa 20 phần mỗi đơn, không phụ thuộc số ghế. Một combo tính một phần. Có thể mua 10 bắp và 10 nước hoặc 20 phần cùng một món. Email liên hệ được bỏ khoảng trắng hai đầu và chuyển thành chữ thường trước khi tính hash. Tối đa 8 ghế, mỗi ghế đôi hoặc ba tính một đơn vị. Giá từ [Pricing](movies.md), bắp nước lấy giá theo [rạp](cinemas.md), kể cả giá 0. Tổng VND bằng tổng giá trọn ghế cộng số lượng nhân đơn giá từng sản phẩm. Core tính từ giá trên server. Đọc hóa đơn từ các dòng đã lưu.

### Giới hạn 10.000.000đ mỗi đơn

Tính cả giá ghế, phụ thu và bắp nước. Web cảnh báo khi dự tính vượt trần và cho khách chỉnh lựa chọn. Core kiểm lại khi tạo, sửa hoặc xác nhận giá. Đúng 10.000.000đ được phép. Từ 10.000.001đ trả 422 `ORDER.INVALID_TOTAL`.

- Tạo vượt trần không giữ ghế. Sửa hoặc xác nhận lại giá vượt trần giữ nguyên hóa đơn, ghế, version và hạn cũ. Khách có thể giảm số lượng rồi thử lại. Không gọi Payment.
- Với đơn đã chuyển sang pending_payment trước khi áp dụng trần, retry dùng đúng tổng và hạn đã xác nhận. Lịch sử, đối soát và callback vẫn đọc được giao dịch cũ. Trần kỹ thuật của Payment vẫn là 2 tỷ VND.

### Giao dịch đồng thời

[CreateOrderService](../../apps/api/src/modules/orders/services/create-order.service.ts) khóa theo cặp owner và idempotency key trong transaction. Request lặp chờ giao dịch đầu rồi đọc lại kết quả. Với yêu cầu mới, [OrderSelectionService](../../apps/api/src/modules/orders/services/order-selection.service.ts) đọc ID liên quan, khóa rạp → phòng → layout đã chốt → phim → phiên bản → suất. Sau khi khóa suất, kiểm tra lại liên kết, thời gian DB và cửa sổ bán. Hết hạn thì nhả cả lô cũ trong transaction.

Khóa ghế và sản phẩm theo ID ổn định. Đọc giá theo từng loại ghế, giữ khóa chia sẻ với các giao dịch tạo đơn khác trong khi chặn thay đổi bảng giá. Giá hiển thị ở bước chọn ghế là ước tính. Server dùng giá hiện hành khi tạo đơn và lưu snapshot để khách kiểm tra. Kiểm tra giờ DB lần cuối trước khi ghi. Lỗi ở bất kỳ dòng nào đều rollback cả đơn.

Khi đổi, hủy hoặc dọn đơn, lấy khóa suất trước khi thay đổi quyền ghế. Truyền cùng transaction qua các port, không gọi Payment hay Redis dưới khóa. Khi tạo (`POST /orders`) hoặc sửa tập ghế (`PATCH /orders/:id`), sau khi khóa suất và kiểm tra quyền từng ghế (ưu tiên `409 ORDER.SEAT_UNAVAILABLE` nếu tranh cùng ghế), [OrderSelectionService](../../apps/api/src/modules/orders/services/order-selection.service.ts) lấy giờ DB để đọc các ghế đang chiếm bởi đơn `paid` hoặc đơn mở còn hạn, đọc sơ đồ ghế của layout qua port và chạy [quy tắc ghế lẻ](../../packages/contracts/src/orphan-seats.ts) mà Web cũng dùng. Hai bên lối đi hoặc ghế ngừng dùng là các đoạn riêng; ghế đôi không tính là ghế lẻ; khoảng trống lẻ có từ trước không bị phạt. Khi sửa đơn, trạng thái trước gồm cả ghế của đơn đang giữ để phát hiện ghế lẻ mới sinh ra do bỏ ghế. Nếu vi phạm, trả `422 ORDER.ORPHAN_SEAT` kèm `errors[].resourceId` và rollback toàn bộ transaction (không mất ghế cũ, không đổi version hay gia hạn đơn). Không áp dụng quy tắc này khi hủy đơn hoặc khi đơn hết hạn.

Khi hủy suất, Showtimes đã gọi [OrderClaimsReader](../../apps/api/src/modules/orders/model/order-claims.reader.ts) dưới khóa. `activeHolds` đếm đơn pending còn hạn. `activeOrders` gồm pending_payment còn hạn và paid. Bất kỳ nhóm nào còn quyền sẽ chặn hủy với `409 SHOWTIME.HAS_BOOKINGS`.

## Hợp đồng API checkout

**Trạng thái triển khai**. #147 có schema, repository, hàm nghiệp vụ và fixture. #148 cấp phiên guest và tạo đơn. #150 đọc hóa đơn. Sửa và hủy đơn thuộc #149. Xác nhận thanh toán thuộc #152. Chỉ các route đã đăng ký mới xuất hiện trong OpenAPI. Đường dẫn bỏ tiền tố `/api/v1`.

| Method | Route | Hành vi dự kiến |
| --- | --- | --- |
| POST | `/orders/guest-session` | Cấp cookie hoặc giữ phiên hiện có, trả 204 |
| POST | `/orders` | Nhận `createOrderSchema` và Idempotency-Key. Tạo đơn cùng các dòng, giữ ghế một lần. 201 khi tạo mới |
| GET | `/orders/:id` | **Đã có (#150).** Đọc đúng owner, trả `checkoutSchema` với trạng thái hiệu lực và `Cache-Control: no-store` |
| PATCH | `/orders/:id` | Nhận `editOrderSchema` gồm version, toàn bộ seatIds, concessions và contact tùy chọn. Bỏ contact để giữ thông tin cũ. Không cho đổi suất |
| DELETE | `/orders/:id?version=2` | Hủy đơn `pending` hoặc `pending_payment` và nhả ghế. Giữ lịch sử đơn |
| POST | `/orders/:id/payment` | Xác nhận hóa đơn đúng phiên bản, dùng số tiền và hạn link từ server. Tiếp tục link cũ khi retry. Response có thể kèm `qr` (null khi provider không trả) |

### Sửa và hủy đơn (#149)

Hai route dùng cùng phiên customer hoặc guest với bước tạo đơn, bắt buộc Origin hợp lệ. PATCH và DELETE có bộ đếm độc lập trong 5 phút, mỗi thao tác tối đa 5 lần theo chủ đơn và 10 lần theo IP.

- `PATCH /orders/:id` gửi version hiện tại cùng **toàn bộ** seatIds và concessions. Gửi [] để bỏ hết bắp nước. Bỏ contact nếu giữ thông tin cũ. Server tính lại giá dưới khóa và trả 200 theo checkoutSchema. Giữ nguyên ID, khóa retry và hạn đơn. Một thay đổi thực tế tăng version một lần. Đổi thứ tự danh sách không làm tăng version.
- `DELETE /orders/:id?version=2` lấy version từ hóa đơn đang hiển thị. Hủy thành công trả 204, giữ lịch sử và nhả toàn bộ ghế. Chủ đơn gửi lại yêu cầu hủy đã thành công vẫn nhận 204.
- Thiếu version trả 400. Sai chủ đơn trả 404. Nếu nhận 409 ORDER.VERSION_CONFLICT, tải lại hóa đơn và yêu cầu khách xác nhận thao tác mới. Không tự retry hủy với version mới. Đơn `pending_payment` được hủy qua Payment (`POST /internal/payments/cancel`, timeout 15 giây): chỉ hủy và nhả ghế khi cổng xác nhận nhận 0 đồng; nếu tiền đã vào trả `409 ORDER.ALREADY_PAID`, cổng chưa trả lời trả `503 ORDER.CANCEL_UNCONFIRMED` kèm `Retry-After` (xem [Hủy khi đang thanh toán](cancellation-refund.md#hủy-khi-đang-thanh-toán)). Đơn hết hạn hoặc đã trả tiền trả 409.
- Nếu đổi A1 thành B1 mà B1 đã bị chiếm, toàn bộ thay đổi rollback. Chỉ sau commit thì khách khác mới đặt lại được A1.

### Tạo đơn (#148)

Cả hai POST yêu cầu Origin trong danh sách cho phép và trả `Cache-Control: no-store`. Trình duyệt tự gửi Origin. Khách đăng nhập dùng Bearer của phiên customer còn hiệu lực. Token sai hoặc bị thu hồi trả 401 kể cả khi có cookie. Tài khoản vận hành không được tạo đơn tại đây.

1. Guest gọi `startGuestSession()` từ client Orval trước lần gửi đầu tiên và chờ 204. Thao tác này không giữ ghế. Cookie `guest_session` có HttpOnly, Secure, SameSite=Lax, Path=/api/v1/orders và hạn 24 giờ. Gọi lại giữ nguyên cookie hợp lệ. Tránh khởi tạo đồng thời ở nhiều tab khi chưa có phiên. Nếu hai request đầu tiên đều thiếu cookie, phản hồi sau có thể thay cookie đã dùng để tạo đơn ở tab trước. Khi đó tab trước nhận 404 khi đọc lại đơn.
2. Tạo UUID khi xác nhận lựa chọn. Gọi `createOrder(body, { headers: { 'Idempotency-Key': key } })`. Khi mạng lỗi, dùng lại key và payload, không đổi phiên. Mỗi lần thay đổi lựa chọn dùng key mới.
3. HTTP 201 trả `data` gồm orderId, bookingCode, version, status, totalAmount và expiresAt. Retry trả đơn cũ theo trạng thái hiện tại, không tăng hạn. Dùng orderId để tải hóa đơn. Không tạo thêm bước giữ ghế.
4. Trong 5 phút, giới hạn cấp cookie 10 lần/IP. Tạo đơn có hai bộ đếm riêng, tối đa 10 lần/IP và 5 lần theo tài khoản hoặc phiên guest. Khi nhận 429, đợi theo Retry-After.

| HTTP và code | Cách xử lý |
| --- | --- |
| 401 ORDER.GUEST_SESSION_REQUIRED | Chưa có phiên guest hợp lệ. Khởi tạo phiên trước khi đặt |
| 403 FORBIDDEN | Kiểm tra Origin hoặc vai trò |
| 404 SHOWTIME.NOT_FOUND | Suất thiếu, bị hủy hoặc dữ liệu liên quan ngừng hoạt động |
| 409 ORDER.ALREADY_OPEN | Mở đơn của chính khách qua `errors[0].resourceId` |
| 409 ORDER.SEAT_UNAVAILABLE | Tải lại sơ đồ, bỏ các ghế xung đột theo `errors[].resourceId` nếu có. Giữ bắp nước và liên hệ |
| 409 ORDER.IDEMPOTENCY_CONFLICT | Cùng key nhưng khác yêu cầu. Kiểm tra lại thao tác tạo đơn |
| 422 ORDER.INVALID_SEAT hoặc ORDER.SALES_CLOSED | Kiểm tra lại ghế, suất và giờ bán |
| 422 ORDER.CONCESSION_UNAVAILABLE | Cập nhật sản phẩm theo `errors[0].resourceId` |
| 422 PRICING.NO_MATCH hoặc ORDER.INVALID_TOTAL | Kiểm tra bảng giá hoặc tổng tiền |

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
  "expiresAt": "2026-12-20T03:03:00Z",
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

- **Owner:** có Bearer token hợp lệ thì owner là user đó, cookie guest bị bỏ qua. Không có token thì đọc cookie `guest_session` (hằng `GUEST_SESSION_COOKIE`), băm SHA-256 bằng `guestOwner`. Không nhận owner từ URL hay query.
- **404 đồng nhất:** không có phiên, cookie sai dạng, đơn của người khác và ID không tồn tại đều trả `404 ORDER.NOT_FOUND` với cùng message. ID sai định dạng UUID trả 400. Mọi response, kể cả lỗi, có `Cache-Control: no-store`.
- **Đọc nhất quán:** [CheckoutService.get](../../apps/api/src/modules/orders/services/checkout.service.ts) đọc đơn, dòng ghế, dòng bắp nước và `clock_timestamp()` trong cùng một transaction `repeatable read` chỉ đọc. `checkoutBill` tính trạng thái theo giờ DB đó, nên đơn `pending` hoặc `pending_payment` quá `expiresAt` đọc là `expired` ngay cả khi cleanup chưa chạy. Đơn `paid` giữ nguyên. GET không ghi DB và không gọi Payment.
- **Snapshot:** số tiền và tên lấy từ dòng đã lưu, không đọc lại giá hiện hành.
- **Chính sách hủy:** `cancellationPolicy` cho biết hạn hủy và số tiền được hoàn, hoặc vé không thể hủy. Xem [ví dụ](cancellation-refund.md#get-ordersid).
- **Giới hạn:** 120 lần mỗi phút theo user hoặc IP.
- **Fixture cho #156:** `createOrderFixture` và `seedCheckout(db, order, 'pending' | 'expired')` tạo đơn guest; `guestCookie(token)` tạo header Cookie. Đơn ngoài quyền: dùng `guestCookie(newGuestSession())`. Xem [test route](../../apps/api/test/modules/orders/http/orders.routes.checkout.int.test.ts).

## Giá thay đổi khi xác nhận

Nếu tổng mới vượt 10.000.000đ, API trả 422 ORDER.INVALID_TOTAL và giữ hóa đơn cũ. Nếu tổng trong hạn mức và giá từng dòng đổi, kể cả khi tổng giữ nguyên, API lưu lại hóa đơn pending, tăng version, giữ nguyên hạn rồi mới trả 409 ORDER.PRICE_CHANGED. Web gọi GET để hiển thị giá mới và đợi khách xác nhận lại với version mới. Không tạo link thanh toán trong lượt đó. Nếu sản phẩm ngừng bán hoặc ghế không còn hợp lệ, giữ nguyên hóa đơn và yêu cầu khách sửa lựa chọn.

## Tích hợp Payment và nhận tại quầy

[PaymentClient](../../apps/api/src/clients/payment.client.ts) gọi Payment sau khi commit, gửi `paymentExpiresAt` làm hạn mở link và `expiresAt − 1 phút` làm hạn thu của đơn standard. Khi timeout, đối soát giao dịch cũ trước khi tạo giao dịch khác. Mock local và PayOS đều chuyển [sự kiện đã xác minh](ticket-delivery.md) tới Core. Sau khi commit, khách có thể mở vé ngay trong checkout. Kiểm tra số tiền, thời điểm thanh toán và quyền ghế dưới khóa. Callback lặp không phát hành vé lần hai. Tiền đến sau khi đã trả ghế thì [hoàn 100%](cancellation-refund.md#tiền-về-muộn), không lấy ghế của khách mới.

Khách vào thẳng phòng chiếu bằng QR, mỗi vé [quét một lần ở cửa phòng](cinema-operations.md#soát-vé). Tại [quầy](cinema-operations.md#quầy), nhân viên in vé giấy khi khách cần và giao bắp nước một lần cho cả đơn, ghi cùng lúc thời điểm và người giao.

## Migration và kiểm thử

1. [Đổi danh mục](../../apps/api/src/db/migrations/20261218000000_rename_concessions.ts) giữ ID, giá riêng theo rạp, dữ liệu audit cũ và gán loại combo cho sản phẩm cũ. Không sửa migration đã chạy. Rollback bị chặn khi đã có sản phẩm lẻ hoặc audit mới.
2. Tạo ba bảng đơn cùng khóa ghép, kiểm tra trùng tên và layout của suất đã công bố. Không sinh trước dòng ghế. Rollback bị chặn khi đã có đơn. Hai migration cần chạy theo thứ tự, trong transaction và có thời gian bảo trì khi đổi tên bảng.
3. Chạy `npm run test:int -w apps/api -- test/modules/orders test/db/migrations/create_orders`. [Fixture](../../apps/api/test/support/factories/orders.ts) tạo catalog trên schema riêng. Dùng `seedCheckout` với cùng dữ liệu để tái sử dụng đơn pending hoặc expired. [Test repository](../../apps/api/test/modules/orders/model/orders.repository.int.test.ts) kiểm tra tranh ghế, nhả ghế, quyền đọc và rollback.

## Dọn đơn hết hạn

API bật `JOBS_ENABLED=true` ngoài test. `ORDER_EXPIRATION_INTERVAL_MS` mặc định 15000 (tối thiểu 1000), `ORDER_EXPIRATION_BATCH_SIZE` mặc định 50 (1–1000 suất). Khi dùng Compose thêm tiền tố `API_` cho ba biến này. Mỗi lượt tìm các suất có đơn đến hạn theo giờ DB, ưu tiên hạn cũ nhất. Mỗi suất dùng transaction riêng với FOR UPDATE SKIP LOCKED. Suất bận được thử lại ở lượt sau, lỗi một suất không dừng cả lô. Xem số suất ứng viên, số đơn đã nhả, suất bỏ qua, lỗi và thời gian trong log.

Chỉ dọn pending và pending_payment theo expiresAt, bao gồm phút đối soát. Không gọi Payment trong transaction. Seat map và GET tính hiệu lực theo giờ DB. POST và PATCH dọn khi ghi nên vẫn hoạt động khi scheduler dừng. Nếu chuyển sang queue, tắt scheduler trong API và dùng lại runBatch hoặc expireScreening từ worker. Mỗi lần chạy đều khóa và kiểm lại hạn.

Kiểm tra bằng `npm run test:int -w apps/api -- test/modules/orders` và `npm test -w packages/backend -- jobs`.

## Smoke test đặt vé guest (e2e)

Phần này nói về cách chạy cả suite và luồng đặt vé tới bước mở link thanh toán. Các luồng có vé đã trả tiền, đăng ký, soát vé và thiết lập rạp nằm ở [Viết test](../convention/testing.md#e2e-trên-trình-duyệt).

Suite Playwright ở [apps/web/e2e](../../apps/web/e2e) chạy luồng thật: catalog → chọn suất → ghế → bắp nước → tạo đơn → hóa đơn → xác nhận thanh toán. Payment dùng `PAYMENT_PROVIDER=mock`. Hai ca lỗi mạng thay đổi phản hồi mà trình duyệt nhận được. Trình duyệt không bao giờ đi tới PayOS thật, test chặn và kiểm tra URL checkout.

### Chạy local

Cần API (3000), payment (3001, `PAYMENT_PROVIDER=mock`) và web (5173) đang chạy, cùng tài khoản admin trong seed:

```bash
E2E_ADMIN_EMAIL=admin@cinema.local E2E_ADMIN_PASSWORD=... npm run e2e:smoke
```

Biến môi trường: `E2E_BASE_URL` (mặc định `http://localhost:5173`), `E2E_API_URL` (mặc định `<base>/api/v1`), `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` (bắt buộc, dùng để seed qua API admin), `E2E_CUSTOMER_PASSWORD` (mật khẩu của `demo-customer@cinema.local`, thiếu thì bỏ qua test khung chat; dịch vụ `ai` phải đặt `OPENAI_BASE_URL` trỏ tới cổng 4010 của suite), `E2E_SLOW=1` để bật test hết hạn thật (chờ đúng hạn giữ ghế ~3 phút), `E2E_FRESH_FIXTURES=1` để bỏ tái dùng fixture (xem dưới).

`E2E_DATABASE_URL` (URL Postgres có quyền UPDATE `api.orders`/`api.showtimes`, SELECT `payment.payments`) và `E2E_REDIS_URL` bật hai nhóm test phụ:

- Chỉ đặt `E2E_REDIS_URL` khi API và suite dùng chung một Redis dành riêng cho E2E. Đặt thêm `E2E_ISOLATED_REDIS=1` để cho phép xóa toàn bộ bộ đếm `api:rl:*` (đơn, đăng nhập, OTP, tra cứu) trước khi seed và trước các test như trong CI. Nếu bỏ cả hai biến, suite có thể gặp giới hạn 10 đơn/5 phút/IP.
- Postgres (`e2e/support/db.ts`): dịch mốc thời gian server không thể tạo qua HTTP (sales close và hạn giữ ghế có cửa sổ tối thiểu). Thiếu `E2E_DATABASE_URL`: test `[db fixture]` bị skip local, fail trên CI.

Ranh giới thật vs giả lập theo tiền tố tên test: `[real api]` toàn bộ HTTP thật; `[real server time]` chờ deadline thật (`@slow`); `[db fixture]` server thật, mốc thời gian dịch bằng SQL; `[network intercept]` chặn response xác nhận payment ở tầng trình duyệt bằng `route.abort` hoặc trả 504 theo fixture Payment sau khi server xử lý thành công. Ca timeout tại provider và đối soát được kiểm tra riêng trong `apps/payment/test/model/payments.int.test.ts`; `[browser clock mock]` chỉ tua `page.clock`, server không đổi. Trình duyệt không bao giờ đi tới PayOS thật, test chặn và kiểm tra URL checkout theo phản hồi từ Core và ID giao dịch mock.

Mỗi lần chạy seed tạo một suất published mới (gắn `runId`), ghi trạng thái vào `e2e/.run-state.json`; teardown hủy đơn còn pending qua cookie guest đã lưu rồi hủy suất. Nếu có `E2E_DATABASE_URL`, sau tất cả kiểm tra, teardown dịch các mốc thời gian của đơn còn giữ ghế thuộc đúng lượt chạy và suất vừa tạo để không phải đợi hết phút đối soát. Chỉ dùng DB dành riêng cho E2E. Report HTML ở `apps/web/playwright-report`.

E2E dùng rạp và phim riêng, không mượn [dữ liệu mẫu](../infra/local-development.md#dữ-liệu-mẫu) vì các phòng đó đã kín lịch. Lần đầu, seed tự tạo fixture qua API admin: phim `E2E Smoke Movie` + version 2D active rồi publish; rạp `E2E Smoke Cinema` + phòng + layout ghế STANDARD rồi publish; ít nhất 1 bắp nước active cho rạp; price list nếu ngày chiếu chưa được phủ. Các fixture này tái dùng cho các lần chạy sau trên cùng DB. Đặt `E2E_FRESH_FIXTURES=1` để bỏ tái dùng: mọi fixture được tạo mới gắn `runId` và teardown sẽ retire chúng sau khi hủy suất (phòng/rạp → inactive, phim → archive, bắp nước → inactive, price list → tắt).

Mỗi lần chạy cũng tạo một suất published thứ hai (~4 giờ sau suất chính) chỉ dùng cho test `[db fixture]` sales-close cap — cùng được hủy ở teardown.

### CI

Workflow `.github/workflows/e2e.yml` chạy khi PR vào `develop` đổi `apps/web/e2e/**`, `playwright.config.ts`, `docker/**` hoặc chính workflow (hoặc `workflow_dispatch`). Job dựng stack bằng `docker compose -f docker/compose.yaml up -d --build --wait` với secret sinh ngẫu nhiên, Payment dùng `PAYMENT_PROVIDER=mock`, rồi `npm run e2e:smoke` với `E2E_BASE_URL=http://localhost:8080`. Report và trace upload làm artifact; `down -v` luôn chạy.
