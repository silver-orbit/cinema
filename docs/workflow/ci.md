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

Workflow [staging.yml](../../.github/workflows/staging.yml) chạy khi push vào `develop` (hoặc chạy tay để deploy lại cả bốn app):

1. Chọn app thay đổi so với commit trước bằng `detect-changes.sh`.
2. Build image backend và đẩy lên GHCR `ghcr.io/silver-orbit/cinema/<app>` với hai tag: `sha-<7 ký tự>` và `staging`.
3. Gọi deploy hook của Render kèm đúng image. Container tự chạy migration khi khởi động (`CMD` của Dockerfile: `migrate` rồi mới `exec node dist/server.js`); migration lỗi thì container mới không qua health check và Render giữ bản cũ.
4. Build và deploy web bằng Vercel CLI, gắn domain staging.

Production sẽ là một workflow chạy tay: tạo tag `vX.Y.Z`, gắn tag đó cho image `staging` đang chạy (không build lại), rồi deploy cần người duyệt.

Secret và biến nằm trong GitHub Environment `staging` (sau này thêm `production`). Thiếu secret nào thì bước tương ứng bị bỏ qua kèm cảnh báo, nên pipeline vẫn xanh khi chưa setup cloud.

| Tên | Loại | Dùng cho |
| --- | --- | --- |
| `RENDER_DEPLOY_HOOK_API`, `RENDER_DEPLOY_HOOK_PAYMENT`, `RENDER_DEPLOY_HOOK_NOTIFICATION` | Secret | Gọi Render deploy đúng image vừa build |
| `VERCEL_TOKEN` | Secret | Vercel CLI |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Variable | Project Vercel của web |
| `WEB_DOMAIN` | Variable | Domain gắn cho bản staging, ví dụ `staging.<domain>` |

## Kiểm tra trên máy

- Kiểm tra danh sách ứng dụng bằng `bash .github/scripts/detect-changes.sh <base-sha> <head-sha>`.
- Từ gốc repo, chạy `npm run check` để chạy lint, typecheck, test và build. Dùng `npm run openapi:check` để chạy lại bước kiểm tra spec trong CI.
- Thử build một image bằng `docker build -f apps/api/Dockerfile -t cinema-api .` từ gốc repo (build context luôn là gốc repo).
- Sau khi cài dependency ở thư mục gốc, kiểm tra tiêu đề bằng `echo 'feat(api): add seat hold endpoint' | npx commitlint`.
