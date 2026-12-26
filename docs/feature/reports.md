# Báo cáo

Đã triển khai đầy đủ 5 endpoint báo cáo: `GET /api/v1/admin/reports/overview` (#273) và `cinemas`, `movies`, `time-slots`, `concessions` (#274).

**Ví dụ.** Đơn 230.000đ của suất 20:00 thứ Bảy được tính vào thứ Bảy dù khách mua từ thứ Năm. Nếu khách hủy và được hoàn 184.000đ, báo cáo vẫn tính 46.000đ phần rạp giữ lại.

Manager xem rạp mình, admin xem tất cả và so sánh giữa các rạp. Staff không có quyền này.

## Cách tính

- Tính theo **ngày chiếu** `showtimes.show_date`, bắt đầu từ 5:00. Suất 00:30 Chủ nhật thuộc thứ Bảy.
- Ghế đôi là một vé nhưng hai chỗ.
- Tiền về muộn được hoàn hết nên không tính.

| Chỉ số | Công thức |
| --- | --- |
| `ticketRevenue`, `concessionRevenue` | Tiền ghế và tiền bắp nước của đơn `paid` |
| `retainedRevenue` | Đơn đã trả rồi hủy: tổng đơn trừ tiền hoàn nguồn `cancellation`. Không trừ hoàn `late_payment`, vì khoản đó chưa từng tính vào doanh thu |
| `revenue` | Tổng ba mục trên |
| `ticketsSold` | Số ghế vật lý của đơn `paid`. Ghế đôi tính 1 |
| `seatsSold` | Tổng `max_occupancy` của các ghế đó. Ghế đôi tính 2 |
| `capacity` | Tổng `max_occupancy` ghế đang dùng của các suất đã publish, không tính suất đã hủy |
| `occupancyRate` | `seatsSold / capacity`, từ 0 đến 1, 4 chữ số thập phân. `null` khi `capacity` bằng 0 |

Ghế bị ngừng dùng sau khi bán có thể làm `occupancyRate` vượt 1, khi đó trả 1.

Module `reports` được đọc thẳng bảng của module khác, chỉ SELECT. Đây là [ngoại lệ duy nhất](../architecture/backend.md#làm-việc-giữa-các-module).

## API báo cáo

Query chung: `from`, `to` theo **ngày chiếu** (tối đa 31 ngày, gửi đủ cả hai hoặc bỏ trống cả hai để mặc định 7 ngày kinh doanh gần nhất tính theo mốc 05:00 giờ Việt Nam), `cinemaId` (chỉ admin xem được rạp bất kỳ; manager tự khóa theo rạp mình và trả `404 NOT_FOUND` nếu gửi rạp khác hoặc rạp không tồn tại), `movieId`. Trả `400 VALIDATION` khi gửi thiếu một trong hai `from`/`to`, `to` trước `from` hoặc khoảng quá 31 ngày.

**`GET /admin/reports/overview`**

```json
{
  "summary": { "revenue": 12500000, "ticketRevenue": 9800000, "concessionRevenue": 2650000, "retainedRevenue": 50000, "ticketsSold": 120, "seatsSold": 131, "capacity": 640, "occupancyRate": 0.2047, "paidOrders": 58, "cancelledOrders": 2 },
  "previous": { "from": "2026-12-11", "to": "2026-12-17", "summary": null },
  "byDay": [
    { "date": "2026-12-18", "revenue": 1800000, "ticketsSold": 18, "capacity": 90, "occupancyRate": 0.2111 },
    { "date": "2026-12-19", "revenue": null, "ticketsSold": null, "capacity": null, "occupancyRate": null }
  ]
}
```

`previous` là khoảng liền trước có cùng số ngày. `summary` là `null` khi cả khoảng không có suất. `byDay` đủ mọi ngày: ngày không có suất thì các số là `null`, có suất mà không bán được thì là 0. `cancelledOrders` chỉ đếm đơn đã trả tiền rồi hủy.

**`GET /admin/reports/movies`** · thêm `sort` (`revenue`, `ticketsSold`, `occupancyRate`; mặc định `revenue`), `page` (mặc định `1`), `limit` (mặc định `20`, tối đa `100`). Trả danh sách kèm `meta` phân trang; khi bằng điểm, sắp thêm theo `movieTitle` tăng dần rồi `movieId` tăng dần. Phim có suất nhưng chưa bán được vé vẫn xuất hiện với giá trị `0`.

```json
[{ "movieId": "aa000000-0000-4000-8000-000000000001", "movieTitle": "Dune", "posterUrl": "https://image.example/dune.jpg", "showtimeCount": 12, "revenue": 8200000, "ticketsSold": 80, "occupancyRate": 0.31 }]
```

**`GET /admin/reports/cinemas`** · chỉ admin, vai trò khác `403 FORBIDDEN`. Sắp theo `revenue` giảm dần, bằng nhau sắp theo `cinemaName` tăng dần rồi `cinemaId` tăng dần. Rạp có suất nhưng chưa bán được vé vẫn xuất hiện với giá trị `0`.

```json
[{ "cinemaId": "cb7f4721-0303-482e-99ff-278113c6955c", "cinemaName": "Cinema Q1", "showtimeCount": 20, "revenue": 7400000, "ticketsSold": 71, "occupancyRate": 0.28 }]
```

**`GET /admin/reports/time-slots`**

```json
[{ "weekday": 6, "slot": "evening", "showtimeCount": 8, "ticketsSold": 64, "occupancyRate": 0.62 }]
```

`weekday` từ 1 (thứ Hai) đến 7 (Chủ nhật), tính theo ngày chiếu. `slot` theo giờ bắt đầu: `morning` 5:00 đến trước 12:00, `afternoon` 12:00 đến trước 17:00, `evening` 17:00 đến trước 21:00, `night` 21:00 đến trước 5:00 hôm sau. Chỉ trả ô có suất đã publish, sắp theo `weekday` rồi thứ tự khung giờ.

**`GET /admin/reports/concessions`** · `limit` tối đa `50`, mặc định `10`. Chỉ tính món trong đơn `paid` (loại đơn đã hủy); sắp theo `quantity` giảm dần, bằng nhau sắp theo `name` tăng dần rồi `concessionId` tăng dần.

```json
[{ "concessionId": "bb000000-0000-4000-8000-000000000001", "name": "Popcorn L", "quantity": 45, "revenue": 2250000 }]
```

**Ca test:** đơn có nhiều ghế và nhiều món không nhân đôi doanh thu; tổng `byDay` và các báo cáo chi tiết khớp `summary` của `overview`; ghế đôi; đơn hủy còn 20%; suất gần nửa đêm đúng ngày chiếu; manager gửi `cinemaId` rạp khác không xem được (`404`); manager gọi `/cinemas` trả `403`; suất đúng mốc `05:00`, `12:00`, `17:00`, `21:00`; sort và phân trang phim; rạp/phim chưa bán vé; món nằm trong đơn đã hủy không tính.
