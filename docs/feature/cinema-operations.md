# Vận hành tại rạp

Đã có API [soát vé](#soát-vé) (#276), [danh sách khán giả](#danh-sách-khán-giả) (#277), [quầy](#quầy) (#278) và [quản lý đơn](#quản-lý-đơn) (#280). Dữ liệu và quyền có từ #267.

**Ví dụ.** Khách mua A1 và ghế đôi D5 cho suất 20:00. Khách đưa hai QR ở cửa phòng, nhân viên quét hai lần, ba người vào. Nếu muốn, khách ghé quầy lấy bắp nước hoặc in vé giấy trước đó.

Staff và manager chỉ thao tác tại rạp mình, admin thao tác mọi rạp. Xem [bảng quyền](auth.md#vai-trò-và-quyền).

## Soát vé

1. Khách đưa QR trên điện thoại, trong email hoặc vé giấy. Không cần ghé quầy.
2. Nhân viên quét hoặc gõ mã, xem phim, giờ, ghế rồi xác nhận cho vào.
3. Mỗi ghế quét một lần. Ghế đôi quét một lần cho cả hai người.

Trang `/staff/check-in` (#228) quét bằng `BarcodeDetector` có sẵn của trình duyệt. Trình duyệt chưa hỗ trợ, ví dụ Safari trên iPhone, thì nhân viên gõ mã.

| Quét ra | Kết quả |
| --- | --- |
| Đúng suất, từ 60 phút trước giờ chiếu tới khi hết suất | Cho vào |
| Vé đã quét | Không cho vào, hiện giờ quét lần đầu |
| Đúng rạp, sai suất hoặc sai giờ | Không cho vào, hiện suất đúng |
| Vé đã hủy | Không cho vào |
| Vé rạp khác hoặc mã lạ | Không tìm thấy vé |

#### `POST /admin/tickets/verify` · `tickets:check-in`

Chỉ đọc, không ghi nhận vào phòng. Cả hai API soát vé giới hạn 120 lượt mỗi phút theo nhân viên và 600 lượt mỗi phút theo IP, vì các máy quét của một rạp có thể chung IP.

```json
{ "code": "K7M2 P9XQ 4TBC DEFG", "showtimeId": "65733d61-0cba-48c7-8428-aa90d8e7b344" }
```

`code` dài 1 đến 64 ký tự, server tự bỏ khoảng trắng, gạch nối và đổi chữ hoa. `showtimeId` tùy chọn, là suất staff đang soát.

**200** cho mọi kết quả quét:

```json
{
  "result": "valid",
  "ticket": {
    "ticketId": "0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11",
    "ticketCodeSuffix": "DEFG",
    "seatLabel": "D5",
    "seatTypeCode": "COUPLE",
    "maxOccupancy": 2,
    "screening": { "showtimeId": "65733d61-0cba-48c7-8428-aa90d8e7b344", "movieTitle": "Dune", "cinemaName": "Cinema Q1", "roomName": "Room 2", "startAt": "2026-12-26T13:00:00.000Z" }
  },
  "checkedInAt": null
}
```

| `result` | Nghĩa | `ticket` |
| --- | --- | --- |
| `valid` | Cho vào được | Có |
| `already_used` | Đã quét, kèm `checkedInAt` | Có |
| `cancelled` | Vé vô hiệu | Có |
| `wrong_showtime` | Khác `showtimeId` đang soát | Có |
| `too_early`, `ended` | Trước 60 phút, hoặc suất đã hết | Có |
| `not_a_ticket` | Quét nhầm mã đặt chỗ | `null` |
| `not_found` | Mã lạ, sai dạng hoặc vé rạp khác | `null` |

Kiểm theo thứ tự: rạp, đã hủy, đã dùng, sai suất, giờ. Cho vào từ đúng mốc 60 phút, từ đúng giờ hết suất trở đi là `ended`. [TicketVerificationService](../../apps/api/src/modules/tickets/services/ticket-verification.service.ts) phân biệt `wrong_cinema` và `invalid_format`, API trả cả hai thành `not_found`.

#### `POST /admin/tickets/{id}/check-in` · `tickets:check-in`

```json
{ "showtimeId": "65733d61-0cba-48c7-8428-aa90d8e7b344" }
```

`showtimeId` tùy chọn. **200**:

```json
{ "ticketId": "0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11", "status": "checked_in", "checkedInAt": "2026-12-26T12:31:05.000Z", "checkedInBy": { "id": "7a1f3c52-3a40-4a53-8b0e-5b7f5a0f2c33", "fullName": "Le Thi Hoa" } }
```

| Lỗi | Khi nào |
| --- | --- |
| 404 `TICKET.NOT_FOUND` | Không có hoặc rạp khác |
| 409 `TICKET.ALREADY_USED` | Đã quét. Web gọi lại `POST /admin/tickets/verify` để hiện giờ quét |
| 409 `TICKET.CANCELLED` | Vé vô hiệu |
| 422 `TICKET.WRONG_SHOWTIME` | Khác suất đang soát |
| 422 `TICKET.OUTSIDE_CHECK_IN_WINDOW` | Trước 60 phút hoặc suất đã hết |

Kiểm lại toàn bộ điều kiện khi ghi. Khóa chia sẻ dòng đơn trước, nên check-in và hủy đơn không chen vào nhau: luồng hủy khóa `FOR UPDATE` dòng đơn rồi mới đọc vé. Sau đó dùng một câu UPDATE với điều kiện `checked_in_at IS NULL`.

Vé đã quét trả `ticketCode` và `qrPayload` là `null` ở API của khách. Gửi lại vé chỉ gửi các vé chưa quét, quét hết thì không còn `resend_tickets`.

**Ca test:** hai máy cùng quét chỉ một máy 200; từng vé trong đơn vào riêng; ghế đôi quét một lần; đúng mốc 60 phút và đúng giờ hết suất; staff rạp khác nhận 404.

## Quầy

Trang `/staff/counter` (#227). Nhân viên tìm đơn theo mã đặt chỗ trong rạp mình. Không hỏi tên người đặt.

- **In vé giấy:** không giới hạn số lần. Các bản có cùng một mã, quét một lần là hết dùng.
- **Giao bắp nước:** một lần cho cả đơn, trong 24 giờ trước giờ chiếu tới khi hết suất. Lấy trước hay sau khi quét vé đều được. Đã giao thì khách không [hủy vé](cancellation-refund.md#khách-hủy-vé) được nữa.

#### `POST /admin/orders/lookup` · `counter:serve`

Dùng POST để mã đặt chỗ không nằm trong URL và log. Giới hạn 60 lượt mỗi phút theo nhân viên và 300 lượt mỗi phút theo IP.

```json
{ "bookingCode": "K7M2P9XQ4T" }
```

`bookingCode` 10 ký tự theo schema mã đặt chỗ hiện có. **200**:

```json
{
  "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21",
  "bookingCode": "K7M2P9XQ4T",
  "status": "paid",
  "screening": { "showtimeId": "65733d61-0cba-48c7-8428-aa90d8e7b344", "movieTitle": "Dune", "cinemaName": "Cinema Q1", "roomName": "Room 2", "startAt": "2026-12-26T13:00:00.000Z" },
  "seats": [
    { "seatLabel": "A1", "seatTypeCode": "STANDARD", "maxOccupancy": 1, "checkedInAt": null },
    { "seatLabel": "D5", "seatTypeCode": "COUPLE", "maxOccupancy": 2, "checkedInAt": null }
  ],
  "concessions": [{ "label": "Popcorn L", "quantity": 1 }],
  "concessionsCollectedAt": null,
  "concessionsCollectedBy": null,
  "canPrintTickets": true,
  "canCollectConcessions": true
}
```

404 `ORDER.NOT_FOUND` khi mã lạ hoặc đơn rạp khác, áp dụng cho cả ba API. Không trả tên, email khách. `canPrintTickets` đúng khi đơn đã trả và còn vé chưa quét. `canCollectConcessions` đúng khi bấm giao lúc này sẽ thành công. Đơn quá hạn mà job chưa dọn hiện `expired`.

#### `GET /admin/orders/{id}/tickets` · `counter:serve`

Lấy mã để in vé giấy, gọi bao nhiêu lần cũng được.

```json
{
  "bookingCode": "K7M2P9XQ4T",
  "screening": { "showtimeId": "65733d61-0cba-48c7-8428-aa90d8e7b344", "movieTitle": "Dune", "cinemaName": "Cinema Q1", "roomName": "Room 2", "startAt": "2026-12-26T13:00:00.000Z" },
  "tickets": [
    { "ticketId": "0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11", "seatLabel": "D5", "seatTypeCode": "COUPLE", "maxOccupancy": 2, "status": "issued", "ticketCode": "K7M2P9XQ4TBCDEFG", "qrPayload": "K7M2P9XQ4TBCDEFG", "issuedAt": "2026-12-24T03:00:00.000Z" }
  ]
}
```

Dùng lại `ticketSchema`: vé đã quét có `ticketCode` và `qrPayload` là `null`, không in lại được. 409 `ORDER.INVALID_STATUS` khi đơn không ở `paid`, 409 `ORDER.TICKETS_NOT_ISSUED` khi đơn đã trả nhưng thiếu vé. Không log mã vé.

#### `POST /admin/orders/{id}/concessions/collect` · `counter:serve`

Không có body. **200**:

```json
{ "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "concessionsCollectedAt": "2026-12-26T12:20:00.000Z", "concessionsCollectedBy": { "id": "7a1f3c52-3a40-4a53-8b0e-5b7f5a0f2c33", "fullName": "Le Thi Hoa" } }
```

| Lỗi | Khi nào |
| --- | --- |
| 409 `ORDER.INVALID_STATUS` | Đơn không ở `paid` |
| 409 `ORDER.CONCESSIONS_COLLECTED` | Đã giao |
| 422 `ORDER.NO_CONCESSIONS` | Đơn không mua bắp nước |
| 422 `ORDER.OUTSIDE_COLLECTION_WINDOW` | Còn từ 24 giờ trở lên, hoặc suất đã hết |

**Ca test:** hai quầy cùng bấm chỉ một bên thành công; đúng mốc 24 giờ vẫn hủy được vé nên chưa giao được; giao trước và sau khi quét vé đều được.

## Danh sách khán giả

Nhân viên chọn suất, xem ai đã vào và ai chưa. Mỗi dòng là một vé, không tính vé của đơn đã hủy.

#### `GET /admin/showtimes/{id}/attendance` · `tickets:check-in`

Query: `status` (`checked_in`, `not_checked_in`), `q` (tên khách hoặc ghế, tối đa 100 ký tự), `page`, `limit`. Tìm theo một phần tên hoặc nhãn ghế, không phân biệt hoa thường và dấu, ví dụ `nguyen an` ra `Nguyễn Ân`. Sắp theo hàng rồi số ghế, A2 đứng trước A10. Suất không có hoặc của rạp khác trả 404 `SHOWTIME.NOT_FOUND`.

```json
{
  "data": [
    { "ticketId": "0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11", "seatLabel": "D5", "seatTypeCode": "COUPLE", "customerName": "Nguyen Van An", "bookingCodeSuffix": "9XQ4", "status": "not_checked_in", "checkedInAt": null }
  ],
  "summary": { "totalTickets": 86, "checkedIn": 40, "notCheckedIn": 46 },
  "meta": { "total": 46, "page": 1, "limit": 20, "totalPages": 3, "hasNextPage": true, "hasPreviousPage": false }
}
```

`summary` tính cả suất, không đổi khi lọc. Không gồm vé đã hủy. Không trả email, mã vé hay mã đặt chỗ đầy đủ. Đây là danh sách duy nhất có thêm `summary` cạnh `meta`. `meta.total` đếm theo bộ lọc.

## Quản lý đơn

Manager xem đơn rạp mình, admin xem tất cả. Màn chỉ đọc. Lọc theo ngày đặt, khác với [báo cáo](reports.md) tính theo ngày chiếu.

#### `GET /admin/orders` · `orders:read`

Query: `from`, `to` theo **ngày đặt** (tối đa 31 ngày, mặc định 7 ngày gần nhất), `cinemaId` (chỉ admin), `status`, `q` (mã đặt chỗ hoặc tên khách), `page`, `limit`, `sort` (`createdAt`, `totalAmount`, kèm chiều như `totalAmount:desc`, mặc định `createdAt:desc`).

- `from` và `to` là ngày lịch giờ Việt Nam, tính cả hai đầu và phải gửi cùng nhau. Đơn đặt lúc 01:00 thuộc ngày đó, khác với ngày chiếu bắt đầu lúc 05:00.
- `q` tìm theo một phần, không phân biệt hoa thường và dấu. Log HTTP che giá trị `q` vì có thể chứa tên khách hoặc mã đặt chỗ.
- Manager gửi `cinemaId` rạp khác thì nhận danh sách trống.

```json
[
  { "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "bookingCode": "K7M2P9XQ4T", "status": "paid", "customerName": "Nguyen Van An", "customerEmailMasked": "n***@gmail.com", "isGuest": true, "cinemaId": "cb7f4721-0303-482e-99ff-278113c6955c", "cinemaName": "Cinema Q1", "movieTitle": "Dune", "startAt": "2026-12-26T13:00:00.000Z", "seatCount": 2, "concessionCount": 1, "totalAmount": 230000, "createdAt": "2026-12-24T02:50:00.000Z", "paidAt": "2026-12-24T02:54:00.000Z" }
]
```

`status` tính theo giờ DB, đơn quá hạn mà job chưa dọn vẫn hiện và lọc được là `expired`. Lọc rạp bằng `orders.cinema_id`. `concessionCount` đếm số dòng bắp nước, không phải số lượng.

#### `GET /admin/orders/{id}` · `orders:read`

Các trường của `GET /admin/orders`, thêm:

```json
{
  "roomName": "Room 2",
  "items": [
    { "kind": "seat", "seatId": "91c5b3de-44cc-4a1d-8d53-20f3a7a2f001", "label": "D5", "quantity": 1, "unitAmount": 150000, "lineAmount": 150000, "seatTypeCode": "COUPLE", "maxOccupancy": 2 }
  ],
  "tickets": [
    { "ticketId": "0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11", "ticketCodeSuffix": "DEFG", "seatLabel": "D5", "status": "checked_in", "checkedInAt": "2026-12-26T12:31:05.000Z", "checkedInBy": "Le Thi Hoa" }
  ],
  "concessionsCollectedAt": null,
  "concessionsCollectedBy": null,
  "cancelledAt": null,
  "refunds": [{ "refundId": "6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10", "source": "cancellation", "status": "requested", "amount": 184000 }],
  "timeline": [
    { "type": "created", "at": "2026-12-24T02:50:00.000Z", "by": null },
    { "type": "paid", "at": "2026-12-24T02:54:00.000Z", "by": null }
  ]
}
```

`timeline.type`: `created`, `confirmed`, `paid`, `cancelled`, `concessions_collected`, `ticket_checked_in`, `refund_requested`, `refund_completed`. Dựng từ các cột thời gian, không thêm bảng.

- Đơn không có hoặc của rạp khác trả 404 `ORDER.NOT_FOUND`.
- `by`, `checkedInBy` và `concessionsCollectedBy` là tên nhân viên, `null` khi khách hoặc hệ thống làm.
- Mỗi vé đã quét có một mốc `ticket_checked_in`. Đơn hết hạn không có mốc riêng.
- `refunds` xếp mới nhất trước. `refund_requested` là lúc mở yêu cầu hoàn, kể cả khi còn chờ khách nhập tài khoản. `refunds.status` theo [contract hoàn tiền](../../packages/contracts/src/refunds.ts), không trả số tài khoản.
- Vé của đơn đã hủy hiện `cancelled`, vẫn giữ `checkedInAt` nếu từng quét.
