# Deploy

Backend chạy trên Render bằng image Docker lấy từ GHCR, web chạy trên Vercel, database dùng Supabase. GitHub Actions build image, gọi Render deploy rồi kiểm tra bản mới đã chạy. Production dùng image đã chạy trên staging. Xem [CI](ci.md) để kiểm tra PR và [Setup cloud](../infra/cloud.md) để cấu hình các dịch vụ từ đầu.

```mermaid
flowchart LR
  s([Staging]) --> dev["staging.yml<br/>develop"] --> sha["GHCR<br/>sha-*"]
  sha --> sr["Render<br/>Deploy"] --> sw["Vercel<br/>Preview"]

  p([Production]) --> rel["release.yml<br/>main"] --> ver["GHCR<br/>vX.Y.Z"]
  ver --> pr["Render<br/>Deploy vX.Y.Z"] --> pw["Vercel<br/>Production"]

  b([Backup]) --> job["backup.yml<br/>02:00 ICT"] --> db["Supabase<br/>Staging · Prod"]
  db --> dump["pg_dump<br/>4 schemas"] --> r2["Cloudflare R2<br/>30 days"]
```

## Nền tảng

| Lớp | Dịch vụ | Ghi chú |
| --- | --- | --- |
| Backend | Render Web Service (Free), image từ GHCR | Auto-Deploy tắt, chỉ deploy qua API của Render từ workflow. Tên service `cinema-<app>-staging`, production `cinema-<app>`. Ngủ sau 15 phút không có request |
| Web | Vercel | Root Directory `apps/web`, không nối Git, deploy bằng CLI |
| Database | Supabase Postgres | Mỗi môi trường một project. Mỗi service một schema và một user, kết nối qua Session pooler |
| Image | GitHub Container Registry | `ghcr.io/silver-orbit/cinema/<app>`, package private. Render kéo bằng Registry Credential (PAT classic chỉ có `read:packages`) |
| DNS | Cloudflare | Subdomain cho web và api, bản ghi để DNS only |
| Email | Resend qua SMTP | Local dùng Mailpit |
| CI/CD | GitHub Actions | `ci.yml` cho PR, `staging.yml` cho staging, `release.yml` và `production.yml` cho production, `backup.yml` để backup database |

## Môi trường

| Môi trường | Domain | Deploy |
| --- | --- | --- |
| Staging | `staging.<domain>`, `api-staging.<domain>`, payment, notification và ai dùng `cinema-<app>-staging.onrender.com` | Tự động sau mỗi lần merge vào `develop`, image tag `sha-<7>` |
| Production | `<domain>`, `api.<domain>`, payment, notification và ai dùng URL `onrender.com` Render cấp cho service (có hậu tố ngẫu nhiên vì tên `cinema-<app>` đã có người dùng) | Manual: Release tạo version `vX.Y.Z`, Production deploy version đã chọn sau khi lead duyệt |

## Checklist trước khi deploy migration suất chiếu

Container API chạy migration trước khi mở cổng HTTP. Nếu còn lịch trùng, bản mới không khởi động được và Render giữ bản cũ.

- [ ] Trước khi merge vào `develop`, lead chạy [truy vấn kiểm tra trùng lịch](../feature/movies.md#kiểm-tra-trước-khi-thêm-index-giờ-bắt-đầu) trên staging.
- [ ] Trước khi duyệt Production cho version có migration `20261221000100_unique_showtime_start`, lead chạy lại truy vấn trên production.

Chỉ tiếp tục khi truy vấn trả về 0 nhóm trùng. Nếu có kết quả, dừng và báo lead danh sách ID để xử lý. Không tự đổi giờ hoặc hủy suất.

## Staging

Workflow [staging.yml](../../.github/workflows/staging.yml) chạy khi push vào `develop`, hoặc chạy manual (`workflow_dispatch`) trên `develop` để deploy lại cả bốn app.

1. **Chọn app.** So với commit của lần Staging thành công gần nhất, nên thay đổi của lần chạy bị lỗi hoặc bị thay thế vẫn được deploy. Chưa có lần thành công nào thì chọn cả bốn app.
2. **Build.** Build image của các backend bị ảnh hưởng, chỉ đẩy tag `sha-<7>`. Image mang nhãn `org.opencontainers.image.revision` là commit đã build ra nó.
3. **Deploy backend.** Action [render-deploy](../../.github/actions/render-deploy/action.yml) tìm service theo tên (`cinema-<app>-staging`) qua API của Render rồi tạo deploy với đúng image. Container chạy `migrate` rồi mới chạy server. Migration lỗi thì container không chạy và Render giữ bản cũ.
4. **Xác nhận.** Action hỏi API của Render trạng thái của lần deploy đó (10 giây một lần, tối đa 15 phút vì Render free khởi động chậm). `live` thì qua; `build_failed`, `update_failed`, `canceled`… thì job đỏ.
5. **Gắn tag `staging`.** Chỉ image đã chạy thật mới được gắn `staging`, nên tag này luôn trỏ vào bản đang chạy trên staging.
6. **Deploy web.** Vercel CLI pull env Preview, build từ gốc repo rồi deploy, sau đó gắn domain staging.

Deploy lỗi thì job đỏ, tag `staging` giữ bản cũ. Xem log của service trên Render (`render logs`) để biết lý do.

## Release

Chạy workflow [release.yml](../../.github/workflows/release.yml) trên `main` từ **Actions → Release → Run workflow**, rồi chọn `patch`, `minor` hoặc `major`. Workflow này tạo version để dùng ở bước Production.

1. **Chờ staging** ([wait-for-staging.sh](../../.github/scripts/wait-for-staging.sh)). Lần Staging gần nhất trên `develop` đang chạy thì chờ; không xanh thì dừng.
2. **Lập kế hoạch** ([release-plan.sh](../../.github/scripts/release-plan.sh)). Code trên `main` phải giống hệt commit staging đang chạy, nên chạy Release ngay sau khi merge PR `develop` → `main`; nếu `develop` đã có merge mới thì Release dừng, mở lại PR rồi chạy lại. Version mới là tag `v*` mới nhất tăng theo lựa chọn; chưa có tag thì tính từ `0.0.0`, nên `minor` ra `v0.1.0`.
3. **Gắn tag `vX.Y.Z`** cho image `staging` của mọi backend, kể cả app không đổi. Không build lại, nên production chạy đúng image đã chạy trên staging.
4. **Tạo tag git `vX.Y.Z` và GitHub Release** (ghi chú sinh tự động từ các PR). Bước này chạy cuối, nên version chỉ xuất hiện khi mọi image đã có tag, và lần chạy lỗi giữa chừng chạy lại được.

## Production

Chạy workflow [production.yml](../../.github/workflows/production.yml) trên `main` từ **Actions → Production → Run workflow** và nhập version, ví dụ `v0.1.0`.

1. **Kiểm version.** Phải có GitHub Release `vX.Y.Z` (chỉ có khi mọi image đã có tag). Nhập sai thì dừng trước khi hỏi duyệt.
2. **Chờ duyệt.** Job `deploy` dùng GitHub Environment `production` có required reviewer, nên dừng tới khi lead bấm Approve (Actions → lần chạy → Review deployments).
3. **Deploy backend.** Action `render-deploy` lần lượt deploy `cinema-api`, `cinema-payment`, `cinema-notification`, `cinema-ai` với image `vX.Y.Z` và chờ từng service báo `live`.
4. **Gắn tag `production`** cho các image để biết production đang chạy bản nào.
5. **Deploy web.** Checkout đúng tag `vX.Y.Z`, Vercel CLI pull env Production, build rồi deploy `--prod`. Web phải build lại vì `VITE_API_BASE` được nhúng lúc build; code lấy từ tag nên khớp version.

Deploy lỗi giữa chừng thì các service trước đó đã chạy version mới, service lỗi và các bước sau vẫn chạy bản cũ (Render giữ bản cũ khi deploy lỗi). Xem log, sửa nguyên nhân rồi chạy lại cùng version, hoặc chạy version cũ để đưa tất cả về bản trước.

Rollback: chạy Production với version cũ. Image cũ vẫn khởi động trên database đã có migration mới, vì `migrate` bỏ qua migration lạ (xem README của [`@repo/backend`](../../packages/backend/README.md)). Điều kiện là migration tương thích ngược. Migration của #267 thì không: image cũ vẫn khởi động nhưng đọc và tạo đơn sẽ lỗi, nên phải lùi migration trước khi về bản cũ hơn.

Hotfix đi qua `develop` như mọi thay đổi, xem [quy ước nhánh](../convention/branching.md#hotfix).

## Backup và restore

[Database Backup](backup.md) lưu dump của Supabase staging và production lên Cloudflare R2 mỗi ngày. Xem hướng dẫn đó để chạy backup manual, tải dump và restore.

## Environment config

### GitHub Actions

Đặt các key dưới đây trong GitHub Environment `staging` và `production`. Nếu thiếu Render API key hoặc token và project ID của Vercel, workflow Staging bỏ qua bước deploy tương ứng và ghi warning. Workflow Production cần đủ key để deploy.

| Key | Type | Dùng cho |
| --- | --- | --- |
| `RENDER_API_KEY` | Secret | Gọi Render API để deploy và kiểm tra trạng thái. Dùng chung cho staging và production trong cùng workspace |
| `VERCEL_TOKEN` | Secret | Đăng nhập Vercel CLI từ workflow |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Variable | Project Vercel của web |
| `WEB_DOMAIN` | Variable | Chỉ dùng ở staging để gắn domain Preview, ví dụ `staging.<domain>` |

### API (Render)

Đặt trong tab **Environment** của service `api`. Xem [`.env.example`](../../apps/api/.env.example) để tra các default.

| Key | Giá trị trên Render |
| --- | --- |
| `DATABASE_URL` | Supabase Session pooler URL của role `api`, theo đúng môi trường |
| `REDIS_URL` | URL Upstash của môi trường tương ứng, dùng TLS (`rediss://`) |
| `JWT_SECRET` | Secret dùng để ký JWT, riêng cho từng môi trường |
| `AUTH_OTP_SECRET` | Secret dùng cho OTP, tối thiểu 32 ký tự và riêng cho từng môi trường |
| `JOBS_ENABLED` | Bật scheduler API, mặc định true. Khi chạy worker riêng, tắt trên API |
| `ORDER_EXPIRATION_INTERVAL_MS`, `ORDER_EXPIRATION_BATCH_SIZE` | Chu kỳ mặc định 15000 ms và tối đa 50 suất mỗi lượt. Xem [dọn đơn](../feature/orders.md#dọn-đơn-hết-hạn) |
| `SERVICE_PRIVATE_KEY` | Ed25519 private key. Dùng public key cùng cặp cho các dịch vụ khác |
| `AI_URL` | URL `/api/v1` của `ai` cùng môi trường. Thiếu thì chat trả 503, phần còn lại vẫn chạy |
| `AI_DAILY_LIMIT_PER_USER`, `AI_DAILY_LIMIT_TOTAL` | Số câu hỏi mỗi 24 giờ của một tài khoản và của cả hệ thống, mặc định 100 và 1000 |
| `TRUST_PROXY` | `1` |
| `CORS_ORIGINS` | Staging: `https://staging.<domain>`. Production: `https://<domain>` |
| `WEB_URL` | Địa chỉ web dùng cho link trên [trang chia sẻ phim](../feature/movie-sharing-ssr.md). Staging: `https://staging.<domain>`. Production: `https://<domain>`. Đặt trước khi deploy, thiếu thì link trỏ về localhost |
| `GOOGLE_CLIENT_ID` | OAuth Client ID cho domain của môi trường. `POST /auth/google` trả 503 nếu thiếu |

Tạo cặp Ed25519 key riêng cho từng môi trường bằng `npm run keys:service`. Khi smoke test login, kiểm tra IP qua Render ingress và rate limit khi client tự gửi header chuyển tiếp. Container chỉ chạy migration khi start. Nếu cần admin để thử, chạy seed theo [hướng dẫn seed](../feature/guide.md#seed).

`CORS_ORIGINS` dùng cho cả CORS và kiểm `Origin` của refresh/logout. Trên staging, thử login rồi refresh và logout từ origin web đã cấu hình, kiểm trình duyệt gửi hoặc xóa cookie qua HTTPS và API trả 403 cho origin ngoài danh sách.

### Payment (Render)

| Key | Giá trị trên Render |
| --- | --- |
| `DATABASE_URL` | Supabase Session pooler URL của role `payment`, theo đúng môi trường |
| `TRUST_PROXY` | `1` |

Xem các default trong [`.env.example`](../../apps/payment/.env.example).

### Notification (Render)

| Key | Giá trị trên Render |
| --- | --- |
| `DATABASE_URL` | Supabase Session pooler URL của role `notification`, theo đúng môi trường |
| `API_SERVICE_PUBLIC_KEY` | Ed25519 public key tương ứng với `SERVICE_PRIVATE_KEY` của `api` |
| `TRUST_PROXY` | `1` |
| `SMTP_HOST` | `smtp.resend.com` khi dùng Resend |
| `SMTP_PORT` | `465` khi dùng Resend |
| `SMTP_SECURE` | `true` khi dùng Resend |
| `SMTP_USER` | `resend` khi dùng Resend |
| `SMTP_PASSWORD` | Resend API key |
| `MAIL_FROM` | Địa chỉ gửi mail thuộc domain đã verify trên Resend |

Xem các default trong [`.env.example`](../../apps/notification/.env.example). Với mọi backend trên Render, `PORT` do Render cấp và `NODE_ENV=production` đã có trong image.

### AI (Render)

| Key | Giá trị trên Render |
| --- | --- |
| `API_SERVICE_PUBLIC_KEY` | Public key cùng cặp với `SERVICE_PRIVATE_KEY` của `api` |
| `DATABASE_URL` | Supabase Session pooler URL của role `ai`, theo đúng môi trường |
| `CORE_URL` | URL `/api/v1` của `api` cùng môi trường, để tra phim, rạp, suất chiếu và giá |
| `OPENAI_API_KEY`, `OPENAI_PROJECT_ID` | Key và project OpenAI. Đặt hạn mức chi tiêu cho project |
| `TRUST_PROXY` | `1` |

Workflow deploy tìm service theo tên, nên `cinema-ai-staging` và `cinema-ai` phải có trước lần deploy đầu.

### Web (Vercel)

| Key | Preview (staging) | Production |
| --- | --- | --- |
| `VITE_API_BASE` | `https://api-staging.<domain>/api/v1` | `https://api.<domain>/api/v1` |
| `VITE_GOOGLE_CLIENT_ID` | Cùng Client ID với `GOOGLE_CLIENT_ID` của API staging | Cùng Client ID với `GOOGLE_CLIENT_ID` của API production |

Vite đưa các key `VITE_*` vào bundle lúc build. Chỉ đặt giá trị công khai. Xem [`.env.example`](../../apps/web/.env.example) cho local.

[vercel.json](../../apps/web/vercel.json) chuyển `/share/*` sang API theo host. Đổi domain web hoặc api thì sửa cả file này.

## Lưu ý

- Render Free chỉ cho mỗi workspace 2 custom domain nếu chưa có thẻ thanh toán, nên chỉ api có domain riêng (`api-staging.` và `api.`). Web cần api cùng site để gửi cookie. Payment, notification và ai chỉ được api và webhook gọi, nên dùng URL `onrender.com`. Cần đổi sang domain riêng thì chỉ sửa biến URL, không sửa code.
- Package GHCR để private. PAT dùng cho Registry Credential trên Render hết hạn thì Render không kéo được image mới (bản đang chạy vẫn giữ). Tạo PAT mới rồi cập nhật credential.
- `RENDER_API_KEY` có toàn quyền trên workspace Render. Nghi bị lộ thì xóa key trên dashboard, tạo key mới rồi `gh secret set RENDER_API_KEY --env staging` (và `production`).
- Đổi tên service trên Render thì workflow không tìm thấy service. Giữ đúng tên `cinema-<app>-staging` / `cinema-<app>`.
- Health Check Path đặt trên Render là `/health`. Render không dùng `HEALTHCHECK` trong Dockerfile.
- Lúc Render chuyển bản, bản cũ và bản mới có thể chạy cùng lúc. Migration phải tương thích ngược: thêm cột hoặc bảng trước, bỏ cột cũ ở lần deploy sau.
- Bản Preview trên Vercel là staging, nên tắt Vercel Authentication cho Preview để người ngoài team mở được.
