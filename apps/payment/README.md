# Payment

Payment chạy trên cổng `3001`, quản lý giao dịch, nhận webhook/mock, gửi callback kết quả thanh toán tới Core (`POST /api/v1/internal/payment-events`), và cung cấp API tra cứu lịch sử nội bộ (`GET /api/v1/internal/payments`, `GET /api/v1/internal/payment-events` với `scope=payments:read`). [OpenAPI](openapi.json) mô tả hợp đồng nội bộ. Xem [cách thử bằng Postman hoặc cURL](../../docs/feature/payment.md#thử-tích-hợp).

`expiresAt` giới hạn việc cấp link. `providerExpiresAt` cho phép cổng nhận tiền thêm tối đa một phút, kể cả khi Web đã ẩn QR. Khi retry, Payment tra cứu lại giao dịch pending trước khi cấp link. Xem [quy tắc đối soát và thời hạn](../../docs/feature/payment.md#dữ-liệu-và-retry) khi thử với mock hoặc PayOS.

[Hồ sơ đối soát](../../docs/feature/payment.md#hồ-sơ-đối-soát) được tạo bằng `openReconciliation(trx, eventId, reason)` trong transaction của bên xử lý sự kiện. Dùng ID nội bộ của provider_events. Chạy `npm run test:int -- reconciliations` trong app để kiểm tra mở trùng, rollback và ràng buộc khi đóng.

## Chạy local

Sau khi [bật PostgreSQL và tạo khóa](../../docs/infra/local-development.md), điền `.env` theo [file mẫu](.env.example). Đặt `DATABASE_URL`, `API_SERVICE_PUBLIC_KEY` và `PAYMENT_PROVIDER=mock`. Chạy `npm run db:setup` rồi `npm run dev` trong `apps/payment`. Kiểm tra [health](http://localhost:3001/health).

- Mock chỉ hoạt động trong development và test (bị chặn khởi động và không mount route ở `production`). `MOCK_CHECKOUT_BASE_URL` là URL trình duyệt hoặc Postman truy cập được, mặc định dùng localhost và cổng của Payment. Compose local chọn mock.
- Để kích hoạt worker gửi callback (`relay-payments`), đặt `CORE_URL`, `PAYMENT_CALLBACK_KEY` (tối thiểu 24 ký tự) và `PAYMENT_CALLBACK_SECRET` (tối thiểu 32 ký tự) trùng với Core. Có thể chỉnh `PAYMENT_CALLBACK_TIMEOUT_MS` (mặc định `5000`), `PAYMENT_RELAY_INTERVAL_MS` (mặc định `1000`), `PAYMENT_RELAY_LEASE_SECONDS` (mặc định `20`, phải lớn hơn timeout) và `JOBS_ENABLED=true`.
- Nếu không cấu hình provider, app dùng PayOS. Cần đủ credential, URL quay về và URL hủy. Trong giai đoạn chuyển tiếp, `PAYOS_ADAPTER=fake` tương ứng mock, `PAYOS_ADAPTER=payos` tương ứng PayOS. App từ chối hai cấu hình mâu thuẫn.
- Dùng DB local riêng cho mock. Không đổi provider khi còn giao dịch active cần đối soát. Payment trả 503 nếu giao dịch thuộc provider khác. Dữ liệu fake cũ mang nhãn payos không tự động đổi provider.

## Cấu trúc và kiểm tra

[app.module.ts](src/app.module.ts) nối [HTTP](src/http), [nghiệp vụ](src/services), [repository](src/model) và [provider](src/providers). Thêm cổng bằng cách triển khai `PaymentGateway`, khai báo provider trong model, cấu hình và đăng ký tại factory. Giữ quy tắc giao thức trong adapter. Schema `payment` do [migration](src/db/migrations) quản lý.

Chạy `npm test` và `npm run test:int` với `TEST_DATABASE_URL` trỏ đến PostgreSQL test. Test dùng gateway giả và server HTTP local. Chạy thêm `npm run typecheck`, `npm run lint`, `npm run build`, `npm run openapi:generate` và `npm run openapi:lint`.

## Tự khôi phục và gửi kết quả

Đặt `CORE_URL` trỏ đến API có hậu tố `/api/v1`. Tạo hai giá trị ngẫu nhiên độc lập cho `PAYMENT_CALLBACK_KEY` và `PAYMENT_CALLBACK_SECRET` (mỗi giá trị có thể dùng `openssl rand -hex 32`). Cấu hình cùng cặp ở Core và Payment, hoặc trong `docker/.env` khi chạy Compose. Không đưa vào Web. Nếu thiếu cặp khóa, worker chưa gửi và Core từ chối callback. Để `JOBS_ENABLED=true` ở cả hai app.

Migration `20261223000100_payment_recovery` thêm lịch tra cứu bền vững cho PayOS. Worker ưu tiên kiểm tra lại gần hạn, kể cả giao dịch đã succeeded nhưng thiếu sự kiện. Chỉ ghi nhận tự động khi có một giao dịch đủ bằng chứng. Giao dịch mâu thuẫn hoặc chưa rõ cần đối soát. Worker relay giữ nguyên ID và bytes, thử lại theo [contract](../../docs/feature/ticket-delivery.md). Khi restart, chỉ nhận lại việc đã hết lease. Dùng scope `payments:read` để đọc `GET /internal/payments?orderId=…` và `GET /internal/payment-events` dưới prefix chung.
