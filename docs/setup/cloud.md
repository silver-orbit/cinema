# Dựng môi trường cloud

Các bước tạo tài khoản, key và cấu hình để dựng lại staging hoặc production từ đầu. Cách workflow dùng các cấu hình này xem [Deploy](../workflows/deploy.md).

Trong file, `<domain>` là domain của nhóm, `<env>` là `staging` hoặc `production`. Tên service và tên biến phải giữ đúng như dưới đây vì workflow tìm theo tên. Không dán key, mật khẩu hay connection string vào repo, issue hay chat.

Làm theo thứ tự: Supabase → GHCR → Render → Vercel → Cloudflare → GitHub. Việc cần lead (chủ tài khoản) làm được đánh dấu **(lead)**.

## 1. Supabase

1. Tạo project cho mỗi môi trường: `cinema-staging`, `cinema-production`, region Singapore. Lưu mật khẩu database (user `postgres`) vào trình quản lý mật khẩu.
2. Lấy chuỗi kết nối: project → **Connect** → **Session pooler**. Host có dạng `aws-1-ap-southeast-1.pooler.supabase.com`, port `5432`, user `postgres.<project-ref>`. Không dùng Direct connection vì chỉ có IPv6, Render không kết nối được.
3. Tạo user riêng cho ba service. Ở gốc repo, tạo file `.env.<env>` (đã gitignore) có dòng `SUPABASE_PW=<mật khẩu postgres>`, rồi chạy:

   ```bash
   bash docker/postgres/supabase-roles.sh <env> <project-ref> <pooler-host>
   ```

   Script chạy [init.sql](../../docker/postgres/init.sql) trên project, kiểm tra từng user đăng nhập được và lưu ba `DATABASE_URL` vào `~/.config/cinema/<env>.env`. Script không in mật khẩu. Không có `.env.<env>` thì script hỏi mật khẩu. Chạy lại thì giữ mật khẩu cũ.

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

Mỗi môi trường ba service. **New** → **Web Service** → **Existing Image**:

| Mục | Giá trị |
| --- | --- |
| Image | `ghcr.io/<owner>/cinema/<app>:staging`, credential `ghcr-cinema`. Lần deploy sau do workflow chọn image |
| Name | `cinema-<app>-staging` cho staging, `cinema-<app>` cho production |
| Region, plan | Singapore, Free |
| Environment | Theo bảng [biến trên cloud](../workflows/deploy.md#secret-và-biến). Không đặt `PORT`, `NODE_ENV` |
| Health Check Path | `/health` |
| Auto-Deploy | Off |

Service tự chạy migration khi khởi động, nên lần tạo đầu tiên cũng tạo bảng trong database. Nếu tên `cinema-<app>` đã có người dùng trên `onrender.com`, Render thêm hậu tố vào URL. Tên service vẫn giữ đúng, chỉ URL khác.

### Domain cho api

Service api → **Settings** → **Custom Domains** → thêm `api-staging.<domain>` (staging) hoặc `api.<domain>` (production), tạo bản ghi DNS ở mục 5 rồi bấm **Verify**. Gói Free chỉ cho 2 custom domain mỗi workspace, nên payment và notification dùng URL `onrender.com`.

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

## 6. GitHub Environments (lead)

Repo → **Settings** → **Environments**:

- `staging`: không cần người duyệt.
- `production`: **Required reviewers** là lead, **Deployment branches** chỉ `main`. Tạo environment này trước lần chạy Production đầu tiên; nếu không, GitHub tự tạo environment không có người duyệt.

Đặt secret và variable cho từng environment. Lệnh `gh secret set` hỏi giá trị trong terminal, nên giá trị không nằm trong lịch sử lệnh:

```bash
gh secret set RENDER_API_KEY --env <env>
gh secret set VERCEL_TOKEN --env <env>
gh variable set VERCEL_ORG_ID --env <env> --body <org-id>
gh variable set VERCEL_PROJECT_ID --env <env> --body <project-id>
gh variable set WEB_DOMAIN --env staging --body staging.<domain>
```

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
```

Thay `api-staging.` bằng `api.` để kiểm production. Payment và notification kiểm qua URL `onrender.com` của service. Sau đó chạy workflow Staging (hoặc Release rồi Production) và xem [Deploy](../workflows/deploy.md).
