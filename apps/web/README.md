# web

SPA dành cho khách hàng, nhân viên, quản lý và quản trị viên, viết bằng React 19, Vite, TypeScript và Tailwind.

Vite mặc định chạy trên cổng `5173` và chuyển request `/api` sang `http://localhost:3000`. Xem [`.env.example`](.env.example) để cấu hình các biến `VITE_*`. Trình duyệt đọc được các biến này, nên chỉ dùng cho thông tin công khai. Giá trị trên Vercel xem [Deploy](../../docs/workflow/deploy.md#secret-và-biến).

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

## Thêm component shadcn/ui

```bash
cd apps/web
npx shadcn@latest add <tên>
```

File mới vào `src/components/ui/`. Sau đó restyle theo token Figma bằng `cn()`/`cva` (xem `button.tsx`, `select.tsx` làm mẫu) — các component có sẵn như button/input/select/label/form giữ nguyên style hiện tại. Chạy `git diff src/index.css`; nếu CLI đụng vào token thì revert lại. Trang demo toàn bộ component chỉ chạy ở dev: <http://localhost:5173/dev/ui>.
