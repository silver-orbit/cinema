# Thêm module backend

1. Tạo thư mục trong `apps/api/src/modules/`. Đặt route, controller và DTO trong `http/`, use case trong `services/`, entity và repository trong `model/`. Xem [cấu trúc module](../architecture/backend.md#cấu-trúc-module) và [module users](../../apps/api/src/modules/users/).
2. Thêm `<module>.module.ts` với factory `create<Module>Module`. Nối repository, service, controller và hàm khai báo route. Trả `routes` và các thành phần app hoặc module khác cần dùng.
3. Re-export factory và kiểu module qua `index.ts`. Chỉ export thêm những thành phần cần dùng từ bên ngoài. Xem [quy ước import](../conventions/code-style.md#import).
4. Trong [`app.module.ts`](../../apps/api/src/app.module.ts), gọi factory trong `createRouteGroups` sau các module mà nó cần và đưa `module.routes` vào `routeGroups`. Ví dụ module auth nhận `users.repository` khi gọi `createAuthModule`. Nếu module cần dữ liệu của module khác, khai báo [port](../architecture/backend.md#port), tạo phần thực thi trước rồi truyền vào factory, ví dụ `createUsersModule(db, new SignInMethodsReader(db))`. Nếu có mã lỗi, đăng ký theo [hợp đồng API](../architecture/api-contract.md#exception-trong-code).
5. Khai báo route và sinh lại spec theo [hướng dẫn thêm endpoint](add-endpoint.md).
