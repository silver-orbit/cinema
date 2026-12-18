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

[Seed giá vé](../../apps/api/src/db/seeds/03_ticket_prices.ts) tạo bảng giá toàn chuỗi từ 01/01/2026 cho các mã có sẵn gồm STANDARD 75.000, VIP 90.000 và COUPLE 150.000 đồng. Seed chỉ bổ sung dòng thiếu, giữ giá đã chỉnh kể cả 0 và bỏ qua nếu đã có bảng toàn chuỗi khác. Cấu hình giá cho loại ghế mới trước khi công bố suất.

## Triển khai catalog

### Migration và dữ liệu nền

Chạy `npm run db:migrate` trong `apps/api`. Knex nạp hai migration theo thứ tự tên, cùng cách với Sprint 1. Kiểm tra lịch sử migration và schema đích trước khi chạy trên DB có sẵn. Nếu một trong 15 tên bảng đã tồn tại trong schema đích, bước preflight sẽ dừng và liệt kê tên bị trùng. Đối chiếu `knex_migrations` và bản backup trước khi chạy lại. Hai migration giữ nguyên user, phiên và audit hiện có.

Migration đầu tạo 7 bảng và ba loại ghế STANDARD, VIP, COUPLE. Migration thứ hai tạo 8 bảng còn lại, gồm các FK sang phòng, layout và loại ghế. #108 cung cấp dữ liệu giá nền theo loại ghế. #147 sở hữu giữ ghế và đơn.

PostgreSQL 17 cần `btree_gist` cho exclusion trên UUID phòng và khoảng thời gian. Migration dùng extension đã cài hoặc cài trong schema `extensions` dùng chung. Nếu role API thiếu quyền, quản trị viên cần cài trước và cấp quyền dùng schema phù hợp. Khi rollback, Knex đảo **cả batch** theo thứ tự ngược và giữ extension. Kiểm tra batch trước khi rollback vì các bảng catalog cùng dữ liệu trong đó sẽ bị xóa.

### Hằng và kiểu catalog

Dùng [@repo/contracts](../../packages/contracts/README.md#catalog) cho `DIMENSIONS`, `EXPERIENCES`, `MOVIE_GENRES` và `WEEKDAYS`. Các kiểu tương ứng là `Dimension`, `Experience`, `MovieGenre` và `Weekday`. Import bằng `import type` khi chỉ khai báo kiểu cho model. DTO và form có thể dùng trực tiếp các mảng giá trị.

### Repository catalog

Trong cùng module, service gọi trực tiếp repository. Với dữ liệu của module khác, service khai báo [port](../architecture/backend.md#port) và nhận phần triển khai qua constructor.

| Repository | Phương thức dùng chung | Nơi dùng |
| --- | --- | --- |
| `CinemasRepository` | `findById`, `lockById`, `lockAssignable` | #105 phân rạp, #106 kiểm tra rạp, #119 CRUD rạp |
| `RoomsRepository` | `findById`, `lockById` | #106 sơ đồ, #120 CRUD phòng |
| `LayoutRepository` | `findPublishedByRoomIds`, `find`, `findById`, `listSummaries`, `detail`, `save`, `publish` | #106, #120, #122 |
| `SeatTypesRepository` | `findByCodes`, `lockWidths` | #106 kiểm tra lưới, #121 loại ghế |
| `MoviesRepository` | `findById`, `lockById`, `list`, `create`, `update`, `updateStatus`, `delete` | #109, #112 |
| `MovieVersionsRepository` | `findById`, `lockById`, `listByMovie`, `countActive`, `create`, `update`, `delete` | #109, #113 |
| `PriceListsRepository` | `findById`, `lockById`, `findDetailById`, `findEffective`, `list`, `create`, `update`, `replaceComponents`, `delete` | #108 tính giá, #118 cấu hình bảng giá |
| `ConcessionsRepository` | `findById`, `lockById`, `findAvailableByCinema` | #125 danh mục, #126 bán theo rạp |

Các hàm đọc nhận transaction ở tham số cuối, ví dụ `findById(id, trx)`, `findPublishedByRoomIds(ids, trx)`, `findDetailById(id, trx)` và `findEffective(cinemaId, showDate, trx)`. Khi bỏ qua `trx`, phương thức dùng kết nối truyền vào constructor. `lockById(trx, id)` mặc định dùng `FOR UPDATE`. Dùng `'share'` khi cần giữ dữ liệu ổn định cho các bước đọc tiếp theo. Cả hai trả về `undefined` khi thiếu dòng.

Khi đọc lịch sử (#122), truyền cùng `trx` ở cuối `find`, `findById`, `countSeats` và `detail` nếu cần đọc dữ liệu trong transaction. `findById` dùng cùng kết nối cho cả layout và ghế. Tạo `new LayoutRepository(trx)` để lưu hoặc publish trong cùng transaction với audit.

### Reader cho các module

Khi chuyển rạp sang `closed` (#119), khóa dòng rạp bằng `FOR UPDATE`, sau đó kiểm tra qua port đọc của `users` trong cùng transaction. Nếu còn staff hoặc manager được gán, kể cả tài khoản bị khóa, trả 409 và yêu cầu chuyển nhân viên trước. Kiểm thử cả hai thứ tự khi đóng rạp đồng thời với gán nhân viên. Khóa chia sẻ lúc gán chỉ bảo vệ thời điểm ghi, nên thao tác đóng phải kiểm tra lại sau khi lấy khóa.

`CinemasRepository` thực thi port `AssignmentCinemas` của `users`. Khi phân rạp, `lockAssignable(trx, ids)` khóa chia sẻ các rạp chưa đóng theo thứ tự ID. Các route có permission kiểm tra lại phiên, vai trò và phạm vi qua [middleware vận hành](auth.md#áp-dụng-cho-route-vận-hành).

Khi triển khai CRUD, truyền `new ShowtimeUsageReader(db)` cho các service kiểm tra lịch qua port tương ứng. Khi ghi, gọi `.with(trx)` sau khi khóa tài nguyên. Thứ tự khóa dùng chung là rạp → phòng → layout → phim → phiên bản → suất, sắp ID tăng dần trong mỗi nhóm. Đọc lại điều kiện khi đã giữ khóa.

- `LayoutRepository.findPublishedByRoomIds(ids)` trả Map theo phòng, gồm layoutId, version, số ghế dùng được và tổng sức chứa. Phòng thiếu bản published vắng mặt trong Map. #120 cần kiểm cả số ghế khi kích hoạt phòng.
- `showtimeUsage.byCinemaIds/byRoomIds/byMovieIds/byVersionIds` trả Map theo ID tài nguyên. Có key nghĩa là đã có suất tham chiếu và cần bảo vệ khi xóa. `hasHistory` gồm suất đã kết thúc, đã hủy hoặc draft đã qua giờ bắt đầu, `hasRunning` là suất published đang chiếu, `hasUpcoming` gồm cả draft tương lai chưa hủy. Các cờ có thể cùng đúng với các suất khác nhau. Dùng hai cờ cuối khi kiểm tra ngừng hoạt động.

| Module nhận | Port | Khi nào phải chặn |
| --- | --- | --- |
| Rạp #119 | `CinemaShowtimeUsage` | Khi xóa, kiểm tra cả lịch sử qua `usage.has(id)` và các FK khác như phòng, nhân viên. Khi ngừng, kiểm tra `hasRunning` và `hasUpcoming`. |
| Phòng #120 | `RoomShowtimeUsage` | Chặn đổi khả năng chiếu khi ảnh hưởng lịch. Khi kích hoạt, cả trường hợp thiếu layout và bản published có 0 ghế active đều không hợp lệ. |
| Phim #109, #112, #113 | `MovieShowtimeUsage` | Dùng ID phim cho archive, ID phiên bản cho sửa định dạng và ngôn ngữ. Một suất đã hủy vẫn là tham chiếu khi sửa thông tin lịch sử. |

Ví dụ trong transaction của service phòng, sau khi đã khóa phòng và kiểm tra quyền, dùng cùng transaction cho cả hai truy vấn.

```ts
const usage = await this.showtimeUsage.with(trx).byRoomIds([roomId]);
const layout = (await this.layouts.findPublishedByRoomIds([roomId], trx)).get(roomId);
const referenced = usage.has(roomId);
const usable = (layout?.seatCount ?? 0) > 0;
```

Khi lấy danh sách, gom ID trên cả trang vào một lần gọi cho mỗi reader. Các reader trả Map có khóa UUID chuẩn chữ thường như PostgreSQL trả về. Chuẩn hóa UUID đầu vào trước khi đối chiếu. Reader chỉ đọc, caller chịu trách nhiệm khóa. Luồng lập suất cũng phải khóa cùng các dòng cha rồi kiểm lại trạng thái để tránh xếp lịch đồng thời với thao tác ngừng hoạt động.

Chạy `npm run test:int -- test/db/migrations/catalog.int.test.ts` trong `apps/api` để kiểm tra trên schema riêng với `TEST_DATABASE_URL`. Bộ này kiểm tra migration lên/xuống, FK ghép, tranh lịch, biên giờ và quy tắc giá. Chạy `npm run test:int -- test/modules/cinemas/model test/modules/movies/model test/modules/pricing/model test/modules/concessions/model showtime-usage.reader` để kiểm tra các repository và reader.

## Thêm trang quản trị

1. Xem [trang loại ghế](../../apps/web/src/features/seat-types) làm mẫu. Khai báo path, label, icon, permission và lazy import trong file module của tính năng. Thêm vào `adminModules` trong [admin-modules.ts](../../apps/web/src/features/admin/admin-modules.ts) để tạo route, sidebar và mục trên trang tổng quan.
2. Trang chi tiết ẩn như [editor ghế](../../apps/web/src/features/room-layouts) dùng `AdminRoute` và `adminRoutes`. Guard kiểm quyền từng trang. Kiểm tra thêm quyền manage cho nút ghi và kiểm quyền ở server.
3. Giữ bộ lọc, sort và phân trang trong URL. DataTable lấy tổng số dòng từ PaginationMeta. Đặt invalidate query trong `mutation.onSuccess` của hook để danh sách được cập nhật kể cả khi dialog đã đóng. Dùng query key danh sách không tham số để bao phủ các trang.
4. Dùng [helpers xử lý lỗi](../../apps/web/src/api/errors.ts) để đưa lỗi trường vào form, xử lý riêng conflict và 404 rồi tải lại dữ liệu khi cần.

### Thêm component shadcn/ui

Chạy `npx shadcn@latest add <tên>` trong `apps/web`. Xem [component hiện có](../../apps/web/src/components/ui) làm mẫu, dùng `cn()` hoặc `cva` và token trong [index.css](../../apps/web/src/index.css). Kiểm tra diff để tránh ghi đè token hoặc style dùng chung. Xem kết quả tại [demo UI](http://localhost:5173/dev/ui) khi chạy dev.
