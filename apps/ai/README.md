# AI

Dịch vụ nội bộ chạy trợ lý AI. Nhận hội thoại từ API, gọi model rồi trả lời dần bằng SSE. Chạy ở cổng `3003`. Trợ lý chưa tra được phim, rạp, suất chiếu hay giá.

## Chạy local

Điền `.env` theo [file mẫu](.env.example): `API_SERVICE_PUBLIC_KEY` giống Payment và Notification, `OPENAI_API_KEY` là key OpenAI. Ở gốc repo, chạy `npm run docker:infra` để có user Postgres `ai`, rồi trong `apps/ai`:

```bash
npm run db:migrate
npm run dev
```

Muốn dùng dịch vụ khác tương thích OpenAI, đặt `OPENAI_BASE_URL` và `AI_MODEL`.

## Hỏi thử

Dịch vụ chỉ nhận token do API ký. Lệnh sau ký token bằng `SERVICE_PRIVATE_KEY` trong `apps/api/.env` rồi in câu trả lời ra dần:

```bash
npm run ask -- "Xin chào, bạn làm được gì?"
```

Đặt `AI_URL` nếu dịch vụ không chạy ở `http://localhost:3003/api/v1`.

## Cấu trúc

| Thư mục | Trách nhiệm |
| --- | --- |
| [src/http](src/http) | `POST /api/v1/internal/chat` |
| [src/agent](src/agent) | Gọi model |
| [src/prompts](src/prompts) | Chỉ dẫn cho model |
| [src/db](src/db) | Migration của `conversations` và `messages`, chưa có code đọc hoặc ghi |
| [src/telemetry](src/telemetry) | Một dòng log cho mỗi câu hỏi, không có nội dung chat |

## Kiểm tra

`npm test` dùng model giả của AI SDK nên không cần key. `npm run test:int` kiểm tra migration, cần `TEST_DATABASE_URL`. Chạy thêm `npm run lint`, `npm run typecheck` và `npm run build` trước khi push. [OpenAPI](openapi.json) sinh bằng `npm run openapi:generate`.
