# OpenAPI

Spec OpenAPI 3.1 là hợp đồng giữa backend và web. Các schema response chung nằm trong `@repo/contracts`. API gắn tên OpenAPI và mã lỗi của dịch vụ trước khi sinh spec. Web dùng schema chung để đọc nội dung lỗi và dùng Orval để sinh client theo từng endpoint.

```mermaid
flowchart LR
  Routes["Route và schema Zod của API"] -->|"npm run openapi:generate"| Spec["apps/api/openapi.json"]
  Spec -->|"npm run api:generate"| Web["apps/web/src/api/generated/"]
```

## Backend

- Mỗi endpoint khai báo một lần trong `<module>.routes.ts` bằng `route({...})` (`src/common/http/`). Từ khai báo đó, `mountRoutes` dựng [route Express](backend.md#một-request-đi-qua-đâu) và `registerRoutes` sinh path OpenAPI, nên route và spec không lệch nhau. Schema zod của request và response nằm ở `<module>.dto.ts`.
- `registerRoutes` tự thêm `security` và các response lỗi suy ra được: 400 khi có schema đầu vào, 413 khi có body JSON, 401 khi không `public`, 403 khi cần quyền, 429 cho mọi route (rate limit chung), cùng 500 cho lỗi nội bộ. Lỗi khác (404, 409…) khai báo trong `errors` của route.
- `npm run openapi:generate` dùng chung `composeApi` với app. Khi sinh spec, handler không chạy. Generator dùng Knex lazy, cấu hình JWT fixture và bộ đếm trong bộ nhớ. Lệnh chạy độc lập với Postgres, Redis và cấu hình runtime.
- Khai báo sai thì app báo lỗi ngay khi khởi động (và khi sinh spec): `defineRoutes` kiểm cú pháp path, route 204 có schema body (hoặc route khác thiếu), tham số trên path không khớp schema `params`; `checkRouteGroups` kiểm trùng route (cùng method và path, bất kể tên tham số) và trùng `operationId` trên toàn API.
- Import `z` từ `src/openapi/zod.ts` để dùng được `.openapi(...)`. Mô tả trong spec và thông báo lỗi viết tiếng Anh như mọi phần code khác.
- `access` của route quyết định `security`: `public` không cần token; `optional` là `[{}, { bearerAuth: [] }]` (có hoặc không token); `authenticated` hoặc một quyền (`users:read`) cần `bearerAuth`.
- `request.cookies` mô tả cookie đầu vào. Route khai báo `cookieAuth: 'required'` hoặc `'optional'` để dùng scheme `refreshCookie`. Refresh yêu cầu cookie, logout chấp nhận cả trường hợp thiếu cookie. Logout-all dùng `bearerAuth` và có tham số cookie tùy chọn.
- Login, refresh và logout khai báo `Set-Cookie` trong `responseHeaders`. Logout-all có thể trả header này khi cookie thuộc người gọi. JSON response của login và refresh chỉ chứa access token và thông tin về hạn token.
- Sau khi sửa schema hoặc endpoint, chạy `npm run openapi:generate` rồi commit `openapi.json`. CI sinh lại file này và báo lỗi nếu có khác biệt.
- `npm run openapi:lint` kiểm tra spec bằng Redocly.
- Khi chạy, Swagger UI ở `/docs` và spec ở `/docs/openapi.json`. Dùng `operationId` để tìm endpoint trong [spec lưu trong repo](../../apps/api/openapi.json).

## Web

- `orval.config.ts` đọc `../api/openapi.json` và sinh schema zod cùng hook TanStack Query vào `src/api/generated/`.
- `dev`, `build`, `typecheck` và `test` tự chạy `npm run api:generate` trước, nên không cần commit code sinh ra.
- Khi backend đổi spec, chỉ cần pull về rồi chạy lại lệnh đang dùng.

## Payment và Notification

[Payment](../../apps/payment/openapi.json) và [Notification](../../apps/notification/openapi.json) có spec OpenAPI 3.1 riêng. Mỗi khai báo route dùng chung cho Express và generator, gồm method, path, scope của service token, schema và status. Spec Payment ghi rõ các endpoint mock chỉ dùng cho development. Orval chỉ đọc spec Core. Giữ `servers.url` là `/api/v1` cho cả ba spec. Khai báo [prefix theo bên gọi](api-contract.md#chọn-prefix-theo-bên-gọi) trong path của từng nhóm route để mock và endpoint nội bộ có thể dùng chung base. Khi Core có endpoint nội bộ, lọc các operation đó khỏi cả hai đầu ra React Query và Zod của Web.

Chạy `npm run openapi:generate` và `npm run openapi:lint` trong app tương ứng, không cần kết nối DB hoặc credential. Ở gốc, `npm run openapi:check` sinh lại và so sánh các spec với Git. CI kiểm tra từng app liên quan.
