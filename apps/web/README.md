# web

SPA dành cho khách hàng, nhân viên, quản lý và quản trị viên, viết bằng React 19, Vite, TypeScript và Tailwind.

Vite mặc định chạy trên cổng `5173` và chuyển request `/api` sang `http://localhost:3000`. Xem [`.env.example`](.env.example) để cấu hình các biến `VITE_*`. Trình duyệt đọc được các biến này, nên chỉ dùng cho thông tin công khai. Xem [env của Web trên Vercel](../../docs/workflow/deploy.md#web-vercel).

## Chạy ứng dụng

```bash
npm ci                     # Chạy từ gốc repo
npm run dev -w apps/web
npm run build -w apps/web  # Build vào apps/web/dist/
```

Dùng `npm run lint` để chạy ESLint, `npm run typecheck` để kiểm tra kiểu và `npm test` để chạy test bằng Vitest và React Testing Library. Import dùng alias `@/` (trỏ tới `src/`).

## Cấu trúc

- `src/routes.ts`: route object của React Router (data router). Layout nạp ngay, trang nạp lazy nên mỗi trang là một chunk riêng.
- `src/layouts/`: khung cho khách hàng (`main`, gồm cả trang đăng nhập/đăng ký), quản trị (`admin`) và nhân viên (`staff`).
- `src/features/<tên>/`: màn hình và code nghiệp vụ theo tính năng.
- `src/api/`: `client.ts` (`apiFetch`, `ApiError`, access token giữ trong bộ nhớ), `query-client.ts` (cấu hình TanStack Query: không retry lỗi 4xx), `errors.ts` (`getErrorMessage` chọn câu hiển thị theo `code`, `toFieldErrors` đổi lỗi theo field thành `{ field: message }` cho form). `generated/` do Orval sinh từ `apps/api/openapi.json` (`npm run api:generate`, tự chạy trước `dev`, `build`, `typecheck`, `test`; không commit).
- `src/components/ui/`: component của [shadcn/ui](https://ui.shadcn.com) chép vào repo (Button, Input, PasswordInput, OtpInput, Label, Select, Checkbox, Tabs, Form nối react-hook-form + zod, Dialog, Sonner/Toaster, Alert, Table, Skeleton). Sửa trực tiếp khi cần; thêm component mới theo cùng cách. `cn()` ở `src/lib/cn.ts` gộp class Tailwind.
- `src/components/`: component dùng chung xây trên `ui/` (`ConfirmDialog`, `DataTable`, `Container`, `PageLoading`).
- `src/hooks/`: hook dùng chung (`useCountdown` cho nút "Gửi lại mã").
- `src/index.css`: design token dark theme theo đặc tả Figma (màu, font Be Vietnam Pro, bo góc) trong `@theme`. Component dùng tên ngữ nghĩa như `bg-primary`, `text-muted-foreground`, nên đổi giao diện chỉ cần sửa khối này.
- `src/lib/format.ts`: định dạng tiền VND, ngày, giờ theo giờ Việt Nam.
- Route lỗi dùng `RouteError`; đường dẫn không tồn tại hiện trang 404. Guard theo vai trò thêm cùng module auth ở Sprint 1.

## Phiên đăng nhập và guard

Module `src/features/auth/` quản lý phiên qua `useSession()` (trả về `{ user, status }` với `status` là `loading | authenticated | unauthenticated`; `user` là `Me`). `initSession` chạy một lần trong `src/main.tsx`: đổi refresh cookie lấy access token và gọi `/me`; lỗi bootstrap chỉ đưa về `unauthenticated`, không redirect (trang công khai vẫn dùng được).

- `signIn(loginResponse)`: lưu access token, gọi `/me`, chuyển sang `authenticated` và báo cho các tab khác.
- `signOut()` / `signOut({ all: true })`: gọi `logout` (cookie) hoặc `logoutAll` (Bearer, chạy trước khi xoá token). Thành công → dọn local state và báo `signed-out` cho các tab. Lỗi API → giữ nguyên phiên local và rethrow (UI hiện toast lỗi), trừ lỗi 401 (phiên đã mất trên server) → dọn local như thường.
- `RequireAuth` (`src/features/auth/require-auth.tsx`) bọc route cần bảo vệ trong `src/routes.tsx`: `permission` kiểm tra qua `can(role, permission)` của `@repo/contracts`, `roles` kiểm tra role nằm trong danh sách. Chưa đăng nhập → `/login?returnTo=…`, thiếu quyền → `/403`.
- `safeReturnTo`/`loginPath` (`return-to.ts`): **mọi** `returnTo` đọc từ URL hoặc đưa vào URL phải qua `safeReturnTo` — chỉ nhận path cùng origin bắt đầu bằng `/` (chặn `//host`, `/\\host` và ký tự điều khiển), ngược lại dùng `/`.
- Access token chỉ nằm trong bộ nhớ (`src/api/client.ts`). Khi một request Bearer bị 401, client gọi handler đã đăng ký để refresh rồi gửi lại đúng một lần (không refresh cho `/auth/login`, `/auth/google`, `/auth/refresh`, `/auth/logout`). Refresh là single-flight cả trong lẫn giữa các tab: `createRefresher` (`refresh.ts`) gom các caller trong tab, Web Locks (`navigator.locks`) khoá giữa các tab, và tiến trình refresh (`refresh-started`/`refreshed`/`refresh-failed`) được broadcast qua `BroadcastChannel('cinema-auth')` để tab lấy được khoá sau khi peer nhả khoá vẫn chờ kết quả của peer thay vì refresh lần nữa — bắt buộc vì refresh token rotate và gọi trùng sẽ thu hồi cả phiên.

## Đăng nhập / đăng ký

`/login` và `/register` cùng render `AuthPage` (`src/features/auth/auth-page.tsx`): hai tab form, nút Google và điều hướng `returnTo` (luôn qua `safeReturnTo`). Nút Google chính thức của GIS chỉ chạy khi `VITE_GOOGLE_CLIENT_ID` được đặt (giá trị công khai, cùng Client ID với `GOOGLE_CLIENT_ID` phía API); chưa đặt thì hiện nút bị vô hiệu hoá. `/register` và `/verify-email` gọi API qua client Orval sinh ra (`src/api/generated`). `/verify-email` (`verify-email-page.tsx`) xác minh mã 6 số rồi `signIn`; nút gửi lại mã đếm ngược 60s theo `Retry-After` hoặc `codeSentAt` truyền qua location state.

## Trang admin

`/admin` dùng `src/layouts/admin-layout.tsx` (sidebar cố định trên lg, Sheet trên màn nhỏ) và trang tổng quan `features/admin/admin-overview.tsx`. Mỗi trang quản trị tự khai báo module trong `features/<x>/<x>.module.ts` (`path`, `label`, `icon`, `permission` đọc, `lazy` import trang) rồi thêm một dòng vào `adminModules` trong `features/admin/admin-modules.ts` — routes (`src/routes.tsx`), sidebar và overview tự sinh ra từ danh sách này, không cần sửa thêm. Quyền luôn kiểm qua `can(role, permission)` của `@repo/contracts`: route dùng `RequireAuth` (`anyPermission` cho cửa `/admin`, `permission` cho từng trang con), nút hành động (vd. "New seat type", sửa/xoá) ẩn theo quyền manage.

Trang ẩn (không có mục sidebar/overview, vd. editor chi tiết) khai báo `AdminRoute` trong `features/<x>/<x>.route.ts` rồi thêm vào `adminRoutes` trong `admin-modules.ts` — route vẫn nằm dưới `/admin` và được `RequireAuth permission` bảo vệ, nhưng permission của nó không tính vào quyền vào `/admin`. Trang layout ghế `features/room-layouts/` là ví dụ (`/admin/rooms/:roomId/layout`).

Trang mẫu là `features/seat-types/`: state lọc/sắp xếp/trang nằm hết trong URL (`seat-types.search.ts` parse/serialize, `pageSize` 20, sort `field:asc|desc`), DataTable chạy server mode (`rowCount` từ `PaginationMeta`, sorting/pagination controlled). Sau mutation gọi `queryClient.invalidateQueries({ queryKey: getListXQueryKey() })` trong `mutation.onSuccess` của hook (`useX({ mutation: { onSuccess } })`) chứ không trong callback của `mutate()` — callback `mutate()` bị bỏ khi component unmount (vd. dialog đóng giữa request) nên list sẽ không refetch. Query key generated không tham số (`['/seat-types']`) là prefix của mọi khoá có tham số. Lỗi API map qua `getErrorMessage`/`toFieldErrors` trong `src/api/errors.ts`: lỗi field đẩy vào `form.setError`, lỗi conflict/404 xử lý riêng (toast + invalidate), còn lại hiện `Alert` form-level.

## Thêm component shadcn/ui

```bash
cd apps/web
npx shadcn@latest add <tên>
```

File mới vào `src/components/ui/`. Sau đó restyle theo token Figma bằng `cn()`/`cva` (xem `button.tsx`, `select.tsx` làm mẫu) — các component có sẵn như button/input/select/label/form giữ nguyên style hiện tại. Chạy `git diff src/index.css`; nếu CLI đụng vào token thì revert lại. Trang demo toàn bộ component chỉ chạy ở dev: <http://localhost:5173/dev/ui>.
