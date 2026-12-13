# Hướng dẫn phát triển tính năng

## Thêm module backend

1. Tạo thư mục trong `apps/api/src/modules/`. Đặt route, controller và DTO trong `http/`, use case trong `services/`, entity và repository trong `model/`. Xem [cấu trúc module](../architecture/backend.md#cấu-trúc-module) và [module users](../../apps/api/src/modules/users/).
2. Thêm `<module>.module.ts` với factory `create<Module>Module`. Nối repository, service, controller và hàm khai báo route. Trả `routes` và các thành phần app hoặc module khác cần dùng.
3. Re-export factory và kiểu module qua `index.ts`. Chỉ export thêm những thành phần cần dùng từ bên ngoài. Xem [quy ước import](../convention/code-style.md#import).
4. Trong [`app.module.ts`](../../apps/api/src/app.module.ts), gọi factory trong `createRouteGroups` sau các module mà nó cần và đưa `module.routes` vào `routeGroups`. Ví dụ module auth nhận `UsersRepository` khi gọi `createAuthModule`. Nếu module cần dữ liệu của module khác, khai báo [port](../architecture/backend.md#port), tạo phần thực thi trước rồi truyền vào factory, ví dụ `createUsersModule(db, { signInMethods: new SignInMethodsReader(db), ... })`. Nếu có mã lỗi, đăng ký theo [hợp đồng API](../architecture/api-contract.md#exception-trong-code).
5. Khai báo route và sinh lại spec theo [hướng dẫn thêm endpoint](#thêm-endpoint).

## Thêm endpoint

Thêm schema request và response vào file DTO, rồi thêm method vào controller. Đăng ký route trong hàm khai báo route của controller đó (`adminUsersRoutes(controller)`). Ví dụ dưới đây dùng phần quản trị của module `users`.

```ts
// http/admin-users.controller.ts
export class AdminUsersController {
  constructor(private readonly users: UsersService) {}

  async get(id: string): Promise<UserResponse> {
    return SuccessResponse.of(toUserDto(await this.users.get(id)));
  }
}

// http/admin-users.routes.ts
export function adminUsersRoutes(users: AdminUsersController) {
  return defineRoutes('/users', 'Users', [
    route({
      method: 'get',
      path: '/:id',
      operationId: 'getUser',
      summary: 'Get a user (admin)',
      access: 'users:read',
      request: { params: idParamsSchema },
      response: userResponseSchema,
      errors: [404],
      handler: ({ params }) => users.get(params.id),
    }),
  ]);
}
```

- Handler nhận `{ body, query, params, cookies, auth, req, res }`. Kiểu input suy từ schema, còn `auth` phụ thuộc [chế độ truy cập](auth.md#khách-vãng-lai). Chỉ lấy phần cần và gọi method qua object (`users.get(params.id)`) để giữ `this`. Truyền `req` hoặc `res` khi controller cần dữ liệu HTTP như IP hay response header.
- Kết quả handler được kiểm kiểu theo schema `response`, kể cả `data`. `mountRoutes` gửi theo `status` của route, mặc định là 200. Route 204 không có body.
- Tạo middleware cần cấu hình hoặc bộ đếm riêng ngay trong `<module>Routes(...)` để mỗi app có instance riêng. Xem [thứ tự middleware](../architecture/backend.md#một-request-đi-qua-đâu).
- Route login đặt `before: [noStore]` và truyền các bộ đếm từ `createRateLimit` qua `rateLimit`. Dùng `responseHeaders` để mô tả header trong OpenAPI. Controller vẫn là nơi đặt header ở runtime.
- Với route xác thực bằng refresh cookie, đặt `requireAllowedOrigin` trước handler, khai báo Zod schema trong `request.cookies` và `cookieAuth` để sinh security scheme tương ứng. Cookie thông thường chỉ cần `request.cookies`.
- Express khớp route theo thứ tự khai báo. Đặt path cố định (như `/me`) trước path có tham số (như `/:id`). Path dùng chữ thường, số, dấu gạch ngang và tham số `:name`.
- Xem [OpenAPI](../architecture/openapi.md#backend) để tra những lỗi tự thêm vào spec, các kiểm tra khi đăng ký route và lệnh sinh lại spec. Nếu cần nối thêm service hoặc repository, xem [thêm module](#thêm-module-backend).

## Viết migration

1. Trong thư mục app sở hữu schema, tạo file `src/db/migrations/YYYYMMDDHHMMSS_<việc>.ts` theo giờ UTC.
2. Viết `up` và `down` theo [quy ước database](../architecture/database.md#quy-ước). Ghi trực tiếp các giá trị cố định trong migration để chúng giữ nguyên khi code app thay đổi. Mỗi migration làm một việc và `down` đảo được `up`, kể cả dữ liệu đã chuyển.
3. Chạy `npm run db:migrate` trên máy, thử `npm run db:rollback` rồi migrate lại. Kiểm tra ràng buộc và dữ liệu đã chuyển bằng [test có Postgres](../convention/testing.md#tên-file-và-cách-chạy). Nếu đổi quan hệ hoặc lý do thiết kế, cập nhật [tài liệu dữ liệu](../architecture/database.md).
4. Sửa trực tiếp migration đang làm trước khi merge. Sau khi merge, tạo migration mới cho thay đổi tiếp theo. Khi deploy, hai phiên bản app có thể chạy cùng lúc, nên thêm bảng hoặc cột trước và bỏ phần cũ ở lần release sau.

Cách repository chuyển Row sang entity xem [kiến trúc backend](../architecture/backend.md). Chi tiết CLI, lịch sử migration và khả năng chạy lại image cũ xem [`@repo/backend/database`](../../packages/backend/README.md#database).

### Seed

- Seed để chạy local và demo. `npm run db:seed` chạy riêng phần seed, còn `npm run db:setup` chạy migrate rồi seed. Seed chạy lại không tạo trùng. Dữ liệu để hiển thị viết tiếng Việt.
- Dữ liệu cố định mà mọi môi trường cần đưa vào data migration vì container staging và production chỉ tự chạy migrate.
- Tạo admin đầu tiên bằng [seed của API](../../apps/api/src/db/seeds/01_admin.ts) đọc env theo [`.env.example`](../../apps/api/.env.example). Điền tài khoản và secret ở env khi seed.
