# Quy ước viết test

Mỗi app có bộ test riêng.

## Vị trí

Đặt `test/` cạnh `src/`. Trong `test/`, dùng cùng cấu trúc thư mục như trong `src/`.

```text
apps/api/
├── src/
│   ├── app.ts
│   └── modules/movies/movies.service.ts
└── test/
    ├── app.test.ts
    └── modules/movies/movies.service.test.ts
```

- Đặt file test ở vị trí tương ứng với file trong `src/`, đặt tên theo mẫu `<tên file>.test.ts`. Với React component thì dùng `.test.tsx`.
- Test API import code ứng dụng qua alias `@/`. Test package dùng đường dẫn tương đối như `../src/index`.
- Đặt dữ liệu test, setup, factory và mock trong `test/`.
- Để code của app trong `src/`. Giữ các file test ngoài bản build và Docker image.

## Công cụ

| Ứng dụng | Công cụ |
| --- | --- |
| `api`, `payment`, `notification` | Vitest và Supertest |
| `web` | Vitest, React Testing Library và jsdom |

Chạy `npm test` trong thư mục app. Dùng `npm test -- --watch` khi đang viết test.

Mỗi backend có một test `GET /health` trong `test/app.test.ts`. Supertest import Express app trực tiếp, nên không cần chạy `npm run dev` hay khởi động Postgres. Web có test render trong `test/App.test.tsx`. Cấu hình Vitest của web nằm trong `vite.config.ts` và nạp `test/setup.ts` cho jsdom và các matcher của Testing Library.

CI chạy `lint`, `typecheck`, `test` và `build` cho những app có thay đổi liên quan.

## Test quyền và rate limit

- API dùng `bearer(role, userId?)` trong `apps/api/test/helpers.ts` để tạo header `Authorization` với access token ký bằng cấu hình test. Test có thể gọi route bảo vệ khi luồng đăng nhập chưa có.
- `useTestDb()` trong `apps/api/test/database.ts` dùng Postgres qua `TEST_DATABASE_URL`. Mỗi file tạo và dọn một schema riêng.
- `test/auth/routes.test.ts` dùng Postgres để kiểm đăng nhập, rotation, replay khi refresh đồng thời và thu hồi phiên. Test refresh và logout gửi header `Origin`. `test/rate-limit.test.ts` kiểm hai app dùng cùng bộ đếm Redis bằng body thiếu mật khẩu hoặc request refresh thiếu cookie, nên không cần Postgres.
- Test bộ đếm Redis của backend dùng `TEST_REDIS_URL` (mặc định `redis://localhost:6379`). Test tạo prefix riêng và xóa key sau khi chạy. Khởi động Postgres và Redis local bằng `npm run docker:infra`. CI đã có cả hai service.
