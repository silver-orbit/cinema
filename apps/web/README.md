# Web

SPA React 19 cho khách, nhân viên và quản trị. Mở [localhost:5173](http://localhost:5173). Vite chuyển request `/api` tới API ở cổng `3000`.

## Chạy local

Sau khi [cài đặt từ gốc repo](../../docs/infra/local-development.md), chạy `npm run dev` trong `apps/web`. Chỉ đặt thông tin công khai trong [`VITE_*`](.env.example). Đăng nhập Google dùng cùng Client ID với API.

## Cấu trúc

| Đường dẫn | Dùng khi |
| --- | --- |
| [routes.tsx](src/routes.tsx), [layouts](src/layouts) | Thêm màn hình, điều hướng và guard |
| [features](src/features) | Viết nghiệp vụ. Xem [mẫu trang admin](../../docs/feature/guide.md#thêm-trang-quản-trị) và [phiên đăng nhập](../../docs/feature/auth.md#phiên-đăng-nhập-trên-web) |
| [api](src/api) | Gọi API, quản lý cache và ánh xạ lỗi |
| [components](src/components), [index.css](src/index.css) | Dùng component chung và token giao diện. Xem [demo UI](http://localhost:5173/dev/ui) khi chạy dev |

Alias `@/` trỏ tới `src/`. Orval tự sinh `src/api/generated/` từ [OpenAPI](../api/openapi.json) trước khi chạy dev, build, typecheck và test. Dùng `npm run api:generate` để sinh lại thủ công. Không sửa hoặc commit thư mục sinh tự động.

## Kiểm tra

Chạy `npm test` cho Vitest và React Testing Library, `npm run lint` và `npm run typecheck` để kiểm tra mã. `npm run build` ghi kết quả vào `dist/`.
