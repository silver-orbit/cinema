# Docker

## Image

Mỗi app có Dockerfile riêng trong `apps/<app>/`. Build từ gốc repo để dùng `package-lock.json` chung:

```bash
docker build -f apps/api/Dockerfile -t cinema-api .
```

Dockerfile gồm các stage:

| Stage | Việc |
| --- | --- |
| `pruner` | Chạy `turbo prune <app> --docker` để chỉ giữ app đó và các package nó dùng. `out/json` chứa `package.json` và lockfile đã cắt, `out/full` chứa mã nguồn |
| `deps` | `npm ci` từ `out/json`. Sửa mã nguồn hoặc `package.json` của app khác không làm mất cache của lớp này |
| `dev` | Thêm mã nguồn, chạy `npm run dev`. Dùng cho dev trong container có hot reload |
| `build` | `npm run build` |
| `runner` | Image chạy thật: chỉ cài dependency production rồi copy `dist` (web dùng Nginx) |

- Tên package truyền cho `turbo prune` là `name` trong `package.json` của app, ví dụ `cinema-api`.
- Image backend dùng đầu ra của tsup, đã bundle code từ `@repo/backend` và `@repo/contracts`. Image chạy bằng user `node` với `NODE_ENV=production`.
- Image backend tự chạy `migrate` rồi mới chạy server (`CMD` trong Dockerfile), nên mọi môi trường khởi động giống nhau. Migration lỗi thì container dừng với mã lỗi.
- Build arg `GIT_SHA` ghi commit vào image; `/health` trả về trong trường `revision`. Không truyền thì là `dev`.
- Web cần thêm `apps/api/openapi.json` để sinh client nên Dockerfile copy riêng file này. Build arg `VITE_API_BASE` mặc định là `/api/v1`. Image web chạy Nginx: trả `index.html` cho mọi đường dẫn của SPA và chuyển `/api/` sang service `api` trong mạng Docker.
- `.dockerignore` ở gốc repo chỉ cho phép manifest, `apps/` và `packages/`, bỏ `node_modules`, `dist`, `.env*` và code sinh ra.

## Chạy thử một image backend

Cần một Postgres có user và schema của service đó:

```bash
docker run --rm -p 3000:3000 -e DATABASE_URL=postgres://api:api@host.docker.internal:5432/cinema cinema-api
```

Mở `http://localhost:3000/health`.

Image được build và đẩy lên GHCR trong [workflow staging](../workflow/deploy.md#staging). Render lấy image backend từ GHCR; web chạy trên Vercel (xem [môi trường](../architecture/overview.md#môi-trường)).
