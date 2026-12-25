# AI

Dịch vụ nội bộ chạy trợ lý AI. Nhận hội thoại từ API, cho model gọi hàm tra phim, rạp, suất chiếu và giá, rồi trả lời dần bằng SSE. Chạy ở cổng `3003`. Xem [nghiệp vụ và luồng xử lý](../../docs/feature/ai-assistant.md).

## Chạy local

Điền `.env` theo [file mẫu](.env.example): `API_SERVICE_PUBLIC_KEY` giống Payment và Notification, `OPENAI_API_KEY` là key OpenAI, `CORE_URL` là địa chỉ API để tra dữ liệu. Ở gốc repo, chạy `npm run docker:infra` để có user Postgres `ai`, rồi trong `apps/ai`:

```bash
npm run db:migrate
npm run dev
```

Muốn dùng dịch vụ khác tương thích OpenAI, đặt `OPENAI_BASE_URL` và `AI_MODEL`. Model phải hỗ trợ gọi hàm.

## Hỏi thử

Dịch vụ chỉ nhận token do API ký. Lệnh sau ký token bằng `SERVICE_PRIVATE_KEY` trong `apps/api/.env` rồi in câu trả lời ra dần:

```bash
npm run ask -- "Sáng mai ở Sài Gòn có suất nào?"
```

Mã như `[s1]` là chỗ giao diện sẽ hiện thẻ. Thêm `--full` trước câu hỏi để xem hàm đã gọi và dữ liệu của các thẻ. Mỗi lần chạy in ra mã cuộc chat, thêm `--chat <mã>` để hỏi tiếp trên cuộc chat đó. Đặt `AI_URL` nếu dịch vụ không chạy ở `http://localhost:3003/api/v1`.

## Cấu trúc

| Thư mục | Trách nhiệm |
| --- | --- |
| [src/http](src/http) | `POST /api/v1/internal/chat` và `/api/v1/internal/conversations` |
| [src/services](src/services) | Lưu câu hỏi, chạy trợ lý, lưu câu trả lời. Xem, đổi tên, xóa cuộc chat |
| [src/model](src/model) | Đọc và ghi `conversations`, `messages` |
| [src/agent](src/agent) | Vòng lặp hỏi model và chạy hàm |
| [src/prompts](src/prompts) | Chỉ dẫn cho model |
| [src/tools](src/tools) | Các hàm model được gọi, khai báo trong `registry.ts` |
| [src/memory](src/memory) | Đặt mã ngắn như `s1` cho kết quả tra cứu, đổi thẻ của tin cũ thành chữ cho model đọc |
| [src/guardrails](src/guardrails) | Giới hạn số bước, token và thời gian của mỗi câu |
| [src/clients](src/clients) | Đọc catalog của API |
| [src/db](src/db) | Migration của `conversations` và `messages` |
| [src/telemetry](src/telemetry) | Một dòng log cho mỗi câu hỏi, không có nội dung chat |

**Thêm một hàm:** tạo `src/tools/<tên>.tool.ts` rồi thêm vào `registry.ts`. Hàm chỉ đọc dữ liệu công khai.

## Kiểm tra

`npm test` dùng model giả của AI SDK nên không cần key. `npm run test:int` kiểm tra migration và cuộc chat đã lưu, cần `TEST_DATABASE_URL`. Chạy thêm `npm run lint`, `npm run typecheck` và `npm run build` trước khi push. [OpenAPI](openapi.json) sinh bằng `npm run openapi:generate`.
