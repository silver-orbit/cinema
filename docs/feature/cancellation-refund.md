# Hủy vé và hoàn tiền

[Chính sách hủy](../../apps/api/src/modules/orders/services/cancellation.policy.ts) · [Module refunds](../../apps/api/src/modules/refunds/) · [Contract](../../packages/contracts/src/refunds.ts) · [Migration](../../apps/api/src/db/migrations/20261224000000_create_refunds.ts)

Khách tự hủy đơn đã trả tiền và nhận lại 80%. Tiền về khi đơn đã đóng thì hoàn 100%. Nhân viên rạp chuyển khoản tay, hệ thống tính số tiền và lưu kết quả.

| Phần | Trạng thái |
| --- | --- |
| Dữ liệu, quyền, mã lỗi, contract, chính sách hủy trên hóa đơn | Đã có (#267) |
| Khách hủy vé, nhập lại tài khoản | Chưa có, #272 |
| Tiền về muộn | Chưa có, #268 ở Payment và #271 ở Core |
| Hủy khi đang thanh toán | Chưa có, #270 |
| Staff hoàn tiền | Chưa có, #279 |
| Email hoàn tiền | Chưa có, #269 |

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
- Đổi chính sách bằng cách sửa `CANCELLATION_TIERS`. Có thể khai báo nhiều mốc, xếp từ nhiều giờ xuống ít giờ vì mốc khớp đầu tiên được dùng. Mức mới chỉ áp dụng cho đơn tạo sau đó. Ví dụ giảm còn 50% thì đơn đã đặt vẫn được hoàn 80%.
- Customer dùng phiên đăng nhập. Guest phải xác minh email bằng OTP. Cookie checkout và mã đặt chỗ không đủ quyền, vì người nhặt được mã có thể hủy vé rồi nhận tiền.
- Staff không hủy thay khách. Không hủy lẻ từng ghế, không hoàn tiền mặt.

Trong một transaction, Core khóa suất → đơn, đọc giờ DB, kiểm lại điều kiện, đổi đơn sang `cancelled`, nhả ghế, tạo yêu cầu và xếp email. Lỗi ở bước nào thì đơn vẫn `paid` và ghế vẫn giữ.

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

Chưa có, #272 thêm hai trường và giữ nguyên các trường cũ.

```json
{
  "cancellation": { "allowed": true, "reason": null, "deadline": "2026-12-25T13:00:00.000Z", "refundPercent": 80, "refundAmount": 184000 },
  "refunds": []
}
```

- `reason` khi `allowed` là `false`: `not_paid`, `deadline_passed`, `concessions_collected`, `ticket_checked_in`, `amount_too_small` (80% làm tròn thành 0đ). Khi đó `refundPercent` và `refundAmount` là `null`.
- `refunds` là danh sách `RefundView`, mới nhất trước. Đơn hết hạn hoặc đã hủy vẫn trả, để khách nhập tài khoản cho tiền về muộn.

#### `POST /orders/{id}/refunds`

Hủy đơn đã trả tiền. Customer đúng chủ, hoặc guest có cookie tra cứu còn hạn đúng email của đơn.

```json
{
  "version": 3,
  "account": { "bankBin": "970436", "accountNumber": "0123456789", "accountName": "Nguyen Van An" }
}
```

**201** trả `RefundView` với `status: "requested"`. Gọi lại khi đơn đã hủy bằng API này vẫn **201**, trả yêu cầu cũ, không đổi tài khoản.

| Lỗi | Khi nào |
| --- | --- |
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

Chưa có, thuộc #270. Hiện đơn `pending_payment` không hủy được và tự hết hạn sau tối đa 7 phút.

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

Chưa có, thuộc #268 và #271. Hiện Payment giữ khoản về muộn và mở [hồ sơ đối soát](payment.md#hồ-sơ-đối-soát). Dưới đây là cách xử lý khi hai việc này xong.

**Ví dụ.** Khách xác nhận lúc 19:02, Web ngừng mở link lúc 19:07, cổng nhận tiền tới 19:08, Core giữ ghế tới 19:09. Tiền về lúc 19:08:30 vẫn được nhận vào đơn. Tiền về lúc 19:12 thì đơn đã hết hạn, khách được hoàn đủ 100%.

| Tình huống | Xử lý | `payment_events.reason` |
| --- | --- | --- |
| Đơn còn giữ ghế, đúng số tiền | Nhận vào đơn, phát vé | |
| Đơn đã hết hạn, kể cả khi job chưa dọn | Hoàn 100% | `order_expired` |
| Khách đã hủy đơn | Hoàn 100% | `order_cancelled` |
| Ghế đã nhả | Hoàn 100% | `seats_released` |
| Đơn đã trả bằng link khác | Hoàn 100% khoản thừa | `additional_payment` |
| Sai số tiền, sai đơn, giờ giao dịch lệch quá 60 giây | Admin [đối soát](payment.md#hồ-sơ-đối-soát) | |
| Trả hai lần trên cùng một link | Admin đối soát | |

Payment gửi mọi khoản đủ tiền sang Core, kể cả muộn. Core quyết định dưới khóa suất và đơn. Khi phải hoàn, Core tạo yêu cầu `awaiting_account`, xếp email và trả ACK `refund_pending` trong cùng transaction. Payment lưu kết quả này và không mở hồ sơ đối soát.

- Link đã đóng mà vẫn có tiền về thì Payment không cấp thêm link cho đơn đó, để khách không trả hai lần.
- Khi tra cứu lại payOS, link đã đóng nhưng nhận đủ tiền cũng được gửi sang Core.

## Staff hoàn tiền

Chưa có, thuộc #279. Dùng tiếp bảng `refunds` và quyền `refunds:process`.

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

Query: `status` (lặp lại được, mặc định `requested`), `source`, `cinemaId` (chỉ admin), `q` (mã đặt chỗ), `page`, `limit`. Cũ nhất trước.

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

Chỉ API này trả số tài khoản đầy đủ.

#### `POST /admin/refunds/{id}/complete`

```json
{ "transactionRef": "FT26358123456", "note": "Vietcombank app" }
```

`transactionRef` 1 đến 100 ký tự, bắt buộc. `note` tùy chọn, tối đa 500. **200** trả như `GET /admin/refunds/{id}` với `status: "succeeded"`. Ghi người, giờ, audit và xếp email `refund-completed`.

#### `POST /admin/refunds/{id}/fail`

```json
{ "reason": "Account number does not exist" }
```

`reason` 1 đến 300 ký tự, khách sẽ đọc được. **200** trả như `GET /admin/refunds/{id}` với `status: "awaiting_account"`, `accountIssue` là lý do. Ghi audit, xếp email `refund-account-needed`.

Lỗi chung của `complete` và `fail`: 404 `REFUND.NOT_FOUND`, 409 `REFUND.INVALID_STATUS` khi không ở `requested`.

**Ca test:** hai staff cùng bấm xong chỉ một bên 200; rạp khác nhận 404; số tiền không nhận từ client; số tài khoản không có trong log và danh sách.

## Email hoàn tiền

Chưa có, thuộc #269. Hàng chờ `ticket_email_requests` đã nhận ba loại thư dưới đây, job gửi vé hiện tại bỏ qua chúng.

1. Khách hủy vé, tiền về muộn hoặc staff xử lý xong thì yêu cầu hoàn đổi trạng thái. Thư được xếp vào hàng chờ trong cùng transaction (#271, #272, #279).
2. Cột `data` lưu [RefundMailData](../../apps/api/src/modules/refunds/services/refund-mail.ts) tại thời điểm đó, vì yêu cầu có thể đổi tiếp trước khi thư được gửi. Trường không dùng để `null`.
3. Job đọc thêm mã đặt chỗ và thông tin suất từ đơn, rồi gọi Notification với `template` cùng tên loại thư (#269).

| Thư | Khi nào | Lưu trong hàng chờ | Gửi sang Notification |
| --- | --- | --- | --- |
| `refund-requested` | Khách hủy vé xong | `amount`, `percent`, `accountNumberMasked` | `bookingCode`, `screening` (dùng lại dạng của `booking-ticket`), `amount`, `percent`, `accountNumberMasked` |
| `refund-completed` | Staff đã chuyển | `amount`, `percent`, `accountNumberMasked`, `transactionRef` | `bookingCode`, `amount`, `transactionRef`, `accountNumberMasked` |
| `refund-account-needed` | Tiền về muộn hoặc tài khoản sai | `amount`, `percent`, `reason` (`null` khi tiền về muộn) | `bookingCode`, `amount`, `reason` |

Trước khi gửi `refund-account-needed`, kiểm lại yêu cầu còn ở `awaiting_account`, vì khách có thể đã nhập tài khoản trong lúc thư chờ.

Thư hướng dẫn khách mở mục đơn hàng hoặc tra cứu bằng email và mã đặt chỗ. Không kèm link, vì Core và Notification chưa có biến địa chỉ web. Schema đặt cạnh `packages/backend/src/booking-emails.ts`.
