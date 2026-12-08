# Thêm endpoint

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

- Handler nhận `{ body, query, params, cookies, auth, req, res }`. Kiểu input suy từ schema, còn `auth` phụ thuộc [chế độ truy cập](../features/auth.md#khách-vãng-lai). Chỉ lấy phần cần và gọi method qua object (`users.get(params.id)`) để giữ `this`. Truyền `req` hoặc `res` khi controller cần dữ liệu HTTP như IP hay response header.
- Kết quả handler được kiểm kiểu theo schema `response`, kể cả `data`. `mountRoutes` gửi theo `status` của route, mặc định là 200. Route 204 không có body.
- Tạo middleware cần cấu hình hoặc bộ đếm riêng ngay trong `<module>Routes(...)` để mỗi app có instance riêng. Xem [thứ tự middleware](../architecture/backend.md#một-request-đi-qua-đâu).
- Route login đặt `before: [noStore]` và truyền các bộ đếm từ `createRateLimit` qua `rateLimit`. Dùng `responseHeaders` để mô tả header trong OpenAPI. Controller vẫn là nơi đặt header ở runtime.
- Với route xác thực bằng refresh cookie, đặt `requireAllowedOrigin` trước handler, khai báo Zod schema trong `request.cookies` và `cookieAuth` để sinh security scheme tương ứng. Cookie thông thường chỉ cần `request.cookies`.
- Express khớp route theo thứ tự khai báo. Đặt path cố định (như `/me`) trước path có tham số (như `/:id`). Path dùng chữ thường, số, dấu gạch ngang và tham số `:name`.
- Xem [OpenAPI](../architecture/openapi.md#backend) để tra những lỗi tự thêm vào spec, các kiểm tra khi đăng ký route và lệnh sinh lại spec. Nếu cần nối thêm service hoặc repository, xem [thêm module](add-module.md).
