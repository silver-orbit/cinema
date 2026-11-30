# api

Dịch vụ chính: tài khoản, phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo. Express 5, TypeScript, ESM, Knex. Cổng mặc định `3000`. Biến môi trường xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động.

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` (`server.js`, `db/cli.js`, migration) |
| `npm run db:setup` | Tạo schema `api`, chạy migration và seed (`db:migrate`, `db:seed`, `db:rollback` chạy riêng từng bước) |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cần Postgres có schema và user `api` (mỗi dịch vụ một user, một schema).

## Cấu trúc

```text
src/
  app.ts, server.ts   dựng app (middleware, router), listen và tắt êm
  config/             đọc và kiểm env bằng zod
  common/             mã lỗi của API
  db/                 cli.ts (migrate, rollback, seed, setup), migrations/, seeds/
```

Import dùng alias `@/` (trỏ tới `src/`) và không ghi đuôi file; trong cùng thư mục dùng `./`. HTTP middleware chung (request id, logger, rate limit, error handler), exception và helper gọi dịch vụ khác nằm trong `@repo/backend`. Hàm kết nối Knex và phần thực thi lệnh database nằm trong `@repo/backend/database`; migration lưu tên không có đuôi file nên bản `.ts` (tsx) và `.js` (đã build) dùng chung lịch sử. Response dùng chung nằm trong `@repo/contracts`. Lỗi trả về theo [hợp đồng API](../../docs/architecture/api-contract.md).

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |

## Bảng dữ liệu (schema `api`)

| Bảng | Mô tả |
| --- | --- |
| `users` | Tài khoản: email duy nhất, `password_hash`, vai trò `customer`/`staff`/`manager`/`admin`, trạng thái `active`/`locked` |

## Test

`npm test` chạy Vitest và Supertest.
