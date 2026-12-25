# Hợp đồng API

Quy ước chung cho mọi endpoint của `api`, `payment` và `notification`. Spec chi tiết từng endpoint nằm trong OpenAPI. Xem cách sinh spec trong [OpenAPI](openapi.md).

## Đường dẫn và đặt tên

- Endpoint nghiệp vụ nằm dưới `/api/v1`. `/health` và `/docs` nằm ngoài prefix. Trong OpenAPI, `servers` là `/api/v1` và các path không lặp lại prefix (`/admin/users`).
- Tên tài nguyên là danh từ số nhiều, viết thường, nối bằng dấu gạch ngang: `/api/v1/admin/movies`, `/api/v1/catalog/showtimes/{id}/seats`.
- Trường JSON dùng `camelCase`. Bảng và cột trong Postgres dùng `snake_case`.
- ID là UUID dạng chuỗi.
- Thời gian là chuỗi ISO 8601 có múi giờ, ví dụ `2026-12-20T12:30:00.000Z`. Web tự đổi sang giờ Asia/Ho_Chi_Minh khi hiển thị.
- Tiền là số nguyên, đơn vị đồng (VND).

### Chọn prefix theo bên gọi

Các path trong bảng tính từ `/api/v1`. Ví dụ, Web gọi `GET /api/v1/admin/showtimes` để quản lý lịch và `GET /api/v1/catalog/showtimes` để khách tìm suất.

| Prefix | Mục đích | Ví dụ |
| --- | --- | --- |
| `/auth` | Xác thực và quản lý đăng nhập | `POST /auth/login` |
| `/catalog` | Tra cứu công khai | `GET /catalog/movies` |
| `/me` | Dữ liệu của tài khoản đang đăng nhập | `GET /me/sessions` |
| `/orders` | Đặt vé cho guest và customer | `POST /orders/:id/payment` |
| `/ai` | Hỏi trợ lý AI, cần đăng nhập | `POST /ai/chat` |
| `/admin` | Quản trị và vận hành rạp theo quyền, gồm soát vé, quầy và hoàn tiền | `GET /admin/showtimes/:id/prices` |
| `/internal` | Giao tiếp giữa các dịch vụ | Core gọi Payment qua `POST /internal/payments`, Notification qua `POST /internal/emails` và AI qua `POST /internal/chat` |
| `/mock` | Giả lập thanh toán ở development và test | `GET /mock/payments/:id` |

Không dùng prefix `/staff` cho API. Trang web `/staff` gọi các API `/admin` mà vai trò được phép. Mỗi endpoint vẫn kiểm tra quyền và phạm vi dữ liệu riêng. Staff và manager đọc lịch của rạp được gán qua `/admin/showtimes`. Manager còn có quyền quản lý suất. Các dịch vụ xác thực bên gọi ngay cả khi URL có `/internal`. Web chỉ gọi Core cho nghiệp vụ và mở link thanh toán do Core trả về.

Webhook của nhà cung cấp dùng `/webhooks` tại root của dịch vụ nhận. Ví dụ, URL dự kiến của PayOS là `POST /webhooks/payos` trên Payment, ngoài `/api/v1`. Payment sẽ gửi callback tới `POST /api/v1/internal/payment-events` của Core. Theo chiều ngược lại, Core sẽ đọc lịch sử qua `GET /api/v1/internal/payments` và `GET /api/v1/internal/payment-events` của Payment. Chỉ công bố trong OpenAPI khi đã có handler.

## Response thành công

Mọi response có envelope chung: `success`, `message`, `timestamp`. Riêng `/health` và `/docs` trả dữ liệu thô.

Một đối tượng (`SuccessResponse<T>`):

```json
{
  "success": true,
  "data": { "id": "…", "name": "Hành động" },
  "message": "OK",
  "timestamp": "2026-12-20T12:30:00.000Z"
}
```

Danh sách có phân trang (`PaginatedResponse<T>`):

```json
{
  "success": true,
  "data": [{ "id": "…" }],
  "meta": { "total": 42, "page": 1, "limit": 20, "totalPages": 3, "hasNextPage": true, "hasPreviousPage": false },
  "message": "OK",
  "timestamp": "2026-12-20T12:30:00.000Z"
}
```

Lệnh tạo trả `201`. Lệnh không có nội dung trả về dùng `204`.

Trong code:

| File | Nội dung |
| --- | --- |
| [`@repo/contracts`](../../packages/contracts/README.md) | `SuccessResponse.of(data)`, `PaginatedResponse.of(page)`, `Page<T>`, `ErrorResponse` và schema Zod dùng chung. Web dùng schema này để đọc nội dung lỗi |
| `src/common/responses/` của API | Schema OpenAPI cho response thành công, phân trang và lỗi |
| `src/common/requests/page.query.ts` | `pageQuerySchema`, kiểu `Page<T>`, `toOffset()` |
| `src/common/requests/sort.query.ts` | `sortQuerySchema(fields, fallback)` và `toOrderBy(sort, columns)` |
| `src/common/requests/id.params.ts` | `idParamsSchema` cho `/:id` |

## Phân trang, sắp xếp, lọc

| Query | Ý nghĩa | Mặc định |
| --- | --- | --- |
| `page` | Trang, bắt đầu từ 1 | `1` |
| `limit` | Số phần tử mỗi trang, tối đa 100 | `20` |
| `sort` | `field:asc` hoặc `field:desc` (bắt buộc ghi chiều), lặp lại để sắp theo nhiều trường theo thứ tự, ví dụ `?sort=releaseDate:desc&sort=title:asc` | Theo từng endpoint |
| `q` | Từ khóa tìm kiếm | |

Mỗi endpoint khai báo danh sách trường được phép sắp xếp (spec liệt kê thành `enum`) và lọc. Giá trị nằm ngoài danh sách trả `400`.

## Response lỗi

```json
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION",
  "errors": [{ "field": "email", "message": "Invalid email address", "code": "invalid_format" }],
  "timestamp": "2026-12-20T12:30:00.000Z",
  "requestId": "9b2f…"
}
```

- `code` là mã cố định để client xử lý. Spec công bố toàn bộ mã thành enum `ErrorCode`.
- `message` là câu tiếng Anh cho lập trình viên và log. Giao diện dùng `code` để chọn thông báo phù hợp với thao tác.
- `errors` chỉ có khi lỗi gắn với từng trường. `field` nối các cấp bằng dấu chấm, ví dụ `items.0.quantity`.
- `requestId` trùng với header `x-request-id` của response.
- Lỗi `500` chỉ trả `INTERNAL` và một câu chung, không kèm stack trace hay thông điệp của Postgres.
- `429` và `503` có thể kèm header `Retry-After`.

### Exception trong code

Code nghiệp vụ không tự trả status mà ném exception kế thừa `AppException` từ [`@repo/backend`](../../packages/backend/README.md#exception). Error handler đổi mã lỗi sang status theo bảng `ERROR_CODE_HTTP_STATUS`, đổi lỗi zod thành `VALIDATION`, lỗi body thành `BAD_REQUEST` hoặc `PAYLOAD_TOO_LARGE`, và mọi lỗi còn lại thành `INTERNAL`.

- Mã chung (`COMMON_ERROR_CODE`) không có tiền tố và có sẵn exception: `ValidationException`, `UnauthorizedException`, `ForbiddenException`, `ResourceNotFoundException`, `ConflictException`, `TooManyRequestsException`…
- Mỗi module có file `<module>.errors.ts` khai báo mã dạng `MODULE.CODE` (ví dụ `GENRE.NOT_FOUND`) và exception tương ứng (`GenreNotFoundException`). Đặt mapping status của module cạnh khai báo mã lỗi. `src/common/errors/http-status.ts` gom các mapping để error handler và OpenAPI cùng dùng. TypeScript kiểm tra mỗi mã đã có status.

## Mã lỗi chung

| Status | `code` | Khi nào |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Request sai cú pháp, ví dụ body không phải JSON |
| 400 | `VALIDATION` | Body, query hoặc params sai schema |
| 401 | `UNAUTHORIZED` | Thiếu token, token sai hoặc hết hạn |
| 403 | `FORBIDDEN` | Đã đăng nhập nhưng không có quyền, hoặc `Origin` không được phép |
| 404 | `NOT_FOUND` | Không có route hoặc tài nguyên, kể cả tài nguyên của người khác |
| 408 | `TIMEOUT` | Xử lý quá thời gian |
| 409 | `CONFLICT` | Trùng dữ liệu hoặc xung đột trạng thái |
| 413 | `PAYLOAD_TOO_LARGE` | Body vượt giới hạn |
| 422 | `UNPROCESSABLE_ENTITY` | Dữ liệu đúng schema nhưng vi phạm quy tắc nghiệp vụ |
| 429 | `TOO_MANY_REQUESTS` | Vượt giới hạn số request |
| 500 | `INTERNAL` | Lỗi chưa xử lý |
| 501 | `NOT_IMPLEMENTED` | Chức năng chưa hỗ trợ |
| 503 | `SERVICE_UNAVAILABLE` | Dịch vụ phụ thuộc không phản hồi |
| 504 | `GATEWAY_TIMEOUT` | Dịch vụ phụ thuộc phản hồi quá chậm |

## Header

| Header | Hướng | Ý nghĩa |
| --- | --- | --- |
| `x-request-id` | Vào và ra | Service nhận giá trị từ request đến, không có thì tự tạo. Service gắn giá trị này vào log, trả lại trong response và chuyển tiếp khi gọi service khác |
| `Authorization: Bearer <token>` | Vào | Access token của người dùng |
| `RateLimit-*` | Ra | Thông tin giới hạn request |

Với origin được phép, CORS công bố `x-request-id` trong `Access-Control-Expose-Headers` để web đọc được header từ JavaScript.

`authenticate` đặt `Cache-Control: no-store` ngay khi xử lý route cần xác thực, kể cả khi trả 401 hoặc 403. Route có thể đặt `noStore` trong `before` khi cần áp dụng header trước các bước khác của route.

## Gọi giữa các dịch vụ

| Luồng | Xác thực |
| --- | --- |
| `api → payment` | Token Ed25519, `aud=payment`, `payments:create` cho link, `payments:read` cho lịch sử. `payments:cancel` để hủy link (#270) và `reconciliations:close` để đóng hồ sơ (#275) chưa có endpoint |
| `payment → api` | [Callback dự kiến](../feature/ticket-delivery.md) dùng API key và HMAC-SHA256. Từ chối nếu lệch quá 5 phút. Sự kiện trùng cùng nội dung trả lại ACK đã lưu |
| `api → notification` | `Authorization: Bearer <token Ed25519>` có `aud=notification`, `scope`, hạn 60 giây |

Mỗi cặp dịch vụ dùng một secret riêng, đặt trong env.
