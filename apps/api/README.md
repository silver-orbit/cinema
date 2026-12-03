# api

Dịch vụ chính: tài khoản, phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo. Express 5, TypeScript, ESM, Knex. Cổng mặc định `3000`. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Biến đặt trên Render xem [Deploy](../../docs/workflow/deploy.md#secret-và-biến).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` (`server.js`, `db/cli.js`, migration) |
| `npm run db:setup` | Tạo schema `api`, chạy migration và seed (`db:migrate`, `db:seed`, `db:rollback` chạy riêng từng bước) |
| `npm run openapi:generate` | Sinh `openapi.json` từ schema zod |
| `npm run openapi:lint` | Kiểm tra spec bằng Redocly |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cần chạy `npm run docker:infra` ở thư mục gốc trước để có Postgres và user `api`.

## Cấu trúc

```text
src/
  app.ts, server.ts   dựng app (middleware, router), listen và tắt êm
  config/             đọc và kiểm env bằng zod
  common/             mã lỗi của API, middleware auth, request schema và response schema OpenAPI
  db/                 cli.ts (migrate, rollback, seed, setup), migrations/, seeds/
  openapi/            zod mở rộng .openapi(), registry, sinh spec
  modules/<tên>/      routes → controller → service → repository, schemas (zod), openapi
```

Import dùng alias `@/` (trỏ tới `src/`) và không ghi đuôi file; trong cùng thư mục dùng `./`. HTTP middleware chung và logger nằm trong `@repo/backend`. Hàm kết nối Knex và phần thực thi lệnh database nằm trong `@repo/backend/database`. Response và schema dùng chung nằm trong `@repo/contracts`. Controller parse input bằng schema zod; lỗi zod được error handler đổi thành `400 VALIDATION` theo [hợp đồng API](../../docs/architecture/api-contract.md). Module `users` là module mẫu: route bị chặn bằng middleware `authenticate` tạm (luôn trả 401) cho tới khi có JWT ở Sprint 1.

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |
| GET | `/docs` | Swagger UI (`/docs/openapi.json` là spec) |
| GET | `/api/v1/users` | Danh sách người dùng (admin), có `q`, `role`, `status`, `page`, `limit`, `sort` |
| GET | `/api/v1/users/{id}` | Chi tiết người dùng (admin) |

## Bảng dữ liệu (schema `api`)

| Bảng | Mô tả |
| --- | --- |
| `users` | Tài khoản: email duy nhất, `password_hash`, vai trò `customer`/`staff`/`manager`/`admin`, trạng thái `active`/`locked` |

## Test

`npm test` chạy Vitest và Supertest. Các test hiện tại không cần Postgres vì Knex chỉ kết nối khi có truy vấn.
