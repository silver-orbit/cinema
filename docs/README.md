# Tài liệu dự án

Khi làm việc trên máy, chạy `npm run docker:infra`, `npm run db:setup` rồi `npm run dev`. Để chạy cả hệ thống bằng Docker, dùng `npm run docker:up`.

- [Chạy local](setup/local-development.md)
- [Dựng môi trường cloud](setup/cloud.md)
- [Docker](infra/docker.md)
- [CI](workflow/ci.md)
- [Deploy](workflow/deploy.md)
- Package dùng chung: [`@repo/backend`](../packages/backend/README.md), [`@repo/contracts`](../packages/contracts/README.md)
- [Tổng quan kiến trúc](architecture/overview.md)
  - [Hợp đồng API](architecture/api-contract.md)
  - [OpenAPI](architecture/openapi.md)
  - [Bản đồ nghiệp vụ](architecture/domain.md)
  - [Database](architecture/database.md)
  - [Redis](architecture/redis.md)
  - [Auth, vai trò và quyền](architecture/auth.md)
- Quy ước
  - [Nhánh](conventions/branching.md)
  - [Commit](conventions/commits.md)
  - [Issue](conventions/issues.md)
  - [Pull request](conventions/pull-requests.md)
  - [GitHub Rulesets](conventions/rulesets.md)
  - [Viết code](conventions/code-style.md)
  - [Viết test](conventions/testing.md)
