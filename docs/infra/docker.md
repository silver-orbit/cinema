# Docker

## Chạy hạ tầng local

Từ thư mục gốc, chạy `npm run docker:infra` để khởi động Postgres và Mailpit. Khi cả hai đã sẵn sàng, chạy `npm run dev` theo [hướng dẫn chạy local](../setup/local-development.md).

| Dịch vụ | Địa chỉ trên máy |
| --- | --- |
| Postgres | `127.0.0.1:5432` |
| Mailpit SMTP | `localhost:1025` |
| Mailpit UI | `http://localhost:8025` |

## Database

Postgres có một database `cinema`. Mỗi backend dùng user và schema riêng:

| Service | User | Schema |
| --- | --- | --- |
| `api` | `api` | `api` |
| `payment` | `payment` | `payment` |
| `notification` | `notification` | `notification` |

- Service `db-init` chạy [`docker/postgres/init.sql`](../../docker/postgres/init.sql) bằng user admin mỗi lần khởi động: tạo các user trên nếu chưa có, đặt mật khẩu và cho quyền tạo schema. Script chạy lại nhiều lần không sao.
- Mỗi service giữ migration và seed riêng. CLI dùng chung từ `@repo/backend/database` tạo schema rồi chạy migration của service. User của service này không đọc được schema của service khác.
- `npm run docker:infra` chạy cả `db-init`. Sau đó chạy `npm run db:setup` ở thư mục gốc để migrate và seed cả ba service.
- Image backend chỉ chạy `migrate` khi khởi động. Compose ghi đè thành `setup` (migrate + seed) để có dữ liệu mẫu khi chạy local.
- Trên Supabase, chạy `init.sql` một lần bằng user admin qua Session pooler (`psql`), truyền mật khẩu qua `-v api_password=…`. User đăng nhập qua pooler có dạng `<user>.<project-ref>`.

Compose đọc `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` và mật khẩu của ba user (`API_DB_PASSWORD`, `PAYMENT_DB_PASSWORD`, `NOTIFICATION_DB_PASSWORD`) từ `docker/.env`. Giá trị mặc định khớp với `.env.example` của từng backend. Nếu đổi các giá trị này, cập nhật `DATABASE_URL` trong `.env` của từng backend chạy trực tiếp trên máy. Với backend trong container, Compose tự tạo URL từ các giá trị đó và dùng tên máy chủ `postgres`. Tránh ký tự cần mã hóa trong URL kết nối.

`npm run docker:down` dừng và gỡ các container, giữ lại volume Postgres. Để reset database local, chạy `docker compose -f docker/compose.yaml down -v` rồi khởi động lại hạ tầng. Tùy chọn `-v` xóa toàn bộ dữ liệu trong volume Postgres. Mở giao diện Mailpit để xem email ứng dụng đã gửi.

## Chạy cả hệ thống bằng Docker

Dừng các backend đang chạy trực tiếp trên máy để giải phóng cổng 3000–3002. Chạy `npm run docker:up` để build bốn image và khởi động cả hệ thống ở chế độ nền. Để xem log ngay trong terminal, chạy `docker compose up --build` trong thư mục `docker/`.

Để dev trong container với hot reload, chạy `npm run docker:local`. Xem [lệnh Compose tương đương](../setup/local-development.md#dev-trong-docker).

Compose dùng `/health` để kiểm tra trạng thái các backend, chờ API đạt health check rồi mới khởi động web. Web chạy qua Nginx tại `http://localhost:8080`.

Dùng `npm run docker:logs` để theo dõi log. Nếu chỉ cần build image, chạy `docker compose -f docker/compose.yaml build` hoặc thêm tên app, chẳng hạn `api`. Khi thử xong, chạy `npm run docker:down`.

## Image

Mỗi app có Dockerfile riêng trong `apps/<app>/`. Build từ gốc repo để dùng `package-lock.json` chung:

```bash
docker build -f apps/api/Dockerfile -t cinema-api .
```

Dockerfile gồm các stage:

| Stage | Việc |
| --- | --- |
| `pruner` | Chạy `turbo prune <app> --docker` để chỉ giữ app đó và các package nó dùng. `out/json` chứa `package.json` và lockfile đã cắt, `out/full` chứa mã nguồn |
| `deps` | `npm ci` từ `out/json`. Sửa mã nguồn hoặc `package.json` của app khác không làm mất cache của lớp này |
| `dev` | Thêm mã nguồn, chạy `npm run dev`. `compose.local.yaml` dùng stage này để dev trong container có hot reload |
| `build` | `npm run build` |
| `runner` | Image chạy thật: chỉ cài dependency production rồi copy `dist` (web dùng Nginx) |

- Tên package truyền cho `turbo prune` là `name` trong `package.json` của app, ví dụ `cinema-api`.
- Image backend dùng đầu ra của tsup, đã bundle code từ `@repo/backend` và `@repo/contracts`. Image chạy bằng user `node` với `NODE_ENV=production`.
- Image backend tự chạy `migrate` rồi mới chạy server (`CMD` trong Dockerfile), nên mọi môi trường khởi động giống nhau. Migration lỗi thì container dừng với mã lỗi.
- CI gắn nhãn `org.opencontainers.image.revision` (commit) và `org.opencontainers.image.source` cho image. Xem bằng `docker buildx imagetools inspect <image> --format '{{json .Image.Config.Labels}}'`.
- Web cần thêm `apps/api/openapi.json` để sinh client nên Dockerfile copy riêng file này. Build arg `VITE_API_BASE` mặc định là `/api/v1`. Image web chạy Nginx: trả `index.html` cho mọi đường dẫn của SPA và chuyển `/api/` sang service `api` trong mạng Docker.
- `.dockerignore` ở gốc repo chỉ cho phép manifest, `apps/` và `packages/`, bỏ `node_modules`, `dist`, `.env*` và code sinh ra.

## Chạy thử một image backend

Cần một Postgres có user và schema của service đó:

```bash
docker run --rm -p 3000:3000 -e DATABASE_URL=postgres://api:api@host.docker.internal:5432/cinema cinema-api
```

Mở `http://localhost:3000/health`.

Image được build và đẩy lên GHCR trong [workflow staging](../workflow/deploy.md#staging). Render lấy image backend từ GHCR; web chạy trên Vercel (xem [môi trường](../architecture/overview.md#môi-trường)).
