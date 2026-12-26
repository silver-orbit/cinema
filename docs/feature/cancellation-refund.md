# Hủy vé và hoàn tiền

[Chính sách hủy](../../apps/api/src/modules/orders/services/cancellation.policy.ts) · [Module refunds](../../apps/api/src/modules/refunds/) · [Contract](../../packages/contracts/src/refunds.ts) · [Migration](../../apps/api/src/db/migrations/20261224000000_create_refunds.ts)

Khách tự hủy đơn đã trả tiền và nhận lại 80%. Tiền về khi đơn đã đóng thì hoàn 100%. Nhân viên rạp chuyển khoản tay, hệ thống tính số tiền và lưu kết quả.

| Phần | Trạng thái |
| --- | --- |
| Dữ liệu, quyền, mã lỗi, contract, chính sách hủy trên hóa đơn | Đã có (#267) |
| Khách hủy vé | API đã có (#272). Màn hình chưa có, #283 |
| Khách theo dõi hoàn tiền, nhập lại tài khoản | Đã có (#272, #302) |
| Tiền về muộn | Đã có ở Core (#271) và Payment (#268) |
| Hủy khi đang thanh toán | Đã có (#270, #281) |
| Staff hoàn tiền, nhập hộ tài khoản | Đã có (#279, #282) |
| Email hoàn tiền | Đã có (#269) |

## Khách hủy vé

```text
Khách hủy vé, nhập tài khoản → Đơn vào danh sách chờ hoàn → Staff chuyển khoản → Khách nhận email
```

**Ví dụ.** Suất 20:00 thứ Bảy, đơn 230.000đ gồm ghế A1 và ghế đôi D5. Khách hủy chậm nhất lúc 20:00 thứ Sáu thì được hoàn 184.000đ. Từ 20:00:01 thì không hủy được nữa.

1. Hóa đơn báo trước hạn hủy và số tiền được hoàn, hoặc báo vé không thể hủy sau khi thanh toán.
2. Khách mở đơn, xem số tiền, nhập ngân hàng, số tài khoản và tên chủ tài khoản rồi xác nhận.
3. Đơn hủy, vé vô hiệu, ghế được nhả để bán lại. Yêu cầu hoàn vào danh sách của rạp.

Quy tắc:

- Hủy cả đơn, còn từ 24 giờ tới giờ chiếu. Đếm đúng số giờ, không theo ngày lịch. Vé vừa mua mà còn dưới 24 giờ cũng không hủy được.
- Đã nhận bắp nước hoặc đã quét một vé thì không hủy được. Đã in vé giấy vẫn hủy được.
- Mỗi đơn lưu mức hoàn lúc tạo vào `orders.cancellation_tiers`. Hạn hủy và số tiền hoàn luôn tính theo mức của đơn, làm tròn xuống đồng.
- Đổi chính sách bằng cách sửa `CANCELLATION_TIERS` trong [booking-policy.ts](../../packages/contracts/src/booking-policy.ts). Trợ lý AI cũng đọc từ đây nên tự nói theo mức mới. Có thể khai báo nhiều mốc, xếp từ nhiều giờ xuống ít giờ vì mốc khớp đầu tiên được dùng. Mức mới chỉ áp dụng cho đơn tạo sau đó. Ví dụ giảm còn 50% thì đơn đã đặt vẫn được hoàn 80%.
- Customer dùng phiên đăng nhập. Guest phải xác minh email bằng OTP. Cookie checkout và mã đặt chỗ không đủ quyền, vì người nhặt được mã có thể hủy vé rồi nhận tiền.
- Staff không hủy thay khách. Không hủy lẻ từng ghế, không hoàn tiền mặt.

Trong một transaction, Core khóa suất → đơn, đọc vé đã quét và giờ DB, kiểm lại điều kiện, đổi đơn sang `cancelled`, nhả ghế, tạo yêu cầu và xếp email. Lỗi ở bước nào thì đơn vẫn `paid` và ghế vẫn giữ. Soát vé cũng khóa dòng đơn, nên hủy và quét cùng lúc thì chỉ một bên thành công.

[RefundRequestsService](../../apps/api/src/modules/refunds/services/refund-requests.service.ts) mở transaction. Phần đơn nằm ở [OrderCancellationService](../../apps/api/src/modules/orders/services/order-cancellation.service.ts), gọi qua port `RefundableOrders`.

### Dữ liệu dùng chung

`BankAccount`, khách gửi lên:

| Trường | Ràng buộc |
| --- | --- |
| `bankBin` | 6 chữ số, có trong danh sách `BANKS` của `@repo/contracts`. Danh sách có cả ví MoMo |
| `accountNumber` | 6 đến 19 ký tự chữ hoặc số, bỏ khoảng trắng. Với MoMo là số điện thoại của ví |
| `accountName` | 2 đến 100 ký tự sau khi trim, đổi sang chữ hoa |

`RefundView`, trả cho khách:

```json
{
  "refundId": "6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10",
  "source": "cancellation",
  "status": "requested",
  "amount": 184000,
  "percent": 80,
  "account": { "bankBin": "970436", "accountNumberMasked": "******6789", "accountName": "NGUYEN VAN AN" },
  "accountIssue": null,
  "createdAt": "2026-12-24T03:00:00.000Z",
  "completedAt": null
}
```

- `source`: `cancellation` hoặc `late_payment`. `status`: `awaiting_account`, `requested`, `processing`, `succeeded`, `failed`.
- `account` là `null` khi khách chưa nhập. `accountIssue` là lý do staff báo sai tài khoản, chỉ có khi `awaiting_account`.

### API của khách

#### `GET /orders/{id}`

Đã có. Trả `cancellationPolicy` để hiện trước khi khách trả tiền, tính theo mức hoàn lưu trên đơn.

```json
{ "cancellationPolicy": { "refundable": true, "deadline": "2026-12-25T13:00:00.000Z", "refundPercent": 80, "refundAmount": 184000 } }
```

Suất còn dưới 24 giờ: `refundable` là `false`, ba trường còn lại `null`. Số tiền hoàn làm tròn xuống đồng.

#### `GET /me/orders/{id}` và `GET /orders/lookup/results/{id}`

Hai trường về hủy vé trong chi tiết đơn:

```json
{
  "cancellation": { "allowed": true, "reason": null, "deadline": "2026-12-25T13:00:00.000Z", "refundPercent": 80, "refundAmount": 184000 },
  "refunds": []
}
```

- `reason` khi `allowed` là `false`: `not_paid`, `deadline_passed`, `concessions_collected`, `ticket_checked_in`, `amount_too_small` (80% làm tròn thành 0đ). Khi đó `refundPercent` và `refundAmount` là `null`, `deadline` là mốc cuối cùng còn hoàn được tiền.
- Hai trường này chỉ để hiển thị. Lúc hủy, server kiểm lại toàn bộ.
- `refunds` là danh sách `RefundView`, mới nhất trước. Đơn hết hạn hoặc đã hủy vẫn trả, để khách nhập tài khoản cho tiền về muộn.

#### `POST /orders/{id}/refunds`

Hủy đơn đã trả tiền. Customer đúng chủ, hoặc guest có cookie tra cứu còn hạn đúng email của đơn. Đang đăng nhập thì chỉ xét tài khoản, không dùng cookie tra cứu. Cần `Origin` hợp lệ.

```json
{
  "version": 3,
  "account": { "bankBin": "970436", "accountNumber": "0123456789", "accountName": "Nguyen Van An" }
}
```

**201** trả `RefundView` với `status: "requested"`. Gọi lại khi đơn đã hủy bằng API này vẫn **201**, trả yêu cầu cũ, không đổi tài khoản.

| Lỗi | Khi nào |
| --- | --- |
| 401, 403 | Chưa đăng nhập và không có phiên tra cứu; hoặc là staff, admin |
| 404 `ORDER.NOT_FOUND` | Sai chủ hoặc không có |
| 409 `ORDER.VERSION_CONFLICT` | `version` cũ |
| 409 `ORDER.INVALID_STATUS` | Đơn chưa trả tiền hoặc đã hết hạn |
| 422 `ORDER.CANCELLATION_CLOSED` | Còn dưới 24 giờ tới giờ chiếu |
| 422 `ORDER.ALREADY_USED` | Đã nhận bắp nước hoặc đã quét vé |
| 422 `ORDER.INVALID_TOTAL` | Đơn quá nhỏ, số tiền hoàn bằng 0đ |
| 429 | Quá lượt: 10 lần trong 5 phút cho mỗi người trên một đơn, 20 lần cho mỗi IP |

**Ca test bắt buộc:** đúng 24 giờ thì được, thiếu 1 giây thì không; hai lần bấm cùng lúc chỉ có một yêu cầu; hủy xong khách khác đặt được ghế; vé cũ quét ra đã hủy; guest hết phiên trả 401; lỗi giữa chừng thì đơn vẫn `paid` và ghế vẫn giữ.

#### `PUT /orders/{id}/refunds/{refundId}/account`

Quyền như `POST /orders/{id}/refunds`. Dùng khi tiền về muộn hoặc staff báo sai tài khoản.

```json
{ "bankBin": "970436", "accountNumber": "0123456789", "accountName": "Nguyen Van An" }
```

**200** trả `RefundView`, `status` chuyển `awaiting_account` → `requested`, xóa `accountIssue`.

| Lỗi | Khi nào |
| --- | --- |
| 404 `REFUND.NOT_FOUND` | Không thuộc đơn hoặc sai chủ |
| 409 `REFUND.INVALID_STATUS` | Không ở `awaiting_account` |

**Ca test:** nhập lại sau khi staff báo sai; không sửa được khi đang chờ hoàn hoặc đã hoàn; đơn `expired` có tiền về muộn vẫn nhập được.

## Hủy khi đang thanh toán

API đã có ở Payment và Core (#270). Khách không hủy thì đơn `pending_payment` tự hết hạn sau tối đa 7 phút.

| Khách đang ở | Kết quả |
| --- | --- |
| Đang thanh toán, chưa trả | Hủy link payOS, rồi hủy đơn và nhả ghế |
| Đang thanh toán, tiền đã vào | Không hủy, đơn thành đã thanh toán. Muốn bỏ thì theo mục trên |
| Đang thanh toán, payOS không trả lời | Giữ nguyên, đơn tự hết hạn |

Quay lại từ trang payOS không tự hủy đơn. Khách chọn thanh toán tiếp hoặc hủy đơn.

#### `DELETE /orders/{id}?version=3`

Hủy đơn chưa trả tiền. Chỉ đổi trạng thái, không xóa dữ liệu. Thêm trường hợp đơn `pending_payment`.

**204** khi đã hủy và nhả ghế. Gọi lại trên đơn đã hủy vẫn 204.

| Lỗi | Khi nào |
| --- | --- |
| 409 `ORDER.ALREADY_PAID` | Tiền đã vào. Web tải lại đơn |
| 409 `ORDER.VERSION_CONFLICT`, `ORDER.EXPIRED` | Như hiện tại |
| 503 `ORDER.CANCEL_UNCONFIRMED` | Cổng thanh toán chưa trả lời. Đơn giữ nguyên, có `Retry-After` |

Với `pending_payment`: gọi `POST /internal/payments/cancel` ngoài transaction, sau đó khóa đơn, kiểm lại vẫn là `pending_payment` rồi mới hủy.

**Ca test:** ba kết quả của `POST /internal/payments/cancel`; tiền vào giữa lúc hủy thì đơn thành `paid`; Payment timeout thì ghế vẫn giữ; hủy xong tiền mới về thì có yêu cầu hoàn 100%.

API nội bộ của Payment nằm ở [Hủy link thanh toán](payment.md#hủy-link-thanh-toán).

## Tiền về muộn

Core quyết định mọi khoản tiền được nhận vào đơn hay phải hoàn. Quy tắc nằm ở [payment-outcome.policy.ts](../../apps/api/src/modules/orders/services/payment-outcome.policy.ts), luồng ghi ở [payment-events.service.ts](../../apps/api/src/modules/orders/services/payment-events.service.ts).

Payment gửi mọi khoản đủ tiền, đúng mã sang Core, kể cả khoản về sau hạn cổng. Khoản sai số tiền, sai mã hoặc trả lần hai trên cùng một link thì mở [hồ sơ đối soát](payment.md#hồ-sơ-đối-soát).

**Ví dụ.** Khách xác nhận lúc 19:02, Web ngừng mở link lúc 19:07, cổng nhận tiền tới 19:08, Core giữ ghế tới 19:09. Tiền về lúc 19:08:30 vẫn được nhận vào đơn. Tiền về lúc 19:12 thì đơn đã hết hạn, khách được hoàn đủ 100%.

| Tình huống | Xử lý | `payment_events.reason` |
| --- | --- | --- |
| Đơn còn giữ ghế, đúng số tiền | Nhận vào đơn, phát vé | |
| Đơn đã hết hạn, kể cả khi job chưa dọn | Hoàn 100% | `order_expired` |
| Khách đã hủy đơn | Hoàn 100% | `order_cancelled` |
| Ghế đã nhả | Hoàn 100% | `seats_released` |
| Đơn đã trả bằng link khác | Hoàn 100% khoản thừa | `additional_payment` |
| Sai số tiền | Admin [đối soát](payment.md#hồ-sơ-đối-soát) | `amount_mismatch` |
| Không tìm thấy đơn, hoặc lần thanh toán thuộc đơn khác | Admin đối soát | `unknown_order`, `payment_order_mismatch` |
| Đơn còn giữ ghế nhưng giờ giao dịch lệch quá 60 giây, hoặc đơn `legacy` trả từ `paymentExpiresAt` | Admin đối soát | `outside_payment_window` |
| Hóa đơn chưa từng xác nhận nên không có link | Admin đối soát | `order_not_payable` |
| Trả hai lần trên cùng một link | Admin đối soát | `duplicate_settlement` |

1. Core khóa sự kiện và lần thanh toán, rồi khóa suất → đơn → ghế. Sau đó mới đọc giờ DB và quyết định, nên đơn quá hạn mà job chưa dọn vẫn tính là hết hạn.
2. Nhận vào đơn thì phát vé như bình thường. `orders.paid_at` lấy giờ của payOS nhưng không sớm hơn `confirmed_at` và không muộn hơn giờ DB. Giờ gốc giữ ở `payment_events.occurred_at`.
3. Phải hoàn thì tạo yêu cầu 100% ở `awaiting_account`, xếp thư `refund-account-needed` kèm lý do và trả ACK `refund_pending`, tất cả trong cùng transaction. Payment lưu kết quả này và không mở hồ sơ đối soát.
4. Gửi lặp cùng sự kiện thì trả kết quả cũ. Một link đã nhận vào đơn hoặc đang hoàn thì không được nhận hay hoàn thêm lần nữa.

Khách nhập tài khoản ở `PUT /orders/{id}/refunds/{refundId}/account` (#272), hoặc nhờ staff [nhập hộ](#put-adminrefundsidaccount) (#279).

Phía Payment (#268):

- Gửi mọi khoản đủ tiền sang Core, kể cả khi về sau hạn cổng.
- Link đã đóng mà vẫn có tiền về thì không cấp thêm link cho đơn đó, để khách không trả hai lần.
- Khi tra cứu lại payOS, link đã đóng nhưng nhận đủ tiền cũng được gửi sang Core.

## Staff hoàn tiền

[StaffRefundsService](../../apps/api/src/modules/refunds/services/staff-refunds.service.ts) dùng tiếp bảng `refunds` và quyền `refunds:process`. Staff và manager chỉ thấy yêu cầu của rạp mình, admin thấy mọi rạp. Yêu cầu của rạp khác trả 404 như không tồn tại.

1. Staff hoặc manager của rạp mở yêu cầu, thấy đúng số tiền và tài khoản khách.
2. Chuyển khoản bằng app ngân hàng, nhập mã giao dịch, bấm đã chuyển.
3. Tài khoản sai thì báo lý do. Khách nhận email và nhập lại.

| Trạng thái | Nghĩa |
| --- | --- |
| `awaiting_account` | Chờ khách nhập tài khoản: tiền về muộn, hoặc tài khoản sai kèm `account_issue` |
| `requested` | Chờ hoàn |
| `succeeded` | Đã hoàn, có mã giao dịch và người xử lý |
| `processing`, `failed` | Để dành cho hoàn tự động qua payOS |

DB chỉ cho một yêu cầu `cancellation` mỗi đơn và một yêu cầu `late_payment` mỗi sự kiện tiền. Yêu cầu lưu sẵn rạp của đơn ở `refunds.cinema_id`, dùng để lọc danh sách theo rạp.

#### `GET /admin/refunds`

Query: `status` (lặp lại được, mặc định `requested`), `source`, `cinemaId` (chỉ admin), `q` (đủ mã đặt chỗ, không phân biệt hoa thường), `page`, `limit`. Cũ nhất trước. `bankBin` và `accountNumberMasked` là `null` khi khách chưa nhập tài khoản.

```json
[
  { "refundId": "6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10", "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "bookingCode": "K7M2P9XQ4T", "cinemaName": "Cinema Q1", "source": "cancellation", "status": "requested", "amount": 184000, "bankBin": "970436", "accountNumberMasked": "******6789", "createdAt": "2026-12-24T03:00:00.000Z" }
]
```

#### `GET /admin/refunds/{id}`

```json
{
  "refundId": "6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10",
  "source": "cancellation",
  "status": "requested",
  "method": "manual",
  "amount": 184000,
  "percent": 80,
  "account": { "bankBin": "970436", "accountNumber": "0123456789", "accountName": "NGUYEN VAN AN" },
  "accountIssue": null,
  "transactionRef": null,
  "note": null,
  "processedBy": null,
  "createdAt": "2026-12-24T03:00:00.000Z",
  "completedAt": null,
  "order": { "orderId": "2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21", "bookingCode": "K7M2P9XQ4T", "status": "cancelled", "totalAmount": 230000, "movieTitle": "Dune", "cinemaName": "Cinema Q1", "startAt": "2026-12-26T13:00:00.000Z" }
}
```

Trong API của staff, chỉ chi tiết và ba thao tác bên dưới trả số tài khoản đầy đủ, luôn kèm `Cache-Control: no-store`. `processedBy` là tên nhân viên đã chuyển.

#### `POST /admin/refunds/{id}/complete`

```json
{
  "sentTo": { "bankBin": "970436", "accountNumberLast4": "6789" },
  "transactionRef": "FT26358123456",
  "note": "Vietcombank app"
}
```

`sentTo` là tài khoản staff vừa chuyển tiền tới, lấy từ `account` đang hiện trên trang, bắt buộc. `transactionRef` 1 đến 100 ký tự, bắt buộc. `note` tùy chọn, tối đa 500. **200** trả như `GET /admin/refunds/{id}` với `status: "succeeded"`. Ghi người, giờ, audit và xếp email `refund-completed`.

Core so `sentTo` với tài khoản đang lưu dưới khóa. Ví dụ staff A mở yêu cầu và chuyển tiền vào `0123456789`. Trong lúc đó staff B báo sai tài khoản và khách nhập `9988776655`. Khi A bấm đã chuyển thì nhận 409 `REFUND.ACCOUNT_CHANGED` và không có gì được ghi. Màn hình tải lại yêu cầu, xóa mã giao dịch đã nhập và khóa hai nút cho tới khi A bấm dùng tài khoản mới, để A kiểm tra khoản vừa chuyển trước khi chuyển lại. Trang tự tải lại mà thấy tài khoản khác thì cũng báo như vậy.

#### `POST /admin/refunds/{id}/fail`

```json
{ "reason": "Account number does not exist" }
```

`reason` 1 đến 300 ký tự, khách sẽ đọc được. **200** trả như `GET /admin/refunds/{id}` với `status: "awaiting_account"`, `accountIssue` là lý do. Ghi audit, xếp email `refund-account-needed`. Nếu lý do có số tài khoản của yêu cầu, kể cả viết cách quãng như `0123 456 789`, thì hệ thống tự che trước khi lưu.

Lỗi chung của `complete` và `fail`: 404 `REFUND.NOT_FOUND`, 409 `REFUND.INVALID_STATUS` khi không ở `requested`.

#### `PUT /admin/refunds/{id}/account`

Staff nhập hộ khi khách gọi tới hoặc ra quầy, ví dụ guest gõ sai email nên không nhận được OTP.

```json
{ "transferNote": "DH7890123", "bankBin": "970436", "accountNumber": "0123456789", "accountName": "Nguyen Van An" }
```

1. Khách đọc nội dung chuyển khoản trên biên lai, dạng `DH` kèm 7 số. Mỗi lần thanh toán có một nội dung riêng.
2. Staff gõ nội dung đó cùng tài khoản nhận tiền của khách.
3. Core so với các nội dung của đơn. Khớp thì lưu tài khoản và chuyển yêu cầu sang `requested`.

Người nhặt được mã đặt chỗ không biết nội dung chuyển khoản, nên không thể nhờ staff chuyển tiền cho mình. API và màn hình không trả nội dung đúng, kể cả khi gõ sai.

Bước này chặn người ngoài, **không chặn được staff cố tình gian lận**: nội dung tính ra được từ `orderId` mà staff nhìn thấy. Với staff thì dựa vào nhật ký và thư báo khách ở dưới.

- Chỉ nhập khi yêu cầu ở `awaiting_account`. Không đổi số tiền, không hủy vé thay khách.
- Ngân hàng có thể thêm chữ quanh nội dung, nên khi so chỉ lấy đoạn `DH` kèm 7 số, không phân biệt hoa thường. Gõ nhiều nội dung khác nhau trong một lần thì tính là không khớp.
- Lấy nội dung đúng bằng `transferNotes(orderId)` của [PaymentClient](../../apps/api/src/clients/payment.client.ts), gọi trước khi mở transaction. Sau đó khóa yêu cầu và kiểm lại trạng thái.
- Ghi audit `refund.account_change` với số tài khoản đã che. Xếp thư `refund-requested` tới email trên đơn, để khách thật biết nếu có người mạo danh.
- Tối đa 10 lần trong 5 phút cho mỗi staff trên một yêu cầu, để không dò được mã.

**200** trả như `GET /admin/refunds/{id}` với `status: "requested"`.

| Lỗi | Khi nào |
| --- | --- |
| 404 `REFUND.NOT_FOUND` | Không có, hoặc thuộc rạp khác |
| 409 `REFUND.INVALID_STATUS` | Không ở `awaiting_account` |
| 422 `REFUND.TRANSFER_NOTE_MISMATCH` | Nội dung chuyển khoản không khớp đơn |
| 429 | Quá lượt |
| 503, 504 | Payment không trả lời |

Đã có sẵn từ #271: nội dung chuyển khoản trong `GET /internal/payments` của Payment, hàm đọc ở Core, loại nhật ký và mã lỗi. Mock cũng có nội dung chuyển khoản, xem ở `GET /mock/payments/{id}`.

**Ca test:** hai staff cùng bấm xong chỉ một bên 200; rạp khác nhận 404; số tiền không nhận từ client; số tài khoản không có trong log và danh sách.

## Email hoàn tiền

Đã có ở Core và Notification (#269). Hàng chờ `ticket_email_requests` dùng chung một worker [TicketDeliveryService](../../apps/api/src/modules/delivery/services/ticket-delivery.service.ts) cho cả vé và ba loại thư hoàn tiền, không tạo hàng đợi thứ hai.

1. Khách hủy vé, tiền về muộn hoặc staff xử lý xong thì yêu cầu hoàn đổi trạng thái. Thư được xếp vào hàng chờ trong cùng transaction (#271, #272, #279), mỗi lần đổi trạng thái có một `idempotency_key` riêng.
2. Cột `data` lưu [RefundMailData](../../apps/api/src/modules/refunds/services/refund-mail.ts) tại thời điểm đó, vì yêu cầu có thể đổi tiếp trước khi thư được gửi. Trường không dùng để `null`. Tạo bằng `refundMail()`, hàm này tự che số tài khoản.
3. Worker đọc thêm email lưu trên đơn, mã đặt chỗ và thông tin suất từ đơn qua port `RefundOrderMailReader` ([OrderMailReader](../../apps/api/src/modules/orders/model/order-mail.reader.ts)), rồi gọi Notification với `template` cùng tên loại thư. Retry dùng lại `idempotency_key` và snapshot `data` cũ; gửi lỗi chỉ hẹn thử lại trên outbox, không làm đổi trạng thái yêu cầu hoàn.

| Thư | Khi nào | Lưu trong hàng chờ | Gửi sang Notification |
| --- | --- | --- | --- |
| `refund-requested` | Khách hủy vé xong, hoặc staff nhập hộ tài khoản | `amount`, `percent`, `accountNumberMasked` | `bookingCode`, `screening` (dùng lại dạng của `booking-ticket`), `amount`, `percent`, `accountNumberMasked` |
| `refund-completed` | Staff đã chuyển | `amount`, `percent`, `accountNumberMasked`, `transactionRef` | `bookingCode`, `amount`, `transactionRef`, `accountNumberMasked` |
| `refund-account-needed` | Tiền về muộn hoặc tài khoản sai | `amount`, `percent`, `latePaymentReason` (tiền về muộn) hoặc `reason` (tài khoản sai) | `bookingCode`, `amount`, `reason`, `latePaymentReason` |

`latePaymentReason` thuộc `LATE_PAYMENT_REASONS` của `@repo/backend`. Thư phải nói đúng tình huống, vì khách trả hai lần vẫn còn vé:

| `latePaymentReason` | Nội dung cần báo |
| --- | --- |
| `order_expired`, `seats_released` | Tiền về khi đơn đã hết hạn nên không có vé. Hoàn đủ 100% |
| `order_cancelled` | Tiền về sau khi khách hủy đơn. Hoàn đủ 100% |
| `additional_payment` | Khách đã trả hai lần. Vé vẫn dùng được, chỉ hoàn khoản thừa |

`refund-requested` dùng cho cả hủy vé (80%) và tiền về muộn (100%), nên không viết cứng câu "bạn đã hủy vé".

Trước khi gửi `refund-account-needed`, worker kiểm lại qua port `RefundMailStateReader` ([RefundMailStateReader](../../apps/api/src/modules/refunds/model/refund-mail-state.reader.ts)) xem yêu cầu còn ở `awaiting_account`, vì khách có thể đã nhập tài khoản trong lúc thư chờ. Nếu không còn ở `awaiting_account`, yêu cầu gửi bị đánh dấu `failed` (`refund_not_awaiting_account`) và không gửi thư.

Thư hướng dẫn khách mở mục đơn hàng hoặc tra cứu bằng email và mã đặt chỗ, hiển thị tiền VND, giờ chiếu theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`) và số tài khoản đã che. Không kèm link, vì Core và Notification chưa có biến địa chỉ web. Schema đặt tại [refund-emails.ts](../../packages/backend/src/refund-emails.ts) (cạnh `packages/backend/src/booking-emails.ts`).
