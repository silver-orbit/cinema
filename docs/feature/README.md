# Bản đồ nghiệp vụ

## Dịch vụ và module

| Dịch vụ | Module |
| --- | --- |
| `api` | `auth`, `users`, `cinemas` (rạp, phòng, sơ đồ và loại ghế), `movies` (phim, thể loại và phiên bản), `showtimes`, `pricing` (bảng giá), `concessions`, `orders` (đơn và giữ ghế), `tickets` (vé và soát vé), `refunds` (hoàn tiền), `delivery` (hàng đợi email), `reports` |
| `payment` | `payments`, `providers` (payOS và bản giả lập) |
| `notification` | `outbox`, `emails` (mẫu email, vé điện tử có QR) |
| `ai` | Trợ lý trả lời về phim, rạp, suất chiếu và giá |

Bảng trên mô tả phạm vi dự án, gồm cả module dự kiến. Xem [ranh giới dữ liệu](../architecture/database.md) và [tổng quan dịch vụ](../architecture/overview.md).

## Tài liệu tính năng

- [Auth, vai trò và quyền](auth.md), gồm đăng nhập, phiên, nhân viên và [phạm vi của customer, staff, manager, admin](auth.md#vai-trò-và-quyền).
- [Phim, suất chiếu và giá vé](movies.md)
- [Trang chia sẻ phim](movie-sharing-ssr.md)
- [Thanh toán PayOS](payment.md) và [gửi email](notification.md)
- [Đơn hàng, giữ ghế và thanh toán](orders.md)
- [Contract nhận tiền, phát vé và tra cứu](ticket-delivery.md)
- [Hủy vé và hoàn tiền](cancellation-refund.md)
- [Vận hành tại rạp](cinema-operations.md): soát vé, quầy, khán giả, quản lý đơn
- [Báo cáo](reports.md)
- [Rạp, phòng, sơ đồ ghế và sản phẩm](cinemas.md)
- [Trợ lý AI](ai-assistant.md)

## Trạng thái dự kiến

Chỉ cụm rạp `active` hiển thị cho khách và nhận suất mới. Trạng thái tài khoản và phiên nằm trong [Auth](auth.md#trạng-thái).

**Suất chiếu**

```mermaid
stateDiagram-v2
  draft --> published
  published --> cancelled
```

Xem [API lập lịch và mở bán](movies.md#api-lập-lịch-và-mở-bán). Suất đã publish có thể chưa mở bán. Trạng thái chiếu và thời gian bán được tính tại thời điểm đọc. Thao tác hủy thuộc #111.

**Đơn đặt vé**

```mermaid
stateDiagram-v2
  pending --> pending_payment
  pending_payment --> paid
  pending_payment --> expired
  pending --> cancelled
  paid --> cancelled
  pending --> expired
```

Đơn bắt đầu giữ ghế khi tạo. Khách chỉnh sửa trong `pending` và xác nhận để chuyển sang `pending_payment`. Xem [đơn hàng và thời hạn giữ ghế](orders.md).

**Vé**

```mermaid
stateDiagram-v2
  issued --> checked_in
  issued --> cancelled
```

**Thanh toán**

```mermaid
stateDiagram-v2
  pending --> succeeded
  pending --> failed
  pending --> expired
```

## Luồng đặt vé giữa các dịch vụ (thiết kế)

```mermaid
sequenceDiagram
  actor Customer as Khách
  participant Web as Web
  participant API as API
  participant Payment as Payment
  participant Notify as Notification
  Customer->>Web: Chọn ghế và đặt vé
  Web->>API: Tạo đơn và giữ ghế sau khi chọn bắp nước
  API-->>Web: Hóa đơn và hạn giữ
  Web->>API: Xác nhận hóa đơn
  API->>Payment: Tạo thanh toán bằng token Ed25519
  Payment->>API: Callback đã ký về giao dịch thành công
  API->>API: Ghi paid, phát vé và lưu yêu cầu gửi email
  API-->>Payment: ACK sau commit
  API->>Notify: Yêu cầu gửi vé bằng token Ed25519
  Notify-->>Customer: Email vé có QR
```

Xem [contract thanh toán và phát vé](ticket-delivery.md) và [hợp đồng gọi giữa các dịch vụ](../architecture/api-contract.md#gọi-giữa-các-dịch-vụ).

## Đặt vé cho khách vãng lai (thiết kế)

- Đơn gắn với tài khoản hoặc hash phiên guest. Lưu họ tên và email nhận vé. Mã đặt chỗ không cấp quyền truy cập đơn.
- Mã đặt chỗ gồm 10 ký tự base32 ngẫu nhiên, bỏ các ký tự dễ nhầm (`0`/`O`, `1`/`I`).
- Tra cứu lại bằng email và OTP, giới hạn lượt theo IP và email. Mã đặt chỗ chỉ để lọc. Quyền tra cứu không cấp quyền hủy.
- Trước khi gửi đơn, guest gọi `POST /api/v1/orders/guest-session` để nhận cookie. [Tạo đơn](orders.md#tạo-đơn-148) áp dụng giới hạn theo cả IP và chủ đơn.
