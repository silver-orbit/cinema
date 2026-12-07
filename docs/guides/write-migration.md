# Viết migration

1. Trong thư mục app sở hữu schema, tạo file `src/db/migrations/YYYYMMDDHHMMSS_<việc>.ts` theo giờ UTC.
2. Viết `up` và `down` theo [quy ước database](../architecture/database.md#quy-ước). Ghi trực tiếp các giá trị cố định trong migration để chúng giữ nguyên khi code app thay đổi. Mỗi migration làm một việc và `down` đảo được `up`, kể cả dữ liệu đã chuyển.
3. Chạy `npm run db:migrate` trên máy, thử `npm run db:rollback` rồi migrate lại. Kiểm tra ràng buộc và dữ liệu đã chuyển bằng [test có Postgres](../conventions/testing.md#test-quyền-và-rate-limit). Nếu đổi quan hệ hoặc lý do thiết kế, cập nhật [tài liệu dữ liệu](../architecture/database.md).
4. Sửa trực tiếp migration đang làm trước khi merge. Sau khi merge, tạo migration mới cho thay đổi tiếp theo. Khi deploy, hai phiên bản app có thể chạy cùng lúc, nên thêm bảng hoặc cột trước và bỏ phần cũ ở lần release sau.

Cách repository chuyển Row sang entity xem [kiến trúc backend](../architecture/backend.md). Chi tiết CLI, lịch sử migration và khả năng chạy lại image cũ xem [`@repo/backend/database`](../../packages/backend/README.md#database).

## Seed

- Seed để chạy local và demo. `npm run db:seed` chạy riêng phần seed, còn `npm run db:setup` chạy migrate rồi seed. Seed chạy lại không tạo trùng. Dữ liệu để hiển thị viết tiếng Việt.
- Dữ liệu cố định mà mọi môi trường cần đưa vào data migration vì container staging và production chỉ tự chạy migrate.
- Tạo admin đầu tiên bằng [seed của API](../../apps/api/src/db/seeds/01_admin.ts) đọc cấu hình từ [`.env.example`](../../apps/api/.env.example). Giữ tài khoản và bí mật ngoài migration.
