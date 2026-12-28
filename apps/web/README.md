# Web

SPA React 19 cho khách, nhân viên và quản trị. Mở [localhost:5173](http://localhost:5173). Vite chuyển request `/api` và `/share` tới API ở cổng `3000`.

## Chạy local

Sau khi [cài đặt từ gốc repo](../../docs/infra/local-development.md), chạy `npm run dev` trong `apps/web`. Chỉ đặt thông tin công khai trong [`VITE_*`](.env.example). Đăng nhập Google dùng cùng Client ID với API.

## Cấu trúc

| Đường dẫn | Dùng khi |
| --- | --- |
| [routes.tsx](src/routes.tsx), [layouts](src/layouts) | Thêm màn hình, điều hướng và guard |
| [features](src/features) | Viết nghiệp vụ. Xem [mẫu trang admin](../../docs/feature/guide.md#thêm-trang-quản-trị), [phiên đăng nhập](../../docs/feature/auth.md#phiên-đăng-nhập-trên-web) và [state đặt vé](../../docs/feature/orders.md#state-đặt-vé-trên-web) |
| [api](src/api) | Gọi API, quản lý cache và ánh xạ lỗi |
| [components](src/components), [index.css](src/index.css) | Dùng component chung và token giao diện. Xem [demo UI](http://localhost:5173/dev/ui) khi chạy dev |

Alias `@/` trỏ tới `src/`. Orval tự sinh `src/api/generated/` từ [OpenAPI](../api/openapi.json) trước khi chạy dev, build, typecheck và test. Dùng `npm run api:generate` để sinh lại thủ công. Không sửa hoặc commit thư mục sinh tự động.

## Khu vực staff (`/staff`)

Khung làm việc của nhân viên dùng `StaffLayout` và danh sách đăng ký `staffModules` trong [staff-modules.ts](src/features/staff/staff-modules.ts). Mỗi route đều được guard theo `m.roles` bằng `RequireAuth`.

| Route | Quyền truy cập | Mô tả |
| --- | --- | --- |
| `/staff` | `staff`, `manager`, `admin` | Trang tổng quan, hiển thị các thẻ module theo vai trò |
| `/staff/counter` | `staff`, `manager`, `admin` | Trang chờ cho quầy in vé giấy và giao bắp nước (#227) |
| `/staff/check-in` | `staff`, `manager`, `admin` | Trang chờ cho soát vé QR (#228) |
| `/staff/showtimes` | `staff`, `manager`, `admin` | Danh sách suất chiếu `published` và `cancelled` theo ngày kinh doanh, giữ trang trên URL (`page`) |
| `/staff/showtimes/:id/attendance` | `staff`, `manager`, `admin` | Danh sách khách theo suất (dữ liệu fixture tạm). Tách riêng `page` (danh sách khách) và `showtimesPage` (trang danh sách suất khi quay lại) |

Phạm vi rạp: tài khoản `staff` và `manager` bị khóa theo rạp được gán (bỏ qua `?cinemaId=`); chưa có rạp sẽ hiện màn `NoCinemaAssigned`. Tài khoản `admin` chọn rạp làm việc qua `?cinemaId=`.

### Luồng bấm thử

1. Đăng nhập `demo-staff@cinema.local` / `demo12345`, mở `/staff` và kiểm tra tên rạp hiển thị trên header (cả desktop lẫn mobile).
2. Vào **Attendance** (`/staff/showtimes`), lọc ngày, chuyển sang trang 2 (nếu có > 10 suất), mở một suất để vào màn danh sách khách.
3. Thử lọc trạng thái, tìm theo ghế hoặc tên khách, bấm **Refresh** và chuyển trang; sau đó bấm link quay lại **Attendance** để kiểm tra URL giữ đúng `date` và `page` của danh sách suất.
4. Đăng nhập `demo-admin@cinema.local` / `demo12345`, vào `/staff/showtimes`, chọn rạp qua ô **Working cinema**, xác nhận URL giữ `cinemaId` khi tải lại trang và mở chi tiết suất.
5. Đăng nhập `demo-customer@cinema.local`, mở thẳng `/staff` hoặc `/staff/showtimes` để kiểm tra bị chuyển về `/403`.

### Gắn màn con mới (#227, #228, ...)

1. Mở [staff-modules.ts](src/features/staff/staff-modules.ts). Thay hàm `lazy` của mục `counter` / `check-in` bằng trang thật, hoặc thêm phần tử mới vào `staffModules`.
2. Route con đặt trong `children` của module tương ứng (tham khảo `:id/attendance` của `showtimes`).
3. Khai báo `roles` đúng phạm vi được phép. Cả sidebar, trang tổng quan và `RequireAuth` trong [routes.tsx](src/routes.tsx) đều tự sinh từ `staffModules`.
4. Nếu trang cần rạp làm việc, dùng hook `useWorkingCinema()` và component `WorkingCinemaSelect` / `NoCinemaAssigned`.

## Kiểm tra

Chạy `npm test` cho Vitest và React Testing Library, `npm run lint` và `npm run typecheck` để kiểm tra mã. `npm run build` ghi kết quả vào `dist/`.

## Kết quả thanh toán

Checkout dùng giờ API và đọc lại đơn khi quay về hoặc chờ thanh toán. Mỗi tab nhớ mã đơn riêng trong sessionStorage. Khi không xác định được đơn, trang quay về không suy kết quả từ query string. Guest còn phiên gốc và customer đúng chủ có thể mở `/checkout/:orderId#tickets` để xem mã và QR từng ghế. Dữ liệu vé được lấy mới theo người xem.
