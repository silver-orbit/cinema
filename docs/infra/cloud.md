# Setup cloud

Các bước tạo tài khoản, key và cấu hình để dựng lại staging hoặc production từ đầu. Cách workflow dùng các cấu hình này xem [Deploy](../workflow/deploy.md).

Trong file, `<domain>` là domain của nhóm, `<env>` là `staging` hoặc `production`. Giữ đúng tên service và tên env key vì workflow đọc theo tên. Key, mật khẩu và connection string chỉ nhập vào nơi quản lý config của dịch vụ tương ứng.

Làm theo thứ tự: Supabase → GHCR → Render → Vercel → Cloudflare → GitHub. Việc cần lead (chủ tài khoản) làm được đánh dấu **(lead)**.

## 1. Supabase

1. Tạo project cho mỗi môi trường: `cinema-staging`, `cinema-production`, region Singapore. Lưu mật khẩu database (user `postgres`) vào trình quản lý mật khẩu.
2. Lấy chuỗi kết nối: project → **Connect** → **Session pooler**. Host có dạng `aws-1-ap-southeast-1.pooler.supabase.com`, port `5432`, user `postgres.<project-ref>`. Không dùng Direct connection vì chỉ có IPv6, Render không kết nối được.
3. Tạo user riêng cho từng service. Ở gốc repo, tạo file `.env.<env>` (đã gitignore) có dòng `SUPABASE_PW=<mật khẩu postgres>`, rồi chạy:

   ```bash
   bash docker/postgres/supabase-roles.sh <env> <project-ref> <pooler-host>
   ```

   Script chạy [init.sql](../../docker/postgres/init.sql) trên project, kiểm tra từng user đăng nhập được và lưu các `DATABASE_URL` vào `~/.config/cinema/<env>.env`. Script không in mật khẩu. Không có `.env.<env>` thì script hỏi mật khẩu. Chạy lại thì giữ mật khẩu cũ.

Project free tạm dừng sau một tuần không có truy cập. Mở lại trên dashboard trước khi demo.

## 2. GHCR (lead)

Image nằm ở `ghcr.io/<owner>/cinema/<app>` và để private. Render cần một Personal Access Token để kéo image.

1. GitHub → **Settings** → **Developer settings** → **Personal access tokens** → **Tokens (classic)** → **Generate new token (classic)**.
2. Chỉ chọn scope `read:packages`, đặt hạn (ví dụ 90 ngày) và ghi ngày hết hạn vào bảng ở mục 7.

Token này chỉ dán vào Render ở bước sau, không đặt trên GitHub.

## 3. Render

### API key cho GitHub Actions (lead)

Render → **Account Settings** → **API Keys** → **Create API Key**, đặt tên `github-actions-cinema`. Key có toàn quyền trên workspace nên chỉ đặt trong GitHub Environment (mục 6), dùng chung cho staging và production.

### Registry Credential

Workspace → **Settings** → **Registry Credentials** → **Add**: registry GitHub, username là tài khoản GitHub đã tạo PAT, token là PAT ở mục 2, tên `ghcr-cinema`.

### Service

Mỗi môi trường bốn service. **New** → **Web Service** → **Existing Image**:

| Mục | Giá trị |
| --- | --- |
| Image | `ghcr.io/<owner>/cinema/<app>:staging`, credential `ghcr-cinema`. Lần deploy sau do workflow chọn image |
| Name | `cinema-<app>-staging` cho staging, `cinema-<app>` cho production |
| Region, plan | Singapore, Free |
| Environment | Theo bảng [API](../workflow/deploy.md#api-render), [Payment](../workflow/deploy.md#payment-render), [Notification](../workflow/deploy.md#notification-render) hoặc [AI](../workflow/deploy.md#ai-render). Render cấp `PORT` và image đã có `NODE_ENV=production` |
| Health Check Path | `/health` |
| Auto-Deploy | Off |

Service tự chạy migration khi khởi động, nên lần tạo đầu tiên cũng tạo bảng trong database. Nếu tên `cinema-<app>` đã có người dùng trên `onrender.com`, Render thêm hậu tố vào URL. Tên service vẫn giữ đúng, chỉ URL khác.

### Domain cho api

Service api → **Settings** → **Custom Domains** → thêm `api-staging.<domain>` (staging) hoặc `api.<domain>` (production), tạo bản ghi DNS ở mục 5 rồi bấm **Verify**. Gói Free chỉ cho 2 custom domain mỗi workspace, nên payment, notification và ai dùng URL `onrender.com`.

## 4. Vercel

### Project

Project `cinema-web`, không nối Git (workflow deploy bằng CLI):

| Mục | Giá trị |
| --- | --- |
| Root Directory | `apps/web` |
| Framework, Node | Vite, 24.x |
| Deployment Protection | Tắt Vercel Authentication, vì bản Preview là staging và cần mở công khai |
| Environment Variables | `VITE_API_BASE`: Preview `https://api-staging.<domain>/api/v1`, Production `https://api.<domain>/api/v1`, Development `/api/v1` |

Domains:

| Domain | Cấu hình |
| --- | --- |
| `staging.<domain>` | Git Branch `develop`, để domain chỉ gắn với bản Preview |
| `<domain>` | Production |
| `www.<domain>` | Redirect 308 về `<domain>` |

Vercel hiện bản ghi DNS cần tạo cho từng domain trong tab Domains.

### Token và ID (lead)

- `VERCEL_TOKEN`: **Account Settings** → **Tokens** → **Create**, scope là team của project, hạn 90 ngày.
- `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`: chạy `vercel link --project cinema-web` ở gốc repo rồi đọc `.vercel/project.json` (đã gitignore). Hoặc lấy Project ID ở Project Settings → General và Team ID ở Team Settings.

## 5. Cloudflare

DNS của `<domain>` quản lý ở Cloudflare. Mọi bản ghi để **DNS only** (mây xám), vì Render và Vercel tự cấp chứng chỉ HTTPS.

| Tên | Loại | Trỏ tới |
| --- | --- | --- |
| `staging` | CNAME | Giá trị Vercel hiện cho `staging.<domain>` |
| `api-staging` | CNAME | `cinema-api-staging.onrender.com` |
| `@` | A | Các IP Vercel hiện cho `<domain>` |
| `www` | CNAME | Giá trị Vercel hiện cho `www.<domain>` |
| `api` | CNAME | URL `onrender.com` của service `cinema-api` |

### R2 backup (lead)

1. Vào **Cloudflare Dashboard → R2 Object Storage → Create bucket**. Tạo một bucket private dành cho backup, dùng **Standard** và jurisdiction mặc định để khớp endpoint của workflow. Ghi lại bucket name và Cloudflare Account ID trong **R2 Overview**. [Cloudflare R2 setup](https://developers.cloudflare.com/r2/get-started/s3/)
2. Trong bucket, vào **Settings → Object Lifecycle Rules → Add rule**. Để trống prefix, đặt rule xóa object sau **30 days** và lưu. Rule áp dụng cho cả hai prefix `staging/` và `production/`. [Object Lifecycle Rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
3. Quay lại **R2 Overview → API Tokens → Manage → Create Account API token**. Chọn **Object Read & Write** và **Apply to specific buckets only**, sau đó chọn đúng bucket backup. Lưu **Access Key ID** và **Secret Access Key** khi tạo xong. [R2 API tokens](https://developers.cloudflare.com/r2/api/tokens/)
4. Điền key, Account ID và bucket name vào [GitHub Environment `backup`](#backup) bên dưới.

## 6. GitHub Environments (lead)

Repo → **Settings** → **Environments**:

- `staging`: không cần người duyệt.
- `production`: đặt lead làm **Required reviewer** và giới hạn **Deployment branches** ở `main` trước lần chạy Production đầu tiên.

Với `staging` và `production`, thêm secrets và variables theo các key dưới đây. Lệnh `gh secret set` hỏi giá trị trong terminal.

```bash
gh secret set RENDER_API_KEY --env <env>
gh secret set VERCEL_TOKEN --env <env>
gh variable set VERCEL_ORG_ID --env <env> --body <org-id>
gh variable set VERCEL_PROJECT_ID --env <env> --body <project-id>
gh variable set WEB_DOMAIN --env staging --body staging.<domain>
```

### Backup

Tạo environment `backup` tại **Settings → Environments → New environment**. Để trống **Required reviewers** để backup theo lịch tự chạy. Trong environment, dùng **Add secret** và **Add variable** theo bảng sau. [GitHub Environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

| Key | Type | Giá trị |
| --- | --- | --- |
| `STAGING_DATABASE_URL` | Secret | Supabase **Session pooler** connection string của role `postgres` ở staging |
| `PRODUCTION_DATABASE_URL` | Secret | Supabase **Session pooler** connection string của role `postgres` ở production |
| `R2_ACCESS_KEY_ID` | Secret | Access Key ID của R2 token đã scope vào bucket backup |
| `R2_SECRET_ACCESS_KEY` | Secret | Secret Access Key của cùng token R2 |
| `R2_ACCOUNT_ID` | Variable | Cloudflare Account ID |
| `R2_BUCKET` | Variable | Tên bucket backup đã tạo |

Khi `backup.yml` đã có trên `develop`, chạy **Database Backup** với `both`. Mở **Summary** của từng job và kiểm tra R2 có file dump dưới `staging/` và `production/`. Xem [Backup và restore](../workflow/backup.md).

## 7. Hạn dùng và thay key

| Key | Hết hạn | Khi hết hạn hoặc nghi bị lộ |
| --- | --- | --- |
| PAT `read:packages` | Theo hạn đã đặt | Tạo PAT mới, sửa Registry Credential `ghcr-cinema` trên Render. Bản đang chạy không bị ảnh hưởng, chỉ deploy mới bị lỗi kéo image |
| `RENDER_API_KEY` | Không | Xóa key trên Render, tạo key mới, đặt lại cho cả `staging` và `production` |
| `VERCEL_TOKEN` | 90 ngày | Tạo token mới, đặt lại cho cả hai environment |
| Mật khẩu database | Không | Đổi mật khẩu `postgres` trên Supabase; với user của service, xóa dòng trong `~/.config/cinema/<env>.env`, chạy lại script rồi cập nhật `DATABASE_URL` trên Render |

## 8. Kiểm tra

```bash
curl https://api-staging.<domain>/health        # {"status":"ok","service":"api"}
curl -I https://staging.<domain>                # 200
curl https://staging.<domain>/share/movies/<slug>  # HTML có tên phim và link https://staging.<domain>
```

Thay `api-staging.` bằng `api.` để kiểm production. Payment, notification và ai kiểm qua URL `onrender.com` của service. Sau đó chạy workflow Staging (hoặc Release rồi Production) và xem [Deploy](../workflow/deploy.md).
