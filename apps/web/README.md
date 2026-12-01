# web

SPA dành cho khách hàng, nhân viên, quản lý và quản trị viên, viết bằng React 19, Vite, TypeScript và Tailwind.

Vite mặc định chạy trên cổng `5173` và chuyển request `/api` sang `http://localhost:3000`. Xem [`.env.example`](.env.example) để cấu hình các biến `VITE_*`. Trình duyệt đọc được các biến này, nên chỉ dùng cho thông tin công khai.

## Chạy ứng dụng

```bash
npm ci                     # Chạy từ gốc repo
npm run dev -w apps/web
npm run build -w apps/web  # Build vào apps/web/dist/
```

Dùng `npm run lint` để chạy ESLint, `npm run typecheck` để kiểm tra kiểu và `npm test` để chạy test bằng Vitest và React Testing Library. Import dùng alias `@/` (trỏ tới `src/`).

## Cấu trúc

- `src/routes.ts`: route object của React Router (data router). Layout nạp ngay, trang nạp lazy nên mỗi trang là một chunk riêng.
- `src/layouts/`: khung cho khách hàng (`main`), đăng nhập/đăng ký (`auth`), quản trị (`admin`) và nhân viên (`staff`).
- `src/features/<tên>/`: màn hình và code nghiệp vụ theo tính năng.
- Route lỗi dùng `RouteError`; đường dẫn không tồn tại hiện trang 404. Guard theo vai trò thêm cùng module auth ở Sprint 1.
