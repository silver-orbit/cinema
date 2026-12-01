# CI

Workflow [CI](../../.github/workflows/ci.yml) chạy khi có pull request vào `develop` hoặc `main`. Mỗi PR có một concurrency group riêng. Khi CI chạy lại, GitHub hủy lượt đang chạy của PR đó.

| Job | Khi chạy | Công việc |
| --- | --- | --- |
| `changes` | Mọi PR | Trả về danh sách app cần kiểm tra dưới dạng JSON |
| `lint` | Mọi PR | Kiểm tra tiêu đề, format và quy tắc nhánh vào `main`. Khi có app thay đổi, chạy audit và ESLint (`turbo --affected`). Với thay đổi ảnh hưởng API, kiểm tra OpenAPI |
| `test` | Có app bị ảnh hưởng | Chạy test qua `turbo --affected`: chỉ package đổi so với base branch và package phụ thuộc vào nó |
| `build` | Có app bị ảnh hưởng | Chạy build và typecheck qua `turbo --affected` |
| `docker` | PR vào `main` có app cần kiểm tra | Build image bằng action `.github/actions/docker-build` |
| `ci` | Luôn chạy | Tổng hợp kết quả. Job bị skip theo điều kiện vẫn được tính là hợp lệ |

Theo [GitHub Rulesets](../conventions/rulesets.md), `ci` là check bắt buộc.

## CI chọn app nào để kiểm tra?

Script [detect-changes.sh](../../.github/scripts/detect-changes.sh) chọn app theo đường dẫn thay đổi. `packages/backend/` ảnh hưởng ba backend. `packages/contracts/`, cấu hình npm ở gốc và cấu hình CI ảnh hưởng cả bốn app. Khi `apps/api/openapi.json` đổi, chọn thêm web. Thay đổi chỉ trong `docs/` vẫn kiểm tra tiêu đề và format. Khi file dùng chung đổi (script trả `all=true`), lint, test, build chạy cho mọi package thay vì `--affected`. Các job Node dùng chung [action setup](../../.github/actions/setup/action.yml).

## Deploy

```text
PR ──squash──▶ develop ──push──▶ Staging (tự động)
develop ──PR, merge commit──▶ main ──▶ Production (chưa làm, Sprint 1)
```

Workflow [staging.yml](../../.github/workflows/staging.yml) chạy khi push vào `develop`, hoặc chạy tay trên `develop` để deploy lại cả bốn app:

1. Chọn app thay đổi so với commit của lần chạy Staging **thành công gần nhất** (không phải commit liền trước), nên thay đổi của lần chạy bị lỗi hoặc bị thay thế vẫn được deploy. Chưa có lần thành công nào thì chọn cả bốn app.
2. Build image backend, chỉ đẩy tag `sha-<7 ký tự>` lên GHCR `ghcr.io/silver-orbit/cinema/<app>`. Image mang commit của nó trong biến `GIT_SHA`, `/health` trả về trong trường `revision`.
3. Gọi deploy hook của Render kèm đúng image, rồi chờ `/health` của service trả đúng commit mới (tối đa 15 phút vì Render free khởi động chậm). Container tự chạy migration khi khởi động (`CMD` của Dockerfile); migration lỗi thì container không chạy và Render giữ bản cũ.
4. Deploy đã chạy thật thì mới gắn tag `staging` cho image đó. Vì vậy `staging` luôn trỏ vào image đang chạy được trên staging, và production sau này chỉ cần gắn tag cho image này, không build lại.
5. Build và deploy web bằng Vercel CLI từ gốc repo, gắn domain staging.

Web không dùng lại bản staging cho production được như image: `VITE_API_BASE` được nhúng vào bundle lúc build, nên production build lại web từ tag với env production.

Lưu ý khi deploy:

- Sau lần push image đầu tiên, chuyển package trên GHCR sang Public để Render kéo được image.
- Health Check Path đặt trên Render là `/health`; Render không dùng `HEALTHCHECK` trong Dockerfile.
- Lúc Render chuyển bản, bản cũ và bản mới có thể chạy cùng lúc, nên migration phải tương thích ngược: thêm cột hoặc bảng trước, bỏ cột cũ ở lần deploy sau.

Secret và biến nằm trong GitHub Environment `staging` (sau này thêm `production`). Thiếu deploy hook hoặc thông tin Vercel thì bước tương ứng bị bỏ qua kèm cảnh báo, nên pipeline vẫn xanh khi chưa setup cloud.

| Tên | Loại | Dùng cho |
| --- | --- | --- |
| `RENDER_DEPLOY_HOOK_API`, `RENDER_DEPLOY_HOOK_PAYMENT`, `RENDER_DEPLOY_HOOK_NOTIFICATION` | Secret | Gọi Render deploy đúng image vừa build |
| `API_URL`, `PAYMENT_URL`, `NOTIFICATION_URL` | Variable | URL gốc của service, ví dụ `https://api-staging.<domain>`, để kiểm tra `/health` sau khi deploy. Bắt buộc khi đã có deploy hook |
| `VERCEL_TOKEN` | Secret | Vercel CLI |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Variable | Project Vercel của web |
| `WEB_DOMAIN` | Variable | Domain gắn cho bản staging, ví dụ `staging.<domain>` |

## Kiểm tra trên máy

- Kiểm tra danh sách ứng dụng bằng `bash .github/scripts/detect-changes.sh <base-sha> <head-sha>`.
- Từ gốc repo, chạy `npm run check` để chạy lint, typecheck, test và build. Dùng `npm run openapi:check` để chạy lại bước kiểm tra spec trong CI.
- Thử build một image bằng `docker build -f apps/api/Dockerfile -t cinema-api .` từ gốc repo (build context luôn là gốc repo).
- Sau khi cài dependency ở thư mục gốc, kiểm tra tiêu đề bằng `echo 'feat(api): add seat hold endpoint' | npx commitlint`.
