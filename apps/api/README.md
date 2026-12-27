# API

Dịch vụ chính quản lý tài khoản, rạp, phim, suất chiếu, giá và đơn hàng. Chạy ở cổng `3000`. Tra cứu [Swagger UI](http://localhost:3000/docs) hoặc [OpenAPI trong repo](openapi.json).

## Chạy local

Làm theo [hướng dẫn local](../../docs/infra/local-development.md) để bật PostgreSQL, Redis và tạo khóa dịch vụ. Điền `.env` theo [file mẫu](.env.example), đặc biệt là `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `AUTH_OTP_SECRET` và `SERVICE_PRIVATE_KEY`. Đặt `WEB_URL` (mặc định `http://localhost:5173`) nếu web chạy ở origin khác để route chia sẻ phim `/share/movies/:slug` tạo đúng link chia sẻ (`og:url`, `canonical`) và link **Đặt vé**. Bật [Notification](../notification/README.md) khi thử OTP và [Payment](../payment/README.md) (`PAYMENT_URL`) khi xác nhận đơn mở PayOS checkout.

Chạy trong `apps/api`:

```bash
npm run db:setup
npm run dev
```

- Kiểm tra [health](http://localhost:3000/health). Xem [tài khoản demo và Google sign-in](../../docs/infra/local-development.md#tài-khoản-demo-và-google-sign-in).
- Với DB có dữ liệu, đọc [preflight catalog](../../docs/feature/guide.md#migration-và-dữ-liệu-nền), [phân rạp nhân viên](../../docs/feature/auth.md#nâng-cấp-phạm-vi-rạp), [kiểm tra trùng giờ chiếu](../../docs/feature/movies.md#kiểm-tra-trước-khi-thêm-index-giờ-bắt-đầu) và [migration đơn hàng](../../docs/feature/orders.md#migration-và-kiểm-thử) trước khi chạy `npm run db:migrate`.

### Tra cứu TMDB trên máy

`GET /admin/movie-imports/tmdb` và `GET /admin/movie-imports/tmdb/:tmdbId` cần `TMDB_ACCESS_TOKEN`. Thiếu biến này thì hai route trả `503 MOVIE_IMPORT.NOT_CONFIGURED`, các route khác vẫn chạy. Tạo tài khoản ở themoviedb.org, vào **Settings > API**, chép **API Read Access Token** vào `apps/api/.env`. Token chỉ nằm ở API, không đặt trong web. Token cho staging do lead đặt trên Render. Xem [API tra cứu TMDB](../../docs/feature/movies.md#api-tra-cứu-tmdb-114).

**Phiên guest khi chạy local.** Cookie `guest_session` có cờ `Secure`. Hãy mở web qua `http://localhost:5173` với proxy Vite hoặc dùng HTTPS. Khi thử từ điện thoại qua IP LAN bằng HTTP, trình duyệt có thể bỏ cookie dù bước khởi tạo trả 204, khiến `POST /orders` trả `401 ORDER.GUEST_SESSION_REQUIRED`. Giữ nguyên cờ `Secure`.

## Cấu trúc

- [Nền phát vé](../../docs/feature/ticket-delivery.md) gồm các bảng, schema và ví dụ tích hợp. Xem [migration và điều kiện rollback](../../docs/architecture/database.md#vé-và-kết-quả-thanh-toán) khi nâng cấp DB cũ.
- [src/clients](src/clients) gọi Payment và Notification qua HTTP. Orders, Auth và Users khai báo port mà từng module cần.
- [src/app.module.ts](src/app.module.ts) nối các [module nghiệp vụ](src/modules) và job dọn đơn. Factory chuẩn bị các reader độc lập, sau đó `wire()` nhận dependency và trả module có mảng route group. Xem [quy tắc chia controller và route](../../docs/architecture/backend.md#chia-controller-và-route). Xem [cách thêm endpoint](../../docs/feature/guide.md#thêm-endpoint).
- [src/db](src/db) chứa CLI, migration và seed. [test](test) tổ chức theo `src`, dùng chung [fixture](test/support/factories).
- [Bản đồ nghiệp vụ](../../docs/feature/README.md) chỉ tới quy tắc, ERD và trạng thái triển khai từng tính năng. [Checkout](../../docs/feature/orders.md) hỗ trợ tạo phiên guest, tạo đơn, đọc hóa đơn và xác nhận đơn mở link PayOS (`POST /orders/:id/payment`). Chạy `npm run test:int -- test/modules/orders` với PostgreSQL và Redis để kiểm tra.

## Kiểm tra

| Lệnh | Mục đích |
| --- | --- |
| `npm test` | Unit test, không cần hạ tầng |
| `npm run test:int` | Tích hợp với `TEST_DATABASE_URL` và `TEST_REDIS_URL`. Thêm `-- test/modules/orders` để chạy riêng module |
| `npm run test:coverage:all` | Coverage gộp unit và integration, [ngưỡng 70%](../../docs/convention/testing.md#coverage-của-api) |
| `npm run openapi:generate` | Cập nhật spec khi đổi route hoặc DTO, sau đó chạy `npm run openapi:lint` |
| `npm run lint`, `npm run typecheck`, `npm run build` | Kiểm tra mã và build vào `dist/` |

## Dọn đơn hết hạn

Scheduler chạy trong API, mặc định mỗi 15 giây xử lý tối đa 50 suất. Xem [cấu hình và cách kiểm tra](../../docs/feature/orders.md#dọn-đơn-hết-hạn). Khi chạy test, scheduler tự tắt.

## Xác nhận thanh toán và phát vé

Cấu hình cặp khóa theo [Payment](../payment/README.md#tự-khôi-phục-và-gửi-kết-quả). Bật `PAYMENT_QR_ENABLED=true` để hiện QR nếu provider có trả. Mock vẫn dùng link. Core lưu paid, từng vé và yêu cầu email cùng transaction trước khi ACK. Worker gửi tới `NOTIFICATION_URL` sau commit, dùng lại khóa đã lưu nếu mất phản hồi. Kiểm tra thư ở Mailpit và đối chiếu với `GET /api/v1/orders/:id/tickets` bằng đúng phiên checkout.
