# Kiến trúc backend

API dùng kiến trúc phân lớp. Module [users](../../apps/api/src/modules/users/) là ví dụ cho cách tổ chức một module.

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

Một module có thể có nhiều controller, chia theo ai dùng và dữ liệu của ai. Mỗi controller có file route riêng, tên file theo tên class:

| Controller | Dùng cho | Ví dụ trong module users |
| --- | --- | --- |
| `Me…Controller` | Dữ liệu của chính người gọi, chỉ cần đăng nhập | `MeController` → `/me` (`me.controller.ts`, `me.routes.ts`) |
| `Admin…Controller` | Thao tác quản trị trên dữ liệu của người khác, cần quyền | `AdminUsersController` → `/users` (`admin-users.controller.ts`, `admin-users.routes.ts`) |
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
- `createRouteGroups` tạo các module theo thứ tự phụ thuộc. Factory `create<Module>Module` tạo repository, service và controller qua constructor rồi trả route group. `createAppModule` dùng chung một `AccessTokenService` cho module auth và middleware xác thực.
- **Không có đường nối chỉ để test trong `src/`.** Không thêm tham số, option hay env var trong `src/` chỉ để phục vụ test. Khi test một class, thay phụ thuộc bằng bản giả truyền qua constructor của class đó; khi test client HTTP gọi dịch vụ ngoài, dựng server giả ngay trong `test/`.

## Làm việc giữa các module

Repository chỉ truy vấn bảng do module sở hữu, **không truy vấn hay join bảng của module khác**. App nối các phụ thuộc giữa module qua factory và bề mặt export ở `index.ts`. Ví dụ `createRouteGroups` truyền `UsersRepository` vào `createAuthModule`, rồi truyền `AuthService` vào `createUsersModule` qua port `UserSessions`. Xem [hướng dẫn thêm module](../feature/guide.md#thêm-module-backend).

### Port

Khi module A cần dữ liệu thuộc module B, A khai báo một interface (port) mô tả đúng thứ nó cần, B viết phần thực thi, `app.module.ts` nối hai bên:

- Port đặt trong `services/` của module dùng nó, cạnh service gọi port. Module đó export kiểu port qua `index.ts`.
- Module sở hữu bảng viết class thực thi (thường trong `model/`) và export qua `index.ts`.
- Service nhận port qua constructor. Unit test truyền bản giả.
- Port nhận danh sách ID để trang danh sách chỉ gọi một lần, không gọi theo từng dòng.

Ví dụ: module users cần biết người dùng đăng nhập bằng cách nào, nhưng `auth_identities` thuộc module auth. Users khai báo `SignInMethods { providersOf(userIds) }` trong `users/services/sign-in-methods.ts`. Auth viết `SignInMethodsReader` đọc `auth_identities`. Reader và repository chỉ cần `db` nên được tạo trước, tránh phụ thuộc vòng:

```ts
// app.module.ts
const signInMethods = new SignInMethodsReader(db);
const auth = createAuthModule(db, new UsersRepository(db), ...);
const users = createUsersModule(db, { signInMethods, sessions: auth.auth, ... });
```

Port chỉ import kiểu của module kia (`import type`), nên lúc chạy không sinh import và không bị vòng.

### Gọi dịch vụ khác

- Client gọi sang dịch vụ khác (`notification`, `payment`) đặt ở `modules/<dịch-vụ>/` (ví dụ `modules/notification/notification.client.ts`, export qua `index.ts`): module không có route, chỉ có client, ký token xác thực và chuyển tiếp `x-request-id`.
- Module cần gọi dịch vụ khác tự khai báo port trong `services/` của mình, chỉ gồm phần nó dùng; module client thực thi các interface đó và `app.module.ts` nối hai bên. Chỉ tạo client trong `app.module.ts` khi đã có module dùng.
- Hợp đồng giữa các backend (body, danh sách template, schema Zod, mã lỗi khi gọi nhau) khai báo một lần trong `@repo/backend` để hai bên cùng import. `@repo/contracts` chỉ dành cho phần web cũng dùng.

Chưa chốt: kiểu cho truy vấn đọc có join, phụ thuộc vòng giữa module.

## Transaction auth

`AuthService.login` so mật khẩu trước transaction. Trong transaction, service khóa user và password identity rồi kiểm lại email, ID identity và hash trước khi tạo phiên. Các luồng ghi lấy khóa theo thứ tự user → identity → session → refresh token khi cần khóa các dòng tương ứng. Dòng user tuần tự hóa các thay đổi phiên của cùng một tài khoản.

Khi admin sửa thông tin, reset mật khẩu nhân viên hoặc unban, transaction khóa người thực hiện và user đích theo thứ tự `id`. Khi đổi vai trò hoặc ban, cùng câu query khóa thêm các admin đang hoạt động để kiểm tra admin cuối cùng.

Refresh tra digest để xác định phiên, sau đó khóa user → session → refresh token trong transaction. Logout khóa user trước khi cập nhật phiên. Khi phát hiện replay, service commit cập nhật thu hồi rồi mới trả lỗi 401.

Các luồng xác thực khác có thể gọi `AuthService.createSession(trx, userId, { remember, client })` sau khi kiểm danh tính, và `AuthService.revokeSessions(trx, userId, reason, { exceptSessionId }?)` khi cần thu hồi phiên cùng transaction. Nếu caller cần sửa identity, hãy khóa user trước khi khóa hoặc sửa identity. Repository dùng `with(trx)` để tham gia transaction hiện tại.

## Job nền (đề xuất)

Chạy job bằng `setInterval` ngay trong tiến trình dịch vụ. Background Worker trên Render cần gói trả phí, còn web service riêng vẫn có thể ngủ. Scheduler nhỏ trong `src/jobs/` của dịch vụ nhận mỗi job từ một file với `{ name, intervalMs, run }`.

- Nếu bổ sung scheduler, `server.ts` khởi động scheduler sau khi listen. Test dựng app qua `app.ts` để không tự chạy job.
- Bỏ lượt chạy nếu lượt trước chưa xong. Khi có nhiều instance, dùng `SKIP LOCKED` hoặc `pg_try_advisory_lock`. Khi tắt app, dừng scheduler và chờ job đang chạy xong.
- Render Free có thể ngủ sau khoảng 15 phút không có request. Nghiệp vụ kiểm hạn phiên khi refresh và gửi mail ngay khi nhận yêu cầu. Job chỉ dọn phiên cũ và gửi lại mail lỗi.
