# Deploy

Backend chạy trên Render bằng image Docker lấy từ GHCR, web chạy trên Vercel, database dùng Supabase. GitHub Actions build image, gọi Render deploy rồi kiểm tra bản mới đã chạy. Production chỉ chạy image đã chạy trên staging. Kiểm tra PR trước khi merge xem ở [CI](ci.md). Tạo tài khoản, key và cấu hình cloud từ đầu xem [Dựng môi trường cloud](../setup/cloud.md).

```mermaid
flowchart LR
  dev([Developer]) -->|squash merge PR| develop

  subgraph github[GitHub]
    direction TB
    develop[develop]
    main[main]
    actions[Actions: staging.yml]
    release[Actions: release.yml<br/>production.yml]
    ghcr[(GHCR<br/>private images)]
    develop -->|push| actions
    actions -->|build, push sha-7| ghcr
    develop -->|PR, merge commit| main
    main -->|manual| release
    release -->|tag vX.Y.Z| ghcr
  end

  subgraph cloud[Cloud]
    direction TB
    render[Render<br/>api · payment · notification]
    vercel[Vercel<br/>web]
    supabase[(Supabase<br/>Postgres)]
  end

  actions -->|Render API: deploy image| render
  ghcr -.->|pull image| render
  actions -->|vercel deploy --prebuilt| vercel
  render -->|migrate on start| supabase
  actions -.->|Render API: deploy live?<br/>then tag staging| render
  release -->|Render API: deploy vX.Y.Z| render
  release -->|vercel deploy --prod| vercel
  vercel -->|VITE_API_BASE| render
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
| CI/CD | GitHub Actions | `ci.yml` cho PR, `staging.yml` cho staging, `release.yml` và `production.yml` cho production, `backup.yml` để sao lưu database |

## Môi trường

| Môi trường | Domain | Deploy |
| --- | --- | --- |
| Staging | `staging.<domain>`, `api-staging.<domain>`, payment và notification dùng `cinema-<app>-staging.onrender.com` | Tự động sau mỗi lần merge vào `develop`, image tag `sha-<7>` |
| Production | `<domain>`, `api.<domain>`, payment và notification dùng URL `onrender.com` Render cấp cho service (có hậu tố ngẫu nhiên vì tên `cinema-<app>` đã có người dùng) | Manual: Release tạo version `vX.Y.Z`, Production deploy version đã chọn sau khi lead duyệt |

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

Workflow [release.yml](../../.github/workflows/release.yml) chạy tay trên `main` (Actions → Release → Run workflow), chọn `patch`, `minor` hoặc `major`. Release chỉ tạo version, không deploy.

1. **Chờ staging** ([wait-for-staging.sh](../../.github/scripts/wait-for-staging.sh)). Lần Staging gần nhất trên `develop` đang chạy thì chờ; không xanh thì dừng.
2. **Lập kế hoạch** ([release-plan.sh](../../.github/scripts/release-plan.sh)). Code trên `main` phải giống hệt commit staging đang chạy, nên chạy Release ngay sau khi merge PR `develop` → `main`; nếu `develop` đã có merge mới thì Release dừng, mở lại PR rồi chạy lại. Version mới là tag `v*` mới nhất tăng theo lựa chọn; chưa có tag thì tính từ `0.0.0`, nên `minor` ra `v0.1.0`.
3. **Gắn tag `vX.Y.Z`** cho image `staging` của cả ba backend, kể cả app không đổi. Không build lại, nên production chạy đúng image đã chạy trên staging.
4. **Tạo tag git `vX.Y.Z` và GitHub Release** (ghi chú sinh tự động từ các PR). Bước này chạy cuối, nên version chỉ xuất hiện khi cả ba image đã có tag, và lần chạy lỗi giữa chừng chạy lại được.

## Production

Workflow [production.yml](../../.github/workflows/production.yml) chạy tay trên `main`, nhập version, ví dụ `v0.1.0`.

1. **Kiểm version.** Phải có GitHub Release `vX.Y.Z` (chỉ có khi cả ba image đã có tag). Nhập sai thì dừng trước khi hỏi duyệt.
2. **Chờ duyệt.** Job `deploy` dùng GitHub Environment `production` có required reviewer, nên dừng tới khi lead bấm Approve (Actions → lần chạy → Review deployments).
3. **Deploy backend.** Action `render-deploy` lần lượt deploy `cinema-api`, `cinema-payment`, `cinema-notification` với image `vX.Y.Z` và chờ từng service báo `live`.
4. **Gắn tag `production`** cho ba image để biết production đang chạy bản nào.
5. **Deploy web.** Checkout đúng tag `vX.Y.Z`, Vercel CLI pull env Production, build rồi deploy `--prod`. Web phải build lại vì `VITE_API_BASE` được nhúng lúc build; code lấy từ tag nên khớp version.

Deploy lỗi giữa chừng thì các service trước đó đã chạy version mới, service lỗi và các bước sau vẫn chạy bản cũ (Render giữ bản cũ khi deploy lỗi). Xem log, sửa nguyên nhân rồi chạy lại cùng version, hoặc chạy version cũ để đưa tất cả về bản trước.

Rollback: chạy Production với version cũ. Image cũ vẫn khởi động trên database đã có migration mới, vì `migrate` bỏ qua migration lạ (xem README của [`@repo/backend`](../../packages/backend/README.md)). Điều kiện là migration tương thích ngược.

Hotfix đi qua `develop` như mọi thay đổi, xem [quy ước nhánh](../conventions/branching.md#hotfix).

## Secret và biến

Đặt trong GitHub Environment `staging` và `production`, cùng tên ở cả hai. Ở staging, thiếu `RENDER_API_KEY` hoặc thông tin Vercel thì bước tương ứng bị bỏ qua kèm cảnh báo. Ở production, thiếu thì workflow dừng. Environment `production` có required reviewer là lead và chỉ cho chạy từ `main`.

| Tên | Loại | Dùng cho |
| --- | --- | --- |
| `RENDER_API_KEY` | Secret | Tìm service, tạo deploy và đọc trạng thái deploy qua API của Render. Một key cho cả workspace, dùng chung cho staging và production. Tạo ở Render: Account Settings → API Keys |
| `VERCEL_TOKEN` | Secret | Vercel CLI |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Variable | Project Vercel của web |
| `WEB_DOMAIN` | Variable | Chỉ staging. Domain gắn cho bản Preview, ví dụ `staging.<domain>`. Production dùng domain Production của project Vercel |

Biến môi trường của từng app đặt trên Render và Vercel, không đặt trên GitHub. Ý nghĩa và giá trị mặc định của mọi biến xem `.env.example` của app đó. Trên cloud chỉ đặt những biến khác mặc định:

| Service | Biến đặt trên cloud |
| --- | --- |
| api (Render) | `DATABASE_URL`, `REDIS_URL` của Upstash (TLS, `rediss://`), `JWT_SECRET`, `SERVICE_PRIVATE_KEY`, `TRUST_PROXY=1`, `CORS_ORIGINS=https://staging.<domain>` (production: `https://<domain>`) |
| payment (Render) | `DATABASE_URL`, `TRUST_PROXY=1` |
| notification (Render) | `DATABASE_URL`, `API_SERVICE_PUBLIC_KEY`, `TRUST_PROXY=1`, sau này thêm `SMTP_*` và `MAIL_FROM` của Resend |
| web (Vercel) | `VITE_API_BASE`: Preview `https://api-staging.<domain>/api/v1`, Production `https://api.<domain>/api/v1` |

Đặt `JWT_SECRET` riêng cho API staging trước khi merge #38 vào `develop` và cho API production trước khi deploy version tương ứng. Xem [file cấu hình mẫu](../../apps/api/.env.example).

Tạo một cặp khóa Ed25519 riêng cho từng môi trường bằng `npm run keys:service`. Trước khi triển khai #41, đặt khóa riêng vào `SERVICE_PRIVATE_KEY` của API và khóa công khai trong cùng cặp vào `API_SERVICE_PUBLIC_KEY` của notification.

`PORT` do Render tự đặt, `NODE_ENV=production` có sẵn trong image. Khi smoke test login, kiểm IP trong log khớp client qua ingress Render và header chuyển tiếp do client tự gửi không thay đổi IP dùng cho rate limit. Image chỉ chạy migration. Nếu cần tài khoản quản trị thử, chạy seed riêng theo [hướng dẫn seed](../guides/write-migration.md#seed).

`CORS_ORIGINS` dùng cho cả CORS và kiểm `Origin` của refresh/logout. Trên staging, thử login rồi refresh và logout từ origin web đã cấu hình, kiểm trình duyệt gửi hoặc xóa cookie qua HTTPS và API trả 403 cho origin ngoài danh sách.

## Backup và khôi phục

Workflow [Database Backup](../../.github/workflows/backup.yml) sao lưu cấu trúc và dữ liệu của ba schema `api`, `payment`, `notification` trên Supabase Postgres 17 ở cả staging và production. Lịch chạy hằng ngày là 19:00 UTC (02:00 sáng hôm sau ở Việt Nam). Mỗi bản dump được lưu trên Cloudflare R2 trong bucket khai báo ở biến `R2_BUCKET` của environment `backup`, theo khóa `<môi-trường>/<YYYY-MM-DD>/<môi-trường>-<timestamp-UTC>.dump`. R2 tự xóa bản dump sau 30 ngày theo quy tắc vòng đời của bucket.

GitHub Environment `backup` không yêu cầu duyệt. Environment này chứa các secret `STAGING_DATABASE_URL`, `PRODUCTION_DATABASE_URL` (URL quản trị qua Session pooler), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` và hai biến `R2_ACCOUNT_ID`, `R2_BUCKET`.

Để chạy tay, vào **Actions → Database Backup → Run workflow** trên nhánh mặc định rồi chọn `both`, `staging` hoặc `production`. Lấy khóa của bản dump cần tải trong mục **Summary** của lần chạy thành công.

Dùng AWS CLI với thông tin xác thực có quyền đọc bucket R2, rồi khôi phục vào một database mới trên Postgres 17 local. Nhập thông tin xác thực khi `aws configure` hỏi và thay các giá trị giữ chỗ trước khi chạy các lệnh sau.

```bash
aws configure --profile r2-backup
umask 077
aws s3 cp 's3://<R2_BUCKET>/<OBJECT_KEY>' ./backup.dump \
  --profile r2-backup --endpoint-url 'https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com' --region auto

export PGHOST=localhost PGPORT='<LOCAL_PORT>' PGUSER='<LOCAL_USER>'
restore_db='<NEW_LOCAL_DATABASE>'
createdb "$restore_db"
pg_restore --dbname="$restore_db" --no-owner --no-privileges --single-transaction ./backup.dump
```

Kiểm tra lại việc khôi phục trong Sprint 5 bằng cách restore một bản dump vào Postgres local rồi kiểm tra bảng và dữ liệu trong cả ba schema.

## Lưu ý

- Render Free chỉ cho mỗi workspace 2 custom domain nếu chưa có thẻ thanh toán, nên chỉ api có domain riêng (`api-staging.` và `api.`). Web cần api cùng site để gửi cookie. Payment và notification chỉ được api và webhook gọi, nên dùng URL `onrender.com`. Cần đổi sang domain riêng thì chỉ sửa biến URL, không sửa code.
- Package GHCR để private. PAT dùng cho Registry Credential trên Render hết hạn thì Render không kéo được image mới (bản đang chạy vẫn giữ). Tạo PAT mới rồi cập nhật credential.
- `RENDER_API_KEY` có toàn quyền trên workspace Render. Nghi bị lộ thì xóa key trên dashboard, tạo key mới rồi `gh secret set RENDER_API_KEY --env staging` (và `production`).
- Đổi tên service trên Render thì workflow không tìm thấy service. Giữ đúng tên `cinema-<app>-staging` / `cinema-<app>`.
- Health Check Path đặt trên Render là `/health`. Render không dùng `HEALTHCHECK` trong Dockerfile.
- Lúc Render chuyển bản, bản cũ và bản mới có thể chạy cùng lúc. Migration phải tương thích ngược: thêm cột hoặc bảng trước, bỏ cột cũ ở lần deploy sau.
- Bản Preview trên Vercel là staging, nên tắt Vercel Authentication cho Preview để người ngoài team mở được.
