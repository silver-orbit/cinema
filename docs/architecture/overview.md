# Kiến trúc

Mỗi app trong `apps/` là một npm workspace. Các dịch vụ backend dùng chung phần hạ tầng HTTP và logger từ `@repo/backend` và đều có endpoint `/health`. Backend và web chia sẻ schema response qua `@repo/contracts`.

| Ứng dụng | Công nghệ | Cổng trên máy | Vai trò |
| --- | --- | --- | --- |
| `api` | Express 5, TypeScript | 3000 | Auth, quản lý danh mục phim và rạp, suất chiếu, giá vé, đặt vé và báo cáo |
| `payment` | Express 5, TypeScript | 3001 | Tạo và đối soát giao dịch qua PayOS hoặc mock local |
| `notification` | Express 5, TypeScript | 3002 | Xử lý thông báo và gửi email |
| `ai` | Express 5, AI SDK, TypeScript | 3003 | Trợ lý AI, gọi model và trả lời dần bằng SSE |
| `web` | React, Vite, TypeScript | 5173 với Vite, 8080 với Docker | Giao diện đặt vé, gọi API qua `/api` |

## Phụ thuộc workspace

Phụ thuộc chỉ đi một chiều: `apps/` → `@repo/backend` → `@repo/contracts`. Web chỉ dùng `@repo/contracts`, nên contracts không import package nào khác ngoài `zod`. Package không import code trong `apps/`. Cách dùng từng package xem README của nó: [`@repo/backend`](../../packages/backend/README.md), [`@repo/contracts`](../../packages/contracts/README.md).

## Giao tiếp và dữ liệu

Các dịch vụ dùng REST API với dữ liệu dạng JSON.

| Luồng | Auth |
| --- | --- |
| `api → payment` qua `POST /api/v1/internal/payments` | Bearer Ed25519 với `aud=payment` và `scope=payments:create` |
| `api → payment` qua `GET /api/v1/internal/payments` | Như trên với `scope=payments:read` |
| `payment → api` | `POST /api/v1/internal/payment-events` với API key và HMAC-SHA256 |
| `api → notification` qua `POST /api/v1/internal/emails` | Bearer Ed25519 với `aud=notification` và `scope=emails:send` |
| `api → ai` qua `POST /api/v1/internal/chat` | Bearer Ed25519 với `aud=ai` và `scope=chat:create`. Response là SSE, API chuyển tiếp ngay cho web |
| `api → ai` qua `/api/v1/internal/conversations` | Như trên với `scope=conversations:manage` |
| `ai → api` qua `GET /api/v1/catalog/*` | Không cần, đây là API công khai |

Mỗi backend quản lý các bảng Postgres riêng. Dịch vụ khác cần dữ liệu thì gọi API. Mỗi service có một schema cùng tên (`api`, `payment`, `notification`, `ai`) và một user Postgres chỉ có quyền trên schema của mình. Xem [Docker](../infra/docker.md#database) và [bản đồ nghiệp vụ](../feature/README.md).

Sơ đồ dưới đây mô tả kiến trúc đích, gồm các luồng tích hợp dự kiến.

```mermaid
flowchart LR
  Web["web"] --> API["api"]
  API --> Payment["payment"]
  Payment -.->|"Callback có chữ ký"| API
  API --> Notify["notification"]
  API --> AI["ai"]
  API --> Postgres["Postgres"]
  Payment --> Postgres
  Notify --> Postgres
  AI --> Postgres
  API --> Redis["Redis"]
  Notify --> SMTP["Mailpit hoặc Resend"]
```

Xem [kiến trúc backend](backend.md) để biết cách tổ chức code của API.

## Môi trường

| Môi trường | Backend | Web | Postgres | Email | Cách deploy |
| --- | --- | --- | --- | --- | --- |
| Local | `npm run dev` trực tiếp trên máy hoặc chạy image bằng Docker Compose | Vite trực tiếp trên máy hoặc Nginx trong Compose | Docker Compose | Mailpit qua SMTP | Chạy local |
| Staging | Render, dùng image từ GHCR | Vercel, gọi thẳng API qua `VITE_API_BASE` | Supabase Postgres | Resend qua SMTP | Workflow `staging` tự chạy từ `develop` |
| Production | Render, dùng image từ GHCR | Vercel, gọi thẳng API qua `VITE_API_BASE` | Supabase Postgres | Resend qua SMTP | Workflow Release tạo version `vX.Y.Z` từ image staging, workflow Production deploy version đã chọn |

Trên cloud, web và API dùng subdomain của cùng domain, môi trường staging thêm hậu tố `-staging` (ví dụ `api.<domain>` và `api-staging.<domain>`). Payment, notification và ai không phục vụ trình duyệt nên dùng URL mặc định của Render. Vì web và API cùng site, trình duyệt vẫn gửi cookie refresh `SameSite=Strict` khi web gọi thẳng API. API chỉ cho phép origin của web qua CORS và kiểm tra `Origin` ở các endpoint dùng cookie. Khi chạy local, Vite hoặc Nginx chuyển tiếp `/api` nên web và API cùng origin.

Image backend mặc định dùng `NODE_ENV=production`. Luồng deploy xem [Deploy](../workflow/deploy.md).

Khi phát triển hằng ngày, chạy `npm run docker:infra` rồi `npm run dev`. Để chạy cả hệ thống bằng Docker, dùng `npm run docker:up`.

Xem thêm [Docker](../infra/docker.md), [CI](../workflow/ci.md) và [quy ước nhánh](../convention/branching.md).
