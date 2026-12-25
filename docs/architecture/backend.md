# Kiến trúc backend

API dùng kiến trúc phân lớp. Module [users](../../apps/api/src/modules/users/) là ví dụ cho cách tổ chức một module.

Core API có nhiều nghiệp vụ và chia theo `src/modules/<resource>/`. Payment và Notification mỗi app có một nghiệp vụ chính nên đặt `http/`, `services/` và `model/` trực tiếp trong `src/`. Hai app dùng `createAppModule(deps: AppModuleDeps): AppModule` ở `app.module.ts` để nối dependency một lần. Payment đặt adapter trong `providers/`. Notification đặt SMTP ở `mail/` và job thử lại ở `jobs/`.

## Cấu trúc module

| Vị trí | Trách nhiệm |
| --- | --- |
| `http/<module>.routes.ts` | Khai báo route và nối handler với controller. Express và OpenAPI dùng cùng khai báo. |
| `http/<module>.controller.ts` | Nhận tham số đã parse, chuẩn bị đầu vào cho service và chuyển kết quả sang DTO. Các thao tác HTTP như đọc IP hay đặt response header nằm ở lớp này. |
| `http/<module>.dto.ts` | Schema Zod của request và response, kiểu suy ra từ schema và hàm map sang DTO. |
| `services/<name>.service.ts` | Use case và transaction. Module lớn tách service theo use case. Kiểu vào/ra riêng đặt cạnh service, hoặc tách sang `services/<name>.types.ts` nếu có nhiều kiểu. |
| `services/<module>.policy.ts` | Hằng và hàm nghiệp vụ thuần khi một module cần dùng chung chính sách giữa nhiều use case. |
| `model/<module>.model.ts` | Entity dùng camelCase và `Date`, hằng mô tả entity (như trạng thái người dùng), kiểu tham số repository và hàm thuần xử lý entity. |
| `model/<entity>.repository.ts` | Truy vấn Knex. Repository giữ kiểu Row nội bộ, đổi snake_case sang entity camelCase, kể cả từng phần tử khi phân trang. |
| `<module>.module.ts`, `<module>.errors.ts`, `index.ts` | Lần lượt nối phụ thuộc, khai báo lỗi module và công bố những gì nơi khác được dùng. |

Module lớn có thể có nhiều cặp `<entity>.model.ts` và `<entity>.repository.ts` trong `model/`.

### Chia controller và route

1. Xác định resource đang thao tác. Danh sách và tạo phòng theo rạp thuộc `AdminCinemasController`. Xem, sửa và xóa phòng theo ID thuộc `AdminRoomsController`. Tương tự, tạo phiên bản theo phim thuộc Movies, sửa theo ID phiên bản thuộc MovieVersions.
2. Tách theo đối tượng sử dụng và phạm vi dữ liệu. `AdminShowtimesController` quản lý lịch chiếu, còn `CatalogShowtimesController` phục vụ tra cứu công khai, gồm giá và sơ đồ ghế theo suất. `AdminSeatsController` cập nhật ghế vật lý bằng ID ghế.
3. Khi một nhóm có trách nhiệm và phụ thuộc riêng, tách class trong cùng module. Auth có `AuthController`, `AuthRegistrationController` và `AuthPasswordController` cùng dùng prefix `/auth`. Movies có `AdminMovieImportsController` cho TMDB. Các action publish, hủy, preview giá vẫn thuộc controller của suất chiếu.

Một controller có thể gọi nhiều service. Ví dụ, `OrdersController` nhận service riêng cho tạo, đọc, sửa và xác nhận đơn. DTO chia theo nhóm dữ liệu.

Mỗi controller có một file route cùng tên và một hàm đăng ký chính. Nhóm các endpoint cùng prefix và tag vào `defineRoutes()`. Ví dụ `adminRoomsRoutes()` trả hai nhóm cùng prefix `/admin/rooms`, lần lượt có tag `Rooms` và `Room layouts`. Tag quyết định cách Orval nhóm client. Khi chuyển endpoint giữa controller, giữ tag, operationId, quyền, middleware và rate limit.

Module sở hữu dữ liệu tiếp tục xử lý nghiệp vụ và truy vấn. Ví dụ, `GET /catalog/showtimes/:id/seats` thuộc HTTP của Showtimes. Showtimes khai báo port `CatalogSeatInventory`, Cinemas cung cấp `SeatsService` và app nối hai bên.

| Controller | Dùng cho | Ví dụ |
| --- | --- | --- |
| `Me…Controller` | Dữ liệu của chính người gọi, chỉ cần đăng nhập | `MeController` → `/me` (`me.controller.ts`, `me.routes.ts`) |
| `Admin…Controller` | Thao tác quản trị trên dữ liệu của người khác, cần quyền | `AdminUsersController` → `/admin/users` (`admin-users.controller.ts`, `admin-users.routes.ts`) |
| `Catalog…Controller` | Tra cứu công khai trong catalog | `CatalogShowtimesController` → `/catalog/showtimes` |
| `<Module>Controller` | Phần công khai hoặc theo quyền thông thường | |

## Chiều phụ thuộc và luồng dữ liệu

```mermaid
flowchart LR
  HTTP["http/"] --> Services["services/"] --> Model["model/"]
```

Service làm việc với kiểu nghiệp vụ và kiểu từ `model/`. DTO, schema Zod và `req`/`res` nằm ở lớp HTTP. Kiểu tham số repository thuộc `model/` để repository không phụ thuộc vào service. Nếu đầu vào use case trùng tham số repository, dùng trực tiếp kiểu đó. Ví dụ `UsersService.list` nhận `ListUsersParams`; schema HTTP vẫn suy ra `ListUsersQuery` riêng.

```mermaid
flowchart LR
  Request["Request đã parse"] --> Input["Đầu vào service"]
  Input --> Params["Tham số repository"] --> Query["Truy vấn DB"]
  Row["Row từ DB"] --> Entity["Entity"] --> Result["Kết quả service"] --> DTO["DTO"]
```

Service trả entity hoặc kết quả riêng của use case. Controller map sang DTO và dựng envelope. Các giá trị như hash mật khẩu và digest token chỉ dùng nội bộ.

## Một request đi qua đâu

```mermaid
flowchart TD
  App["app.ts"] --> Global["Logger, Helmet, CORS, rate limit chung, compression, JSON và cookie parser"]
  Global --> Router["mountRoutes dựng router cho từng nhóm"]
  Router --> Before["before"] --> Authenticate["authenticate"] --> Authorize["authorize"]
  Authorize --> Limit["rateLimit của route"] --> Parse["Parse theo schema"] --> Handler["Handler"]
  Handler --> Controller["Controller"] --> Service["Service"] --> Repository["Repository"] --> DB["Postgres"]
```

Các middleware của route chạy theo khai báo. Lỗi đi qua error handler cuối `app.ts` và thành response theo [hợp đồng API](api-contract.md). Xem cách khai báo route trong [hướng dẫn thêm endpoint](../feature/guide.md#thêm-endpoint).

## Nối phụ thuộc

- `server.ts` đọc cấu hình runtime, tạo cấu hình, logger và Knex cho app. Server kiểm kết nối Postgres và Redis trước khi listen, rồi truyền factory `redisRateLimitStore` cho app. CLI database đọc riêng cấu hình Postgres.
- `createAppModule` chuẩn bị client và dependency hạ tầng. Hàm `composeApi` được dùng chung ở runtime và khi sinh OpenAPI. Hàm này nối các module và trả route group, middleware xác thực, middleware kiểm tra phiên và service dọn đơn. Generator truyền dependency giả thay cho các lời gọi bên ngoài.
- **Không có đường nối chỉ để test trong `src/`.** Không thêm tham số, option hay env var trong `src/` chỉ để phục vụ test. Khi test một class, thay phụ thuộc bằng bản giả truyền qua constructor của class đó; khi test client HTTP gọi dịch vụ ngoài, dựng server giả ngay trong `test/`.

## Làm việc giữa các module

Mỗi module có một factory chính với hai bước. Bước đầu trả về `XModuleFactory`, khai báo các port có thể dùng trước khi nối module và hàm `wire`. Factory tạo repository, reader độc lập và các hàm dựng reader cần thêm dependency. Bước sau gọi `wire(deps: XModuleDeps): XModule` để tạo service, controller và route. App chỉ dùng những gì module công bố. Repository chỉ đọc và ghi bảng của module sở hữu.

**Ngoại lệ:** module `reports` được đọc thẳng bảng của module khác, chỉ SELECT. Báo cáo ghép nhiều bảng trong một truy vấn, gọi vòng qua port sẽ phải tải dữ liệu lên rồi cộng tay. Các module còn lại vẫn dùng port.

Ví dụ Auth cần tài khoản từ Users, còn Users cần thao tác với phiên và mật khẩu từ Auth. Tạo `users.accounts` trước khi nối Auth, rồi mới truyền `authModule.sessions` và `authModule.passwords` vào Users. Không có service nào cần chờ gán thêm dependency sau khi tạo.

```mermaid
flowchart LR
  Accounts["Users · accounts, scopes"] --> Auth["Auth.wire"]
  Auth --> Users["Users.wire"]
  Readers["Cinemas, Movies · reader"] --> Visibility["Showtimes · publicScreenings"]
  Visibility --> Cinemas["Cinemas.wire"]
  Cinemas --> Showtimes["Showtimes.wire"]
  Readers --> Coverage["Showtimes · onSaleScreenings"]
  Coverage --> Pricing["Pricing.wire"]
  Prices["Pricing · schedule, seatCoverage"] --> Showtimes
  Prices --> Cinemas
```

Các mũi tên biểu diễn nơi cung cấp và nơi nhận dependency. Xem [cách thêm module](../feature/guide.md#thêm-module-backend).

### Port

Khi module A cần dữ liệu thuộc module B, A khai báo một interface (port) mô tả đúng thứ nó cần, B viết phần thực thi, `app.module.ts` nối hai bên:

- Port đặt trong `services/` của module dùng nó, cạnh service gọi port hoặc trong `<resource>.ports.ts` khi có nhiều port liên quan. Export qua `index.ts` những kiểu mà module khác cần.
- Module sở hữu bảng viết implementation, thường là reader trong `model/`. Factory cung cấp reader hoặc adapter có kiểu phù hợp với port. Giữ implementation nội bộ khi consumer chỉ cần hợp đồng.
- Service nhận port qua constructor. Unit test truyền bản giả.
- Port nhận danh sách ID để trang danh sách chỉ gọi một lần, không gọi theo từng dòng.

Ví dụ Users định nghĩa `SignInMethods` trong `users/services/users.ports.ts`. Factory Auth cung cấp `signInMethods` để đọc `auth_identities` theo danh sách ID. Dùng `import type` cho hợp đồng giữa module để tránh tạo phụ thuộc lúc chạy.

### Gọi dịch vụ khác

- Core API đặt client liên dịch vụ ở [src/clients](../../apps/api/src/clients). Client ký token Ed25519, chuyển tiếp `x-request-id`, kiểm tra envelope và ánh xạ lỗi của dịch vụ đích.
- Module cần gọi dịch vụ khác tự khai báo port trong `services/` của mình, chỉ gồm phần nó dùng; client thực thi các interface đó và `app.module.ts` nối hai bên. Chỉ tạo client trong `app.module.ts` khi đã có module dùng.
- Hợp đồng giữa các backend (body, danh sách template, schema Zod, mã lỗi khi gọi nhau) khai báo một lần trong `@repo/backend` để hai bên cùng import. `@repo/contracts` chỉ dành cho phần web cũng dùng.

## Transaction và thời gian

Service mở transaction cho use case. Khi cần nhiều thao tác trên cùng repository, dùng `repo.with(trx)` để các truy vấn dùng chung kết nối. Port thực hiện một thao tác liên module nhận `trx` đầu tiên. Port phục vụ nhiều thao tác trong cùng transaction như `AuthUsers` có thể trả đối tượng đã gắn transaction qua `with(trx)`. Tên hàm lấy khóa cần thể hiện rõ thao tác khóa, ví dụ `lockById`.

Method cần khóa hoặc ghi phối hợp khai báo `this: XRepository<Knex.Transaction>`. TypeScript sẽ báo lỗi nếu gọi trực tiếp trên repository chưa bind. Với thao tác cập nhật đơn, dùng `priceBill(lines)` để đóng gói các dòng cùng tổng tiền trước khi lưu.

Service cần giờ ứng dụng nhận `clock: () => Date` qua constructor và truyền `now` vào policy. Giữ thời điểm đọc đồng hồ theo nghiệp vụ, đặc biệt sau khi chờ khóa. Với Orders, PostgreSQL cung cấp thời gian để kiểm tra hạn giữ ghế. Khi xác nhận đơn, Orders commit trước khi gọi Payment và dùng lại hạn thanh toán đã lưu khi thử lại.

## Transaction auth

`AuthService.login` so mật khẩu trước transaction. Trong transaction, service khóa user và password identity rồi kiểm lại email, ID identity và hash trước khi tạo phiên. Các luồng ghi lấy khóa theo thứ tự user → identity → session → refresh token khi cần khóa các dòng tương ứng. Dòng user tuần tự hóa các thay đổi phiên của cùng một tài khoản.

Khi admin sửa thông tin, reset mật khẩu nhân viên hoặc unban, transaction khóa người thực hiện và user đích theo thứ tự `id`. Khi đổi vai trò hoặc ban, cùng câu query khóa thêm các admin đang hoạt động để kiểm tra admin cuối cùng.

Refresh tra digest để xác định phiên, sau đó khóa user → session → refresh token trong transaction. Logout khóa user trước khi cập nhật phiên. Khi phát hiện replay, service commit cập nhật thu hồi rồi mới trả lỗi 401.

Các luồng xác thực khác có thể gọi `AuthService.createSession(trx, userId, { remember, client })` sau khi kiểm danh tính, và `AuthService.revokeSessions(trx, userId, reason, { exceptSessionId }?)` khi cần thu hồi phiên cùng transaction. Nếu caller cần sửa identity, hãy khóa user trước khi khóa hoặc sửa identity. Repository dùng `with(trx)` để tham gia transaction hiện tại.

## Job nền

Orders nhận reader lấy khóa của Showtimes và cung cấp `expiration` dùng chung repository với luồng HTTP. `createAppModule` tạo job từ service này. Sau khi listen, `server.ts` bật scheduler khi cấu hình cho phép, tắt trong môi trường test. Mỗi suất được xử lý trong transaction riêng, bỏ qua dòng đã khóa bằng `SKIP LOCKED`.

Scheduler ở `@repo/backend/jobs` bỏ qua tick khi lần trước chưa xong. Server đợi scheduler dừng trước khi đóng Redis và Postgres.
