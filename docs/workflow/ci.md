# CI

Workflow [CI](../../.github/workflows/ci.yml) chạy khi có pull request vào `develop` hoặc `main`. Mỗi PR có một concurrency group riêng. Khi CI chạy lại, GitHub hủy lượt đang chạy của PR đó.

| Job | Khi chạy | Công việc |
| --- | --- | --- |
| `changes` | Mọi PR | Trả về danh sách app cần kiểm tra dưới dạng JSON |
| `lint` | Mọi PR | Kiểm tra tiêu đề, format và quy tắc nhánh vào `main`. Khi có app thay đổi, chạy audit và ESLint (`turbo --affected`) |
| `test` | Có app bị ảnh hưởng | Chạy test qua `turbo --affected`: chỉ package đổi so với nhánh đích và package phụ thuộc vào nó |
| `build` | Có app bị ảnh hưởng | Chạy build và typecheck qua `turbo --affected` |
| `ci` | Luôn chạy | Tổng hợp kết quả. Job bị skip theo điều kiện vẫn được tính là hợp lệ |

Theo [GitHub Rulesets](../conventions/rulesets.md), `ci` là check bắt buộc.

## CI chọn app nào để kiểm tra?

Script [detect-changes.sh](../../.github/scripts/detect-changes.sh) chọn app theo đường dẫn thay đổi. `packages/backend/` ảnh hưởng ba backend. `packages/contracts/`, cấu hình npm ở gốc và cấu hình CI ảnh hưởng cả bốn app. Khi `apps/api/openapi.json` đổi, chọn thêm web. Thay đổi chỉ trong `docs/` vẫn kiểm tra tiêu đề và format. Khi file dùng chung đổi (script trả `all=true`), lint, test, build chạy cho mọi package thay vì `--affected`. Các job Node dùng chung [action setup](../../.github/actions/setup/action.yml).

## Kiểm tra trên máy

- Kiểm tra danh sách ứng dụng bằng `bash .github/scripts/detect-changes.sh <base-sha> <head-sha>`.
- Từ gốc repo, chạy `npm run check` để chạy lint, typecheck, test và build.
- Sau khi cài các gói phụ thuộc ở thư mục gốc, kiểm tra tiêu đề bằng `echo 'feat(api): add seat hold endpoint' | npx commitlint`.
