# payment

Dịch vụ thanh toán: tạo thanh toán cho đơn, nhận kết quả từ payOS hoặc bản giả lập rồi báo về `api` qua webhook ký HMAC. Cổng mặc định `3001`.

Express 5, TypeScript, ESM, Knex. Biến môi trường, ý nghĩa và giá trị mặc định xem [`.env.example`](.env.example); thiếu hoặc sai biến thì dịch vụ dừng ngay khi khởi động. Biến đặt trên Render xem [Deploy](../../docs/workflows/deploy.md#secret-và-biến).

## Lệnh

| Lệnh | Dùng để |
| --- | --- |
| `npm run dev` | Chạy với `tsx watch` |
| `npm run build` | Bundle bằng tsup vào `dist/` |
| `npm run db:setup` | Tạo schema `payment`, chạy migration và seed |
| `npm run lint`, `typecheck`, `test`, `build` | Kiểm tra trước khi push |

Cấu trúc thư mục giống [`api`](../api/README.md#cấu-trúc). Dịch vụ chỉ nhận request từ dịch vụ khác nên không bật CORS.

## Endpoint

| Phương thức | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/health` | Trạng thái dịch vụ |

## Bảng dữ liệu (schema `payment`)

| Bảng | Mô tả |
| --- | --- |
| `payments` | Thanh toán của từng đơn, trạng thái `pending`, `succeeded`, `failed`, `expired` |
| `provider_events` | Sự kiện đã nhận từ cổng thanh toán, khóa theo id để chống xử lý trùng |
