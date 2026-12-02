# OpenAPI

Spec OpenAPI 3.1 là hợp đồng giữa backend và web. Các schema response chung nằm trong `@repo/contracts`. API gắn tên OpenAPI và mã lỗi của dịch vụ trước khi sinh spec. Web dùng schema chung để đọc nội dung lỗi và dùng Orval để sinh client theo từng endpoint.

```text
apps/api/src/modules/*/*.schemas.ts (zod)
  └─ npm run openapi:generate ─▶ apps/api/openapi.json (commit)
                                    └─ npm run api:generate (web) ─▶ apps/web/src/api/generated/ (không commit)
```

## Backend

- Mỗi module có `<module>.schemas.ts` cho schema zod và `<module>.openapi.ts` export hàm `register<Module>OpenApi(registry)` để đăng ký endpoint. Thêm module mới thì gọi hàm này trong `registerModulesOpenApi` (`src/modules/openapi.ts`). Mỗi lần sinh spec dùng một registry mới (`createRegistry()`), nên gọi nhiều lần không bị đăng ký trùng.
- Import `z` từ `src/openapi/zod.ts` để dùng được `.openapi(...)`. Mô tả trong spec và thông báo lỗi viết tiếng Anh như mọi phần code khác.
- Endpoint công khai khai báo `security: publicAccess`. Endpoint cần đăng nhập khai báo `security: [{ bearerAuth: [] }]`.
- Sau khi sửa schema hoặc endpoint, chạy `npm run openapi:generate` rồi commit `openapi.json`. CI sinh lại file này và báo lỗi nếu có khác biệt.
- `npm run openapi:lint` kiểm tra spec bằng Redocly.
- Khi chạy, Swagger UI ở `/docs` và spec ở `/docs/openapi.json`.

## Web

- `orval.config.ts` đọc `../api/openapi.json` và sinh schema zod cùng hook TanStack Query vào `src/api/generated/`.
- `dev`, `build`, `typecheck` và `test` tự chạy `npm run api:generate` trước, nên không cần commit code sinh ra.
- Khi backend đổi spec, chỉ cần pull về rồi chạy lại lệnh đang dùng.
