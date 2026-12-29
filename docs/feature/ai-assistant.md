# Trợ lý AI

[Dịch vụ ai](../../apps/ai/) · [Module ai của api](../../apps/api/src/modules/ai/) · [Contract](../../packages/contracts/src/chat.ts) · [Migration](../../apps/ai/src/db/migrations/20261225000000_create_conversations.ts)

Khách đã đăng nhập hỏi về phim, rạp, suất chiếu và giá vé. Trợ lý tra dữ liệu thật rồi trả lời, kèm thẻ để bấm sang trang chọn ghế.

| Phần                                                          | Trạng thái    |
| ------------------------------------------------------------- | ------------- |
| Dịch vụ `ai`, trả lời dần, bảng `conversations` và `messages` | Đã có (#266)  |
| Tra phim, rạp, suất chiếu, giá và chọn thẻ                    | Đã có (#298)  |
| API cho web, đăng nhập, giới hạn lượt                         | Đã có (#299)  |
| Lưu cuộc chat, API xem lại, đổi tên, xóa                      | Đã có (#304)  |
| Khung chat                                                    | Đã có (#300)  |
| Lịch sử trong khung chat                                      | Đã có (#305)  |
| Bộ câu hỏi chấm câu trả lời                                   | Đã có (#301)  |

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

| Trợ lý làm được                                                | Trợ lý không làm                |
| -------------------------------------------------------------- | ------------------------------- |
| Tìm phim theo tên, thể loại, đang chiếu hoặc sắp chiếu         | Đặt vé, hủy vé, giữ ghế         |
| Tìm rạp theo thành phố, phường hoặc tên rạp                    | Xem đơn hay thông tin tài khoản |
| Tìm suất theo ngày, giờ, phim, rạp, định dạng                  | Báo ghế còn trống               |
| Báo giá vé theo loại ghế                                       | Giảm giá, tặng mã               |
| Hướng dẫn cách đặt và [chính sách hủy](cancellation-refund.md) | Trả lời chuyện ngoài rạp phim   |

Quy tắc:

- Phim, rạp, suất và giá phải lấy từ kết quả tra cứu của chính câu hỏi đó. Không tìm thấy thì nói rõ và gợi ý lựa chọn thật gần nhất.
- Trả lời theo ngôn ngữ của tin nhắn cuối, thường khoảng ba câu, từ hai đến năm tùy loại: hỏi giờ hay giá thì ngắn, hướng dẫn đặt và hủy thì đủ các bước. Nêu tối đa ba phim, kèm lý do phim hợp.
- Tiếng Việt thì nói như nhân viên rạp: mở đầu "Dạ", xưng "em", gọi "anh/chị". Khách xưng "anh" hoặc "chị" thì gọi đúng từ đó, xưng "em" hoặc "cháu" thì gọi "bạn". Không đoán nam nữ, không nói "vâng" với điều không làm được.
- "Tối nay" tính từ 18:00. "Cuối tuần" là thứ Bảy và Chủ nhật. Mọi giờ là giờ Việt Nam.
- Tên phim, tên rạp gõ không dấu hoặc sai nhẹ vẫn tìm được. Hỏi "Dune" thì ra cả các phần sau. Gọi bằng tên Việt như "Người Nhện" thì trợ lý đổi sang tên gốc rồi tìm lại.
- Chỉ kể và đếm suất còn đặt được. Hỏi phim theo ngày thì chỉ kể phim còn suất như vậy trong ngày đó.
- Khách không nói ngày, ví dụ "Giá vé Coco", thì lấy ngày gần nhất còn suất và nói rõ là ngày nào.
- Chỉ báo hết suất cho đúng ngày và rạp vừa tra, kèm ngày gần nhất còn suất. Không nói phim đã hết suất hẳn khi ngày khác vẫn còn.
- Điều hệ thống không có, như giờ mở cửa, chỗ gửi xe, giá học sinh hay thời gian nhận tiền hoàn, thì nói là chưa có thông tin.
- Khiếu nại hoặc muốn gặp nhân viên: trong chat chưa có kênh này, trợ lý đưa email và giờ hỗ trợ, hoặc mời khách ra quầy vé của rạp.
- Quy định đặt vé, quyền riêng tư và kênh hỗ trợ được viết trong [chỉ dẫn của trợ lý](../../apps/ai/src/prompts/booking-policy.prompt.ts). Sửa trang Điều khoản, Chính sách bảo mật hoặc Hỗ trợ trên web thì sửa cả ở đây.
- Khách bấm dừng hoặc đóng trang thì trợ lý ngừng ngay.

### Khung chat

Nút tròn nằm ở góc các trang của khách, ẩn ở trang chọn ghế, bắp nước và thanh toán.

- **Chat mới:** lời chào và bốn câu hỏi cố định.
- **Nút gợi ý:** dưới câu trả lời mới nhất có một đến ba nút do trợ lý viết, ví dụ "Giá vé Coco 09:00". Bấm là gửi câu đó.
- **Hỏi lại:** là một câu hỏi mới, nên tính thêm một lượt và được lưu thêm vào cuộc chat.
- **Tải lại trang:** mở đúng cuộc chat đang dở. Trình duyệt chỉ nhớ mã theo tab, nội dung lấy từ server.
- **Đăng xuất:** khung chat đóng và quên mã.
- **Thẻ:** quá sáu thẻ thì gọn lại. Suất quá hạn đặt vé thì gạch và không bấm được, suất chưa mở bán thì ghi giờ mở bán.

### Lịch sử chat

Khách bấm nút **History** ngay trong khung chat để xem danh sách các cuộc chat cũ (mới nhất ở trên, có nút tải thêm khi danh sách dài), chọn một cuộc chat để xem lại nội dung kèm thẻ rồi hỏi tiếp ngay trên đó. Có nút **New chat** để mở cuộc chat mới, đổi tên trực tiếp và xóa cuộc chat (có bước xác nhận trước khi xóa), không sửa được tin nhắn đã gửi.

Ví dụ: hôm qua khách hỏi "Sáng mai ở Sài Gòn có suất nào?", hôm nay mở lại và hỏi "vé suất đầu bao nhiêu?". Trợ lý đọc các tin đã lưu nên biết suất đầu là suất nào, rồi tra lại giá. Khi hỏi tiếp, cuộc chat được đưa lên đầu danh sách lịch sử.

- Cuộc chat được lưu từ câu hỏi đầu tiên, tên là câu hỏi đó, cắt còn 60 ký tự.
- Mở chat cũ thì thẻ hiện dữ liệu lúc trợ lý trả lời. Bấm vào thẻ, trang chọn ghế hiện giá mới nhất.
- Câu trả lời bị dừng (`stopped`) hoặc lỗi (`failed`) trong lịch sử hiện rõ thông báo chưa trả lời xong.
- Trợ lý chỉ đọc 10 tin gần nhất. Khách vẫn xem lại được 100 tin gần nhất.
- Xóa cuộc chat là xóa hẳn cả tin nhắn; nếu đang mở đúng cuộc chat vừa xóa, khung chat tự chuyển về cuộc chat mới.
- Khách chỉ thấy cuộc chat của mình. Mã của người khác trả 404, giống mã không có thật.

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

| Hàm             | Tra gì                         | API công khai được gọi               |
| --------------- | ------------------------------ | ------------------------------------ |
| `findMovies`    | Phim, theo tên hoặc theo ngày  | `GET /catalog/movies`                |
| `findCinemas`   | Rạp và địa chỉ                 | `GET /catalog/cinemas`               |
| `findShowtimes` | Suất trong một ngày, hoặc ngày gần nhất có suất | `GET /catalog/showtimes` |
| `getPrices`     | Giá của tối đa 6 suất          | `GET /catalog/showtimes/{id}/prices` |

**Việc gì chắc chắn được thì để code làm**, prompt chỉ giữ nguyên tắc trả lời:

- **Trả đủ kết quả**, tối đa 50, kèm tổng số và số lượng theo rạp, hoặc theo đang chiếu và sắp chiếu. Model không phải tự đếm hay xin thêm. Quá 50 thì kết quả ghi rõ là bị cắt.
- **Ngày:** model gửi `today`, `tomorrow` hoặc ngày cụ thể, code đổi theo giờ Việt Nam. OpenAI tự báo cho model ngày theo giờ UTC, trước 07:00 vẫn là hôm qua. Khách không nói ngày thì model gửi `nearest`, code tìm ngày gần nhất có suất khớp.
- **Ngày không có suất:** kết quả luôn kèm ngày gần nhất có suất khớp, hoặc nói rõ là không ngày nào có. Ví dụ hôm nay hết suất Inside Out thì trợ lý báo thêm ngày mai còn.
- **Tên:** code khớp tên thiếu dấu, sai nhẹ và viết tắt như HCM, SG. Model gửi kèm tên tiếng Anh của phim, vì danh mục chỉ có tên gốc. Không tên phim nào khớp thì tìm trong nội dung phim, nên hỏi "Batman" vẫn ra The Dark Knight.
- **Phép tính:** lịch tới hết tuần sau, lọc phim theo thời lượng và mốc còn hủy được vé đều do code tính sẵn. Model hay trừ sai giờ.
- **Quy định đặt và hủy vé:** các con số lấy từ [booking-policy.ts](../../packages/contracts/src/booking-policy.ts), cùng chỗ Core đang dùng. Đổi mức hoàn thì trợ lý tự nói theo.

API vẫn trả suất vừa hết hạn đặt cho tới khi ngừng bán, nên `ai` tự lọc theo `orderCreationDeadline` trước khi đếm. `findMovies` có ngày thì đọc thêm `GET /catalog/showtimes` của ngày đó.

**Thẻ.** Mỗi kết quả có một mã ngắn: `m1` phim, `c1` rạp, `s1` suất, `p1` giá. Cả danh sách cũng có một mã, như `l1`. Model viết `[s1]` để hiện một thẻ hoặc `[l1]` để hiện hết, web thay bằng thẻ dựng từ kết quả của hàm. Vì vậy giờ và giá trên thẻ luôn là dữ liệu thật. Mã không có trong kết quả thì web bỏ qua. Phim được nêu tên mà thiếu mã thì web tự thêm thẻ của phim, suất hoặc giá vừa tra. Mã chỉ dùng trong một câu trả lời.

**Nút gợi ý.** Cuối câu trả lời, model viết `[? Giá vé Coco 09:00]`. Web tách phần này ra khỏi chữ và vẽ thành nút, bỏ câu trùng, câu quá 60 ký tự và câu khách đã hỏi, giữ tối đa ba. Model quên viết thì chỉ là không có nút.

## Chấm câu trả lời

Test tự động dùng model giả, nên chỉ cho biết code đúng. Bộ câu hỏi trong [evals](../../apps/ai/evals/) hỏi model thật trên một lịch chiếu và giờ cố định, rồi chấm từng câu trả lời.

```mermaid
flowchart LR
  Q["Câu hỏi mẫu"] --> A["Trợ lý thật"]
  C["Catalog và giờ cố định"] --> A
  A --> R["Luật chung cho mọi câu"] --> P["Đạt hoặc trượt, kèm lý do"]
  A --> G["Điều riêng của câu đó"] --> P
```

Ví dụ: lịch mẫu không có suất Inside Out hôm nay nhưng ngày mai có. Hỏi "Giá vé Inside Out" mà trợ lý đáp "không còn suất nào" thì trượt.

Đổi prompt, hàm tra cứu hoặc model thì chạy lại và so điểm. Cách chạy và thêm câu hỏi: [README của ai](../../apps/ai/README.md#chấm-câu-trả-lời).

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
- Câu hỏi được lưu trước khi gọi model. Không lưu được thì trả lỗi và không tính lượt.
- Trạng thái câu trả lời: `completed` khi xong, `stopped` khi khách dừng hoặc đóng trang, `failed` khi model lỗi hoặc hết giờ. Cả ba đều giữ phần chữ đã có.
- `parts` theo đúng dạng tin nhắn của AI SDK, gồm cả dữ liệu thẻ, nên web nạp thẳng vào khung chat.
- Xóa `conversations` thì `messages` tự xóa theo.
- Index `(user_id, updated_at)` cho danh sách, `(conversation_id, created_at)` cho nội dung.

## API

Đường dẫn bỏ tiền tố `/api/v1`.

### `POST /internal/chat` của dịch vụ `ai`

Đã có. Chỉ `api` gọi, bằng token Ed25519 với `aud=ai` và `scope=chat:create`. Xem [OpenAPI của ai](../../apps/ai/openapi.json).

```json
{ "userId": "…", "conversationId": "…", "text": "Sáng mai ở Sài Gòn có suất nào?" }
```

Câu hỏi tối đa 500 ký tự. `conversationId` là UUID do web tạo: mã mới thì mở cuộc chat mới, mã cũ thì hỏi tiếp. `userId` do `api` điền sau khi kiểm phiên.

**200** trả `text/event-stream` theo định dạng tin nhắn của AI SDK (rút gọn):

```text
data: {"type":"tool-input-available","toolName":"findShowtimes","input":{"date":"2026-12-26","place":"Sài Gòn","timeTo":"12:00"}}
data: {"type":"tool-output-available","output":{"items":[{"ref":"s1","startAt":"2026-12-26T02:00:00.000Z"}]}}
data: {"type":"text-delta","delta":"Sáng mai có hai suất "}
data: {"type":"text-delta","delta":"hợp với bạn. [s1] [s2]"}
data: {"type":"finish"}
data: [DONE]
```

| Lỗi                          | Khi nào                                                 |
| ---------------------------- | ------------------------------------------------------- |
| 400                          | Sai dạng dữ liệu, câu hỏi rỗng hoặc quá dài             |
| 401                          | Thiếu token, sai khóa, sai `aud` hoặc `scope`           |
| 404                          | Cuộc chat của người khác                                |
| Sự kiện `error` trong stream | Model lỗi hoặc hết thời gian sau khi đã bắt đầu trả lời |

### API cho web

Mọi route đều cần đăng nhập. Xem [OpenAPI của api](../../apps/api/openapi.json).

**`POST /ai/chat`** nhận `conversationId` và `text`, trả đúng dạng của `POST /internal/chat` ở trên. `api` kiểm phiên, trừ lượt rồi chuyển từng đoạn về web, không nén và không gom.

| Lỗi                          | Khi nào                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| 400                          | Sai dạng dữ liệu, câu hỏi rỗng hoặc quá dài                                         |
| 401                          | Chưa đăng nhập, phiên đã đăng xuất hoặc tài khoản bị khóa                           |
| 404                          | Cuộc chat của người khác, không tính lượt                                           |
| 429                          | Vượt [giới hạn số câu hỏi](#giới-hạn-số-câu-hỏi). `Retry-After` là số giây phải chờ |
| 503                          | `ai` không phản hồi, hoặc Redis lỗi nên không đếm được lượt                         |
| Sự kiện `error` trong stream | Model lỗi hoặc hết thời gian sau khi đã mở stream                                   |

**`GET /ai/status`** trả `{ "ready": true }` khi `ai` sẵn sàng. Trên Render, `ai` ngủ sau 15 phút không có request và mất từ 20 giây tới một phút để thức dậy. Web gọi route này khi mở khung chat, và hỏi lại mỗi 3 giây tới khi sẵn sàng.

**Cuộc chat đã lưu.** `api` kiểm phiên rồi gọi `/internal/conversations` của `ai` với `scope=conversations:manage`.

| Route                                   | Việc                                      |
| --------------------------------------- | ----------------------------------------- |
| `GET /ai/conversations?page=1&limit=20` | Danh sách, cuộc chat vừa hỏi đứng đầu     |
| `GET /ai/conversations/:id`             | Tên và 100 tin gần nhất, cũ trước mới sau |
| `PATCH /ai/conversations/:id`           | Đổi tên, từ 1 đến 100 ký tự               |
| `DELETE /ai/conversations/:id`          | Xóa cuộc chat và tin nhắn, trả 204        |

## Giới hạn mỗi câu

| Phạm vi   | Giới hạn                                                                               |
| --------- | -------------------------------------------------------------------------------------- |
| Số bước   | 5, bước cuối bắt buộc trả lời                                                          |
| Độ dài    | 600 token mỗi bước                                                                     |
| Thời gian | 10 giây chờ model phản hồi, 30 giây cho cả câu. Hết giờ thì khách nhận sự kiện `error` |
| Thử lại   | 1 lần khi OpenAI báo lỗi tạm thời                                                      |

## Giới hạn số câu hỏi

`api` đếm bằng Redis, theo thứ tự trong bảng. Hết mức nào thì trả 429 ở mức đó.

| Mức                          | Tối đa    | Biến môi trường của `api` |
| ---------------------------- | --------- | ------------------------- |
| Một tài khoản trong một phút | 5 câu     |                           |
| Một tài khoản trong 24 giờ   | 100 câu   | `AI_DAILY_LIMIT_PER_USER` |
| Cả hệ thống trong 24 giờ     | 1.000 câu | `AI_DAILY_LIMIT_TOTAL`    |

- Mỗi mức tính từ câu đầu tiên, không theo ngày lịch.
- Trừ lượt trước khi gọi model, nên gửi nhiều câu cùng lúc cũng không vượt được.
- Kết thúc mà chưa có chữ nào thì trả lại lượt của hai mức 24 giờ. Mức một phút luôn tính, để không ai gửi dồn dập lúc dịch vụ đang lỗi.
- Khách bấm dừng hoặc đóng trang thì vẫn tính, vì model đã chạy.
- Redis lỗi thì từ chối câu hỏi, vì mỗi câu đều tốn tiền.

## Bảo mật

- Key OpenAI chỉ nằm ở `ai`. Web không gọi thẳng `ai`.
- Trợ lý chỉ có hàm đọc dữ liệu công khai, nên có bị dụ cũng không xem được đơn hay hủy được vé.
- Dữ liệu trả về từ hàm chỉ là dữ liệu. Nội quy cấm model làm theo lệnh nằm trong đó.
- Log mỗi câu có số bước, tên hàm đã gọi, hàm bị lỗi, token và thời gian. Không ghi nội dung chat.
- Nội dung chat lưu trong schema `ai`, nên có trong backup hằng ngày.
