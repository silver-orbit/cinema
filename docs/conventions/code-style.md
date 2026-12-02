# Quy ước viết code

Format do Prettier lo, lỗi thường gặp do ESLint bắt. File này ghi những quy ước công cụ chưa tự kiểm tra hết.

## Tên file

- Tên file viết `kebab-case`: `page-loading.tsx`, `query-client.ts`.
- Trong một module backend, đặt tên file theo vai trò, có tiền tố là tên module:

| File | Chứa |
| --- | --- |
| `users.routes.ts` | Router Express, gắn middleware và controller |
| `users.controller.ts` | Đọc request, gọi service, trả response |
| `users.service.ts` | Nghiệp vụ |
| `users.repository.ts` | Truy vấn database (chỉ repository gọi Knex) |
| `users.schemas.ts` | Schema zod cho request và response |
| `users.errors.ts` | Lỗi nghiệp vụ của module |
| `users.openapi.ts` | Đăng ký đường dẫn của module vào OpenAPI |

Xem module `apps/api/src/modules/users/` làm mẫu.

## `index.ts` chỉ để re-export

`index.ts` của một thư mục chỉ chứa `export … from '…'` hoặc `export * from '…'`. Hằng số, hàm và component đặt trong file riêng rồi re-export:

```ts
// config/index.ts
export { SERVICE_NAME, DB_SCHEMA } from './constants';
export { loadEnv, type Env } from './env';
```

Nhờ vậy, nhìn tên file là biết code nằm ở đâu, và import từ thư mục không kéo theo side effect. ESLint báo lỗi `no-restricted-syntax` khi `index.ts` có code khác.

## Import

- Trong app, import code của app qua alias `@/` (trỏ tới `src/`) thay cho đường dẫn `../`: `import { loadEnv } from '@/config'`. File cùng thư mục import bằng `./`. Package trong `packages/` không có alias nên dùng đường dẫn tương đối.
- Không ghi đuôi file (`.ts`, `.js`) trong import.
- Code dùng chung giữa các app import từ package: `@repo/backend`, `@repo/contracts`.

## README cho app và package

Mỗi thư mục trong `apps/` và `packages/` phải có `README.md`. Thêm app hoặc package mới thì viết README trong cùng PR.

- **App:** mô tả ngắn vai trò, lệnh hay dùng, cấu trúc thư mục, endpoint hoặc màn hình chính. Hướng dẫn chung của repo (chạy local, Docker, CI) để ở `docs/` và chỉ link tới.
- **Package:** README là tài liệu đầy đủ của package, người dùng package chỉ cần đọc file này. Ghi rõ package dùng để làm gì, cách khai báo dependency, từng export kèm ví dụ dùng, hành vi khi lỗi, quy tắc phụ thuộc và cách kiểm tra. Không tách nội dung của package sang `docs/`; tài liệu ở `docs/` chỉ link tới README của package.
- Đổi API của package (thêm, đổi, bỏ export hoặc hành vi) thì sửa README trong cùng PR.

