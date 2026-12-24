# Auth, vai trò và quyền

## Mục tiêu và phạm vi

Đăng ký, đăng nhập, giữ phiên, quản lý tài khoản và phân quyền giữa web và `api`. Yêu cầu bảo mật gốc nằm ở mục 3.1 của đề.

Tài liệu mô tả xác thực và phân quyền theo rạp. API hỗ trợ đăng nhập bằng mật khẩu, gia hạn phiên bằng refresh cookie, đăng xuất phiên hiện tại và đăng xuất mọi thiết bị. API dùng access token để xác thực và kiểm quyền đọc người dùng.

## Quy tắc nghiệp vụ

### Đăng ký và xác thực email

- Khách đăng ký bằng email và mật khẩu. Mật khẩu mới dài 8–72 byte theo thiết kế. API dùng bcrypt cost 12 theo bảng công nghệ của đề.
- Đăng ký mới hoặc đăng ký lại với email chưa xác thực trả `201` khi `notification` xác nhận đã nhận yêu cầu gửi OTP. Email đã xác thực trả `409`. Với đăng ký lại, API cấp OTP trước khi ghi đè tên và mật khẩu, nên lỗi cooldown `429` giữ thông tin cũ.
- OTP có 6 chữ số, hết hạn sau 10 phút và mất hiệu lực sau 5 lần nhập sai. Chờ ít nhất 60 giây từ lần gửi trước mới được gửi lại. Mỗi người có một mã hiệu lực cho mỗi mục đích. Mã mới thay mã cũ.
- API chỉ xác thực email khi mã đúng và khớp với phiên bản mật khẩu hiện tại, rồi tạo phiên trong cùng transaction. Trước đó, đăng nhập bị chặn bằng `AUTH.EMAIL_NOT_VERIFIED` để web chuyển sang bước nhập OTP.
- Đăng ký, xác thực và gửi lại mã đều công khai và có rate limit. Xem [cách lưu và kiểm OTP](../architecture/redis.md#otp).

### Đăng nhập và phiên

- Email không tồn tại, thiếu password identity hoặc sai mật khẩu trả `401 AUTH.INVALID_CREDENTIALS`. Với mật khẩu đúng, tài khoản bị ban trả `403 AUTH.ACCOUNT_BANNED` và email chưa xác thực trả `403 AUTH.EMAIL_NOT_VERIFIED`. Đăng nhập giới hạn theo IP (`login-ip`) và theo hash email chuẩn hóa kết hợp IP (`login-email`).
- Web giữ access token trong bộ nhớ. JWT ký bằng jose với HS256, có hạn 15 phút. API chỉ chấp nhận HS256, kiểm issuer, audience, thời điểm phát và thời hạn. Khi xác minh, API cho phép lệch đồng hồ 2 giây ở hai biên nhưng vẫn từ chối token có `exp - iat` vượt 900 giây. Token có `iss`, `aud`, `exp`, `iat`, `sub` (user), `sid` (phiên) và `role`. Token của staff và manager có thêm claim `cid` chứa ID rạp. Route yêu cầu permission kiểm tra lại phiên, vai trò và rạp trong DB. Quyền suy từ vai trò theo [bảng quyền](#vai-trò-và-quyền).
- Refresh token là chuỗi ngẫu nhiên từ 32 byte. Web nhận qua cookie `HttpOnly`, `Secure`, `SameSite=Strict`, giới hạn trong `Path=/api/v1/auth`. Refresh và logout chỉ đọc token từ cookie và yêu cầu `Origin` có trong `CORS_ORIGINS`.
- Mỗi lần đăng nhập tạo một phiên. Phiên hết hạn theo thời gian không refresh (idle) hoặc giới hạn từ lúc đăng nhập (absolute), tùy mốc nào đến trước. Refresh chỉ gia hạn idle và luôn chặn ở mốc absolute.

| Mốc | Ghi nhớ đăng nhập | Không ghi nhớ |
| --- | --- | --- |
| Idle | 7 ngày | 1 ngày |
| Absolute | 30 ngày | 1 ngày |
| Cookie | `Expires` bằng mốc absolute | Cookie phiên trình duyệt |

- Tối đa 5 phiên hoạt động mỗi người. Đăng nhập thêm thì thu hồi phiên lâu nhất tính theo lần refresh cuối (`session_limit`).
- Refresh hợp lệ đánh dấu token cũ đã dùng rồi phát refresh token và access token mới cho cùng phiên. Gửi lại token đã dùng thu hồi toàn bộ phiên (`replay`) và trả `401 AUTH.INVALID_REFRESH_TOKEN`. Khi hai lần refresh dùng cùng một token, chỉ một lần có thể phát token mới. Lần còn lại thu hồi cả phiên, kể cả token vừa phát.
- Web (#59) phải thực hiện refresh theo cơ chế **single-flight giữa tất cả các tab**. Tại một thời điểm chỉ một request refresh được gửi cho cùng phiên. Các request và tab khác phải chờ và dùng kết quả của request đó. Hai tab tự refresh có thể làm cả hai mất phiên.
- Logout thu hồi phiên của cookie và xóa cookie. Logout mọi thiết bị cần Bearer token, thu hồi các phiên còn hiệu lực của người gọi và chỉ xóa cookie nếu nó thuộc cùng tài khoản. Route yêu cầu permission kiểm tra lại phiên. Route chỉ yêu cầu đăng nhập có thể chấp nhận access token đã phát đến khi hết hạn. Người dùng đã đăng nhập có thể xem hoặc thu hồi phiên của mình (`session_deleted`, theo thiết kế). Đổi mật khẩu thu hồi các phiên khác (`password_changed`), đặt lại mật khẩu hoặc ban thu hồi mọi phiên (`password_reset`, `account_banned`). Đăng nhập Google vào tài khoản chưa xác thực email thu hồi mọi phiên (`google_linked`). Admin đổi vai trò thu hồi mọi phiên của user đó (`role_changed`).
- Khi một luồng cần khóa nhiều bảng auth, lấy khóa theo thứ tự `users`, `auth_identities`, `auth_sessions`, `auth_refresh_tokens` để tránh deadlock. Áp dụng cho login, refresh, logout-all, đổi/đặt lại mật khẩu và ban.

### Đăng nhập Google

- Figma dùng nút chuẩn Google Identity Services (GIS). Web nhận ID token (`credential`) từ nút và gửi cho API. Luồng này không cần redirect hay Passport. Đăng nhập công khai, có rate limit.
- API kiểm ID token bằng jose và JWKS có cache của Google (`createRemoteJWKSet`). Chấp nhận issuer `https://accounts.google.com` hoặc `accounts.google.com`, kiểm audience theo cấu hình, token còn hạn và `email_verified` là `true`.
- Nếu đã có identity với provider `google` và cùng `sub`, dùng tài khoản đó. Nếu chưa có identity nhưng trùng email, liên kết với tài khoản có sẵn. Nếu tài khoản đó chưa xác thực email, xóa identity `password` và thu hồi mọi phiên trước khi liên kết, để người đăng ký trước bằng email của người khác mất quyền truy cập.
- Nếu chưa có tài khoản, tạo tài khoản đã xác thực email và chưa có identity `password`. Tạo phiên như đăng nhập bằng mật khẩu. Tài khoản bị ban vẫn bị chặn.
- Người dùng chỉ có Google có thể đặt mật khẩu bằng luồng quên mật khẩu.

### Mật khẩu và đổi email

- `GET /auth/password/options` yêu cầu đăng nhập và chỉ đọc password identity. Trả `change` nếu tài khoản đã có mật khẩu, nếu không trả `set_via_email`; `/me` không mang thông tin `hasPassword`.
- `POST /auth/password/forgot` luôn trả `202` với email hợp lệ để không tiết lộ tài khoản có tồn tại hay đang bị ban. Chỉ tài khoản `active` đã hết cooldown nhận OTP mục đích `password_reset`; email chưa có tài khoản, tài khoản bị ban và yêu cầu còn cooldown không phát mã hoặc gửi mail. Rate limit là 10/15 phút theo IP và 5/15 phút theo email. Redis lỗi trả `503`.
- `POST /auth/password/reset` là endpoint công khai có rate limit 10/15 phút theo email. OTP phải được gửi đến email hiện tại của tài khoản. Mã hợp lệ đặt hoặc cập nhật mật khẩu dài 8–72 byte UTF-8, xác thực email nếu cần và thu hồi mọi phiên với lý do `password_reset` trong cùng transaction. User không tồn tại, bị ban hoặc mã không hợp lệ trả `422 AUTH.OTP_INVALID`; 5 lần nhập sai trả `422 AUTH.OTP_ATTEMPTS_EXCEEDED`, Redis lỗi trả `503`. Tài khoản chỉ đăng nhập Google cũng dùng luồng này để đặt mật khẩu lần đầu.
- Đổi mật khẩu khi đang đăng nhập cần mật khẩu hiện tại. Tài khoản chưa có password identity phải đặt mật khẩu qua email.
- Đổi email khi đang đăng nhập gửi mã mục đích `email_change` tới email mới. Kiểm tra email mới đã được dùng ở bước xác nhận mã để tránh tiết lộ tài khoản ở bước gửi.

### Tài khoản nhân viên

- Staff, manager và admin do admin tạo. Staff và manager phải được gán một rạp.
- Tài khoản nhân viên được coi là đã xác thực email vì địa chỉ do admin nhập có thể chưa có hộp thư thật. Hệ thống không gửi mail mời.
- Nhân viên quên mật khẩu thì admin đặt lại, sau đó nhân viên tự đổi mật khẩu.
- Admin không tự ban, tự hạ vai trò hoặc hạ vai trò admin cuối cùng. Admin đầu tiên được tạo bằng [seed](guide.md#seed).
- Tạo, sửa, đổi vai trò, ban, gỡ ban và đặt lại mật khẩu cho user qua trang quản trị đều ghi audit log. Tài khoản đã có lịch sử được giữ lại và ban khi cần chặn truy cập.

## Luồng

### Đăng nhập bằng mật khẩu

```mermaid
sequenceDiagram
  participant Web as Web
  participant API as API
  participant DB as Postgres
  Web->>API: login
  API->>DB: Đọc tài khoản và identity
  API->>API: Kiểm mật khẩu
  alt Mật khẩu hợp lệ
    API->>DB: Khóa user và kiểm lại định danh
    API->>API: Kiểm trạng thái tài khoản và xác thực email
    API->>DB: Tạo phiên và lưu digest refresh token
    API-->>Web: Access token và cookie refresh
  else Sai thông tin đăng nhập
    API-->>Web: 401
  end
```

### Refresh

```mermaid
sequenceDiagram
  participant Web as Web
  participant API as API
  participant DB as Postgres
  Web->>API: refreshToken bằng cookie
  API->>API: Kiểm Origin
  API->>DB: Tìm digest và khóa tài khoản, phiên, token
  alt Phiên hợp lệ và token chưa dùng
    API->>DB: Consume token, gia hạn idle, lưu digest mới
    API-->>Web: Access token và cookie refresh mới
  else Token đã dùng
    API->>DB: Thu hồi phiên và commit
    API-->>Web: 401
  else Token hoặc phiên không hợp lệ
    API-->>Web: 401
  end
```

### Gửi email (đề xuất)

Outbox nằm ở notification. API gửi yêu cầu có timeout và token Ed25519 đến `notification`, kèm `idempotencyKey` để thử lại mà không gửi trùng. OTP nằm trong payload gửi đi. `notification` lưu yêu cầu vào outbox, gửi ngay và xóa mã khỏi payload khi gửi xong. Nếu SMTP lỗi, [job nền](../architecture/backend.md#job-nền) thử lại. Nếu `notification` đang ngủ hoặc timeout, API vẫn báo đăng ký thành công, ghi log lỗi và người dùng có thể bấm gửi lại mã.

```mermaid
sequenceDiagram
  participant Web as Web
  participant API as API
  participant Redis as Redis
  participant Notify as Notification
  participant SMTP as SMTP
  Web->>API: Đăng ký hoặc yêu cầu gửi lại mã
  API->>Redis: Lưu hash của OTP
  API->>Notify: Yêu cầu gửi mail kèm token dịch vụ
  Notify->>Notify: Lưu yêu cầu vào outbox
  Notify->>SMTP: Gửi OTP qua email
  Notify->>Notify: Xóa OTP khỏi payload khi gửi xong
```

## Trạng thái

Tài khoản mới tạo có trạng thái `active`. Xác thực email là thông tin riêng, được kiểm khi đăng nhập.

```mermaid
stateDiagram-v2
  [*] --> active
  active --> banned: Admin ban và thu hồi phiên
  banned --> active: Admin gỡ ban
```

```mermaid
stateDiagram-v2
  [*] --> active
  active --> active: Refresh hợp lệ
  active --> expired: Qua mốc idle hoặc absolute
  active --> revoked: Thu hồi phiên
```

## Dữ liệu

- `users` giữ hồ sơ và trạng thái tài khoản. `auth_identities` tách các cách đăng nhập để một hồ sơ liên kết được nhiều provider.
- `auth_sessions` cho phép quản lý phiên theo thiết bị. `auth_refresh_tokens` chỉ giữ SHA-256 của token, kể cả token đã dùng, để phát hiện replay.
- Xem [Schema và migration API](../architecture/database.md#schema-api), kể cả thiết kế `audit_logs`. `notification` nhận việc gửi mail qua [outbox](../architecture/database.md#schema-notification). OTP chỉ lưu bản băm HMAC trong [Redis](../architecture/redis.md#otp).

### Nâng cấp phạm vi rạp

Sơ đồ chỉ hiển thị các cột liên quan đến phân công nhân viên, thu hồi phiên và phạm vi của audit.

```mermaid
erDiagram
    cinemas o|--o{ users : cinema_id
    users ||--o{ auth_sessions : user_id
    users ||--o{ audit_logs : actor_id
    cinemas o|--o{ audit_logs : cinema_id
    cinemas {
        uuid id PK
    }
    users {
        uuid id PK
        varchar role
        uuid cinema_id FK "staff và manager"
    }
    auth_sessions {
        uuid id PK
        uuid user_id FK
        timestamptz revoked_at
        text revoked_reason "cinema_changed hoặc role_changed"
    }
    audit_logs {
        uuid id PK
        uuid actor_id FK
        uuid cinema_id FK "nếu có phạm vi rạp"
        text action
        text target_type
        uuid target_id "khóa UUID"
        text target_key "mã hoặc khóa ghép"
    }
```

Migration #105 chạy sau hai migration catalog. Với DB sạch, chạy `npm run db:migrate` bình thường. Khi có dữ liệu cũ, sao lưu và dừng tiến trình ghi theo contract cũ trước khi nâng cấp.

1. Kiểm tra `SELECT id, role, status FROM api.users WHERE role IN ('staff','manager')` kể cả tài khoản đã ban. Hai tài khoản seed `demo-staff@cinema.local` và `demo-manager@cinema.local` đúng vai trò sẽ được gán cho rạp có slug `cinema-demo`, trừ khi đã chỉ định mapping.
2. Nếu có nhân viên thật, triển khai #77 trước, tạo các rạp đích rồi tạo bảng hỗ trợ bên dưới trong schema API. Điền một cặp ID đã xác nhận cho mỗi người. Bảng này chỉ dùng trong đợt nâng cấp.
3. Chạy migration #105. Mapping trùng, user sai vai trò, rạp thiếu hoặc đã đóng đều làm migration thất bại. Nếu còn thiếu người, lỗi ghi số lượng theo vai trò. Sửa mapping rồi chạy lại. Khi đã đối chiếu `users.cinema_id`, dọn bảng hỗ trợ nếu đã tạo.
4. Triển khai API, kiểm tra đăng nhập và refresh theo [quy tắc token](#vai-trò-và-quyền). Seed demo chạy lại giữ nguyên rạp của tài khoản đã có. Không chạy seed demo trên production.

```sql
CREATE TABLE api.employee_cinema_backfill (
  user_id uuid PRIMARY KEY,
  cinema_id uuid NOT NULL
);
```

FK từ user và audit tới rạp đều dùng RESTRICT. Index `users(cinema_id)` chỉ gồm người có rạp. Rollback #105 xóa thông tin phân rạp và đổi lý do `cinema_changed` thành `logout_all`. Nếu audit đã có dữ liệu không biểu diễn được bằng schema cũ, rollback sẽ dừng để bảo toàn lịch sử. Dùng bản backup trước nâng cấp nếu cần quay lại.

## Quyền

### Vai trò và quyền

Đề cố định bốn vai trò và bảng quyền được quản lý bằng code, nên DB không cần bảng vai trò hay quyền. [Mã nguồn `@repo/contracts`](../../packages/contracts/src/auth/) định nghĩa `ROLES`, `CINEMA_ROLES`, `PERMISSIONS`, `ROLE_PERMISSIONS` và `can()`. Admin có mọi quyền. `ROLE_PERMISSIONS` liệt kê quyền theo vai trò. Thiết kế phạm vi rạp dựa trên vai trò và rạp được gán cho tài khoản.

| Vai trò | Phạm vi theo thiết kế |
| --- | --- |
| `admin` | Mọi rạp |
| `manager`, `staff` | Rạp được gán cho tài khoản và ghi trong claim `cid` |
| `customer` | Dữ liệu của chính mình. Service kiểm chủ sở hữu |

| Quyền | Staff | Manager | Admin |
| --- | --- | --- | --- |
| `tickets:check-in` | Có | Có | Có |
| `counter:serve` | Có | Có | Có |
| `refunds:process` | Có | Có | Có |
| `orders:read` | | Có | Có |
| `reports:read` | | Có | Có |
| `payments:reconcile` | | | Có |

Bảng trên chỉ gồm quyền vận hành thêm từ #267.

- `authenticate` kiểm JWT và gắn `req.auth = { userId, sessionId, role, cinemaId? }`. `authorize` trả 403 nếu vai trò thiếu quyền. Đọc danh sách và chi tiết người dùng cần `users:read`. Các thao tác quản trị dùng `users:create`, `users:update` (gồm đặt lại mật khẩu), `users:update-role`, `users:update-cinema`, `users:ban` (gồm gỡ ban) và `audit-logs:read` cho nhật ký.
- Với tài nguyên theo rạp, service dùng `scopeToCinema(auth)` để lọc danh sách (`undefined` là mọi rạp). Khi đọc một tài nguyên, nếu `inCinemaScope(auth, cinemaId)` trả `false` thì trả lỗi 404 của tài nguyên đó để không lộ dữ liệu rạp khác.
- Web dùng `can(session.role, permission)` để ẩn menu, nút và chặn route. API luôn kiểm quyền. Khi đổi vai trò hoặc rạp của nhân viên, thu hồi mọi phiên vì token mang vai trò và rạp.
- Xem và sửa hồ sơ, đổi email, xem và xóa phiên của chính mình đều dùng `access: 'authenticated'`. Các route như `/me` và `/me/sessions` kiểm tra JWT tại middleware nhưng không tra lại phiên ở bước này. Access token đã cấp có thể còn dùng được đến khi hết hạn, tối đa 15 phút từ lúc cấp. Thu hồi phiên chặn refresh ngay.

#### Áp dụng cho route vận hành

`checkAccess` thực hiện hai truy vấn song song trên mỗi request có permission, một cho phiên và một cho tài khoản cùng rạp. Nếu số liệu thực tế cho thấy đây là điểm nghẽn, cân nhắc tối ưu truy vấn và kiểm thử lại khả năng từ chối ngay sau khi thu hồi phiên hoặc đổi rạp.

- Staff và manager đọc dữ liệu vận hành theo [danh sách quyền dùng chung](../../packages/contracts/src/auth/permissions.ts). Staff và manager cùng soát vé, phục vụ quầy và hoàn tiền. Manager có thêm `showtimes:manage`, `orders:read`, `reports:read`. Admin quản lý danh mục, bảng giá và phân công nhân viên. Route catalog công khai dùng `public` để mọi người xem được tất cả rạp đang hoạt động.
- Sau khi kiểm quyền, middleware đối chiếu phiên còn hạn, user active, role và rạp hiện hành. Nếu sai, trả 401. Token cũ của staff/manager thiếu `cid` cũng trả 401. Client có thể thử refresh một lần để nhận token mới. Phiên bị thu hồi phải đăng nhập lại.
- Lọc danh sách theo rạp trước phân trang và đếm. Không để `cinemaId` do client gửi ghi đè phạm vi. Với chi tiết và thao tác ghi, kiểm tra rạp từ tài nguyên trong DB, trả cùng lỗi 404 cho ngoài phạm vi và không tồn tại. Xem [test route vận hành](../../apps/api/test/modules/users/http/admin-users.routes.cinema.int.test.ts).
- Khi tạo nhân viên hoặc chuyển từ admin/customer sang staff/manager, gửi `cinemaId`. Khi đổi giữa hai vai trò rạp, bỏ qua trường này để giữ rạp hiện tại. Chuyển ra khỏi nhóm này tự xóa rạp. Chỉ đổi rạp dùng `PUT /admin/users/:id/cinema`. Có thể phân công trước khi rạp hoạt động, trừ rạp đã đóng.
- Cập nhật role và rạp trong cùng một lệnh SQL. Thay đổi thực sự thu hồi phiên và ghi audit trong cùng transaction. Nếu cùng đổi role và rạp, ưu tiên `role_changed` và ghi cả hai trường. Chỉ đổi rạp dùng `cinema_changed`. Gán lại rạp cũ không tạo audit hoặc thu hồi phiên.

### Khách vãng lai

Khách chưa có tài khoản có thể xem phim, xem lịch chiếu, tìm kiếm, đặt vé, tra cứu và hủy vé theo [quy tắc đặt vé](README.md#đặt-vé-cho-khách-vãng-lai-thiết-kế). Khách vãng lai không có vai trò riêng.

| `access` | Điều kiện | `auth` trong handler | Ví dụ |
| --- | --- | --- | --- |
| `public` | Mọi người. Token gửi kèm bị bỏ qua | `undefined` | Phim, suất chiếu, tìm kiếm, gửi và xác minh OTP để tra cứu đơn |
| `optional` | Khách hoặc người đăng nhập. Token gửi kèm phải hợp lệ | `AuthContext \| undefined` | Giữ ghế, tạo đơn, thanh toán |
| `authenticated` | Đã đăng nhập | `AuthContext` | Hồ sơ, lịch sử đặt vé |
| Một quyền | Vai trò có quyền đó | `AuthContext` | Quản trị |

Token sai trên route `optional` trả 401 để web refresh rồi gọi lại và tránh tạo đơn khách cho người đang đăng nhập.

## Tham chiếu

- Tra `operationId` trong Swagger UI tại `/docs` hoặc [spec OpenAPI](../../apps/api/openapi.json). Các operation xác thực và quản lý phiên gồm `register`, `verifyEmail`, `resendVerificationEmail`, `login`, `refreshToken`, `logout`, `logoutAll`, `listMySessions`, `revokeMySession`, `changePassword`, `getPasswordOptions`, `forgotPassword`, `resetPassword`, `requestEmailChange` và `confirmEmailChange`. Quản trị đọc người dùng dùng `listUsers`, `getUser`.
- Cấu hình xem [API](../../apps/api/.env.example), [web](../../apps/web/.env.example) và [notification](../../apps/notification/.env.example).

## Phiên đăng nhập trên web

- [Module auth](../../apps/web/src/features/auth) cung cấp `useSession()`. Khi mở web, `initSession` thử refresh và gọi `/me`. Nếu không khôi phục được phiên, trang công khai vẫn mở bình thường.
- `RequireAuth` bảo vệ route theo role hoặc permission. Chưa đăng nhập thì chuyển tới login, thiếu quyền thì về `/403`. Luôn kiểm tra `returnTo` bằng `safeReturnTo` để chặn chuyển hướng ra ngoài ứng dụng.
- [Client HTTP](../../apps/web/src/api/client.ts) chỉ giữ access token trong bộ nhớ. Khi request Bearer gặp 401, client có thể refresh rồi gửi lại một lần. Các tab phối hợp bằng Web Locks và BroadcastChannel để tránh dùng lại refresh token đã rotate.
- `signIn` tải hồ sơ và báo cho các tab khác. `signOut` chỉ xóa phiên local khi đăng xuất thành công hoặc server trả 401. Nếu lỗi khác, giữ phiên và báo lỗi cho người dùng.
- Login và đăng ký dùng chung AuthPage. Sau khi đăng ký, người dùng xác minh mã 6 số tại `/verify-email`. Nút gửi lại dựa trên Retry-After hoặc thời điểm gửi mã.
