# Rạp, phòng, sơ đồ ghế và sản phẩm

[ERD tổng thể](../architecture/database.md) · [Migration và thứ tự khóa](guide.md#triển-khai-catalog) · [Phim và suất chiếu](movies.md) · [Migration](../../apps/api/src/db/migrations/20261215000000_create_cinemas.ts)

## Nghiệp vụ

Khách chỉ thấy rạp đang hoạt động. Mỗi phòng có thể chuẩn bị sơ đồ mới trong khi các suất đã công bố vẫn dùng phiên bản cũ. Sản phẩm bán theo danh mục và giá của từng rạp.

### Thiết lập phòng để mở bán

```mermaid
flowchart TD
    A["Admin tạo rạp và phòng draft"] --> B["Chọn loại ghế, vẽ sơ đồ và lưu draft"]
    B --> C{"Ghế hợp lệ và có thể sử dụng?"}
    C -->|Chưa| B
    C -->|Có| D["Publish layout và kích hoạt phòng"]
    D --> E["Quản lý chọn phòng khi lập suất"]
    E --> F["Publish suất và chốt layout v1"]
    F --> G["Admin sửa bản nháp và publish layout v2"]
    G --> H["Suất đã công bố tiếp tục dùng v1"]
    G --> I["Suất công bố sau dùng v2"]
    A --> J["Admin bật sản phẩm và đặt giá tại rạp"]
    J --> K["Khách xem sản phẩm theo rạp của suất"]
    F --> K
```

## Database

Dấu `?` chỉ cột cho phép NULL.

### Rạp, phòng, layout và ghế

Phục vụ #119–#124, #106, #130 và #154. `rooms` mô tả khả năng chiếu. Mỗi `room_layouts` là một phiên bản bố trí. Mỗi `seats` là một đơn vị bán thuộc đúng một phiên bản.

```mermaid
erDiagram
    cinemas ||--o{ rooms : "có phòng"
    rooms ||--o{ room_layouts : "có các version"
    room_layouts ||--o{ seats : "chứa ghế"
    seat_types ||--o{ seats : "quy định kích thước"

    cinemas {
        uuid id PK
        text name
        text slug UK
        text street_address
        text ward
        text province
        text phone "?"
        text status "draft / active / inactive / closed"
        timestamptz created_at
        timestamptz updated_at
    }
    rooms {
        uuid id PK
        uuid cinema_id FK
        text code "unique trong rạp khi chưa closed"
        text name
        text[] experiences "mặc định STANDARD"
        boolean supports_3d "mặc định false"
        text status "draft / active / inactive / closed"
        timestamptz created_at
        timestamptz updated_at
    }
    room_layouts {
        uuid id PK
        uuid room_id FK
        integer version "tăng theo phòng"
        smallint grid_rows
        smallint grid_cols
        text status "draft / published / retired"
        timestamptz published_at "? chỉ trống ở draft"
        timestamptz created_at
        timestamptz updated_at
    }
    seat_types {
        text code PK "STANDARD / VIP / COUPLE ..."
        text name
        smallint width "số ô ngang"
        smallint max_occupancy "số người tối đa"
        timestamptz created_at
        timestamptz updated_at
    }
    seats {
        uuid id PK
        uuid layout_id FK
        text seat_type_code FK
        smallint x "cột neo trái từ 0"
        smallint y "hàng từ 0"
        text row_label "A, B, ... AA"
        smallint column_number "từ 1 trong hàng"
        text status "active / inactive"
        timestamptz created_at
        timestamptz updated_at
    }
```

**Từ editor đến vé.** Ví dụ dưới dùng một hàng có lối đi giữa ghế đơn và ghế đôi. Hàng lưới trống hoàn toàn được bỏ qua khi đánh chữ hàng. Số thứ tự tăng theo ghế thực tế từ trái sang phải.

| Khoảng ô x trên hàng y = 0 | Dữ liệu lưu | Nhãn hiển thị | Sức chứa |
| --- | --- | --- | --- |
| 0 | `STANDARD`, x = 0, width = 1 | A01 | 1 |
| 1 | Ô trống, dùng làm lối đi | — | 0 |
| 2–3 | `COUPLE`, x = 2, width = 2 | A02 | 2 |
| 4–6 | `TRIPLE`, x = 4, width = 3 | A03 | 3 |

Ví dụ này có **3 đơn vị bán, 6 chỗ ngồi và 7 ô lưới**. Chọn A02 giữ một `seat_id` và tính một giá cho cả ghế. Tô lối đi ở x = 3 xóa cả A02 trong draft. Nhãn có thể đánh lại khi lưu draft. Sau publish, cấu trúc và nhãn được cố định.

**Vòng đời layout.** Phòng mới ở draft để admin cấu hình sơ đồ. Lưu lặp lại cập nhật cùng draft. Publish v2 retire v1 và giữ nguyên `published_at` của v1. Suất đã publish với v1 vẫn đọc v1. Kích hoạt phòng yêu cầu có bản published chứa ghế dùng được. Việc đánh dấu ghế hỏng qua #123 áp dụng cho bản ghi ghế của version đó. Nếu cần khóa cùng vị trí trên nhiều version thì phải chốt quy tắc đối chiếu riêng.

`TRIPLE` là ví dụ mở rộng. Migration tạo sẵn STANDARD, VIP và COUPLE.

#### Ràng buộc và cách ghi

- Slug rạp duy nhất. Mã phòng viết hoa, duy nhất theo rạp khi phòng chưa đóng. Phòng `inactive` vẫn giữ mã. Mỗi phòng có ít nhất một trải nghiệm, không lặp, thuộc STANDARD, IMAX, 4DX hoặc SCREENX. Khả năng chiếu 3D là cờ riêng.
- Khóa dòng phòng trước khi lấy version tiếp theo. DB chặn trùng `(room_id, version)`, tối đa một draft và một published mỗi phòng. Trong một transaction, chuyển bản cũ sang retired trước khi công bố bản mới. Chỉ draft có `published_at` trống.
- DB kiểm tra tọa độ không âm, duy nhất theo `(layout_id, y, x)` và `(layout_id, row_label, column_number)`. `width` và `max_occupancy` độc lập, cùng nằm trong 1–4. Service phải kiểm tra `y < grid_rows`, `x + width <= grid_cols` và mọi ô trong khoảng `[x, x + width)` chưa bị chiếm. Giữ nguyên kích thước và sức chứa của loại ghế đã sử dụng để bảo toàn sơ đồ cũ.
- Các FK dùng RESTRICT. Khi xóa draft, xóa ghế của bản đó trước trong cùng transaction. Khi kích hoạt phòng, đọc `LayoutRepository.findPublishedByRoomIds` sau khi khóa phòng và yêu cầu `seatCount > 0`. Khi đóng phòng, kiểm tra suất đang chiếu và sắp tới bằng [reader suất](guide.md#reader-cho-các-module).

### Danh mục bắp nước và giá theo rạp

Phục vụ #125, #126, #146 và #155. Tạo sản phẩm chung một lần. Mỗi rạp chọn bán, tạm ngừng hoặc đặt giá riêng. Catalog của rạp chỉ trả sản phẩm có cả danh mục và cấu hình rạp đang bật.

Khách có thể lọc danh mục theo loại qua `GET /api/v1/catalog/cinemas/:id/concessions?type=drink`. Bộ lọc áp dụng trước khi đếm và phân trang. Bỏ `type` để lấy tất cả sản phẩm đang bán.

Mỗi sản phẩm có `type` là `food`, `drink` hoặc `combo`. Các bản ghi cũ giữ nguyên ID và giá, nhận loại `combo`. Chưa quản lý tồn kho hay thành phần bên trong combo.

```mermaid
erDiagram
    cinemas ||--o{ cinema_concessions : cinema_id
    concessions ||--o{ cinema_concessions : concession_id
    cinemas {
        uuid id PK
    }
    concessions {
        text type "food, drink, combo"
        uuid id PK
        text code UK
        text name
        text description "?"
        text image_url "?"
        integer price "VND mặc định"
        text status "active / inactive"
        timestamptz created_at
        timestamptz updated_at
    }
    cinema_concessions {
        uuid cinema_id PK, FK
        uuid concession_id PK, FK
        boolean active
        integer price_override "? null dùng giá mặc định"
        timestamptz created_at
        timestamptz updated_at
    }
```

Khóa chính ghép ngăn gắn một sản phẩm hai lần vào cùng rạp. Lọc `concessions.status = 'active'` và `cinema_concessions.active` rồi tính `COALESCE(price_override, price)`. Hai cột giá đều tính theo VND và cho phép 0. Khi ngừng bán tại một rạp, chỉ tắt liên kết ở rạp đó.

[ConcessionsRepository](../../apps/api/src/modules/concessions/model/concessions.repository.ts) thuộc module `concessions`. #125 dùng `findById` để đọc giá gốc. #126 dùng `findAvailableByCinema(cinemaId)` để lấy giá bán tại rạp, sắp theo mã sản phẩm. Khi tạo hoặc sửa đơn, kiểm tra lại giá trong transaction qua port của orders. Khóa một dòng `concessions` chỉ bảo vệ giá gốc, nên thao tác sửa liên kết theo rạp cũng cần tuân thủ cùng quy ước khóa bảng cha.

## API sơ đồ phòng

Cả ba route dùng `layouts:manage` (admin). Đường dẫn đầy đủ có tiền tố `/api/v1`. Lưới tối đa 30 hàng × 50 cột, tối đa 1.500 ghế. Editor dùng [các hằng và schema chung](../../packages/contracts/README.md#catalog) để kiểm tra trước khi gửi. API cắt khoảng trắng và viết hoa mã loại ghế trước khi kiểm tra giới hạn 32 ký tự.

1. Vào editor, gọi `GET /admin/rooms/:id/layout-draft`. Phòng tồn tại nhưng chưa có nháp trả 200 với `data.draft = null`. Nếu có, dùng `data.draft` để dựng lưới.
2. Lưu bằng `PUT /admin/rooms/:id/layout-draft`. Gửi toàn bộ ghế, mỗi ghế một ô neo. Lưới trống được phép lưu. Khi tạo mới, gửi cả hai trường kiểm tra draft bằng null. Khi sửa, dùng `expectedDraftId` và `expectedUpdatedAt` lấy từ `id` và `updatedAt` của bản đã đọc. Ví dụ dưới đây để trống hàng đầu, có ghế A01 tại x = 0 và ghế đôi A02 phủ x = 3–4.
3. Sau khi lưu, dùng `data` làm bản mới nhất. ID ghế draft có thể đổi sau mỗi lần lưu. Nếu còn thay đổi trên form, lưu trước khi gọi `POST /admin/rooms/:id/layout-draft/publish` với body chỉ gồm hai trường kiểm tra draft của lần lưu thành công gần nhất. API trả `data` là bản published. Tải lại draft sau publish.

```json
{
  "expectedDraftId": null,
  "expectedUpdatedAt": null,
  "gridRows": 4,
  "gridCols": 8,
  "seats": [
    { "x": 0, "y": 1, "seatTypeCode": "STANDARD" },
    { "x": 3, "y": 1, "seatTypeCode": "COUPLE" }
  ]
}
```

Ví dụ body publish, dùng giá trị thực từ response và giữ nguyên chuỗi UTC có ba chữ số mili giây.

```json
{
  "expectedDraftId": "26c00c97-cc82-44ae-a423-d56ab7a704c6",
  "expectedUpdatedAt": "2026-12-16T04:30:00.123Z"
}
```

`version` chỉ tăng khi tạo draft mới. `updatedAt` tăng ít nhất một mili giây mỗi lần lưu trên cùng draft. Sau khi khóa phòng, service đối chiếu cả ID và thời điểm trước khi sửa hoặc publish. Nếu gặp xung đột, giữ nội dung đang chỉnh và cho phép người dùng tải bản mới để đối chiếu. Tự động thử lại bằng thời điểm mới có thể ghi đè thay đổi của người khác.

[DTO](../../apps/api/src/modules/cinemas/http/layout.dto.ts) trả `id`, `roomId`, `version`, `status`, `publishedAt`, `createdAt`, `updatedAt`, `seatCount` (số ghế active), `capacity` (tổng số người trên ghế active), kích thước và ghế theo thứ tự hiển thị. Mỗi ghế có thêm `id`, `status`, `width`, `maxOccupancy`, `rowLabel`, `columnNumber`, `seatCode` (ví dụ A01, AA12). Body JSON dùng giới hạn chung 100 KB của API.

| Lỗi | Cách xử lý ở editor |
| --- | --- |
| 400 `VALIDATION` | Sửa kiểu dữ liệu hoặc giới hạn trường. |
| 404 `LAYOUT.ROOM_NOT_FOUND`, `LAYOUT.DRAFT_NOT_FOUND` | Kiểm tra phòng hoặc tải lại draft trước khi publish. |
| 409 `LAYOUT.CHANGED` | Draft đã thay đổi. Giữ bản đang chỉnh và tải lại để đối chiếu. |
| 409 `LAYOUT.CLOSED` | Rạp hoặc phòng đã đóng. Dừng ghi. |
| 422 `LAYOUT.INVALID_SEAT` | Dùng `errors[].field` theo thứ tự gửi. Với `seats.1.seatTypeCode`, đánh dấu ô chọn loại ghế. Với `seats.1`, kiểm tra vị trí và các ô bị đè. |
| 422 `LAYOUT.EMPTY` | Thêm ít nhất một ghế dùng được trước khi publish. |

### Bàn giao phần quản lý phòng trong `cinemas`

- #105 dùng [CinemasRepository](../../apps/api/src/modules/cinemas/model/cinemas.repository.ts) qua port `AssignmentCinemas`. Khi phân rạp, `lockAssignable` khóa chia sẻ các rạp chưa đóng theo thứ tự ID.
- #106 đọc draft dưới khóa chia sẻ trên phòng. Khi ghi, service tra rạp của phòng, khóa chia sẻ rạp rồi khóa cập nhật phòng và kiểm tra lại rạp, trạng thái. [SeatTypesRepository](../../apps/api/src/modules/cinemas/model/seat-types.repository.ts) khóa các loại ghế theo thứ tự mã khi kiểm tra bề rộng. Khi publish, lệnh retire trả lại ID cũ để ghi audit trong cùng transaction.
- #120 mở rộng [RoomsRepository](../../apps/api/src/modules/cinemas/model/rooms.repository.ts). Khi hiển thị danh sách, lấy số ghế và sức chứa bằng một truy vấn `findPublishedByRoomIds` cho toàn trang.
- #122 dùng [LayoutRepository](../../apps/api/src/modules/cinemas/model/layout.repository.ts) để đọc lịch sử bằng `listSummaries(roomId, offset, limit)` theo version giảm dần. Dùng `toLayoutSummaryDto` cho danh sách và `findById(roomId, layoutId)` cùng `toLayoutDto` cho chi tiết có ghế. ID thuộc phòng khác trả về undefined. Khi copy, mở transaction, gọi [LayoutService.lockRoom](../../apps/api/src/modules/cinemas/services/layout.service.ts), kiểm tra nguồn cùng phòng và chưa có draft rồi gọi `saveLocked` với hai trường kiểm tra bằng null trong cùng transaction. Chỉ sao chép tọa độ và mã loại ghế. Khi xóa cũng khóa phòng trước.
- Ghi theo thứ tự khóa rạp rồi phòng. Hai lần save nối tiếp sẽ dùng cùng draft, lần lưu sau thay toàn bộ nội dung lần trước. Publish áp dụng cho draft hiện hành lúc lấy khóa. Editor chưa kiểm tra xung đột giữa hai tab bằng mã phiên bản chỉnh sửa.
