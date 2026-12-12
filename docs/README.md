# Tài liệu dự án

## Chạy và vận hành

- [Chạy local](setup/local-development.md)
- [Dựng môi trường cloud](setup/cloud.md)
- [Docker](infra/docker.md)

## GitHub Actions

- [CI](workflows/ci.md)
- [Deploy staging, release và production](workflows/deploy.md)
- [Sao lưu và khôi phục database](workflows/backup.md)

## Kiến trúc

- [Tổng quan dịch vụ, hạ tầng và môi trường](architecture/overview.md)
- [Phân lớp và cấu trúc backend](architecture/backend.md)
- [Database và thiết kế dữ liệu](architecture/database.md)
- [Hợp đồng API](architecture/api-contract.md) và [OpenAPI](architecture/openapi.md)
- [Redis](architecture/redis.md)
- Package dùng chung [`@repo/backend`](../packages/backend/README.md) và [`@repo/contracts`](../packages/contracts/README.md)

## Tính năng

- [Bản đồ nghiệp vụ](features/README.md)
- [Auth, vai trò và quyền](features/auth.md)

## Hướng dẫn

- [Thêm endpoint](guides/add-endpoint.md)
- [Thêm module backend](guides/add-module.md)
- [Viết migration và seed](guides/write-migration.md)
- [Viết test](conventions/testing.md)

## Quy ước

- [Viết code](conventions/code-style.md)
- [Nhánh](conventions/branching.md), [commit](conventions/commits.md), [issue](conventions/issues.md) và [pull request](conventions/pull-requests.md)
- [GitHub Rulesets](conventions/rulesets.md)

## README cho app và package

Mỗi thư mục trong `apps/` và `packages/` phải có `README.md`. Thêm app hoặc package mới thì viết README trong cùng PR.

- **App** ghi ngắn vai trò, lệnh hay dùng, cấu trúc thư mục và nơi tra hợp đồng API hoặc màn hình chính. Hướng dẫn chung của repo (chạy local, Docker, CI) để ở `docs/` và chỉ link tới.
- **Package** dùng README làm tài liệu đầy đủ cho người sử dụng package. Ghi rõ package dùng để làm gì, cách khai báo dependency, từng export kèm ví dụ dùng, hành vi khi lỗi, quy tắc phụ thuộc và cách kiểm tra. Không tách nội dung của package sang `docs/`; tài liệu ở `docs/` chỉ link tới README của package.
- Đổi API của package (thêm, đổi, bỏ export hoặc hành vi) thì sửa README trong cùng PR.
