# Rạp, phòng, sơ đồ ghế và combo

[ERD tổng thể](../architecture/database.md) · [Migration và thứ tự khóa](guide.md#triển-khai-catalog) · [Phim và suất chiếu](movies.md) · [Migration](../../apps/api/src/db/migrations/20261215000000_create_cinemas.ts)

## Nghiệp vụ

Khách chỉ thấy rạp đang hoạt động. Mỗi phòng có thể chuẩn bị sơ đồ mới trong khi các suất đã công bố vẫn dùng phiên bản cũ. Combo bán theo danh mục và giá của từng rạp.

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
    A --> J["Admin bật combo và đặt giá tại rạp"]
    J --> K["Khách xem combo theo rạp của suất"]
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

### Danh mục combo và giá theo rạp

Phục vụ #125, #126, #146 và #155. Tạo combo chung một lần. Mỗi rạp chọn bán, tạm ngừng hoặc đặt giá riêng. Catalog của rạp chỉ trả combo có cả danh mục và cấu hình rạp đang bật.

```mermaid
erDiagram
    cinemas ||--o{ cinema_combos : cinema_id
    combos ||--o{ cinema_combos : combo_id
    cinemas {
        uuid id PK
    }
    combos {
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
    cinema_combos {
        uuid cinema_id PK, FK
        uuid combo_id PK, FK
        boolean active
        integer price_override "? null dùng giá mặc định"
        timestamptz created_at
        timestamptz updated_at
    }
```

Khóa chính ghép ngăn gắn một combo hai lần vào cùng rạp. Lọc `combos.status = 'active'` và `cinema_combos.active` rồi tính `COALESCE(price_override, price)`. Hai cột giá đều tính theo VND và cho phép 0. Khi ngừng bán tại một rạp, chỉ tắt liên kết ở rạp đó.

[CombosRepository](../../apps/api/src/modules/combos/model/combos.repository.ts) thuộc module `combos`. #125 dùng `findById` để đọc giá gốc. #126 dùng `findAvailableByCinema(cinemaId)` để lấy giá bán tại rạp, sắp theo mã combo. Khi tạo đơn, #149 cần kiểm tra lại giá trong transaction qua port của booking. Khóa một dòng `combos` chỉ bảo vệ giá gốc, nên thao tác sửa liên kết theo rạp cũng cần tuân thủ cùng quy ước khóa bảng cha.
