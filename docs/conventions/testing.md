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
- Trong file test, dùng đường dẫn tương đối để import code từ `src/`. Với các app Node, ghi đuôi `.js`, ví dụ `../src/app.js`.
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
