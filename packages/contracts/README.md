# @repo/contracts

Hình dạng response JSON mà mọi backend trả về và web đọc: class để dựng response và schema zod tương ứng. Đây là chỗ duy nhất định nghĩa envelope, nên backend và web không lệch nhau. Quy tắc của hợp đồng API (status, phân trang, mã lỗi) xem [hợp đồng API](../../docs/architecture/api-contract.md).

Package xuất thẳng mã TypeScript (`src/`), không có bước build. Chỉ phụ thuộc `zod`.

## Dùng

Thêm vào `package.json` của app (backend hoặc web):

```json
{ "dependencies": { "@repo/contracts": "*", "zod": "^4.6.7" } }
```

| Export | Loại | Dùng để |
| --- | --- | --- |
| `SuccessResponse.of(data, message?)` | Class | Response một đối tượng: `{ success: true, data, message, timestamp }` |
| `PaginatedResponse.of(page, message?)` | Class | Response danh sách: `data` là mảng, kèm `meta` phân trang |
| `Page<T>` | Kiểu | Repository trả về `{ items, page, limit, total }`, `PaginatedResponse.of` đổi thành `data` và `meta` |
| `PaginationMeta` | Class | `total`, `page`, `limit`, `totalPages`, `hasNextPage`, `hasPreviousPage` (tự tính) |
| `ErrorResponse` | Class | Response lỗi. Error handler của `@repo/backend` dựng, code nghiệp vụ không tự tạo |
| `ErrorDetail` | Kiểu | Lỗi gồm `field`, `message`, `code` và `resourceId` tùy chọn khi client được phép biết UUID liên quan |
| `successResponseSchema(data)` | Schema | Envelope thành công với schema của `data` |
| `paginatedResponseSchema(item)` | Schema | Envelope danh sách với schema của một phần tử |
| `paginationMetaSchema` | Schema | `meta` của danh sách |
| `errorResponseSchema`, `errorDetailSchema` | Schema | Response lỗi và lỗi theo trường |
| `ErrorDetail` | Kiểu | Chi tiết lỗi theo trường, suy ra từ `errorDetailSchema` |
| `COMMON_ERROR_CODE`, `CommonErrorCode` | Hằng, kiểu | Mã lỗi chung. Backend dùng cho exception, web dùng để chọn thông báo |
| `REQUEST_ID_HEADER` | Hằng | Tên header `x-request-id` dùng để trả lại, chuyển tiếp và đọc request ID |
| `passwordSchema` | Schema | Mật khẩu mới dài 8–72 byte UTF-8. Web và API dùng chung |
| `DIMENSIONS`, `Dimension` | Hằng, kiểu | Định dạng phim 2D hoặc 3D |
| `EXPERIENCES`, `Experience` | Hằng, kiểu | Trải nghiệm chiếu của phòng, phiên bản phim và bảng giá |
| `MOVIE_GENRES`, `MovieGenre` | Hằng, kiểu | Tên thể loại dùng trong form phim và bộ lọc |
| `WEEKDAYS`, `Weekday` | Hằng, kiểu | Thứ ISO từ 1 (thứ Hai) đến 7 (Chủ nhật) theo ngày kinh doanh |

### Catalog

| Export | Dùng cho sơ đồ phòng |
| --- | --- |
| `MAX_GRID_ROWS`, `MAX_GRID_COLS` | 30 hàng và 50 cột, tọa độ tính từ 0 |
| `MAX_LAYOUT_SEATS` | Số ghế tối đa bằng tích hai giới hạn lưới (1.500) |
| `seatTypeCodeSchema` | Zod trim và chuyển mã loại ghế sang chữ hoa rồi kiểm tra tối đa 32 ký tự, ví dụ `" couple "` thành `"COUPLE"` |

API và web import các [danh sách catalog](src/catalog/) từ `@repo/contracts`. API dùng `z.enum(DIMENSIONS)` hoặc `z.array(z.enum(MOVIE_GENRES))` trong DTO. Web dùng các mảng để dựng lựa chọn trên form. Orval sinh kiểu request và response từ OpenAPI.

```ts
import { EXPERIENCES, WEEKDAYS, type Dimension } from '@repo/contracts';

const dimension: Dimension = '3D';
const experienceOptions = EXPERIENCES.map((value) => ({ value, label: value }));
const weekend = WEEKDAYS.filter((day) => day >= 6);
```

Khi thay đổi danh sách, kiểm tra các ràng buộc PostgreSQL tương ứng. Migration giữ giá trị cố định tại thời điểm tạo để chạy lại được trên dữ liệu cũ.

### Quyền quản trị và vận hành

BE và FE dùng chung `ROLES`, `isCinemaRole(role)`, `PERMISSIONS`, `ROLE_PERMISSIONS` và `can(role, permission)`. Ví dụ `can(role, 'showtimes:manage')` cho phép manager và admin. Manager chỉ thao tác tại rạp của mình. API kiểm tra lại [phiên và phạm vi rạp](../../docs/feature/auth.md#vai-trò-và-quyền) cho từng request có permission.

### Backend: trả response

```ts
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';

res.json(SuccessResponse.of(user));
res.json(PaginatedResponse.of(await service.list(query))); // service trả Page<User>
```

```json
{
  "success": true,
  "data": [{ "id": "…" }],
  "meta": {
    "total": 41,
    "page": 2,
    "limit": 20,
    "totalPages": 3,
    "hasNextPage": true,
    "hasPreviousPage": true
  },
  "message": "OK",
  "timestamp": "2026-12-20T12:30:00.000Z"
}
```

Lỗi không trả bằng tay: ném exception của `@repo/backend`, error handler dựng `ErrorResponse`.

### Backend: kiểm tra response của dịch vụ khác

`createServiceClient` của `@repo/backend` dùng `successResponseSchema` và `errorResponseSchema` để kiểm tra envelope trước khi trả `data`.

### API: sinh OpenAPI

Schema ở đây không gắn tên OpenAPI. API bọc lại trong `src/common/responses/` để thêm `.openapi(name)` trước khi đăng ký vào spec, ví dụ:

```ts
import { successResponseSchema as responseSchema } from '@repo/contracts';

export function successResponseSchema(data: z.ZodType, name: string) {
  return z.object(responseSchema(data).shape).openapi(name);
}
```

### Vai trò và quyền

```ts
import { can } from '@repo/contracts';

can('admin', 'users:read'); // true
can('manager', 'users:read'); // false
```

- `api`: route khai báo `access: 'users:read'`, middleware `authorize` gọi `can` với vai trò trong access token.
- Web: dùng `can(session.role, …)` để ẩn menu, nút và chặn route. Server vẫn luôn kiểm.
- Xem cách gán quyền và thiết kế phạm vi rạp, route hồ sơ trong [Auth](../../docs/feature/auth.md#vai-trò-và-quyền).

### Web: đọc lỗi

```ts
import { errorResponseSchema, type ErrorDetail } from '@repo/contracts';

const parsed = errorResponseSchema.safeParse(await res.json());
if (parsed.success) showError(parsed.data.code, parsed.data.errors);
```

Kiểu của dữ liệu nghiệp vụ (phim, suất chiếu…) không nằm ở đây. Web lấy từ client Orval sinh từ `apps/api/openapi.json`.

## Quy tắc

- Chạy được cả trên trình duyệt lẫn Node: không dùng API riêng của Node (`fs`, `process`, `Buffer`…), không thêm dependency ngoài `zod`.
- Không import `@repo/backend` hay code trong `apps/`. Chiều ngược lại (`@repo/backend` import package này) được phép.
- Chỉ chứa thứ mà ít nhất hai app dùng chung. Schema riêng của một endpoint để trong app.
- Đổi hình dạng envelope là đổi hợp đồng API: cập nhật [hợp đồng API](../../docs/architecture/api-contract.md), chạy `npm run openapi:generate` ở `apps/api` và kiểm tra web.
- Sửa package này thì CI kiểm tra lại cả bốn app.

## Kiểm tra

Trong thư mục package: `npm run typecheck`, `npm test` (Vitest).

Danh mục bắp nước dùng chung `CONCESSION_TYPES` và `ConcessionType` cho đồ ăn (`food`), đồ uống (`drink`) và combo (`combo`).

### Đơn hàng

`MAX_ORDER_TOTAL_VND` là trần 10.000.000đ cho Web và Core khi lập hóa đơn hoặc xác nhận lại giá. Schema đọc lịch sử vẫn chấp nhận đơn cũ vượt trần.

Với đơn online mới, `paymentExpiresAt` là hạn mở checkout. Trong hai phút chờ sau đó, Web ẩn thao tác thanh toán và đọc lại trạng thái đến `expiresAt`. Đơn cũ có thể chỉ có một phút chờ.

`orderPaymentSchema` có thể trả thêm `checkoutExpiresAt` khi link hết hạn sớm. Web kiểm tra cả mốc này và `paymentExpiresAt` trước khi mở link. Hạn giữ ghế vẫn lấy từ `expiresAt` của hóa đơn.

[Schema checkout](src/orders.ts) dùng chung cho web và API. `createOrderSchema` nhận suất, danh sách ghế, bắp nước và liên hệ. `editOrderSchema` nhận phiên bản và toàn bộ lựa chọn hiện tại, có thể bỏ qua liên hệ để giữ thông tin đã lưu. Danh sách ghế tối đa `MAX_ORDER_SEATS` đơn vị, không lặp ID. Cả tạo và sửa đơn dùng `countPortions(concessions)` để kiểm tra tổng số phần không vượt `MAX_ORDER_PORTIONS` (20), độc lập với số ghế. Mỗi combo tính một phần. `orderReceiptSchema` và kiểu `OrderReceipt` mô tả kết quả tạo đơn. Email được trim và chuyển thành chữ thường. `checkoutSchema` mô tả phần data của hóa đơn, trạng thái thuộc `ORDER_STATUSES`. Dùng `CreateOrder`, `EditOrder`, `Checkout` và `OrderStatus` để kiểm kiểu. Xem [vòng đời và ví dụ](../../docs/feature/orders.md) trước khi nối endpoint.

### Hủy vé và hoàn tiền

[Schema hoàn tiền](src/refunds.ts) dùng cho [luồng hủy vé và hoàn tiền](../../docs/feature/cancellation-refund.md).

- `BANKS` là danh sách ngân hàng nhận chuyển khoản, mỗi dòng có `bin` và `name`. Dùng cho ô chọn ngân hàng trên Web. Danh sách có cả ví MoMo, khi đó số tài khoản là số điện thoại của ví.
- `bankAccountSchema` bỏ khoảng trắng trong số tài khoản, đổi số và tên sang chữ hoa. `requestRefundSchema` gồm `version` và `account`, không nhận số tiền.
- `cancellationPolicySchema` nằm trên hóa đơn trước khi trả tiền. `cancellationSchema` nằm trong chi tiết đơn, `reason` thuộc `CANCELLATION_BLOCKS`. Web hiển thị số server trả, không tự tính hạn hay số tiền.
- `refundViewSchema` là yêu cầu hoàn mà khách được xem, số tài khoản đã che bằng `maskAccountNumber`. Trạng thái thuộc `REFUND_STATUSES`, nguồn thuộc `REFUND_SOURCES`.

### Vé và tra cứu đơn

[Schema vé](src/tickets.ts) dùng cho [contract nhận vé](../../docs/feature/ticket-delivery.md). GET checkout trả thêm `ticketAccessSchema`. Chỉ hiển thị vé tại `#tickets` khi có `view_tickets`.

- `ticketSchema` kiểm tra sức chứa, mã 16 ký tự và QR cùng vé. Mỗi ghế có một vé, kể cả ghế đôi hoặc ba. `orderTicketsSchema` là bộ vé ở kết quả checkout. `ticketAccessSchema` cho biết thời điểm phát và các thao tác được phép.
- `bookingLookupSchema` chuẩn hóa email và mã đặt chỗ tùy chọn. `verifyBookingLookupSchema` nhận email và OTP sáu chữ số.
- `bookingSummarySchema` dùng cho danh sách không QR. `bookingDetailSchema` dùng sau khi kiểm quyền. `resendTicketsHeadersSchema` và `ticketEmailReceiptSchema` mô tả khóa retry và biên nhận gửi lại.
