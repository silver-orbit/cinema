# Quy ước viết test

Đặt file test trong `test/`, cạnh `src/`. Mỗi app và package có bộ test riêng.

## Công cụ và lệnh

| Phạm vi | Công cụ |
| --- | --- |
| `api`, `notification`, `payment` | Vitest và Supertest |
| `@repo/backend`, `@repo/contracts` | Vitest |
| `web` | Vitest, React Testing Library và jsdom |

| Lệnh từ gốc repo | Dùng để |
| --- | --- |
| `npm test` | Chạy test của tất cả workspace qua Turbo |
| `npm test -w apps/api -- test/users.unit.test.ts` | Chạy một file test API không cần Postgres hay Redis |
| `npm test -w apps/web -- --watch` | Chạy lại test web khi sửa |
| `npm run test:coverage` | Chạy test với coverage của tất cả workspace |
| `npm run test:coverage -w apps/web` | Chạy coverage riêng cho web |

Trong thư mục workspace, chạy `npm test` hoặc `npm run test:coverage` trực tiếp. Lệnh coverage in bảng cho mã trong `src/` và lưu báo cáo HTML vào `coverage/` của từng workspace. Web bỏ qua client sinh tự động trong `src/api/generated/`. CI in bảng coverage và chưa áp dụng ngưỡng.

## Chọn hành vi cần kiểm tra

| Đối tượng | Ví dụ |
| --- | --- |
| Service | `UsersService.get` ném `UserNotFoundException` khi thiếu người dùng |
| Hàm thuần | `nextIdleExpiry` giới hạn thời gian gia hạn theo hạn cuối của phiên |
| Schema Zod | Query danh sách người dùng áp dụng mặc định và từ chối trường sắp xếp không hợp lệ |
| Route | Route yêu cầu quyền admin, kiểm tra đầu vào và trả đúng status cùng mã lỗi |

Có thể bỏ qua chi tiết nội bộ của thư viện, kiểu TypeScript, getter đơn giản và CSS chỉ dùng để trình bày. Dùng test tích hợp cho các hành vi phụ thuộc Postgres hoặc Redis, như ràng buộc, transaction, khóa và bộ đếm dùng chung.

## Vị trí và tên file

- Theo cấu trúc của `src/` khi phù hợp. Dùng `*.test.ts` cho TypeScript và `*.test.tsx` cho test web chạy trong jsdom.
- App dùng alias `@/` theo cấu hình workspace. Package dùng đường dẫn tương đối như `../src/index`.
- Dùng `describe` để nhóm theo service, hàm hoặc route. Viết tên `it` bằng tiếng Anh và mô tả hành vi, chẳng hạn `'returns a page for an admin'`.
- Đặt factory trong `test/factories/`, đối tượng giả trong `test/fakes/` và helper dùng chung trong `test/`. Giữ kiểu, ép kiểu và phần lắp ghép chỉ phục vụ test trong `test/`.

## Backend

### Dữ liệu mẫu

`makeUser()` tạo model người dùng, `makeUserRow()` tạo dữ liệu để chèn vào bảng, còn `makeSession()` tạo model phiên. Ghi đè các trường liên quan tới tình huống đang kiểm tra.

```ts
const user = makeUser({ status: 'banned' });
const session = makeSession({ userId: user.id, remember: true });
```

### Repository giả và Supertest

Ví dụ trong `apps/api/test/users.unit.test.ts` dùng `createFakeUsersRepository([user])` cho cả service và route. Repository giả hỗ trợ phân trang và tìm theo ID. Dùng Postgres để kiểm tra hành vi lọc và sắp xếp của truy vấn thật.

```ts
const repository = createFakeUsersRepository([user]);
const service = new UsersService(repository as unknown as UsersRepository);
await expect(service.get(unknownId)).rejects.toBeInstanceOf(UserNotFoundException);
```

`createUsersTestApp(service)` dựng Express app trong file test. Hàm gắn route thật từ `usersRoutes` qua `mountRoutes`, cùng middleware xác thực và xử lý lỗi. Helper `bearer(role, userId?)` trong `apps/api/test/helpers.ts` ký token bằng cấu hình test để gắn vào header `Authorization`.

```ts
const response = await request(createUsersTestApp(service))
  .get('/api/v1/users')
  .set('Authorization', await bearer('admin'));

expect(response.status).toBe(200);
```

`createTestApp()` vẫn dùng được để kiểm tra app đầy đủ. Knex kết nối khi có truy vấn, nên các trường hợp như thiếu token hoặc query sai có thể chạy khi chưa khởi động Postgres.

### Mail và thời gian

- Khi test logic gửi mail, dùng đối tượng giả có cùng phương thức gửi mà service gọi. Phương thức giả thêm payload vào mảng `sent`. Test kiểm tra người nhận, nội dung và số lần gọi qua mảng này. Phần triển khai mailer giả thuộc #43.
- Với hàm nhận `now`, truyền một `Date` cố định. Với code đọc đồng hồ hệ thống, dùng `vi.useFakeTimers({ toFake: ['Date'] })` và `vi.setSystemTime(...)`, rồi gọi `vi.useRealTimers()` trong `afterEach`. Khi kiểm tra timer, bật thêm các API timer cần dùng.

### Postgres và Redis

- `useTestDb()` trong `apps/api/test/database.ts` đọc `TEST_DATABASE_URL` từ môi trường hoặc `apps/api/.env`. Mỗi file có một schema riêng, chạy migration một lần, dọn bảng trước mỗi test và xóa schema khi hoàn tất.
- Test bộ đếm Redis dùng `TEST_REDIS_URL` (mặc định `redis://localhost:6379`). Test tạo tiền tố key riêng và dọn key khi chạy xong.
- Chạy `npm run docker:infra` để khởi động các dịch vụ local. CI cấp sẵn Postgres, Redis và hai biến môi trường tương ứng.

## Web

File `.test.ts` chạy trong Node. File `.test.tsx` chạy trong jsdom qua cấu hình `vite.config.ts`. `test/setup.ts` nạp matcher của Testing Library và dọn DOM sau mỗi test.

Dùng `renderWithProviders` từ `apps/web/test/render.tsx` cho component cần TanStack Query hoặc router. Mỗi lần render mặc định tạo query client mới và tắt retry cho query. Truyền `path` khi component cần đọc đường dẫn hiện tại. Xem ví dụ đầy đủ trong `apps/web/test/render.test.tsx`.

```tsx
renderWithProviders(<Greeting />, { path: '/home' });
expect(await screen.findByText(/Hello An at \/home/)).toBeInTheDocument();
```

Ưu tiên tìm phần tử theo role và tên người dùng thấy, ví dụ `getByRole('button', { name: 'Save' })`.
