# Notification

Dịch vụ nội bộ nhận yêu cầu gửi email từ API, lưu vào outbox và gửi qua SMTP. Chạy ở cổng `3002`, dùng Mailpit ở local và Resend trên cloud.

## Chạy local

Theo [hướng dẫn local](../../docs/infra/local-development.md), bật PostgreSQL và Mailpit. Điền `.env` theo [file mẫu](.env.example) với `DATABASE_URL`, cấu hình SMTP và `API_SERVICE_PUBLIC_KEY` tương ứng khóa ký của API.

Chạy trong `apps/notification`:

```bash
npm run db:setup
npm run dev
```

Kiểm tra [health](http://localhost:3002/health). Để xem các mẫu email (3 mẫu OTP và 1 fixture mẫu vé điện tử `booking-ticket` kèm QR nội tuyến), chạy `npm run mail:test -- user@cinema.local` ở terminal khác rồi mở [Mailpit](http://localhost:8025).

## Cấu trúc và kiểm tra

- [app.module.ts](src/app.module.ts) nối [HTTP](src/http), [service](src/services) và [repository](src/model) cho `POST /api/v1/internal/emails`. Xem [xác thực, payload và retry](../../docs/feature/notification.md).
- [src/mail](src/mail) gửi SMTP. [src/jobs](src/jobs) chạy lại các lần gửi lỗi. Đặt `JOBS_ENABLED=false` để tắt scheduler.
- [src/db](src/db) quản lý schema `notification`. `npm test` dùng repository và mailer giả, không cần PostgreSQL hoặc Mailpit.
- Chạy `npm run lint`, `npm run typecheck` và `npm run build` trước khi push.

Chạy `npm run test:int` với `TEST_DATABASE_URL` để kiểm tra outbox trên PostgreSQL. [OpenAPI](openapi.json) được sinh bằng `npm run openapi:generate` và kiểm tra bằng `npm run openapi:lint`.

Job retry dùng [scheduler chung](../../packages/backend/README.md#scheduler). Cấu hình riêng của API không ảnh hưởng đến lịch gửi email.
