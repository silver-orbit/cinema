# api

Dịch vụ chính: tài khoản, phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo. Express 5, TypeScript, ESM. Cổng mặc định `3000`. Biến môi trường xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động.

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

## Cấu trúc

```text
src/
  app.ts, server.ts   dựng app (middleware, router), listen và tắt êm
  config/             đọc và kiểm env bằng zod
  common/             mã lỗi của API, middleware auth
```

Import dùng alias `@/` (trỏ tới `src/`) và không ghi đuôi file; trong cùng thư mục dùng `./`. HTTP middleware chung (request id, logger, rate limit, error handler), exception và helper gọi dịch vụ khác nằm trong `@repo/backend`. Response dùng chung nằm trong `@repo/contracts`. Lỗi trả về theo [hợp đồng API](../../docs/architecture/api-contract.md).

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |

## Test

`npm test` chạy Vitest và Supertest.
