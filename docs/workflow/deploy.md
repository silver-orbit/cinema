# Deploy

Backend chạy trên Render bằng image Docker lấy từ GHCR, web chạy trên Vercel, database dùng Supabase. GitHub Actions build image, gọi Render deploy rồi kiểm tra bản mới đã chạy. Kiểm tra PR trước khi merge xem ở [CI](ci.md).

```mermaid
flowchart LR
  dev([Developer]) -->|squash merge PR| develop

  subgraph github[GitHub]
    direction TB
    develop[develop]
    main[main]
    actions[Actions: staging.yml]
    ghcr[(GHCR<br/>private images)]
    develop -->|push| actions
    actions -->|build, push sha-7| ghcr
    develop -->|PR, merge commit| main
  end

  subgraph cloud[Cloud]
    direction TB
    render[Render<br/>api · payment · notification]
    vercel[Vercel<br/>web]
    supabase[(Supabase<br/>Postgres)]
  end

  actions -->|deploy hook + imgURL| render
  ghcr -.->|pull image| render
  actions -->|vercel deploy --prebuilt| vercel
  render -->|migrate on start| supabase
  actions -.->|poll /health revision,<br/>then tag staging| render
  vercel -->|VITE_API_BASE| render
```

## Nền tảng

| Lớp | Dịch vụ | Ghi chú |
| --- | --- | --- |
| Backend | Render Web Service (Free), image từ GHCR | Auto-Deploy tắt, chỉ deploy qua hook từ workflow. Ngủ sau 15 phút không có request |
| Web | Vercel | Root Directory `apps/web`, không nối Git, deploy bằng CLI |
| Database | Supabase Postgres | Mỗi môi trường một project. Mỗi service một schema và một user, kết nối qua Session pooler |
| Image | GitHub Container Registry | `ghcr.io/silver-orbit/cinema/<app>`, package private. Render kéo bằng Registry Credential (PAT classic chỉ có `read:packages`) |
| DNS | Cloudflare | Subdomain cho web và api, bản ghi để DNS only |
| Email | Resend qua SMTP | Local dùng Mailpit |
| CI/CD | GitHub Actions | `ci.yml` cho PR, `staging.yml` cho deploy |

## Môi trường

| Môi trường | Domain | Deploy |
| --- | --- | --- |
| Staging | `staging.<domain>`, `api-staging.<domain>`, payment và notification dùng `cinema-<app>-staging.onrender.com` | Tự động sau mỗi lần merge vào `develop`, image tag `sha-<7>` |
| Production | `<domain>`, `api.<domain>`, payment và notification dùng `cinema-<app>.onrender.com` | Manual, tag `vX.Y.Z`, cần người duyệt (Sprint 1) |

## Staging

Workflow [staging.yml](../../.github/workflows/staging.yml) chạy khi push vào `develop`, hoặc chạy manual (`workflow_dispatch`) trên `develop` để deploy lại cả bốn app.

1. **Chọn app.** So với commit của lần Staging thành công gần nhất, nên thay đổi của lần chạy bị lỗi hoặc bị thay thế vẫn được deploy. Chưa có lần thành công nào thì chọn cả bốn app.
2. **Build.** Build image của các backend bị ảnh hưởng, chỉ đẩy tag `sha-<7>`. Image mang commit của nó trong biến `GIT_SHA`.
3. **Deploy backend.** Gọi deploy hook của Render kèm đúng image. Container chạy `migrate` rồi mới chạy server. Migration lỗi thì container không chạy và Render giữ bản cũ.
4. **Xác nhận.** Chờ `/health` của service trả `revision` đúng commit mới, tối đa 15 phút vì Render free khởi động chậm.
5. **Gắn tag `staging`.** Chỉ image đã chạy thật mới được gắn `staging`, nên tag này luôn trỏ vào bản đang chạy trên staging.
6. **Deploy web.** Vercel CLI pull env Preview, build từ gốc repo rồi deploy, sau đó gắn domain staging.

Deploy lỗi thì job đỏ, tag `staging` giữ bản cũ. Xem log của service trên Render (`render logs`) để biết lý do.

## Production (Sprint 1)

- Workflow manual từ `main`, chỉ chạy khi lần Staging gần nhất đã xanh.
- Tạo tag `vX.Y.Z` và GitHub Release, gắn tag `vX.Y.Z` cho image `staging` của từng backend (`imagetools create`, không build lại), rồi gọi hook Render production và kiểm tra `/health` như staging.
- Web phải build lại với env Production, vì `VITE_API_BASE` được nhúng vào bundle lúc build.
- Rollback: deploy lại image `vX.Y.Z` trước đó qua hook. Migration phải tương thích ngược nên bản cũ vẫn chạy được trên schema mới.

## Secret và biến

Đặt trong GitHub Environment `staging` (sau này thêm `production`). Thiếu deploy hook hoặc thông tin Vercel thì bước tương ứng bị bỏ qua kèm cảnh báo, nên pipeline vẫn xanh khi chưa setup cloud.

| Tên | Loại | Dùng cho |
| --- | --- | --- |
| `RENDER_DEPLOY_HOOK_API`, `RENDER_DEPLOY_HOOK_PAYMENT`, `RENDER_DEPLOY_HOOK_NOTIFICATION` | Secret | Gọi Render deploy đúng image vừa build |
| `API_URL`, `PAYMENT_URL`, `NOTIFICATION_URL` | Variable | URL gốc của service, ví dụ `https://api-staging.<domain>`, để kiểm tra `/health`. Bắt buộc khi đã có deploy hook |
| `VERCEL_TOKEN` | Secret | Vercel CLI |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Variable | Project Vercel của web |
| `WEB_DOMAIN` | Variable | Domain gắn cho bản staging, ví dụ `staging.<domain>` |

Biến môi trường của từng app (ví dụ `DATABASE_URL`, `CORS_ORIGINS`) đặt trên Render và Vercel, không đặt trên GitHub. Danh sách biến xem `.env.example` của từng app.

## Lưu ý

- Render Free chỉ cho mỗi workspace 2 custom domain nếu chưa có thẻ thanh toán, nên chỉ api có domain riêng (`api-staging.` và `api.`). Web cần api cùng site để gửi cookie. Payment và notification chỉ được api và webhook gọi, nên dùng URL `onrender.com`. Cần đổi sang domain riêng thì chỉ sửa biến URL, không sửa code.
- Package GHCR để private. PAT dùng cho Registry Credential trên Render hết hạn thì Render không kéo được image mới (bản đang chạy vẫn giữ). Tạo PAT mới rồi cập nhật credential.
- Health Check Path đặt trên Render là `/health`. Render không dùng `HEALTHCHECK` trong Dockerfile.
- Lúc Render chuyển bản, bản cũ và bản mới có thể chạy cùng lúc. Migration phải tương thích ngược: thêm cột hoặc bảng trước, bỏ cột cũ ở lần deploy sau.
- Bản Preview trên Vercel là staging, nên tắt Vercel Authentication cho Preview để người ngoài team mở được.
