# Bản đồ nghiệp vụ

Module nào thuộc dịch vụ nào, dữ liệu nằm ở đâu và các trạng thái chính.

## Dịch vụ và module

| Dịch vụ | Schema Postgres | Module |
| --- | --- | --- |
| `api` | `api` | `auth`, `users`, `cinemas` (cụm rạp), `rooms` (phòng và sơ đồ ghế), `genres`, `movies`, `showtimes`, `pricing` (bảng giá), `combos`, `bookings` (giữ ghế, đơn, vé), `checkin`, `reports` |
| `payment` | `payment` | `payments`, `providers` (payOS và bản giả lập) |
| `notification` | `notification` | `outbox`, `emails` (mẫu email, vé điện tử có QR) |

Mỗi dịch vụ kết nối Postgres bằng user riêng và chỉ có quyền trên schema của mình. Dịch vụ cần dữ liệu của dịch vụ khác thì gọi API của dịch vụ đó.

## Vai trò

| Vai trò | Phạm vi |
| --- | --- |
| `customer` | Dữ liệu của chính mình |
| `staff` | Cụm rạp được gán |
| `manager` | Cụm rạp được gán |
| `admin` | Toàn hệ thống |

Khách vãng lai không có tài khoản. Họ dùng mã đặt chỗ cùng email hoặc số điện thoại để tra cứu.

## Trạng thái

Suất chiếu:

```text
draft → on_sale → started → completed
   └──────┴──→ cancelled
```

Đơn đặt vé:

```text
pending (đang giữ ghế) → paid → cancelled
   └──→ expired (hết hạn giữ ghế, nhả ghế)
```

Vé:

```text
issued → checked_in
   └──→ cancelled
```

Thanh toán (dịch vụ `payment`):

```text
pending → succeeded
   ├──→ failed
   └──→ expired
```

## Luồng đặt vé giữa các dịch vụ

```text
web ──giữ ghế, tạo đơn──▶ api ──tạo thanh toán (API key + HMAC)──▶ payment
                           ▲                                          │
                           └──webhook payment.succeeded (HMAC)────────┘
api ──đơn paid, phát vé──▶ notification (token Ed25519) ──email vé có QR──▶ khách
```
