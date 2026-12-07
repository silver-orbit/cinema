# Auth, vai trò và quyền

Thiết kế đăng ký, đăng nhập, giữ phiên và phân quyền giữa web và `api`. #37 đưa vào schema và seed admin. Middleware, endpoint và token giữa dịch vụ thuộc các issue tiếp theo. Bảng dữ liệu nằm ở [Database](database.md). Yêu cầu bảo mật gốc nằm ở mục 3.1 của đề.

## Tóm tắt

| Việc | Cách làm |
| --- | --- |
| Đăng ký | Email + mật khẩu, xác thực email bằng mã OTP 6 số |
| Đăng nhập | Email + mật khẩu, hoặc Google (Google Identity Services) |
| Access token | JWT 15 phút (jose, HS256), chỉ giữ trong bộ nhớ của web, gửi qua header `Authorization` |
| Refresh token | Chuỗi ngẫu nhiên 32 byte, lưu SHA-256 trong DB, gửi bằng cookie `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/v1/auth` |
| Phiên | Mỗi lần đăng nhập là một `auth_session`. Refresh token xoay vòng trong phiên đó |
| Mật khẩu | bcrypt cost 12 (theo bảng công nghệ của đề), dài 8–72 byte |
| Phân quyền | 4 vai trò cố định; danh sách quyền của từng vai trò trong `@repo/contracts`, admin có mọi quyền. Phạm vi rạp suy từ vai trò. Không có bảng role/permission trong DB |

## Đăng ký và xác thực email

1. `POST /auth/register` `{ email, password, fullName }` tạo user chưa xác thực rồi gửi OTP qua `notification` (`POST /emails`). Trả 201 kể cả khi email đã tồn tại mà chưa xác thực (gửi lại mã), để không lộ email nào đã đăng ký. Email đã xác thực thì trả 409.
2. `POST /auth/verify-email` `{ email, code }` đúng mã thì đánh dấu đã xác thực và **đăng nhập luôn** (trả access token, đặt cookie refresh).
3. `POST /auth/verify-email/resend` `{ email }`: chỉ gửi lại sau 60 giây kể từ lần gửi trước.

Quy tắc OTP (lưu trong Redis, xem [Redis](redis.md#otp)):
- 6 chữ số, hết hạn sau 10 phút, sai 5 lần thì mã không dùng được nữa.
- Mỗi user chỉ có một mã còn hiệu lực cho mỗi mục đích. Gửi mã mới thì mã cũ mất hiệu lực.
- Không lưu mã, chỉ lưu bản băm (HMAC với `AUTH_OTP_SECRET`).
- Mã nằm trong payload gửi sang `notification`. Outbox bên `notification` xóa mã khỏi payload sau khi gửi.
- Chưa xác thực email thì không đăng nhập được. Lỗi trả mã `AUTH.EMAIL_NOT_VERIFIED` để web chuyển sang trang nhập OTP.

## Đăng nhập và phiên

- `POST /auth/login` `{ email, password, remember }`.
  - Sai email hoặc sai mật khẩu trả cùng một lỗi 401.
  - Tài khoản bị ban trả 403 `AUTH.ACCOUNT_BANNED`.
  - Rate limit theo IP (`login-ip`) và theo email + IP (`login-email`).
- Phiên có hai mốc hết hạn:

| Mốc | `remember = true` | `remember = false` |
| --- | --- | --- |
| Idle (không refresh thì hết) | 7 ngày | 1 ngày |
| Absolute (tính từ lúc đăng nhập, không gia hạn) | 30 ngày | 1 ngày |
| Cookie | Có `Expires` bằng mốc absolute | Cookie phiên, đóng trình duyệt là mất |

- Mỗi user tối đa 5 phiên. Đăng nhập phiên thứ 6 thì thu hồi phiên refresh lâu nhất (`session_limit`).
- `POST /auth/refresh` (chỉ đọc cookie, kiểm `Origin`):
  - Token hợp lệ, chưa dùng: đánh dấu đã dùng, phát token mới trong cùng phiên, gia hạn idle, trả access token mới.
  - Token **đã dùng** bị gửi lại: thu hồi cả phiên (`replay`), trả 401. Đây là "thu hồi cả họ token" của đề: một họ là một phiên.
  - Hai tab refresh cùng lúc sẽ bị coi là gửi lại token. Web phải gom về một request refresh duy nhất (single flight).
- `POST /auth/logout` thu hồi phiên hiện tại. `POST /auth/logout-all` thu hồi mọi phiên của user.
- Các trường hợp khác cũng thu hồi phiên:
  - đổi mật khẩu thu hồi mọi phiên khác (`password_changed`);
  - đặt lại mật khẩu thu hồi mọi phiên (`password_reset`);
  - admin ban tài khoản thu hồi mọi phiên (`account_banned`).

Claim của access token:

| Claim | Ý nghĩa |
| --- | --- |
| `iss`, `aud`, `exp`, `iat` | Kiểm khi verify; chỉ chấp nhận `HS256` |
| `sub` | User id |
| `sid` | Session id. Middleware không tra DB mỗi request, nên token còn sống tối đa 15 phút sau khi phiên bị thu hồi |
| `role` | Một trong 4 vai trò |

Token không chứa danh sách quyền. Cả `api` lẫn web suy ra quyền từ `role` bằng bảng ở dưới.

## Đăng nhập Google

Figma dùng nút chuẩn của Google Identity Services (GIS), nên chọn luồng **ID token**. Không cần redirect, không cần passport.

1. Web hiện nút GIS với `GOOGLE_CLIENT_ID` (biến `VITE_GOOGLE_CLIENT_ID`, đây là thông tin công khai). Người dùng chọn tài khoản thì web nhận `credential` (ID token).
2. Web gọi `POST /auth/google` `{ credential, remember }`.
3. `api` verify bằng jose và JWKS của Google (`createRemoteJWKSet`, có cache):
   - `iss` là `https://accounts.google.com` hoặc `accounts.google.com`;
   - `aud` bằng `GOOGLE_CLIENT_ID`;
   - `exp` còn hạn;
   - `email_verified` là `true`.
4. Tìm user để đăng nhập:
   - Đã có `auth_identities` với (`google`, `sub`): đăng nhập user đó.
   - Chưa có, nhưng email trùng user có sẵn: liên kết vào user đó. Nếu user đó **chưa xác thực email**, xóa identity `password` và thu hồi mọi phiên trước khi liên kết. Lý do: người khác có thể đã đăng ký trước bằng email này với mật khẩu của họ (account pre-hijacking).
   - Chưa có user: tạo user mới, coi như đã xác thực, không có identity `password`.
5. Tạo phiên như đăng nhập thường.

User chỉ có Google mà muốn đặt mật khẩu thì dùng luồng quên mật khẩu. Tài khoản bị ban thì đăng nhập Google cũng bị chặn.

## Quên, đặt lại và đổi mật khẩu

- `POST /auth/password/forgot` `{ email }`: luôn trả 202, có rate limit. Email có tài khoản thì gửi OTP mục đích `password_reset`.
- `POST /auth/password/reset` `{ email, code, newPassword }`: đúng mã thì đổi mật khẩu và thu hồi mọi phiên. Nếu email chưa xác thực thì đánh dấu đã xác thực luôn, vì người dùng vừa chứng minh nhận được mail.
- `POST /auth/password/change` `{ currentPassword, newPassword }` (cần đăng nhập): thu hồi mọi phiên khác, giữ phiên hiện tại.
- `POST /me/email` `{ newEmail }` gửi OTP mục đích `email_change` tới email mới; `POST /me/email/confirm` `{ code }` đúng mã thì đổi. Email mới đã có người dùng thì báo lỗi ở bước xác nhận, không báo ở bước gửi.

## Tài khoản nhân viên

Staff, manager và admin không tự đăng ký. Admin tạo bằng `POST /users` `{ email, fullName, role, cinemaId, password }` (`cinemaId` bắt buộc với staff, manager):
- tài khoản coi như đã xác thực email, vì hộp thư nhân viên (như `letan@cinova.vn`) có thể không có thật;
- không gửi mail mời;
- nhân viên quên mật khẩu thì admin đặt lại bằng `POST /users/:id/password` (thu hồi mọi phiên, lý do `password_reset`), sau đó nhân viên tự đổi bằng `password/change`.

Thao tác của admin trên user (tạo, sửa, đổi vai trò, ban, gỡ ban, đặt lại mật khẩu) ghi vào `audit_logs`.

## Vai trò và quyền

Đề cố định 4 vai trò, nên không làm IAM tạo vai trò động. Bảng quyền là **contract chung** giữa backend và web, đặt ở `packages/contracts/src/auth/`:

```ts
export const ROLES = ['customer', 'staff', 'manager', 'admin'] as const;

// Only these roles are assigned to a cinema.
export const CINEMA_ROLES = ['staff', 'manager'] as const;

// resource:action
export const PERMISSIONS = ['users:read', 'users:create', /* … */] as const;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  customer: [],
  staff: [], // Future example: ['tickets:check-in']
  manager: [],
  admin: PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean;
```

Quyền chỉ trả lời "được làm việc này không". Làm tới rạp nào thì suy từ vai trò, không ghi theo từng quyền:

| Vai trò | Phạm vi |
| --- | --- |
| admin | Mọi rạp |
| manager, staff | Rạp được gán (`users.cinema_id`, claim `cid` trong access token) |
| customer | Dữ liệu của chính mình: route `authenticated`, service kiểm chủ sở hữu |

Cách dùng:
- **`api`:**
  - `authenticate` verify JWT và gắn `req.auth = { userId, sessionId, role, cinemaId }`;
  - `authorize('users:read')` trả 403 nếu vai trò không có quyền;
  - tài nguyên thuộc một rạp (phòng, suất chiếu, vé…) thì service dùng hai hàm trong `@/common/auth`:
    - `scopeToCinema(auth)`: rạp để lọc danh sách, `undefined` là mọi rạp (admin);
    - `inCinemaScope(auth, cinemaId)`: `false` thì service ném đúng lỗi "không tìm thấy" của tài nguyên đó (404), để dữ liệu rạp khác trông như không tồn tại.

    ```ts
    const room = await this.rooms.findById(id);
    if (!room || !inCinemaScope(auth, room.cinemaId)) throw new RoomNotFoundException();
    ```
- **Web:** `can(session.role, 'users:read')` để ẩn menu, nút và chặn route. Đây chỉ là trải nghiệm; server vẫn luôn kiểm.
- Thêm quyền mới: thêm vào `PERMISSIONS` và gán cho vai trò trong `ROLE_PERMISSIONS`, cùng PR với endpoint dùng nó.
- Hồ sơ, phiên của chính mình (`/me…`) không cần quyền: route dùng `access: 'authenticated'`.
- Đổi vai trò hoặc rạp của nhân viên thì thu hồi mọi phiên của người đó, vì access token mang `role` và `cid`.

Bảng quyền hiện có (✓ là có). Quyền của các module khác thêm khi chốt.

| Quyền | customer | staff | manager | admin |
| --- | --- | --- | --- | --- |
| `users:read`, `users:create`, `users:update`, `users:update-role`, `users:ban` | | | | ✓ |
| `audit-logs:read` | | | | ✓ |

## Khách vãng lai

Đề cho khách chưa đăng ký xem phim, lịch chiếu, tìm kiếm, đặt vé, tra cứu và hủy vé bằng mã đặt chỗ. Không có vai trò `guest`: khách không có quyền nào, chỉ gọi được route không cần quyền.

| `access` của route | Ai gọi được | `auth` trong handler | Dùng cho |
| --- | --- | --- | --- |
| `public` | Mọi người, token bị bỏ qua | `undefined` | Phim, suất chiếu, tìm kiếm, tra cứu và hủy vé bằng mã |
| `optional` | Khách và người đã đăng nhập; có gửi token thì token phải hợp lệ (sai → 401) | `AuthContext \| undefined` | Giữ ghế, tạo đơn, thanh toán |
| `authenticated` | Người đã đăng nhập | `AuthContext` | `/me…`, lịch sử đặt vé |
| Một quyền | Vai trò có quyền đó | `AuthContext` | Quản trị |

Token sai ở route `optional` trả 401 thay vì coi là khách, để web refresh rồi gọi lại; nếu không, đơn bị tạo như khách trong khi người dùng nghĩ mình đang đăng nhập.

Quy tắc cho module đặt vé:
- Đơn có `auth` thì gắn `user_id` và lấy thông tin liên hệ từ hồ sơ; đơn của khách lưu email (bắt buộc, vé gửi về đây), họ tên, số điện thoại.
- Mã đặt chỗ: 10 ký tự ngẫu nhiên base32 bỏ ký tự dễ nhầm (`0`/`O`, `1`/`I`), không tăng dần.
- Tra cứu và hủy vé bằng **mã đặt chỗ + email** khớp nhau, không chỉ mã (mã nằm trên vé, ảnh chụp). Hai endpoint này có rate limit theo IP và theo mã.
- Giữ ghế và tạo đơn có rate limit theo IP (khách không có user id).

## Endpoint

| Method | Path | Quyền |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/verify-email`, `/auth/verify-email/resend` | Công khai, có rate limit |
| POST | `/auth/login`, `/auth/google` | Công khai, có rate limit |
| POST | `/auth/refresh`, `/auth/logout` | Cookie + kiểm `Origin` |
| POST | `/auth/logout-all`, `/auth/password/change` | Đã đăng nhập |
| POST | `/auth/password/forgot`, `/auth/password/reset` | Công khai, có rate limit |
| GET, PATCH | `/me` | Đã đăng nhập |
| POST | `/me/email`, `/me/email/confirm` | Đã đăng nhập |
| GET, DELETE | `/me/sessions`, `/me/sessions/:id` | Đã đăng nhập |
| GET | `/users`, `/users/:id` | `users:read` |
| POST | `/users` | `users:create` |
| PATCH | `/users/:id` | `users:update` |
| POST | `/users/:id/password` | `users:update` |
| PATCH | `/users/:id/role` | `users:update-role` |
| POST | `/users/:id/ban`, `/users/:id/unban` | `users:ban` |
| GET | `/audit-logs` | `audit-logs:read` |

Admin không tự ban hoặc tự hạ vai trò của mình, và không hạ được admin cuối cùng. Tài khoản admin đầu tiên tạo bằng seed từ biến môi trường.

## Biến môi trường mới

| Biến | Dịch vụ | Ghi chú |
| --- | --- | --- |
| `JWT_SECRET` | api | ≥ 32 byte |
| `JWT_ISSUER`, `JWT_AUDIENCE` | api | |
| `AUTH_OTP_SECRET` | api | ≥ 32 byte, khác `JWT_SECRET` |
| `REDIS_URL` | api | Rate limit và OTP, xem [Redis](redis.md) |
| `GOOGLE_CLIENT_ID` | api | |
| `VITE_GOOGLE_CLIENT_ID` | web | Cùng giá trị, công khai |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | api | Chỉ dùng khi seed |
| `SERVICE_PRIVATE_KEY` | api | Ed25519 (base64 DER), ký token gọi dịch vụ khác (hiện là `notification`). Sinh bằng `npm run keys:service` |
| `API_SERVICE_PUBLIC_KEY` | notification | Khóa công khai đi cặp với khóa của `api` |
