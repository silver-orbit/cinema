# Chạy local

## Yêu cầu

- Node.js 24 theo `.nvmrc`. Nếu dùng nvm, chạy `nvm install` rồi `nvm use`.
- Docker và Docker Compose v2 để chạy hạ tầng hoặc cả hệ thống.

## Cài đặt lần đầu

Từ thư mục gốc, chạy `npm ci` hoặc `npm run install:all` để cài dependency cho tất cả workspace. Script `prepare` dùng Lefthook để cài Git hooks.

Chép file mẫu thành `.env` ở những thư mục chưa có file này.

```bash
cp docker/.env.example docker/.env
cp apps/api/.env.example apps/api/.env
cp apps/payment/.env.example apps/payment/.env
cp apps/notification/.env.example apps/notification/.env
cp apps/ai/.env.example apps/ai/.env
cp apps/web/.env.example apps/web/.env
```

Compose dùng `docker/.env`. Khi chạy trực tiếp trên máy, mỗi ứng dụng đọc file `.env` trong thư mục riêng. Backend mặc định dùng chế độ `development` khi chưa đặt `NODE_ENV`. Khi chạy API trên máy, điền `JWT_SECRET` và `AUTH_OTP_SECRET` trong `apps/api/.env` theo [file mẫu](../../apps/api/.env.example). Khi chạy API trong Compose, điền `API_JWT_SECRET` và `API_AUTH_OTP_SECRET` theo [file mẫu của Compose](../../docker/.env.example).

Từ thư mục gốc, chạy `npm run keys:service` để tạo cặp khóa Ed25519 cho API gọi các dịch vụ khác. Chạy trực tiếp trên máy thì đặt giá trị `private` vào `SERVICE_PRIVATE_KEY` của `apps/api/.env` và giá trị `public` vào `API_SERVICE_PUBLIC_KEY` của `apps/notification/.env`, `apps/payment/.env` và `apps/ai/.env`. Khi chạy bằng Compose, đặt hai giá trị tương ứng vào `API_SERVICE_PRIVATE_KEY` và `API_SERVICE_PUBLIC_KEY` của `docker/.env`. Xem [cách dùng token dịch vụ](../../packages/backend/README.md#token-giữa-các-dịch-vụ).

## Chạy app trên máy

Chạy `npm run docker:infra` để khởi động Postgres, Redis và Mailpit rồi tạo user Postgres cho từng service, chạy `npm run db:setup` để migrate và seed, rồi chạy `npm run dev` ở thư mục gốc để chạy tất cả app. Mỗi khi pull về có migration mới hoặc khi hết lịch chiếu mẫu, chạy lại `npm run db:setup`. Để chạy một phần, dùng `npm run dev:api` (chỉ API), `npm run dev:be` (các backend) hoặc `npm run dev:web` (web kèm API mà web gọi tới). Các lệnh này dùng `turbo --filter`. Cũng có thể chạy `npm run dev` trong thư mục một app.

Trợ lý AI cần `OPENAI_API_KEY`, xem [README của ai](../../apps/ai/README.md). Backend dùng `tsx watch` để tự khởi động lại khi mã thay đổi, kể cả code trong `packages/` mà app import. Mở web tại `http://localhost:5173`. Vite chuyển request `/api` và `/share` sang backend ở cổng 3000. Web sinh client gọi API từ `apps/api/openapi.json` trước mỗi lần chạy `dev`, `build`, `typecheck` và `test` (xem [OpenAPI](../architecture/openapi.md)).

## Dev trong Docker

Để dev trong container với hot reload, dừng các app đang chạy trên máy rồi chạy lệnh sau từ thư mục gốc.

```bash
npm run docker:local
```

Có thể chạy lệnh Compose tương đương từ thư mục gốc.

```bash
docker compose -f docker/compose.yaml -f docker/compose.local.yaml up --build --watch
```

Mở web tại `http://localhost:5173`. Vite gọi API qua mạng Compose. Để mở Swagger UI hoặc gọi API trực tiếp khi debug, dùng `http://127.0.0.1:3000`. API tắt tin cậy proxy trong cấu hình dev này, nên các request qua Vite dùng chung IP upstream để tính giới hạn. Compose Watch đồng bộ code web và `packages/contracts/src/` vào container, rồi khởi động lại web khi spec OpenAPI đổi. Orval sinh client trong container. Backend đọc code qua bind mount và tự khởi động lại khi code app hoặc code trong `packages/backend/src/`, `packages/contracts/src/` thay đổi. Docker local dùng stage `dev` trong cùng Dockerfile với bản build thông thường. Khi đổi dependency hoặc cấu hình app, dừng rồi chạy lại lệnh trên để build lại image. Dùng `npm run docker:down` để dừng và gỡ container.

## Chạy cả hệ thống bằng Docker

Khi muốn thử image dùng để publish, dừng các app đang chạy trực tiếp trên máy rồi chạy `npm run docker:up`. Mở web tại `http://localhost:8080`. API nhận request qua `http://localhost:8080/api/v1`. Để thử riêng `/docs`, xem [cách chạy một image backend](docker.md#chạy-thử-một-image-backend).

## Kiểm tra

- Trong thư mục app, chạy `npm run lint`, `npm run typecheck`, `npm test` và `npm run build`.
- `npm run build`, `npm run lint`, `npm run typecheck` và `npm test` ở thư mục gốc chạy qua Turbo.
- `npm test` và `npm run test:coverage` chạy unit test khi chưa khởi động Postgres hay Redis. Với test tích hợp, chạy `npm run docker:infra` rồi `npm run test:int`.
- `npm run format:check` kiểm tra format bằng Prettier.
- `npm run check` chạy lint, typecheck, unit test và build cho các workspace. Lefthook dùng lệnh này trước khi push, còn CI chạy các bước tương ứng trong các job riêng.

Xem thêm [Docker](docker.md) và [CI](../workflow/ci.md).

## Dữ liệu mẫu

`npm run db:setup` nạp 3 rạp Cinova, 9 phòng, 20 phim, bắp nước và lịch chiếu 10 ngày khi có `SEED_DEMO_PASSWORD` (đã có sẵn trong [file mẫu](../../apps/api/.env.example)). Không cần key TMDB, chỉ cần mạng để tải poster. Giá bằng 1/10 giá thường để tiện thử thanh toán.

| Lệnh | Khi nào dùng |
| --- | --- |
| `npm run db:setup` | Lần đầu, sau khi pull, hoặc để nối thêm lịch chiếu. Chỉ thêm dòng còn thiếu, giữ nguyên dữ liệu đang có |
| `npm run db:reset` | Muốn làm lại từ đầu. **Xóa hết** dữ liệu của mọi backend, gồm tài khoản và đơn tự tạo, rồi chạy như `db:setup` |

- `db:reset` chỉ chạy với database trên máy (`localhost`, `127.0.0.1`, `::1`) và từ chối khi `NODE_ENV=production`. Dừng các backend trước khi chạy, xong thì đăng nhập lại.
- Database tạo trước khi có dữ liệu mẫu này thì staff và manager demo vẫn thuộc "Rạp Demo" không có suất. Bắp nước mẫu cũng giữ giá cũ. Chạy `db:reset` một lần để có rạp và giá mới.
- Chạy cả hệ thống bằng Compose thì làm lại từ đầu bằng `docker compose down -v` trong thư mục `docker/`.

## Tài khoản demo và Google sign-in

- Seed admin đọc `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` và `SEED_ADMIN_NAME`. Tài khoản trùng email được giữ nguyên.
- Đặt `SEED_DEMO_PASSWORD` để tạo bốn tài khoản `demo-<role>@cinema.local` với role là customer, staff, manager hoặc admin. Staff và manager thuộc rạp Cinova Sài Gòn. [Dữ liệu mẫu](#dữ-liệu-mẫu) cũng dùng biến này. Staging phải dùng mật khẩu riêng. **Không đặt biến này ở production.**
- Để thử đăng nhập Google, tạo OAuth client loại Web application trong Google Cloud Console. Khi ứng dụng ở trạng thái Testing, thêm email thử vào Test users. Khai báo JavaScript origins `http://localhost:5173` và `http://localhost:8080` nếu chạy Docker. Nút đăng nhập dùng ID token, không cần redirect URI.
- Dùng cùng Client ID cho `GOOGLE_CLIENT_ID` phía API và `VITE_GOOGLE_CLIENT_ID` phía web. Không đưa client secret vào web. Thiếu Client ID thì nút Google bị vô hiệu hóa và API Google trả 503.

## Thanh toán giả lập

Compose local chọn `mock`, dùng chung public key của API với Notification và mở Payment ở `127.0.0.1:3001`. Khi chạy bằng npm, cấu hình [Payment](../../apps/payment/README.md) theo file mẫu. Xem [hướng dẫn Postman và cURL](../feature/payment.md#thử-tích-hợp) để tạo giao dịch và mô phỏng kết quả.
