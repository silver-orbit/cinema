# Payment

Dịch vụ nội bộ tạo link thanh toán PayOS cho đơn hàng, chạy ở cổng `3001`. Xem [hợp đồng API, retry và cách thử link](../../docs/feature/payment.md).

## Chạy local

Sau khi [cài đặt hạ tầng và tạo khóa](../../docs/infra/local-development.md), cấu hình `.env` theo [file mẫu](.env.example). Đặt `PAYOS_ADAPTER=fake` để chạy không cần tài khoản PayOS. Vẫn cần `DATABASE_URL`, `API_SERVICE_PUBLIC_KEY`, `PAYOS_RETURN_URL` và `PAYOS_CANCEL_URL`.

Chạy trong `apps/payment`:

```bash
npm run db:setup
npm run dev
```

Kiểm tra [health](http://localhost:3001/health). API chính gọi `POST /api/v1/payments` bằng token Ed25519 có `aud=payment` và `scope=payments:create`.

## Cấu trúc và kiểm tra

- [src/modules/payments](src/modules/payments) xử lý yêu cầu và giao dịch. [src/payos](src/payos) chứa adapter. [src/db](src/db) quản lý schema `payment`.
- `npm test` dùng dữ liệu giả. `npm run test:int` cần `TEST_DATABASE_URL` và dùng adapter giả. Xem [fixture thành công, timeout và trùng giao dịch](test/fixtures).
- Chạy `npm run lint`, `npm run typecheck` và `npm run build` trước khi push.
