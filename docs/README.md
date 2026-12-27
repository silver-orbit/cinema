# Tài liệu dự án

## Chạy và vận hành

- [Chạy local](infra/local-development.md)
- [Setup cloud](infra/cloud.md)
- [Docker](infra/docker.md)

## GitHub Actions

- [CI](workflow/ci.md)
- [Deploy staging, release và production](workflow/deploy.md)
- [Database Backup](workflow/backup.md)

## Kiến trúc

- [Tổng quan dịch vụ, hạ tầng và môi trường](architecture/overview.md)
- [Phân lớp và cấu trúc backend](architecture/backend.md)
- [Database và thiết kế dữ liệu](architecture/database.md)
- [Hợp đồng API](architecture/api-contract.md) và [OpenAPI](architecture/openapi.md)
- [Redis](architecture/redis.md)
- Package dùng chung [`@repo/backend`](../packages/backend/README.md) và [`@repo/contracts`](../packages/contracts/README.md)

## Tính năng

- [Bản đồ nghiệp vụ](feature/README.md)
- [Auth, vai trò và quyền](feature/auth.md)
- [Phim, suất chiếu và giá vé](feature/movies.md)
- [Trang chia sẻ phim](feature/movie-sharing-ssr.md)
- [Thanh toán PayOS](feature/payment.md) và [gửi email](feature/notification.md)
- [Đơn hàng, giữ ghế và thanh toán](feature/orders.md)
- [Contract nhận tiền, phát vé và tra cứu](feature/ticket-delivery.md)
- [Hủy vé và hoàn tiền](feature/cancellation-refund.md)
- [Vận hành tại rạp](feature/cinema-operations.md) và [báo cáo](feature/reports.md)
- [Rạp, phòng, sơ đồ ghế và sản phẩm](feature/cinemas.md)
- [Trợ lý AI](feature/ai-assistant.md)
- [Hướng dẫn phát triển tính năng](feature/guide.md)

## Quy ước

- [Viết code](convention/code-style.md) và [viết test](convention/testing.md)
- [Kết quả kiểm thử bảo mật](convention/security-testing.md)
- [Nhánh](convention/branching.md), [commit](convention/commits.md), [issue](convention/issues.md) và [pull request](convention/pull-requests.md)
- [GitHub Rulesets](convention/rulesets.md)

## README cho app và package

Mỗi thư mục trong `apps/` và `packages/` phải có `README.md`. Thêm app hoặc package mới thì viết README trong cùng PR.

- **App** ghi ngắn vai trò, lệnh hay dùng, cấu trúc thư mục và nơi tra hợp đồng API hoặc màn hình chính. Hướng dẫn chung của repo (chạy local, Docker, CI) để ở `docs/` và chỉ link tới.
- **Package** dùng README làm tài liệu đầy đủ cho người sử dụng package. Ghi rõ package dùng để làm gì, cách khai báo dependency, từng export kèm ví dụ dùng, hành vi khi lỗi, quy tắc phụ thuộc và cách kiểm tra. Không tách nội dung của package sang `docs/`; tài liệu ở `docs/` chỉ link tới README của package.
- Đổi API của package (thêm, đổi, bỏ export hoặc hành vi) thì sửa README trong cùng PR.
