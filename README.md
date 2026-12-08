# cinema

Hệ thống đặt vé xem phim trực tuyến cho chuỗi rạp.

## Cấu trúc

| Thư mục | Vai trò |
| --- | --- |
| [`apps/web`](apps/web) | SPA viết bằng React 19, Vite và TypeScript |
| [`apps/api`](apps/api) | API chính cho auth, quản lý phim, rạp, suất chiếu, giá vé, đặt vé và báo cáo |
| [`apps/payment`](apps/payment) | Dịch vụ thanh toán qua payOS, có chế độ giả lập khi chạy local |
| [`apps/notification`](apps/notification) | Dịch vụ thông báo, gửi email qua outbox |
| [`packages/backend`](packages/backend) | HTTP middleware, exception, logger, client gọi dịch vụ khác và công cụ Knex dùng chung cho ba backend |
| [`packages/contracts`](packages/contracts) | Response, schema Zod và kiểu dữ liệu dùng chung giữa các backend và web |
| `docs` | Tài liệu dự án |

Các app và package dùng chung thuộc npm workspaces, dùng một `package-lock.json` ở gốc. Mỗi app có `package.json`, `.env.example` và README riêng. Các dịch vụ giao tiếp qua REST theo spec OpenAPI, mỗi dịch vụ build và deploy riêng.

## Bắt đầu

Cài Node.js 24, Docker và các dependency, rồi tạo file `.env` theo [hướng dẫn chạy local](docs/setup/local-development.md). Sau đó, dùng Docker để chạy Postgres, Redis và Mailpit, rồi khởi động các app trên máy.

```bash
npm run docker:infra
npm run db:setup
npm run dev
```

## Script

Các script ở thư mục gốc hỗ trợ chạy và build cả hệ thống. Khi chỉ làm trên một app, chạy lệnh trong thư mục app đó hoặc dùng `npm test -w apps/web` từ thư mục gốc.

| Script | Dùng để |
| --- | --- |
| `dev` | Chạy đồng thời cả bốn app |
| `install:all` | Chạy `npm ci` ở gốc để cài tất cả workspace |
| `build` | Build cả bốn app bằng Turbo |
| `check` | Chạy lint, typecheck, unit test và build bằng Turbo |
| `lint`, `typecheck` | Chạy riêng từng bước kiểm tra |
| `test` | Chạy unit test không cần Postgres hay Redis |
| `test:int` | Chạy test tích hợp sau khi khởi động Postgres và Redis |
| `test:coverage` | Chạy unit test và tạo báo cáo coverage |
| `docker:infra` | Khởi động Postgres, Redis và Mailpit, tạo user Postgres cho từng service |
| `db:setup` | Migrate và seed database của cả ba backend |
| `docker:local` | Chạy dev trong container có hot reload |
| `docker:up` | Build image và chạy cả hệ thống bằng Docker |
| `docker:down`, `docker:logs` | Dừng hệ thống hoặc xem log |
| `format`, `format:check` | Format hoặc kiểm tra format bằng Prettier |
| `prepare` | Cài Git hooks tự động khi cài dependency ở thư mục gốc |

## Docker

Chạy `npm run docker:up` để khởi động cả hệ thống ở chế độ nền. Để xem log ngay trong terminal, chạy `docker compose up --build` trong thư mục `docker/`.

Chạy `npm run docker:local` để dev trong container có hot reload. Xem thêm [lệnh Compose tương đương](docs/setup/local-development.md#dev-trong-docker).

| Dịch vụ | Địa chỉ trên máy | Chạy khi |
| --- | --- | --- |
| Postgres | `127.0.0.1:5432` | Chạy hạ tầng hoặc cả hệ thống |
| Redis | `127.0.0.1:6379` | Chạy hạ tầng hoặc cả hệ thống |
| Mailpit SMTP | `localhost:1025` | Chạy hạ tầng hoặc cả hệ thống |
| Mailpit UI | `http://localhost:8025` | Chạy hạ tầng hoặc cả hệ thống |
| API | `http://localhost:8080/api/v1` qua Nginx, `http://127.0.0.1:3000` khi dev trong Docker | Cả hệ thống |
| Payment | `http://localhost:3001` | Cả hệ thống |
| Notification | `http://localhost:3002` | Cả hệ thống |
| Web (Nginx) | `http://localhost:8080` | Cả hệ thống |

Xem cách cấu hình hạ tầng, thử image và reset database local trong [hướng dẫn Docker](docs/infra/docker.md).

## CI/CD

```mermaid
flowchart LR
  pr[Pull request] -->|ci.yml: lint, test, build| develop
  develop -->|staging.yml| ghcr[(GHCR image sha-7)]
  ghcr -->|Render API: deploy| render[Render: api, payment, notification]
  develop -->|staging.yml| vercel[Vercel: web]
  render -->|Render API: deploy live| tag[tag staging]
  develop -->|PR, merge commit| main
  main -->|release.yml: tag staging images vX.Y.Z| release[GitHub Release]
  release -->|production.yml: chọn version, duyệt| prod[Production]
```

| Bước | Khi nào | Làm gì |
| --- | --- | --- |
| [CI](docs/workflow/ci.md) | Mỗi PR vào `develop` hoặc `main` | Kiểm tra tiêu đề PR, format và audit. Chạy lint, unit test với coverage, test tích hợp, build và typecheck cho app bị ảnh hưởng (`turbo --affected`). Build image khi PR vào `main` |
| [Staging](docs/workflow/deploy.md#staging) | Merge vào `develop` | Build image backend lên GHCR, deploy lên Render và chờ Render báo deploy `live`, gắn tag `staging`; deploy web lên Vercel |
| [Release](docs/workflow/deploy.md#release) | Manual trên `main` | Tạo version `vX.Y.Z`: gắn tag cho image `staging` đang chạy (không build lại), tạo GitHub Release. Không deploy |
| [Production](docs/workflow/deploy.md#production) | Manual, nhập version | Deploy version có sẵn lên Render và Vercel sau khi lead duyệt. Chạy với version cũ để rollback |
| [Database Backup](docs/workflow/deploy.md#backup-và-khôi-phục) | Hằng ngày lúc 02:00 giờ Việt Nam hoặc chạy tay | Sao lưu database staging và production lên Cloudflare R2, giữ 30 ngày |

| Môi trường | Backend | Web | Database |
| --- | --- | --- | --- |
| Local | `npm run dev` hoặc Docker Compose | Vite hoặc Nginx | Postgres trong Compose |
| Staging | Render (`api-staging.<domain>`, còn lại `*.onrender.com`) | Vercel (`staging.<domain>`) | Supabase |
| Production | Render (`api.<domain>`, còn lại `*.onrender.com`) | Vercel (`<domain>`) | Supabase |

## Tài liệu

Xem hướng dẫn cài đặt, Docker, CI, kiến trúc và quy ước làm việc trong [mục lục tài liệu](docs/README.md).
