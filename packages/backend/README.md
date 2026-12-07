# @repo/backend

Phần hạ tầng dùng chung cho ba backend (`api`, `payment`, `notification`): logger, exception, middleware lỗi và rate limit, client gọi dịch vụ khác, kết nối Knex và lệnh migrate/seed. Code nghiệp vụ không nằm ở đây.

Package xuất thẳng mã TypeScript (`src/`), không có bước build riêng. App chạy dev bằng `tsx`, còn khi build thì tsup gom code của package vào `dist/` của app.

## Dùng trong một backend

Khai báo trong `package.json` của app:

```json
{
  "dependencies": {
    "@repo/backend": "*",
    "@repo/contracts": "*",
    "axios": "^1.21.1",
    "express": "^5.3.0",
    "express-rate-limit": "^8.7.5",
    "knex": "^3.3.0",
    "pg": "^8.23.1",
    "pino": "^10.4.0",
    "pino-http": "^11.0.0",
    "zod": "^4.6.7"
  }
}
```

- `express` và `knex` là peer dependency: app chọn phiên bản, package dùng chung bản đó.
- Các dependency còn lại của package (`axios`, `pino`, `pino-http`, `express-rate-limit`, `zod`) cũng phải khai báo ở app. Repo cài theo kiểu `linked` (`.npmrc`), nên app không thấy dependency của package. Thiếu thì `node dist/server.js` báo `ERR_MODULE_NOT_FOUND` dù `tsx` vẫn chạy được.
- Thêm dependency mới cho package thì thêm luôn vào cả ba app.
- `pino-pretty` để ở `devDependencies` của app, chỉ dùng khi `NODE_ENV=development`.

Có ba đường import:

| Import | Nội dung |
| --- | --- |
| `@repo/backend` | Logger, exception, middleware, service client, `runServer` |
| `@repo/backend/database` | `createDb`, `checkDatabase`, `runDatabaseCommand` (tách riêng để code không dùng database không kéo Knex vào) |
| `@repo/backend/redis` | `createRedis` và kiểu `RedisClient` |

## Dựng app

Thứ tự middleware trong `src/app.ts` của mỗi backend:

```ts
import express from 'express';
import {
  createErrorHandler,
  createHttpLogger,
  createRateLimit,
  notFoundHandler,
} from '@repo/backend';

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.use(createHttpLogger(logger)); // đầu tiên, để mọi request có id và log
app.use(express.json({ limit: '100kb' }));
app.get('/health', healthHandler); // trước rate limit
app.use('/api/v1', createRateLimit({ limit: env.RATE_LIMIT_PER_MINUTE }), router); // giới hạn chung
app.use(notFoundHandler); // route không tồn tại → 404
app.use(createErrorHandler(MODULE_ERROR_HTTP_STATUS)); // cuối cùng
```

## Logger

```ts
import { createLogger } from '@repo/backend';

const logger = createLogger(env, 'api'); // env cần LOG_LEVEL, NODE_ENV
```

- Env schema của app dùng `z.enum(NODE_ENVS)` và `z.enum(LOG_LEVELS)` (kiểu `NodeEnv`, `LogLevel`). Tên dịch vụ lấy từ `SERVICE_NAMES`; mỗi app khai báo `SERVICE_NAME` với `satisfies ServiceName`.
- Log JSON bằng pino, mỗi dòng có `service`. `NODE_ENV=development` in một dòng dễ đọc qua `pino-pretty`, `test` tắt log.
- Ẩn `authorization`, `cookie`, `x-api-key` trong request và `set-cookie` trong response.
- `createHttpLogger(logger)` log mỗi request (bỏ `/health`): 5xx là `error`, 4xx là `warn`.
- Request id: lấy header `x-request-id` nếu hợp lệ (`[\w-]{1,128}`), không thì sinh UUID. Id nằm ở `req.id`, được trả lại trong header `x-request-id` và trong `requestId` của response lỗi. Trong handler, log bằng `req.log` để dòng log có sẵn id.

## Exception

Code nghiệp vụ không tự đặt status mà ném exception. Error handler đổi `code` sang status.

```ts
import { ConflictException, ResourceNotFoundException } from '@repo/backend';

throw new ResourceNotFoundException(); // 404 NOT_FOUND, message mặc định
throw new ConflictException({ message: 'Seat already held', cause: err });
```

Mọi exception nhận các tùy chọn sau, đều không bắt buộc:

| Tùy chọn | Dùng để |
| --- | --- |
| `message` | Câu tiếng Anh trả cho client. Mỗi exception có câu mặc định |
| `details` | Lỗi theo từng trường dùng kiểu `ErrorDetail` từ `@repo/contracts`, trả trong `errors` |
| `cause` | Lỗi gốc, chỉ ghi vào log |
| `retryAfterSeconds` | Đặt header `Retry-After` (dùng với 429, 503) |

Các exception dùng mã từ `COMMON_ERROR_CODE` của `@repo/contracts`. Status tương ứng nằm trong `COMMON_ERROR_HTTP_STATUS`.

| Exception | `code` | Status |
| --- | --- | --- |
| `BadRequestException` | `BAD_REQUEST` | 400 |
| `ValidationException` (bắt buộc `details`) | `VALIDATION` | 400 |
| `UnauthorizedException` | `UNAUTHORIZED` | 401 |
| `ForbiddenException` | `FORBIDDEN` | 403 |
| `ResourceNotFoundException` | `NOT_FOUND` | 404 |
| `TimeoutException` | `TIMEOUT` | 408 |
| `ConflictException` | `CONFLICT` | 409 |
| `PayloadTooLargeException` | `PAYLOAD_TOO_LARGE` | 413 |
| `UnprocessableEntityException` | `UNPROCESSABLE_ENTITY` | 422 |
| `TooManyRequestsException` | `TOO_MANY_REQUESTS` | 429 |
| `InternalException` | `INTERNAL` | 500 |
| `NotImplementedException` | `NOT_IMPLEMENTED` | 501 |
| `ServiceUnavailableException` | `SERVICE_UNAVAILABLE` | 503 |
| `GatewayTimeoutException` | `GATEWAY_TIMEOUT` | 504 |

### Mã lỗi của module

Mỗi module khai báo mã dạng `MODULE.CODE` và exception kế thừa `AppException`, ví dụ `apps/api/src/modules/users/users.errors.ts`:

```ts
import { AppException, type AppExceptionOptions } from '@repo/backend';

export const USER_ERROR_CODE = { NOT_FOUND: 'USER.NOT_FOUND' } as const;

export class UserNotFoundException extends AppException {
  readonly code = USER_ERROR_CODE.NOT_FOUND;

  constructor({ message = 'User not found', ...options }: AppExceptionOptions = {}) {
    super(message, options);
  }
}
```

Status của mã module đặt trong bảng của app (ở api là `MODULE_ERROR_HTTP_STATUS`) rồi truyền vào `createErrorHandler`. Mã chung luôn được ưu tiên, module không ghi đè được.

## Middleware

| Hàm | Việc |
| --- | --- |
| `createErrorHandler(moduleStatuses?)` | Đổi mọi lỗi thành response lỗi chung (`ErrorResponse` của `@repo/contracts`). Lỗi zod → `400 VALIDATION` kèm `errors`. Body quá lớn → `413`, JSON hỏng → `400 BAD_REQUEST`. Trùng khóa Postgres (`23505`) chưa được module xử lý → `409`. Mã không có trong bảng và lỗi lạ → `500 INTERNAL`, chỉ trả câu chung. Lỗi từ 500 trở lên được ghi log `error` |
| `notFoundHandler` | Route không tồn tại → `404 NOT_FOUND` |
| `createRateLimit({ limit, windowMs?, key? })` | Giới hạn số request trong một cửa sổ thời gian. Xem [Rate limit](#rate-limit) |

Lỗi Postgres được ánh xạ sang response HTTP theo SQLSTATE. Response dùng thông báo chung, còn mã lỗi và thông tin ràng buộc được ghi vào log của server.

| SQLSTATE | HTTP |
| --- | --- |
| `23505`, `23503` | 409 |
| `23514`, `23502` | 422 |
| `22P02` | 400 |

## Rate limit

```ts
createRateLimit({
  limit: 5, // số request cho phép trong một cửa sổ
  windowMs: 15 * 60_000, // độ dài cửa sổ, mặc định 60_000 (1 phút)
  key: (req) => req.user.id, // đếm theo gì, mặc định theo IP
});
```

- Đếm theo cửa sổ cố định, lưu trong bộ nhớ của tiến trình. Vượt giới hạn → `429 TOO_MANY_REQUESTS` kèm `Retry-After` bằng độ dài cửa sổ, và header chuẩn `RateLimit`.
- Mỗi lần gọi `createRateLimit` có bộ đếm riêng. Gắn vào route nào thì chỉ đếm request của route đó.
- Chạy nhiều instance thì mỗi instance đếm riêng (Render Free chỉ có một instance). Khi nào cần chia sẻ bộ đếm mới tính tới Redis.

### Hai tầng giới hạn

| Tầng | Đặt ở đâu | Giá trị |
| --- | --- | --- |
| Chung | `app.ts`, trên `/api/v1` | `RATE_LIMIT_PER_MINUTE` trong env, đổi theo môi trường |
| Theo route | File `<module>.routes.ts`, gắn trước controller | Hằng số trong code, ngay cạnh route |

Request vào route có giới hạn riêng bị đếm ở cả hai tầng. `/health` đặt trước tầng chung nên không bị giới hạn.

### Giới hạn cho một route

```ts
// apps/api/src/modules/auth/auth.routes.ts
import { createRateLimit } from '@repo/backend';
import { ipKeyGenerator } from 'express-rate-limit';

// Chống dò mật khẩu một tài khoản từ một nơi.
const loginLimit = createRateLimit({
  limit: 5,
  windowMs: 15 * 60_000,
  key: (req) => `${String(req.body?.email).toLowerCase()}:${ipKeyGenerator(req.ip ?? '')}`,
});

router.post('/login', loginLimit, controller.login);
router.post('/holds', authenticate, createRateLimit({ limit: 10, key: (req) => req.user.id }), controller.hold);
```

Chọn `key` theo thứ cần chặn:

| Muốn chặn | `key` | Ví dụ |
| --- | --- | --- |
| Một máy gửi quá nhiều | Mặc định (IP) | Tra cứu, danh sách công khai |
| Dò mật khẩu một tài khoản | Email + IP | Đăng nhập |
| Spam một tài khoản | Email | Quên mật khẩu, gửi lại email xác nhận |
| Một người dùng lạm dụng | User id (đặt sau `authenticate`) | Giữ ghế, soát vé |

- Có IP trong `key` thì bọc bằng `ipKeyGenerator` của `express-rate-limit`. Hàm này gom cả dải IPv6 thành một khóa; không bọc thì một máy đổi địa chỉ IPv6 là thoát giới hạn.
- Giới hạn theo user id phải đặt sau `authenticate`, vì trước đó chưa có `req.user`.
- `key` đọc body thì route phải đi sau `express.json()` (đã có trong `app.ts`).

### `trust proxy`

Trên Render, request đi qua load balancer. App phải đặt `app.set('trust proxy', env.TRUST_PROXY)` với `TRUST_PROXY=1` thì `req.ip` mới là IP người dùng. Để `0` thì mọi người có chung IP của load balancer và hết lượt cùng lúc; đặt lớn hơn số proxy thật thì client tự ghi `X-Forwarded-For` để đổi IP.

## Redis

Import từ `@repo/backend/redis`. `createRedis(env, logger)` dùng `REDIS_URL` và trả về client để app quản lý vòng đời kết nối. Client tự kết nối lại khi mất mạng và ghi lỗi kết nối ở mức `warn`. Xem [quy ước Redis](../../docs/architecture/redis.md).

## Khởi động server

```ts
import { runServer } from '@repo/backend';
import { checkDatabase } from '@repo/backend/database';
import { createRedis } from '@repo/backend/redis';

const redis = createRedis(env, logger);

await runServer({
  service: SERVICE_NAME,
  port: env.PORT,
  logger,
  start: async () => {
    await checkDatabase(db);
    await redis.connect();
  },
  app: () => createApp({ env, db, logger, redis }),
  stop: async () => {
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});
```

- `checkDatabase(db)` chạy `select 1`. `runServer` gọi `start` trước khi listen. Nếu `start` lỗi hoặc vượt 30 giây, server ghi log `fatal`, thử dọn tài nguyên rồi thoát mã 1.
- Với `unhandledRejection` hoặc `uncaughtException`, server ghi log `fatal` rồi thoát mã 1.
- Với `SIGTERM` hoặc `SIGINT`, server ngừng nhận kết nối, chờ request đang xử lý rồi gọi `stop`. Sau 10 giây, timer báo lỗi shutdown nếu tiến trình còn chạy. Khi thoát, server chờ logger flush tối đa một giây.

## Gọi dịch vụ khác

```ts
import { createServiceClient, ServiceCallException } from '@repo/backend';

const payment = createServiceClient({
  baseUrl: env.PAYMENT_URL, // ví dụ http://payment:3001/api/v1
  headers: { 'x-api-key': env.PAYMENT_API_KEY },
  timeoutMs: 5000, // mặc định
});

try {
  const result = await payment(paymentSchema, {
    method: 'POST',
    url: '/payments',
    data: body,
    requestId: String(req.id), // để log hai dịch vụ cùng id
  });
} catch (err) {
  if (err instanceof ServiceCallException && err.body.code === 'PAYMENT.SEAT_TAKEN') {
    throw new SeatTakenException({ cause: err });
  }
  throw err;
}
```

- Tham số thứ hai là cấu hình request của axios (`method`, `url`, `params`, `data`, `headers`…), thêm `requestId`.
- Kết quả là `data` trong envelope thành công, đã kiểm tra bằng `schema`, đúng kiểu. Endpoint không trả dữ liệu thì truyền `z.null()`.
- Lỗi luôn được ném, không trả về:

| Trường hợp | Exception | Status nếu không bắt |
| --- | --- | --- |
| Dịch vụ kia trả envelope lỗi | `ServiceCallException`, có `status` và `body` (`code`, `message`, `errors`) | 503 |
| Quá `timeoutMs` | `GatewayTimeoutException` | 504 |
| Không kết nối được, trả HTML (ví dụ 502 của proxy), sai envelope hoặc `data` sai schema | `ServiceUnavailableException` | 503 |

Chỉ bắt những mã cần xử lý riêng, còn lại để error handler trả 503.

## Database

```ts
import { createDb } from '@repo/backend/database';

const db = createDb('api', env); // env cần DATABASE_URL, DB_STATEMENT_TIMEOUT_MS
```

`createDb(schema, env)` tạo Knex với `searchPath` là schema của dịch vụ, pool 0–10 kết nối và đặt `statement_timeout` cho mỗi kết nối. Cột Postgres `date` được đọc dưới dạng chuỗi `YYYY-MM-DD`, giữ nguyên ngày theo dữ liệu đã lưu. Mỗi dịch vụ chỉ dùng schema của mình.

`runDatabaseCommand` chạy lệnh database cho `src/db/cli.ts` của mỗi app:

```ts
import { createDb, runDatabaseCommand } from '@repo/backend/database';
import { DB_SCHEMA, loadEnv } from '@/config';

await runDatabaseCommand(DB_SCHEMA, import.meta.dirname, () => createDb(DB_SCHEMA, loadEnv()));
```

| Lệnh | Việc |
| --- | --- |
| `migrate` | Tạo schema nếu chưa có, chạy migration trong `migrations/` |
| `rollback` | Lùi lô migration gần nhất |
| `seed` | Chạy file trong `seeds/` (nếu có thư mục) |
| `setup` | `migrate` rồi `seed` |

- Migration và seed đọc từ `<thư mục cli>/migrations` và `/seeds`, chấp nhận `.ts` (dev) và `.js` (image). Tên lưu trong bảng lịch sử bỏ đuôi file, nên chạy bằng `tsx` và bằng image dùng chung một lịch sử.
- Đặt tên migration `YYYYMMDDHHMMSS_<việc>.ts`, ví dụ `20261129000000_create_users.ts`. Bảng lịch sử nằm trong schema của dịch vụ.
- Image chỉ chạy `migrate` khi khởi động. Seed chỉ dùng cho local và demo.
- `migrate` không báo lỗi khi bảng lịch sử có migration mà thư mục không có file (`disableMigrationsListValidation`). Nhờ vậy image của version cũ vẫn khởi động được trên database đã chạy migration mới, và production rollback được. Đổi lại, migration phải tương thích ngược: thêm bảng hoặc cột trước, bỏ cột cũ ở lần release sau. `rollback` vẫn kiểm đủ file.

## Phụ thuộc

- Được phép import `@repo/contracts`. `@repo/contracts` không bao giờ import package này, vì web cũng dùng contracts.
- Không import code trong `apps/`.
- Sửa package này thì CI kiểm tra lại cả ba backend.

## Kiểm tra

Trong thư mục package: `npm run lint`, `npm run typecheck`, `npm test` (Vitest). Test của service client dựng một HTTP server thật trên cổng ngẫu nhiên, không cần mạng ngoài.
