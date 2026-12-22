# Phim, suất chiếu và giá vé

[ERD tổng thể](../architecture/database.md) · [Migration và thứ tự khóa](guide.md#triển-khai-catalog) · [Rạp và phòng](cinemas.md) · [Migration](../../apps/api/src/db/migrations/20261215000100_create_movies_and_showtimes.ts)

## Nghiệp vụ

Khách xem phim đang chiếu và sắp chiếu trên toàn chuỗi. Khi xếp lịch, người vận hành chọn phiên bản phim phù hợp với phòng. Khi mở bán, mỗi loại ghế cần có giá áp dụng cho suất.

### Từ phim nháp đến giá vé

```mermaid
flowchart TD
    A["Admin nhập tay hoặc điền form từ TMDB"] --> B["Lưu phim draft và gắn thể loại"]
    B --> C["Thêm phiên bản và công bố phim"]
    C --> D["Quản lý chọn phòng, phiên bản và giờ"]
    D --> E{"Phòng phù hợp và lịch trống?"}
    E -->|Chưa| D
    E -->|Có| F["Lưu suất draft và xem thử giá"]
    F --> P{"Layout mới nhất có đủ giá hợp lệ?"}
    P -->|Chưa| Q["Admin sửa bảng giá"] --> F
    P -->|Có| G["Publish suất, chốt layout và giờ mở bán"]
    G --> H{"Đang trong giờ bán?"}
    H -->|Chưa mở| I["Khách xem lịch và giờ mở bán"]
    H -->|Đã đóng| J["Dừng nhận đơn"]
    H -->|Đang bán| K["Khách chọn suất và xem giá theo loại ghế"]
    K --> L{"Mỗi loại ghế có giá cơ bản?"}
    L -->|Có| M["Chuyển sang giữ ghế"]
    L -->|Thiếu| N["Báo lỗi để admin bổ sung giá cơ bản"]
    N --> K
```

## Database

Dấu `?` chỉ cột cho phép NULL.

### Phim, thể loại và phiên bản

Phục vụ #109, #111–#115, #127, #132 và #144. Một phim có thể được nhập tay hoặc điền form bằng dữ liệu TMDB. Cùng một phim có thể chiếu nhiều định dạng và ngôn ngữ.

```mermaid
erDiagram
    movies ||--o{ movie_versions : movie_id

    movies {
        uuid id PK
        integer tmdb_id UK "? ID từ TMDB"
        text title
        text slug UK
        text original_title "?"
        text synopsis "?"
        smallint duration_minutes "? nháp"
        date release_date "? nháp"
        text age_rating "? nháp"
        text poster_url "? nháp"
        text backdrop_url "?"
        text trailer_url "?"
        text[] genres "mặc định rỗng"
        text[] director_names "mặc định rỗng"
        text[] cast_names "mặc định rỗng"
        boolean is_featured "mặc định false"
        text status "draft / published / archived"
        timestamptz created_at
        timestamptz updated_at
    }
    movie_versions {
        uuid id PK
        uuid movie_id FK
        text dimension "2D / 3D"
        text experience "STANDARD / IMAX ..."
        text audio_language_code "vi / en / ko ..."
        text subtitle_language_code "? null nếu không phụ đề"
        text status "active / inactive"
        timestamptz created_at
        timestamptz updated_at
    }
```

- Tra cứu TMDB chỉ điền form. Khi admin lưu, DB chặn trùng slug và `tmdb_id` nếu có. Mảng tên diễn viên và đạo diễn giữ thứ tự hiển thị. Thể loại nằm trong `movies.genres`, ví dụ `["Action", "Sci-Fi"]`.
- BE và FE dùng chung `MOVIE_GENRES` từ [@repo/contracts](../../packages/contracts/README.md#catalog). Khi triển khai form phim, dùng `z.array(z.enum(MOVIE_GENRES))` để kiểm tra tên. Chuẩn hóa tên từ TMDB trước khi điền form, ví dụ `Science Fiction` thành `Sci-Fi`. Lưu thay đổi thể loại cùng phim và ghi audit `movie.update` khi sửa.
- DB giữ thứ tự, mặc định mảng rỗng và chặn mảng nhiều chiều, phần tử NULL, chuỗi rỗng hoặc tên trùng. GIN index `movies_genres_idx` hỗ trợ lọc phim theo một thể loại bằng `genres @> ARRAY[?]::text[]`.
- Phim published cần thời lượng dương, ngày khởi chiếu, phân loại tuổi và poster. Service kiểm tra thêm phiên bản active. Trạng thái đang chiếu và sắp chiếu được suy ra khi đọc catalog.
- Mã ngôn ngữ gồm hai chữ cái thường. Trong cùng phim, tổ hợp định dạng, trải nghiệm, tiếng thoại và phụ đề là duy nhất. `NULLS NOT DISTINCT` chặn tạo hai bản giống nhau cùng thiếu phụ đề. Dùng [reader suất](guide.md#reader-cho-các-module) trước khi sửa hoặc ngừng phiên bản đã xếp lịch.

#### Bàn giao repository phim

#112 và #109 dùng [MoviesRepository](../../apps/api/src/modules/movies/model/movies.repository.ts). Ngoài `findById` và `lockById`, repository có `list`, `create`, `update` và `delete` cho CRUD. Các hàm ghi chỉ nhận trường trong `MOVIE_EDITABLE_FIELDS`, nên body không chạm được `status`. #113 dùng [MovieVersionsRepository](../../apps/api/src/modules/movies/model/movie-versions.repository.ts). Khi sửa đồng thời phim và phiên bản, khóa phim trước phiên bản, sau đó kiểm tra lịch qua `MovieShowtimeUsage` trong [cùng transaction](guide.md#repository-catalog). #107 lấy dữ liệu qua port do `showtimes` khai báo.

#### API quản lý phim (#112)

Staff, manager và admin đọc được danh sách phim ở mọi trạng thái (`movies:read`). Chỉ admin được tạo, sửa và xóa (`movies:manage`). Publish và archive thuộc #109.

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET | `/admin/movies` | Lọc `q` (tên, tên gốc, slug), `status`, một `genre`. Sắp theo `createdAt`, `title`, `releaseDate`; phim chưa có ngày nằm cuối. |
| POST | `/admin/movies` | Chỉ cần `title` và `slug`. Phim luôn tạo ở trạng thái draft. |
| GET | `/admin/movies/:id` | Đọc một phim, kể cả draft. |
| PATCH | `/admin/movies/:id` | Trường thiếu thì giữ nguyên, `null` để xóa trường nullable, `genres: []` để xóa hết thể loại. |
| DELETE | `/admin/movies/:id` | Chỉ xóa được draft chưa có suất nào tham chiếu. |

| Mã lỗi | HTTP | Khi nào |
| --- | --- | --- |
| `MOVIE.NOT_FOUND` | 404 | Không có phim |
| `MOVIE.SLUG_TAKEN`, `MOVIE.TMDB_TAKEN` | 409 | Trùng slug hoặc TMDB ID |
| `MOVIE.SCHEDULED` | 409 | Đổi thời lượng khi phim còn suất đang chiếu hoặc sắp chiếu. Suất đã xếp giữ thời lượng cũ, nên API không tự dời giờ. |
| `MOVIE.IN_USE` | 409 | Xóa phim còn phiên bản hoặc đã có suất tham chiếu, kể cả suất đã hủy |
| `MOVIE.INCOMPLETE` | 422 | Phim published bị xóa trắng thời lượng, ngày khởi chiếu, phân loại tuổi hoặc poster |
| `MOVIE.NOT_DRAFT` | 422 | Xóa phim published hoặc archived. Dùng archive của #109. |
| `MOVIE.NOT_PUBLISHED` | 422 | Archive phim draft (#109) |

Tạo, sửa và xóa ghi audit `movie.create`, `movie.update`, `movie.delete` trong cùng transaction. Nếu ghi audit lỗi thì toàn bộ thay đổi, kể cả mảng `genres`, được rollback. Một PATCH không đổi gì thì không ghi audit.

#### API phiên bản phim (#113)

Staff, manager và admin xem được phiên bản (`movie-versions:read`). Chỉ admin được tạo, sửa và xóa (`movie-versions:manage`). Thêm được phiên bản cho phim draft, không cần chờ #109 publish.

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET | `/admin/movies/:id/versions` | Cũ trước mới sau. Lọc `status`, `dimension`, `experience`; form xếp suất dùng `status=active`. |
| POST | `/admin/movies/:id/versions` | `dimension`, `experience`, `audioLanguageCode` bắt buộc. `subtitleLanguageCode` mặc định `null`, `status` mặc định `active`. |
| PATCH | `/admin/movie-versions/:id` | Trường thiếu thì giữ nguyên, `subtitleLanguageCode: null` để gỡ phụ đề. Không đổi được phim của phiên bản. |
| DELETE | `/admin/movie-versions/:id` | Chỉ xóa được phiên bản chưa có suất nào tham chiếu. |

Mã ngôn ngữ là ISO 639-1 hai chữ cái. API cắt khoảng trắng và đổi sang chữ thường, nên ` VI ` được lưu thành `vi`.

| Mã lỗi | HTTP | Khi nào |
| --- | --- | --- |
| `MOVIE_VERSION.NOT_FOUND` | 404 | Không có phiên bản. Tạo hoặc liệt kê cho phim không tồn tại trả `MOVIE.NOT_FOUND`. |
| `MOVIE_VERSION.DUPLICATE` | 409 | Phim đã có phiên bản cùng định dạng, trải nghiệm, tiếng và phụ đề, kể cả cùng không có phụ đề |
| `MOVIE_VERSION.IN_USE` | 409 | Đổi định dạng, trải nghiệm hoặc ngôn ngữ, hoặc xóa phiên bản đã có suất tham chiếu, kể cả suất đã hủy. Vé đã bán phải giữ đúng thông tin, nên hãy tạo phiên bản mới. |
| `MOVIE_VERSION.SCHEDULED` | 409 | Ngừng (`inactive`) phiên bản khi còn suất đang chiếu hoặc sắp chiếu |
| `MOVIE_VERSION.LAST_ACTIVE` | 409 | Ngừng hoặc xóa phiên bản active cuối cùng của phim published. Cần kích hoạt phiên bản khác hoặc archive phim trước. |

Service khóa phim trước phiên bản theo thứ tự lập lịch. Khi ngừng hoặc xóa phiên bản, service khóa phim bằng `FOR UPDATE` trước khi đếm phiên bản active để hai yêu cầu đồng thời không thể làm mất cả hai phiên bản cuối. Các thao tác khác trên phiên bản dùng `FOR SHARE` cho phim. Audit dùng `movie_version.create`, `movie_version.update`, `movie_version.delete`. Một PATCH chỉ đổi `status` ghi `movie_version.status_change`.

#### Công bố và lưu trữ phim (#109)

Chỉ admin (`movies:manage`). Hai endpoint không nhận body và trả `MovieAdmin`.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> published: POST /admin/movies/:id/publish
    published --> archived: POST /admin/movies/:id/archive
    archived --> published: POST /admin/movies/:id/publish
```

- **Publish** cần `durationMinutes`, `releaseDate`, `ageRating`, `posterUrl` và ít nhất một phiên bản `active`. Nếu thiếu, API trả 422 `MOVIE.INCOMPLETE` và liệt kê **mọi** trường thiếu trong `errors`. Thiếu phiên bản active thì có field `versions`. FE đánh dấu cả form trong một lần.
- **Archive** chỉ áp dụng cho phim published. Phim draft trả 422 `MOVIE.NOT_PUBLISHED`, hãy xóa draft thay vì lưu trữ. Còn suất đang chiếu hoặc sắp chiếu chưa hủy thì trả 409 `MOVIE.SCHEDULED`. API không tự hủy suất, không xóa phiên bản và không đổi thời lượng đã chốt trong suất. Suất đã qua hoặc đã hủy không chặn.
- Gọi lặp (publish phim đã published, archive phim đã archived) trả 200 với phim hiện tại và không ghi audit lần nữa.
- Đổi trạng thái và audit `movie.publish` hoặc `movie.archive` (`changes.status`) nằm trong cùng transaction. Service khóa phim FOR UPDATE, nên phải đợi luồng lập lịch và luồng ghi phiên bản commit xong rồi mới kiểm tra.
- Cho #115: catalog công khai chỉ lấy `status = 'published'`. Lập lịch (#107) đọc cờ `published` qua `ScheduleVersionsReader`, nên phim archived không xếp thêm suất được.

#### Catalog phim công khai (#115)

Khách không cần đăng nhập, dữ liệu áp dụng cho toàn chuỗi và không theo phạm vi rạp của nhân viên. Cả ba API chỉ trả phim `published`. Phim draft, archived và slug không tồn tại đều trả chung `404 MOVIE.NOT_FOUND`.

| GET | Dữ liệu |
| --- | --- |
| `/api/v1/catalog/movies` | Trang `MovieCard`. Lọc `status`, `isFeatured`, `genre`, `q` (tên hoặc tên gốc), kèm `page`, `limit` (tối đa 100) và `sort` (`releaseDate` hoặc `title`). |
| `/api/v1/catalog/movies/suggestions` | Tối đa `limit` (1–10, mặc định 5) gợi ý `{ id, slug, title, posterUrl }`. Tên bắt đầu bằng `q` xếp trước. `q` rỗng trả `[]`. |
| `/api/v1/catalog/movies/:slug` | `MovieDetail`: các trường của card, thêm `originalTitle`, `trailerUrl`, `directorNames`, `castNames` và `formats` (các phiên bản active). |

- **Đang chiếu hay sắp chiếu** chỉ dựa vào `releaseDate` so với ngày hôm nay theo giờ Việt Nam (lịch thường, đổi lúc 00:00, không phải ngày kinh doanh 05:00). `now_showing` từ ngày khởi chiếu trở đi, `coming_soon` trước ngày đó. Lịch chiếu không làm phim đổi nhóm, nên phim sắp chiếu chưa có suất vẫn có trang chi tiết. Phim hết chiếu thì admin archive (#109) để gỡ khỏi catalog.
- Mỗi card có `status` tính theo cùng một mốc ngày với bộ lọc. Không truyền `sort` thì `coming_soon` xếp phim sắp ra mắt gần nhất trước, các trường hợp khác xếp phim mới nhất trước. `id` giữ thứ tự ổn định khi phân trang.
- `isFeatured=true` lấy phim cho carousel (#137); admin bật cờ ở #112. `genre` nhận một tên trong `MOVIE_GENRES`. Mọi bộ lọc chạy trong SQL trước khi đếm, nên `meta.total` chỉ đếm phim khách thấy.
- Index `movies_catalog_idx (status, release_date, id)` phục vụ lọc trạng thái và ngày, GIN `movies_genres_idx` phục vụ thể loại. Tìm `q` dùng `ILIKE` trên tập phim published (đã thoát `%` và `_`). Khi catalog lớn, có thể thêm index trigram (`pg_trgm`), nhưng việc này cần cài extension trên DB cloud.
- Slug `suggestions` dành riêng cho autocomplete. Đổi slug này trước khi migrate nếu đã có phim trùng tên đường dẫn.
- Tìm kiếm chuỗi con dùng hai GIN index trên `title` và `original_title`. Migration dùng lại `pg_trgm` hoặc cài vào schema `extensions`. Nếu role API thiếu quyền, cài trước và cấp quyền USAGE trên schema chứa extension. Rollback chỉ xóa hai index.

### Suất chiếu và cửa sổ bán

Phục vụ #107, #116, #117, #123 và #134. Draft tham chiếu layout published hiện tại để admin xem trước giá. Khi publish, API kiểm lại phòng và chốt layout published mới nhất trong transaction. Từ đó, mỗi lần đọc sơ đồ đều dùng `showtimes.layout_id`.

```mermaid
erDiagram
    cinemas ||--o{ rooms : cinema_id
    rooms ||--o{ room_layouts : room_id
    movies ||--o{ movie_versions : movie_id
    cinemas ||--o{ showtimes : cinema_id
    rooms ||--o{ showtimes : "room_id + cinema_id"
    room_layouts ||--o{ showtimes : "layout_id + room_id"
    movies ||--o{ showtimes : movie_id
    movie_versions ||--o{ showtimes : "movie_version_id + movie_id"

    cinemas {
        uuid id PK
    }
    rooms {
        uuid id PK
        uuid cinema_id FK
    }
    room_layouts {
        uuid id PK
        uuid room_id FK
        integer version
    }
    movies {
        uuid id PK
        smallint duration_minutes "? khi phim còn draft"
    }
    movie_versions {
        uuid id PK
        uuid movie_id FK
    }
    showtimes {
        uuid id PK
        uuid cinema_id FK
        uuid room_id FK
        uuid layout_id FK
        uuid movie_id FK
        uuid movie_version_id FK
        date show_date "generated stored từ start_at"
        smallint duration_minutes "snapshot thời lượng phim"
        smallint preroll_minutes "quảng cáo đầu suất"
        timestamptz start_at
        timestamptz end_at
        timestamptz blocked_until "đã cộng dọn phòng"
        timestamptz sales_open_at "? mặc định khi publish"
        timestamptz sales_close_at
        text status "draft / published / cancelled"
        timestamptz published_at "? trước khi publish"
        text cancel_reason "? mã lý do"
        text cancel_note "?"
        timestamptz cancelled_at "?"
        timestamptz created_at
        timestamptz updated_at
    }
```

| Mốc | Ví dụ giờ Việt Nam | Cách xác định |
| --- | --- | --- |
| Ngày kinh doanh | 20/12/2026 | Ngày kinh doanh bắt đầu lúc 05:00. Suất 01:00 sáng 21/12 vẫn thuộc ngày 20/12. |
| Mở bán | 17/12 lúc 05:00 | Nếu draft để trống, publish điền 05:00 trước `show_date` ba ngày lịch. Giữ giá trị nhập tay hợp lệ. |
| Bắt đầu | 20/12 lúc 19:00 | Giờ in trên lịch. |
| Đóng bán | 20/12 lúc 19:15 | Sau giờ bắt đầu 15 phút hoặc khi hết phim, lấy mốc sớm hơn. |
| Hết phim | 20/12 lúc 21:10 | Bắt đầu + 10 phút quảng cáo + 120 phút phim. |
| Phòng trống | 20/12 lúc 21:25 | Ví dụ dọn 15 phút. Suất tiếp theo cùng phòng bắt đầu đúng 21:25 là hợp lệ. |

> **Giờ bắt đầu theo phiên bản phim.** Trong cùng rạp, hai suất draft hoặc published của cùng phiên bản phim phải khác giờ bắt đầu dù ở hai phòng khác nhau. Ví dụ 19:00 và 19:05 hợp lệ nếu phòng trống. Khác phiên bản hoặc khác rạp vẫn có thể bắt đầu cùng giờ. Xóa draft hoặc hủy suất sẽ giải phóng mốc giờ đó. Quy tắc tránh chồng lịch trong từng phòng vẫn áp dụng.

#### API lập lịch và mở bán

Các đường dẫn dưới đây có tiền tố `/api/v1`. Quyền `showtimes:manage` dành cho admin toàn chuỗi và manager tại rạp được gán. API trả 404 khi phòng hoặc suất thuộc rạp khác. Các thao tác ghi audit trong cùng transaction.

| Endpoint | Dữ liệu gửi | Kết quả |
| --- | --- | --- |
| `POST /admin/showtimes` | `roomId`, `movieVersionId`, `startAt`. Có thể nhập `prerollMinutes` và `salesOpenAt` | 201, draft giữ chỗ trong lịch phòng. API suy ra rạp, phim, layout và thời lượng. |
| `POST /admin/showtimes/:id/publish` | Không có body | 200, chốt layout mới nhất và điền giờ mở bán nếu còn trống. Chỉ áp dụng cho draft chưa bắt đầu. |
| `PATCH /admin/showtimes/:id/sales-window` | `salesOpenAt` là thời điểm trước giờ chiếu hoặc `null` | 200, `null` xóa giờ trên draft hoặc khôi phục mặc định trên suất đã publish. Mốc đã qua khiến suất published mở bán ngay. |

Gửi thời gian ISO 8601 có `Z` hoặc độ lệch múi giờ, ví dụ `2026-12-21T01:00:00+07:00`. Giờ bắt đầu phải ở tương lai, đúng lưới 5 phút. Quảng cáo từ 0 đến 30 phút nguyên, mặc định 10. Giữ nguyên số phút phim khi tính giờ kết thúc và cộng 15 phút dọn phòng.

Cả ba endpoint trả `data` theo [ShowtimeAdminDto](../../apps/api/src/modules/showtimes/http/showtimes.dto.ts). DB lưu `status` là `draft`, `published` hoặc `cancelled`. Khi đọc, `phase` giữ nguyên draft và cancelled. Với published, giá trị lần lượt là `scheduled`, `started`, `completed` theo `startAt` và `endAt`. Trường `isOnSale` chỉ đúng khi published và `salesOpenAt <= now < salesCloseAt`. Suất đã bắt đầu vẫn có thể đang bán. Khi giữ ghế phải kiểm tra lại thời gian và tình trạng ghế tại server.

| HTTP | Mã lỗi và cách xử lý |
| --- | --- |
| 400 / 401 / 403 | Kiểm tra payload, phiên đăng nhập và quyền quản lý suất. |
| 404 | `SHOWTIME.NOT_FOUND`, `SHOWTIME.ROOM_NOT_FOUND`, `SHOWTIME.VERSION_NOT_FOUND`. Kiểm tra ID và rạp của tài khoản. |
| 409 | `SHOWTIME.DUPLICATE_START` khi cùng rạp và phiên bản đã có suất cùng thời điểm ở phòng khác. `SHOWTIME.SCHEDULE_CONFLICT` khi đụng lịch kể cả lúc dọn phòng. `SHOWTIME.INVALID_STATUS` khi trạng thái hoặc liên kết draft đã đổi. `SHOWTIME.SALES_LOCKED` khi đã đến giờ mở bán, kể cả sau khi đóng bán. |
| 422 | `SHOWTIME.INVALID_TIME`, `SHOWTIME.INVALID_ROOM`, `SHOWTIME.INVALID_VERSION`, `SHOWTIME.FORMAT_MISMATCH` hoặc `SHOWTIME.MISSING_PRICE`. Kiểm tra giờ, trạng thái catalog, định dạng và giá cho từng loại ghế active. Giá 0 hợp lệ. |

#### Xem và sửa suất nháp (#116)

| Endpoint | Quyền | Kết quả |
| --- | --- | --- |
| `GET /admin/showtimes` | `showtimes:read` | Trang `ShowtimeSchedule` gồm mọi trạng thái, xếp theo giờ bắt đầu. Bắt buộc `from` và `to` (ngày kinh doanh, tính cả hai đầu, cách nhau tối đa 31 ngày). Lọc thêm `cinemaId`, `roomId`, `movieId`, `status`. |
| `GET /admin/showtimes/:id` | `showtimes:read` | Một `ShowtimeSchedule`. |
| `PATCH /admin/showtimes/:id` | `showtimes:manage` | Sửa draft bằng `roomId`, `movieVersionId`, `startAt`, `prerollMinutes`, `salesOpenAt`. Trả `ShowtimeAdminDto`. |
| `DELETE /admin/showtimes/:id` | `showtimes:manage` | 204, chỉ xóa draft. |

- `ShowtimeSchedule` là `ShowtimeAdminDto` kèm `cinema`, `room`, `movie`, `version` và `layoutVersion`. Service đọc các nhãn theo lô qua port `ShowtimeLabels` (app.module nối `CatalogVenuesReader.venues`, `CatalogFilmsReader.films` và `ScheduleRoomsReader.layoutVersions`). Số query của một trang không phụ thuộc số suất. Trang và nhãn đọc trong cùng snapshot.
- Admin xem toàn chuỗi. Staff và manager chỉ thấy rạp của mình, kể cả khi gửi `cinemaId` khác. Suất của rạp khác trả `404 SHOWTIME.NOT_FOUND` ở cả xem, sửa và xóa.
- PATCH giữ trường bỏ qua, `salesOpenAt: null` xóa giờ mở bán. Body không nhận `status` hay các ID suy ra. Service đọc draft, khóa phòng và phiên bản bằng `resolveSchedule`, rồi khóa suất và kiểm tra lại. Sau đó service tính lại `endAt`, `blockedUntil`, `salesCloseAt` và `showDate` bằng `scheduleTimes` theo thời lượng phim hiện tại. Đụng lịch trả `409 SHOWTIME.SCHEDULE_CONFLICT` và rollback. Các lỗi phòng, phiên bản và giờ giống khi tạo draft.
- Suất published hoặc cancelled trả `409 SHOWTIME.INVALID_STATUS` khi sửa hoặc xóa. Suất published dùng API hủy (#111).
- Sửa ghi audit `showtime.update`, xóa ghi `showtime.delete` trong cùng transaction. Migration `20261217000100_add_showtime_delete_audit` thêm `showtime.delete` vào CHECK của `audit_logs.action`.

#### Hủy suất đã công bố (#111)

`POST /api/v1/admin/showtimes/:id/cancel` với body `{ "reason": "Projector failure", "note": "..." }`. Quyền `showtimes:manage` (admin, manager đúng rạp). Trả 200 với `ShowtimeAdminDto` có `status: "cancelled"`, `cancelReason`, `cancelNote` và `cancelledAt` lấy theo giờ server.

- `reason` được trim, không được rỗng, tối đa 200 ký tự. `note` tối đa 2.000 ký tự, chuỗi trống lưu thành `null`. Trường ngoài whitelist trả 400.
- Service khóa suất `FOR UPDATE` theo phạm vi rạp rồi mới kiểm tra. Suất rạp khác trả `404 SHOWTIME.NOT_FOUND`. Draft và suất đã hủy trả `409 SHOWTIME.INVALID_STATUS` (draft thì xóa bằng #116). Suất đã tới giờ bắt đầu trả `409 SHOWTIME.ALREADY_STARTED`. Hai request hủy cùng lúc chỉ một request thành công, và lý do cùng thời điểm của lần hủy đầu được giữ nguyên.
- Trạng thái, lý do, ghi chú, thời điểm và audit `showtime.cancel` ghi trong cùng transaction. Layout và lịch sử của suất giữ nguyên. Exclusion chỉ áp dụng cho suất chưa hủy, nên khoảng lịch được giải phóng ngay. Lịch công khai (#117) không còn hiển thị suất này.
- Sau khi khóa suất, service gọi `ShowtimeBookings.claimsMany(trx, ids)` do [Orders](orders.md) cung cấp. Đơn đang giữ ghế, đang thanh toán còn hạn hoặc đã trả tiền chặn hủy với `409 SHOWTIME.HAS_BOOKINGS`. Khi tạo và sửa đơn, khóa cùng suất trước khi kiểm tra lại cửa sổ bán. Hủy suất không xóa đơn hay tự hoàn tiền.

#### Quản lý suất theo lô (#235)

Admin hoặc manager có `showtimes:manage` gửi từ 1 đến 100 suất trong một request. Manager chỉ thao tác trong rạp mình. Chọn các ID cụ thể sau khi lọc lịch để tránh tác động đến các suất vừa được người khác thêm. Web tự sinh từng dòng khi lặp lịch theo ngày.

| POST | Body mẫu (rút gọn UUID) | Kết quả |
| --- | --- | --- |
| `/admin/showtimes/bulk` | `{"items":[{"roomId":"R1","movieVersionId":"V1","startAt":"2027-01-10T19:00:00+07:00"},{"roomId":"R2","movieVersionId":"V1","startAt":"2027-01-10T19:05:00+07:00"}]}` | 201, hai draft |
| `/admin/showtimes/bulk/publish` | `{"ids":["S1","S2"]}` | 200, công bố cả hai draft |
| `/admin/showtimes/bulk/cancel` | `{"ids":["S1","S2"],"reason":"Maintenance","note":null}` | 200, hủy cả hai suất |
| `/admin/showtimes/bulk/delete` | `{"ids":["S3","S4"]}` | 200, xóa cả hai draft |

Cả bốn trả `data.ids` theo thứ tự gửi, ví dụ `{"success":true,"data":{"ids":["S1","S2"]},"message":"OK","timestamp":"2027-01-02T03:00:00.000Z"}`. Tải lại lịch để lấy tên phòng, phim và các mốc giờ server tính. Khi mất phản hồi, kiểm tra lại lịch trước khi gửi lại. Không tự chia một lô thành nhiều request vì mỗi request commit độc lập.

Khi publish, API đọc draft rồi kiểm tra lại sau khi lấy khóa. Nếu phòng, phiên bản phim, giờ chiếu, thời lượng quảng cáo hoặc giờ mở bán thay đổi giữa hai lần đọc, API từ chối cả lô với `SHOWTIME.INVALID_STATUS` tại `ids.i`. Tải lại lịch để xác nhận trước khi gửi lại. Kiểm tra này cũng áp dụng cho publish đơn và chỉ phát hiện thay đổi trong lúc xử lý request. API vẫn chốt layout mới nhất.

Mỗi dòng dùng nghiệp vụ của API đơn. Lý do và ghi chú hủy áp dụng cho cả lô. Nếu một suất còn đơn trong phút đối soát thì mọi suất giữ nguyên trạng thái. Mỗi suất có một audit trong cùng transaction. Lỗi ghi audit cũng rollback toàn bộ.

Ví dụ khi dòng thứ hai còn khách giữ ghế, HTTP 409 trả về

```json
{
  "success": false,
  "code": "SHOWTIME.HAS_BOOKINGS",
  "message": "No screenings were changed.",
  "errors": [
    {
      "field": "ids.1",
      "resourceId": "S2",
      "code": "SHOWTIME.HAS_BOOKINGS",
      "message": "Seats are held or sold for this screening"
    }
  ],
  "timestamp": "2027-01-02T03:00:00.000Z"
}
```

- Schema sai hoặc UUID lặp sau khi chuẩn hóa trả 400. Thiếu tài nguyên hoặc ngoài quyền trả 404, không kèm `resourceId` hay thông tin lịch khác.
- Đọc từng `errors[].code` và đối chiếu `field` với mảng đã gửi, bắt đầu từ 0. Khi tạo, `items.2.startAt` chỉ giờ chiếu của dòng thứ ba. Hai dòng xung đột trong lô đều được đánh dấu.
- Lô có cả lỗi 409 và 422 trả 422. Mã chung lấy từ lỗi đầu tiên của nhóm HTTP được chọn. Khi DB phát hiện xung đột lịch lúc ghi, API tạo lô trả `items.0.startAt` nếu chỉ có một dòng và `items` nếu có nhiều dòng. Với `items`, hiển thị lỗi chung cho cả lô. API tạo và sửa đơn lẻ vẫn trả `startAt`.

#### Dùng lại trong các issue sau

- #116 sửa draft bằng `resolveSchedule`, `scheduleTimes`, `checkSalesOpenAt` và `checkDraft`, xem [Xem và sửa suất nháp](#xem-và-sửa-suất-nháp-116). Thời lượng đã chốt khi publish không đổi.
- #111 khóa suất theo phạm vi rạp khi hủy, xem [Hủy suất đã công bố](#hủy-suất-đã-công-bố-111). #117 và #148 dùng [screeningPhase và isOnSale](../../apps/api/src/modules/showtimes/services/schedule.policy.ts) với cùng một mốc thời gian cho mỗi lần đọc.
- #108 dùng [calculateSeatPrice](../../apps/api/src/modules/pricing/services/pricing.policy.ts). Khi publish, `SchedulePricingReader` kiểm tra các loại ghế active trên layout mới nhất theo ngày kinh doanh. Mỗi thành phần ưu tiên bảng giá rạp rồi đến bảng toàn chuỗi. Thiếu giá gốc thì giữ draft.

#### Ràng buộc và cách ghi

- Ba FK ghép kiểm tra đồng thời phòng thuộc rạp, layout thuộc phòng và phiên bản thuộc phim. FK dùng RESTRICT kể cả khi suất đã hủy. Service kiểm tra trạng thái tài nguyên, khả năng chiếu 3D và trải nghiệm của phòng sau khi khóa.
- Khi ghi, bỏ qua `show_date`. PostgreSQL tự tính `((start_at AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '5 hours')::date`. Hai index theo rạp hoặc phim, tiếp đến ngày kinh doanh và giờ bắt đầu, phục vụ truy vấn lịch.
- Index `showtimes_cinema_version_start_key` bảo vệ bộ rạp, phiên bản và giờ bắt đầu cho mọi suất chưa hủy. API kiểm tra lịch phòng trước để trả đúng lỗi khi cả hai quy tắc đều bị vi phạm. Khi sửa draft, bỏ qua chính suất đang sửa. Timestamp khác offset biểu diễn cùng thời điểm vẫn trùng.
- Service tính `end_at` và `blocked_until`. DB kiểm tra `end_at` bằng `start_at` cộng đúng `preroll_minutes + duration_minutes` phút và `start_at < end_at <= blocked_until`. Exclusion GiST giữ khoảng `[start_at, blocked_until)` của cả draft và published. Nếu hai người xếp lịch đồng thời, ánh xạ lỗi `23P01` của `showtimes_room_overlap` thành HTTP 409.
- `sales_close_at` bắt buộc ngay từ draft và không được sau giờ kết thúc phim. Nếu có giờ mở bán thì phải trước giờ bắt đầu và giờ đóng bán. Khi publish phải có cả `published_at` và `sales_open_at`. Khi hủy, ghi `cancel_reason` và `cancelled_at` cùng lúc để giải phóng lịch. Chỉ suất đã hủy được có `cancel_note`.

#### Kiểm tra trước khi thêm index giờ bắt đầu

Container tự migrate khi khởi động. Chạy truy vấn chỉ đọc trên DB hiện có trước khi cập nhật local, trước khi merge lên staging và trước khi deploy production. Kiểm tra cả lịch sử.

```sql
SELECT cinema_id, movie_version_id, start_at, count(*) AS screening_count,
       array_agg(id ORDER BY id) AS screening_ids,
       array_agg(room_id ORDER BY id) AS room_ids
FROM api.showtimes
WHERE status <> 'cancelled'
GROUP BY cinema_id, movie_version_id, start_at
HAVING count(*) > 1
ORDER BY start_at, cinema_id, movie_version_id;
```

Nếu có kết quả, dừng deploy và gửi danh sách ID cho lead xử lý. Migration kiểm tra lại và dừng nếu phát hiện trùng. Không tự dời giờ hoặc hủy suất. Tạo index trong transaction có thể chặn ghi vào `showtimes` trong thời gian tạo. Rollback migration chỉ gỡ index này. Nếu rollback riêng ứng dụng, index vẫn chặn trùng và bản cũ có thể chưa nhận diện được mã lỗi mới.

### Bảng giá vé

Một bảng giá áp dụng cho toàn chuỗi hoặc một rạp trong một khoảng ngày kinh doanh. Admin có thể thay đổi riêng giá ghế VIP của một rạp mà vẫn dùng phụ thu chung cho mọi suất 3D.

```mermaid
erDiagram
    cinemas o|--o{ price_lists : cinema_id
    price_lists ||--o{ seat_prices : price_list_id
    seat_types ||--o{ seat_prices : seat_type_code
    price_lists ||--o{ dimension_surcharges : price_list_id
    price_lists ||--o{ experience_surcharges : price_list_id
    price_lists ||--o{ weekday_surcharges : price_list_id
    price_lists {
        uuid id PK
        uuid cinema_id FK "NULL áp dụng toàn chuỗi"
        text name
        date valid_from
        date valid_to "NULL nếu vô thời hạn"
        boolean active
        timestamptz created_at
        timestamptz updated_at
    }
    seat_prices {
        uuid price_list_id PK, FK
        text seat_type_code PK, FK
        integer amount
    }
    dimension_surcharges {
        uuid price_list_id PK, FK
        text dimension PK "2D hoặc 3D"
        integer amount
    }
    experience_surcharges {
        uuid price_list_id PK, FK
        text experience PK "STANDARD, IMAX, 4DX, SCREENX"
        integer amount
    }
    weekday_surcharges {
        uuid price_list_id PK, FK
        smallint weekday PK "ISO 1 đến 7"
        integer amount
    }
```

#### Hiệu lực và ràng buộc

- Dùng `show_date` của suất để xét ngày và thứ ISO (thứ Hai là 1). Hai đầu khoảng ngày đều có hiệu lực. Nếu bảng cũ kết thúc 31/12 thì bảng kế tiếp cùng phạm vi có thể bắt đầu 01/01.
- Hai exclusion constraint GiST kiểm tra riêng toàn chuỗi và từng rạp. Mỗi phạm vi có tối đa một bảng active vào một ngày. #118 cần xử lý lỗi `23P01` thành HTTP 409 khi lưu hoặc kích hoạt bảng trùng ngày.
- Mỗi bảng con có khóa chính ghép để mỗi giá trị chỉ xuất hiện một lần trong bảng giá. Số tiền là VND nguyên, từ 0 trở lên. Xóa bảng giá sẽ xóa các dòng thành phần. FK tới rạp và loại ghế dùng RESTRICT.

#### Cách tính giá một ghế

Với **từng thành phần**, dùng dòng đúng rạp trước, sau đó mới tìm dòng toàn chuỗi. Nhập 0 tại rạp sẽ thay thế giá chung bằng 0. Thiếu phụ thu ở cả hai cấp thì tính 0. Thiếu giá cơ bản thì trả về `null` để caller báo loại ghế thiếu giá.

```text
Giá một ghế = giá cơ bản + (phụ thu định dạng + phụ thu trải nghiệm) × maxOccupancy
             + phụ thu theo thứ
```

Ví dụ suất 3D IMAX vào Chủ nhật, đơn vị đồng.

| Thành phần | Toàn chuỗi | Rạp A | Áp dụng cho VIP tại A |
| --- | ---: | ---: | ---: |
| Giá VIP | 90.000 | 100.000 | 100.000 |
| 3D | 20.000 | — | 20.000 |
| IMAX | 40.000 | — | 40.000 |
| Chủ nhật | 10.000 | 15.000 | 15.000 |
| **Tổng** | | | **175.000** |

Ghế COUPLE giá cơ bản 150.000 đồng, sức chứa 2, cùng suất sẽ có giá 150.000 + (20.000 + 40.000) × 2 + 15.000 = **285.000 đồng**. Bề rộng trên sơ đồ độc lập với sức chứa.

#### Bàn giao

- [PriceListsRepository](../../apps/api/src/modules/pricing/model/price-lists.repository.ts) đọc chi tiết bằng `findDetailById(id)`, kể cả bảng đang tắt. `findEffective(cinemaId, showDate)` lấy tối đa hai bảng đang áp dụng. Một câu SQL đọc cả bốn nhóm giá trong cùng snapshot. Mỗi nhóm thiếu dòng trả mảng rỗng.
- Khi tính giá, gọi `findEffective` một lần cho suất rồi dùng `calculateSeatPrice` cho từng loại ghế. Kết quả tách giá cơ bản, ba khoản phụ thu đã nhân theo quy tắc trên và tổng tiền.
- #107 kiểm tra đủ giá cho layout khi publish. #149 tính lại lúc tạo đơn, lưu giá cuối cùng trên từng dòng ghế.
- #118 đã thêm `list`, `create`, `update`, `replaceComponents` và `delete`, xem [API quản lý bảng giá](#api-quản-lý-bảng-giá-118). #135 dùng bốn nhóm nhập liệu tương ứng bốn bảng con, phân biệt ô trống (kế thừa) và số 0.

#### API quản lý bảng giá (#118)

Tất cả endpoint chỉ dành cho admin (`price-lists:manage`). Staff và manager nhận 403.

| Method | Path | Dữ liệu |
| --- | --- | --- |
| GET | `/api/v1/admin/price-lists` | Trang `PriceList` (không có bốn nhóm). Lọc `cinemaId`, `scope` (`chain` hoặc `cinema`), `active`, `date` (ngày kinh doanh nằm trong khoảng). Khoảng mới nhất xếp trước. |
| GET | `/api/v1/admin/price-lists/:id` | `PriceListDetail` gồm `seatPrices`, `dimensionSurcharges`, `experienceSurcharges`, `weekdaySurcharges`. |
| POST | `/api/v1/admin/price-lists` | Tạo bảng. `cinemaId: null` áp dụng toàn chuỗi, bỏ `validTo` hoặc gửi `null` là vô thời hạn, `active` mặc định `true`, nhóm bỏ qua là rỗng. |
| PATCH | `/api/v1/admin/price-lists/:id` | Bỏ qua trường hoặc nhóm để giữ nguyên, gửi cả mảng để thay thế, gửi `[]` để xóa nhóm. |
| DELETE | `/api/v1/admin/price-lists/:id` | 204. Muốn giữ lịch sử thì tắt `active` thay vì xóa. |

- Dòng con không nhận ID bảng cha. Khóa lạ trong body bị bỏ qua. Trong mỗi nhóm, một mã loại ghế, định dạng, trải nghiệm hoặc thứ chỉ xuất hiện một lần, nếu lặp thì trả 400. Số tiền là VND nguyên từ 0 trở lên. Mã loại ghế được chuẩn hóa thành chữ hoa.
- Service khóa rạp và loại ghế bằng `FOR SHARE` qua port `PriceListReferences`. Rạp không tồn tại hoặc đã đóng trả `404 PRICE_LIST.CINEMA_NOT_FOUND`. Loại ghế lạ trả `404 PRICE_LIST.SEAT_TYPE_NOT_FOUND`, `errors` liệt kê từng vị trí như `seatPrices.0`.
- Khi PATCH, service khóa bảng cha, ghép thay đổi rồi kiểm tra cả bảng. `validTo` trước `validFrom` trả `422 PRICE_LIST.INVALID_DATES`. GiST báo trùng ngày (`23P01`) trả `409 PRICE_LIST.OVERLAP`, kể cả khi hai request tạo hoặc bật bảng cùng lúc.
- Sau khi ghi, nếu bảng **cũ** đang active, service đọc các suất published chưa đóng bán trong phạm vi cũ qua port `OnSaleScreenings` (module showtimes). Với mỗi suất, service tính lại giá bằng `findEffective` và `calculateSeatPrice`. Nếu một loại ghế active trên layout của suất mất giá nền thì rollback và trả `409 PRICE_LIST.IN_USE`. Áp dụng khi xóa nhóm giá, tắt bảng, thu hẹp ngày, đổi rạp và xóa bảng. Draft, suất đã hủy và suất đã đóng bán không chặn. Giá đã lưu trên đơn không bị đổi.
- Mọi thao tác ghi bảng giá và bước kiểm tra giá khi publish suất (`SchedulePricingReader.covers`) dùng chung transaction advisory lock [lockPriceCoverage](../../apps/api/src/modules/pricing/model/price-coverage.lock.ts), giữ tới commit. Hai luồng đều lấy khóa này sau cùng, sau các row lock của mình, nên không chờ vòng. Vì vậy hai lần gỡ giá đồng thời, hoặc publish chạy cùng lúc với gỡ giá, không thể để một suất published đang bán thiếu giá nền: luồng sau luôn kiểm tra trên dữ liệu luồng trước đã commit.
- Ghi bảng cha, các dòng con và audit `price_list.create`, `price_list.update` hoặc `price_list.delete` trong cùng transaction. Audit ghi các trường và bốn nhóm thay đổi. PATCH không đổi gì thì không ghi audit.

### API giá vé theo suất

Hai API đọc cùng một snapshot gồm suất, phiên bản phim, loại ghế đang hoạt động trong layout đã lưu trên suất và bảng giá theo ngày kinh doanh. Khi phòng đổi sơ đồ, suất cũ vẫn lấy giá theo layout cũ. Mỗi loại ghế chỉ xuất hiện một lần.

| GET | Phạm vi | Dữ liệu |
| --- | --- | --- |
| `/api/v1/catalog/showtimes/:id/prices` | Suất đã công bố, chưa đóng bán, kể cả trước giờ mở bán. Rạp, phòng và phiên bản phải hoạt động, phim đã công bố. | Giá trọn ghế, không trả chi tiết phụ thu |
| `/api/v1/admin/showtimes/:id/prices` | `prices:read` trong phạm vi rạp, bao gồm draft | Thêm `breakdown` trên mỗi dòng |

Ví dụ trường `data` khi xem thử giá ghế đôi:

```json
{
  "showtimeId": "104cf974-6ad7-47ad-bc14-290644eae41a",
  "currency": "VND",
  "prices": [
    {
      "seatTypeCode": "COUPLE",
      "amount": 285000,
      "maxOccupancy": 2,
      "breakdown": {
        "base": 150000,
        "dimensionAmount": 40000,
        "experienceAmount": 80000,
        "weekdayAmount": 15000
      }
    }
  ]
}
```

FE dùng trực tiếp `amount` cho một ghế. Giá hiển thị không đảm bảo suất đang mở bán. API tạo đơn cần kiểm tra lại và chốt giá. Suất bị ẩn hoặc ngoài phạm vi trả `404 SHOWTIME.NOT_FOUND`. Nếu thiếu giá nền, cả yêu cầu trả `422 PRICING.NO_MATCH`, mã loại ghế nằm trong `details` ở trường `seatTypeCode`.

### Lịch chiếu công khai (#117)

Khách không cần đăng nhập. Hai API dùng cùng quy tắc với API giá công khai, nên một suất hoặc xuất hiện ở cả ba endpoint, hoặc bị ẩn ở cả ba.

| GET | Dữ liệu |
| --- | --- |
| `/api/v1/catalog/showtimes` | Trang `ShowtimePublic`, sắp theo giờ bắt đầu. Lọc `movieId`, `cinemaId`, `showDate`, `dimension`, `experience`, `timeFrom`, `timeTo`, kèm `page`, `limit`. |
| `/api/v1/catalog/showtimes/:id` | Một `ShowtimePublic`. Suất bị ẩn trả `404 SHOWTIME.NOT_FOUND`. |

Một suất được hiển thị khi thỏa tất cả điều kiện sau:

- `status = 'published'` và `now < salesCloseAt`. Suất đã bắt đầu vẫn hiển thị tới giờ đóng bán. Draft và suất đã hủy luôn bị ẩn.
- Rạp và phòng `active`, layout đã chốt trên suất còn ít nhất một ghế `active`.
- Phim `published`, phiên bản `active`.

Điều kiện được lọc trong cùng một câu SQL trước khi đếm và phân trang, nên `meta.total` chỉ đếm suất khách thấy. Mỗi request dùng một mốc `now` của server cho cả bộ lọc lẫn `isOnSale` và `phase`. Trước giờ mở bán, khách vẫn xem được lịch và giá nhưng `isOnSale = false`. API giữ ghế (#148) phải kiểm tra lại lúc ghi.

`showDate` là ngày kinh doanh, tính từ 05:00 hôm đó tới 05:00 hôm sau theo giờ Việt Nam. Suất 00:30 ngày 03 thuộc `showDate` ngày 02. `timeFrom` (tính cả mốc) và `timeTo` (không tính mốc) có dạng `HH:MM` và cũng đếm trong ngày kinh doanh, nên `timeFrom=22:00&timeTo=02:00` lấy được suất qua nửa đêm, còn `timeTo=05:00` nghĩa là hết ngày. `timeFrom` phải trước `timeTo`, nếu không API trả 400.

Mỗi suất trả kèm `cinema` (id, name, slug, province), `room` (id, name), `movie` (id, title, slug, posterUrl, ageRating, durationMinutes) và `version` (dimension, experience, audioLanguageCode, subtitleLanguageCode). FE hiển thị tiếng thoại và phụ đề để phân biệt các suất cùng phim.

Về module, `showtimes` khai báo hai port trong [catalog.ports.ts](../../apps/api/src/modules/showtimes/services/catalog.ports.ts). `CatalogVenuesReader` (cinemas) và `CatalogFilmsReader` (movies) trả subquery ID hiển thị được và tóm tắt theo lô ID. Một trang luôn tốn số query cố định, không phụ thuộc số suất.

### API tra cứu TMDB (#114)

Admin (`movies:manage`) tìm phim trên TMDB để điền sẵn form tạo phim. API chỉ đọc TMDB và trả dữ liệu cho form, không ghi DB. Admin kiểm tra, sửa rồi lưu bằng `POST /admin/movies` (#112). Không có endpoint import thẳng.

| GET | Dữ liệu |
| --- | --- |
| `/api/v1/admin/movie-imports/tmdb` | Trang `TmdbMovieSummary` (`tmdbId`, `title`, `originalTitle`, `releaseDate`, `posterUrl`), 20 kết quả mỗi trang theo thứ tự liên quan của TMDB. Query `q` (1–100 ký tự), `page` (1–500), `language` (`vi-VN` mặc định hoặc `en-US`). Không trả phim người lớn. |
| `/api/v1/admin/movie-imports/tmdb/:tmdbId` | Một `TmdbMovieDraft`: các trường trên, thêm `synopsis`, `durationMinutes`, `backdropUrl`, `trailerUrl`, `genres`, `unmatchedGenres`, `directorNames`, `castNames`. Query `language` như trên. |

Cách map dữ liệu:

- Thể loại map theo id của TMDB nên đúng với mọi ngôn ngữ, ví dụ Science Fiction (878) thành `Sci-Fi`. Thể loại không có trong `MOVIE_GENRES` nằm ở `unmatchedGenres` để admin tự xem.
- Thiếu poster, ngày, thời lượng, trailer hay credits thì trả `null` hoặc `[]`. Thời lượng ngoài 1–600 phút, ngày không hợp lệ và đường dẫn ảnh lạ cũng bị bỏ, nên dữ liệu luôn qua được validate của `POST /admin/movies` (chỉ cần thêm `slug`).
- `castNames` lấy tối đa 20 người theo thứ tự trên credits. `directorNames` lấy người có job `Director`. Tên trùng bị bỏ.
- `trailerUrl` ưu tiên trailer YouTube chính thức, theo ngôn ngữ trang rồi tiếng Anh.
- Không điền `ageRating`, vì phân loại của TMDB không tương đương phân loại ở Việt Nam.

Lỗi:

| Mã | HTTP | Khi nào |
| --- | --- | --- |
| `MOVIE_IMPORT.NOT_FOUND` | 404 | TMDB không có `tmdbId` này. |
| `MOVIE_IMPORT.NOT_CONFIGURED` | 503 | Chưa đặt `TMDB_ACCESS_TOKEN`. |
| `MOVIE_IMPORT.UNAVAILABLE` | 503 | TMDB giới hạn tần suất (429), bảo trì (503) hoặc không kết nối được. FE báo thử lại sau. |
| `MOVIE_IMPORT.BAD_GATEWAY` | 502 | TMDB trả lỗi 5xx, từ chối token (401) hoặc trả dữ liệu sai dạng. |
| `MOVIE_IMPORT.TIMEOUT` | 504 | TMDB không trả lời trong `TMDB_TIMEOUT_MS` (mặc định 5000). |

An toàn:

- [TmdbClient](../../apps/api/src/modules/movies/model/tmdb.client.ts) chỉ gọi `https://api.themoviedb.org/3` và không theo redirect. Caller chỉ truyền id số và chuỗi tìm kiếm, axios encode thành query parameter.
- Token gửi qua header `Authorization`, không nằm trong URL. Lỗi không giữ lỗi axios gốc (có chứa header) và không chép nội dung lỗi của TMDB, chỉ giữ mã HTTP hoặc mã lỗi mạng, nên token không xuất hiện trong response hay log.
- Hai route dùng chung giới hạn 60 lần mỗi phút cho mỗi admin, cộng với giới hạn chung theo IP.

Test: `npx vitest run test/modules/movies/model/tmdb.client.test.ts test/modules/movies/services/movie-imports.service.test.ts` (client gọi server HTTP giả chạy local) và `npm run test:int -- test/modules/movies/http/movie-imports.routes.int.test.ts` (quyền, validate, mã lỗi, không ghi DB, rate limit).
