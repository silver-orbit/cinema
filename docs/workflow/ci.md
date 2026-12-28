# CI

Workflow [CI](../../.github/workflows/ci.yml) chạy khi có pull request vào `develop` hoặc `main`. Mỗi PR có một concurrency group riêng. Khi CI chạy lại, GitHub hủy lượt đang chạy của PR đó.

| Job | Khi chạy | Công việc |
| --- | --- | --- |
| `changes` | Mọi PR | Trả về danh sách app cần kiểm tra dưới dạng JSON |
| `lint` | Mọi PR | Kiểm tra tiêu đề, format, cấu hình Compose và quy tắc nhánh vào `main` (chỉ từ `develop`). Khi có app thay đổi, chạy audit và ESLint (`turbo --affected`). Với thay đổi ảnh hưởng API, kiểm tra OpenAPI |
| `test` | Có app bị ảnh hưởng | Chạy unit test với `test:coverage` và in bảng coverage trong log. Job chạy không cần Postgres hay Redis và không áp dụng ngưỡng coverage |
| `test-int` | Có app bị ảnh hưởng | Chạy với Postgres và Redis. API chạy `test:coverage:all` và phải đạt ngưỡng coverage, các workspace khác chạy `test:int` |
| `build` | Có app bị ảnh hưởng | Chạy build và typecheck qua `turbo --affected` |
| `docker` | PR vào `main` có app cần kiểm tra | Build image bằng action `.github/actions/docker-build` |
| `ci` | Luôn chạy | Tổng hợp kết quả, gồm cả `test` và `test-int`. Job bị skip theo điều kiện vẫn được tính là hợp lệ |

Theo [GitHub Rulesets](../convention/rulesets.md), `ci` là check bắt buộc. CI chạy khi mở, cập nhật, mở lại PR hoặc sửa tiêu đề PR (tiêu đề thành commit khi squash merge).

Job `test-int` dùng service Postgres và Redis qua `TEST_DATABASE_URL` và `TEST_REDIS_URL`. Các test JWT dùng cấu hình fixture.

`test:coverage:all` đã gồm integration test của API, nên bước `test:int` bỏ qua `cinema-api` để không chạy hai lần. Job báo lỗi khi statements hoặc lines của API dưới 70%. Báo cáo HTML nằm trong artifact `api-coverage` của lượt chạy, giữ 14 ngày. PR không ảnh hưởng API thì bỏ qua cả hai bước này. Khi PR chỉ sửa `apps/api`, integration test của `packages/backend` cũng không chạy vì package đó không đổi. Xem [phạm vi và ngưỡng coverage](../convention/testing.md#coverage-của-api).

## CI chọn app nào để kiểm tra?

Script [detect-changes.sh](../../.github/scripts/detect-changes.sh) chọn app theo đường dẫn thay đổi. `packages/backend/` ảnh hưởng mọi backend. `packages/contracts/`, cấu hình npm ở gốc và cấu hình CI ảnh hưởng tất cả app. Khi `apps/api/openapi.json` đổi, chọn thêm web. Thay đổi chỉ trong `docs/` vẫn kiểm tra tiêu đề, format và cấu hình Compose. Khi file dùng chung đổi (script trả `all=true`), lint, cả hai job test và build chạy cho mọi package thay vì `--affected`. Các job Node dùng chung [action setup](../../.github/actions/setup/action.yml).

## Deploy

Merge vào `develop` sẽ chạy Staging. Xem workflow và environment config trong [Deploy](deploy.md).

Workflow [Database Backup](../../.github/workflows/backup.yml) backup database staging và production hằng ngày. Xem cách chạy manual và restore trong [Database Backup](backup.md).

## Kiểm tra trên máy

- Kiểm tra danh sách ứng dụng bằng `bash .github/scripts/detect-changes.sh <base-sha> <head-sha>`.
- Lefthook chạy `npm run check` trước khi push để kiểm tra lint, typecheck, unit test và build. Để chạy test tích hợp trên máy, chạy `npm run docker:infra` rồi `npm run test:int` ở gốc repo. Để kiểm tra ngưỡng coverage của API, chạy `npm run test:coverage:all`. Dùng `npm run openapi:check` để chạy lại bước kiểm tra spec trong CI.
- Thử build một image bằng `docker build -f apps/api/Dockerfile -t cinema-api .` từ gốc repo (build context luôn là gốc repo), hoặc build cả bốn bằng `docker compose -f docker/compose.yaml build`.
- Sau khi cài dependency ở thư mục gốc, kiểm tra tiêu đề bằng `echo 'feat(api): add seat hold endpoint' | npx commitlint`.
