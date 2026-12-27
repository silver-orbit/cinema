# Quy ước viết test

Ưu tiên unit test chạy được khi chưa khởi động Postgres hay Redis. Đặt test trong `test/` của workspace và đặt tên `it` bằng tiếng Anh, mô tả hành vi cần kiểm tra.

## Cấu trúc test của API

Trong `apps/api`, giữ nguyên đường dẫn từ `src/` sang `test/` và thêm hậu tố vào tên file. Unit, integration và e2e của cùng một phần nằm cạnh nhau. Ví dụ với `src/modules/users/http/me.routes.ts`:

```text
test/modules/users/http/
  me.routes.test.ts
  me.routes.int.test.ts
  me.routes.e2e.test.ts
```

Khi một file route có nhiều luồng, thêm tên luồng trước hậu tố, ví dụ `admin-users.routes.ban.int.test.ts`. Test qua HTTP đặt trong `http/`, test gọi trực tiếp service đặt trong `services/`, test reader và repository đặt trong `model/`. Test migration và seed đặt trong `db/migrations/` và `db/seeds/`.

Dùng `@/` cho mã nguồn và `@test/` cho mã trong `test/`. Helper dùng chung của API nằm ở `test/support/`, gồm `database.ts`, `helpers.ts`, `factories/` và `fakes/`.

## Nên kiểm tra gì?

- Với service, kiểm tra kết quả và lỗi nghiệp vụ bằng repository giả trong bộ nhớ. Dùng mailer giả ghi các lần gửi vào mảng để kiểm tra người nhận và nội dung. Truyền `now()` cố định nếu service nhận đồng hồ từ bên ngoài, hoặc dùng `vi.useFakeTimers()` và `vi.setSystemTime()`, rồi khôi phục bằng `vi.useRealTimers()` trong `afterEach`.
- Với policy và hàm thuần, kiểm tra các trường hợp biên, ví dụ phiên vừa chạm hạn. Với schema Zod, kiểm tra giá trị mặc định, chuyển kiểu và đầu vào sai.
- Với component web, dùng `renderWithProviders` khi cần router hoặc TanStack Query. `test/setup.ts` nạp matcher và dọn DOM sau mỗi test `.test.tsx` trong jsdom. Ưu tiên truy vấn theo role và tên hiển thị.

Bỏ qua getter đơn giản, khai báo kiểu TypeScript, CSS trình bày và hành vi do thư viện đảm nhiệm. Tập trung vào kết quả mà người gọi service hoặc người dùng nhìn thấy.

## Fixture và ví dụ

Trong API, đặt factory như `makeUser()`, `makeSession()` trong `test/support/factories/` và fake dùng chung trong `test/support/fakes/`. Cho factory giá trị mặc định hợp lệ và chỉ ghi đè trường liên quan đến ca test.

Ví dụ [test UsersService](../../apps/api/test/modules/users/services/users.service.test.ts) nạp người dùng mẫu vào repository giả rồi kiểm tra lỗi khi tìm ID chưa có.

```ts
const repository = createFakeUsersRepository([makeUser()]);
const service = new UsersService(repository as unknown as UsersRepository);
await expect(service.get(unknownId)).rejects.toBeInstanceOf(UserNotFoundException);
```

Với repository cần `.with(trx)`, dùng [transactionRepo](../../apps/api/test/support/fakes/transaction.ts). Truyền cùng đối tượng transaction mà DB giả đưa cho callback. Chỉ liệt kê các method được gọi ngoài transaction ở tham số thứ ba.

```ts
const rooms = transactionRepo(fakeTrx, roomsRepo, ['findById', 'listByCinema']);
expect(rooms.with(fakeTrx)).toBe(roomsRepo);
```

Fake kiểm tra đúng transaction khi bind. Kiểm tra rollback và cạnh tranh bằng PostgreSQL trong integration test.

Ví dụ [test component web](../../apps/web/test/render.test.tsx) truyền đường dẫn cho router rồi kiểm tra liên kết hiển thị.

```tsx
renderWithProviders(<Greeting />, { path: '/home' });
expect(screen.getByRole('link', { name: 'Movies' })).toHaveAttribute('href', '/movies');
```

## Tên file và cách chạy

| Tên file | Lệnh ở gốc repo | Dùng để |
| --- | --- | --- |
| `*.test.ts`, `*.test.tsx` (web) | `npm test` | Chạy unit test, gồm các test Supertest không cần Postgres hoặc Redis. Bỏ qua `*.int.test.ts` và trong API bỏ qua cả `*.e2e.test.ts` |
| `*.int.test.ts` | `npm run test:int` | Chạy test cần hạ tầng. Chạy `npm run docker:infra` trước nếu dùng dịch vụ local |
| `*.e2e.test.ts` (API) | `npm run test:e2e -w apps/api` | Chạy riêng e2e. Khi chưa có file, lệnh kết thúc thành công với thông báo không tìm thấy test. |
| Như `npm test` | `npm run test:coverage` | Chạy unit test, in bảng coverage và lưu HTML trong `coverage/` của từng workspace |
| `*.test.ts` và `*.int.test.ts` (API) | `npm run test:coverage:all` | Đo coverage gộp unit và integration của API, báo lỗi khi dưới ngưỡng. Cần Postgres và Redis như `test:int` |

Các lệnh ở gốc chạy qua Turbo. Để chạy riêng một workspace, dùng `-w`, ví dụ `npm test -w apps/api`.

Khi chạy test tích hợp trên máy, lấy `TEST_DATABASE_URL` từ `apps/api/.env.example` và điền vào `apps/api/.env` hoặc đặt qua env. `TEST_REDIS_URL` mặc định trỏ tới Redis local ở cổng 6379.

## Coverage của API

Phần đọc, ghi database chỉ chạy trong integration test, nên `npm run test:coverage` (chỉ unit) cho số thấp hơn thực tế. Số dùng để đánh giá là số của `npm run test:coverage:all`: chạy unit và integration trong cùng một lần đo, không tính e2e.

- **Ngưỡng:** statements và lines phải từ 70%. Branches và functions chỉ in ra để tham khảo. `test:coverage` không có ngưỡng.
- **Phạm vi:** mọi file trong `apps/api/src`, kể cả file chưa có test nào chạm tới. Hiện không loại file nào. File chỉ khai báo kiểu không có dòng lệnh nên không ảnh hưởng tới số.
- **Báo cáo:** bảng trong terminal, HTML ở `apps/api/coverage/index.html` và số tổng ở `coverage-summary.json`. Trên CI, tải artifact `api-coverage`.

Coverage cho biết code nào đã chạy trong test, không chứng minh kết quả đúng. Mỗi test vẫn phải kiểm tra kết quả hoặc lỗi nghiệp vụ, không viết test chỉ để tăng số.

## Phạm vi hiện tại

Luồng auth đã có test tích hợp và test API qua HTTP. Các sprint sau chỉ bổ sung hai loại test này cho luồng quan trọng khi cần. Test e2e trên trình duyệt để sau.

Test cho client Core nằm trong `test/clients/`. Payment và Notification đặt test theo tầng, ví dụ `test/services/` và `test/http/`. Dùng `@repo/backend/test-database` từ helper của mỗi app để cấp schema PostgreSQL riêng cho từng file integration. Chỉ truyền URL của database test qua `TEST_DATABASE_URL`.
