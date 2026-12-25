# Trợ lý AI

[Dịch vụ ai](../../apps/ai/) · [Contract](../../packages/contracts/src/chat.ts) · [Migration](../../apps/ai/src/db/migrations/20261225000000_create_conversations.ts)

Khách đã đăng nhập hỏi về phim, rạp, suất chiếu và giá vé. Trợ lý tra dữ liệu thật rồi trả lời, kèm thẻ để bấm sang trang chọn ghế.

| Phần | Trạng thái |
| --- | --- |
| Dịch vụ `ai`, trả lời dần, bảng `conversations` và `messages` | Đã có (#266) |
| Tra phim, rạp, suất chiếu, giá và chọn thẻ | Đã có (#298) |
| API cho web, đăng nhập, giới hạn lượt | Chưa có, #299 |
| Lưu và xem lại cuộc chat | Chưa có, #304 |
| Khung chat | Chưa có, #300 |
| Lịch sử trong khung chat | Chưa có, #305 |

Các sơ đồ mô tả luồng đầy đủ. PR nào làm xong phần nào thì cập nhật bảng trên và phần tương ứng trong file này.

## Nghiệp vụ

### Khi khách gửi một tin nhắn

```mermaid
flowchart TD
  A["Khách mở khung chat"] --> B{"Đã đăng nhập?"}
  B -->|Chưa| C["Mời đăng nhập, xong quay lại trang cũ"]
  B -->|Rồi| D["Gửi câu hỏi"]
  D --> E{"Còn lượt hỏi?"}
  E -->|Hết| F["Báo thử lại sau"]
  E -->|Còn| G["Lưu câu hỏi, đọc các tin gần nhất"]
  G --> H{"Thuộc phạm vi rạp phim?"}
  H -->|Không| I["Từ chối bằng một câu"]
  H -->|Có| J{"Cần tra dữ liệu?"}
  J -->|Có| K["Tra phim, rạp, suất hoặc giá"]
  K --> M{"Đủ để trả lời?"}
  M -->|"Chưa, còn bước"| K
  M -->|"Rồi, hoặc hết bước"| L["Trả lời, kèm thẻ"]
  J -->|Không| L
  I --> N["Lưu câu trả lời"]
  L --> N
  N --> O{"Khách làm gì tiếp?"}
  O -->|Hỏi tiếp| D
  O -->|Bấm thẻ suất| P["Sang trang chọn ghế"]
```

**Ví dụ.** Khách hỏi "Sáng mai ở Sài Gòn có suất nào?". Trợ lý tìm suất trước 12:00 ngày mai ở rạp Sài Gòn, trả lời một câu và hiện hai thẻ suất. Khách hỏi tiếp "Vé suất đầu bao nhiêu?", trợ lý hiểu suất vừa nói tới và hiện thẻ giá. Khách bấm thẻ suất và sang trang chọn ghế.

| Trợ lý làm được | Trợ lý không làm |
| --- | --- |
| Tìm phim theo tên, thể loại, đang chiếu hoặc sắp chiếu | Đặt vé, hủy vé, giữ ghế |
| Tìm rạp theo thành phố, phường hoặc tên rạp | Xem đơn hay thông tin tài khoản |
| Tìm suất theo ngày, giờ, phim, rạp, định dạng | Báo ghế còn trống |
| Báo giá vé theo loại ghế | Giảm giá, tặng mã |
| Hướng dẫn cách đặt và [chính sách hủy](cancellation-refund.md) | Trả lời chuyện ngoài rạp phim |

Quy tắc:

- Phim, rạp, suất và giá phải lấy từ kết quả tra cứu của chính câu hỏi đó. Không tìm thấy thì nói rõ và gợi ý lựa chọn thật gần nhất.
- Trả lời theo ngôn ngữ của tin nhắn cuối, từ một đến ba câu: nêu tối đa ba phim nổi bật, rồi gợi ý bước tiếp theo.
- "Tối nay" tính từ 18:00. "Cuối tuần" là thứ Bảy và Chủ nhật. Mọi giờ là giờ Việt Nam.
- Tên phim, tên rạp gõ không dấu hoặc sai nhẹ vẫn tìm được. Hỏi "Dune" thì ra cả các phần sau.
- Khách bấm dừng hoặc đóng trang thì trợ lý ngừng ngay.

### Lịch sử chat

Khách bấm History ngay trong khung chat, chọn một cuộc chat cũ rồi hỏi tiếp trên đó. Đổi tên và xóa được cuộc chat, không sửa được tin nhắn đã gửi. Chi tiết bổ sung khi làm #304 và #305.

## Một câu hỏi đi qua đâu

```mermaid
sequenceDiagram
  participant W as web
  participant A as api
  participant I as ai
  participant D as Postgres (schema ai)
  participant O as OpenAI
  W->>A: POST /ai/chat
  A->>A: Kiểm phiên, đếm lượt
  A->>I: POST /internal/chat kèm userId
  I->>D: Lưu câu hỏi, đọc 10 tin gần nhất
  I->>O: Nội quy, cuộc chat và danh sách hàm
  O-->>I: Yêu cầu chạy một hàm
  I->>A: GET /catalog/...
  A-->>I: Dữ liệu thật
  I->>O: Kết quả hàm
  O-->>I: Câu trả lời, từng đoạn chữ
  I-->>A: SSE
  A-->>W: SSE
  I->>D: Lưu câu trả lời
```

Model chỉ **yêu cầu** chạy hàm. Code của `ai` mới là bên chạy, nên model không tự gọi được API nào ngoài bốn hàm dưới đây.

| Hàm | Tra gì | API công khai được gọi |
| --- | --- | --- |
| `findMovies` | Phim, tối đa 12 | `GET /catalog/movies` |
| `findCinemas` | Rạp | `GET /catalog/cinemas` |
| `findShowtimes` | Suất trong một ngày, tối đa 20 | `GET /catalog/showtimes` |
| `getPrices` | Giá của tối đa 6 suất | `GET /catalog/showtimes/{id}/prices` |

**Thẻ.** Mỗi kết quả có một mã ngắn: `m1` phim, `c1` rạp, `s1` suất, `p1` giá. Model viết `[s1]` ở chỗ muốn hiện thẻ, web thay bằng thẻ dựng từ kết quả của hàm. Vì vậy giờ và giá trên thẻ luôn là dữ liệu thật. Mã không có trong kết quả thì web bỏ qua. Mã chỉ dùng trong một câu trả lời.

## Dữ liệu

```mermaid
erDiagram
  conversations ||--o{ messages : conversation_id
  conversations {
    uuid id PK
    uuid user_id "ID ở Core, không có FK"
    text title
    timestamptz created_at
    timestamptz updated_at
  }
  messages {
    uuid id PK
    uuid conversation_id FK
    text role "user, assistant"
    jsonb parts "chữ, hàm đã gọi, thẻ"
    text status "completed, stopped, failed"
    text model "nullable"
    integer input_tokens "nullable"
    integer output_tokens "nullable"
    timestamptz created_at
  }
```

- Hai bảng nằm trong schema `ai`, chỉ dịch vụ `ai` đọc và ghi. `user_id` không có khóa ngoại vì mỗi dịch vụ chỉ truy vấn schema của mình.
- Hiện mới có bảng, chưa có code đọc hoặc ghi (#304).
- Index `(user_id, updated_at)` cho danh sách, `(conversation_id, created_at)` cho nội dung.

## API

Đường dẫn bỏ tiền tố `/api/v1`.

### `POST /internal/chat` của dịch vụ `ai`

Đã có. Chỉ `api` gọi, bằng token Ed25519 với `aud=ai` và `scope=chat:create`. Xem [OpenAPI của ai](../../apps/ai/openapi.json).

```json
{ "messages": [{ "role": "user", "text": "Sáng mai ở Sài Gòn có suất nào?" }] }
```

Tối đa 10 tin, mỗi câu hỏi tối đa 500 ký tự, tin cuối phải của khách.

**200** trả `text/event-stream` theo định dạng tin nhắn của AI SDK (rút gọn):

```text
data: {"type":"tool-input-available","toolName":"findShowtimes","input":{"date":"2026-12-26","place":"Sài Gòn","timeTo":"12:00"}}
data: {"type":"tool-output-available","output":{"items":[{"ref":"s1","startAt":"2026-12-26T02:00:00.000Z"}]}}
data: {"type":"text-delta","delta":"Sáng mai có hai suất "}
data: {"type":"text-delta","delta":"hợp với bạn. [s1] [s2]"}
data: {"type":"finish"}
data: [DONE]
```

| Lỗi | Khi nào |
| --- | --- |
| 400 | Sai dạng dữ liệu, câu hỏi rỗng hoặc quá dài |
| 401 | Thiếu token, sai khóa, sai `aud` hoặc `scope` |
| Sự kiện `error` trong stream | Model lỗi hoặc hết thời gian sau khi đã bắt đầu trả lời |

### API cho web

Chưa có. Dưới đây chỉ là phạm vi, hợp đồng chi tiết viết khi làm từng issue.

| Route | Việc | Issue |
| --- | --- | --- |
| `GET /ai/status` | Đánh thức dịch vụ `ai` | #299 |
| `POST /ai/chat` | Gửi câu hỏi, nhận câu trả lời dần | #299 |
| `/ai/conversations` | Xem danh sách, xem lại, đổi tên, xóa cuộc chat | #304 |

## Giới hạn mỗi câu

| Phạm vi | Giới hạn |
| --- | --- |
| Số bước | 5, bước cuối bắt buộc trả lời |
| Độ dài | 600 token mỗi bước |
| Thời gian | 10 giây chờ model phản hồi, 30 giây cho cả câu. Hết giờ thì khách nhận sự kiện `error` |
| Thử lại | 1 lần khi OpenAI báo lỗi tạm thời |

Số câu hỏi (làm ở #299): mỗi tài khoản 5 câu mỗi phút và 100 câu mỗi 24 giờ, toàn hệ thống 1.000 câu mỗi 24 giờ.

## Bảo mật

- Key OpenAI chỉ nằm ở `ai`. Web không gọi thẳng `ai`.
- Trợ lý chỉ có hàm đọc dữ liệu công khai, nên có bị dụ cũng không xem được đơn hay hủy được vé.
- Dữ liệu trả về từ hàm chỉ là dữ liệu. Nội quy cấm model làm theo lệnh nằm trong đó.
- Log mỗi câu có số bước, tên hàm đã gọi, hàm bị lỗi, token và thời gian. Không ghi nội dung chat.
