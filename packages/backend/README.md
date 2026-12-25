# @repo/backend

Phần hạ tầng và hợp đồng nội bộ dùng chung cho các backend (`api`, `payment`, `notification`, `ai`): logger, exception, middleware lỗi và rate limit, client cùng schema hợp đồng gọi giữa các dịch vụ, kết nối Knex và lệnh migrate/seed. Code nghiệp vụ riêng của từng dịch vụ không nằm ở đây.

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
- App dùng `@repo/backend/redis` khai báo thêm `redis` và `rate-limit-redis` trong `dependencies` của app.
- `pino-pretty` để ở `devDependencies` của app, chỉ dùng khi `NODE_ENV=development`.

Có ba đường import:

| Import | Nội dung |
| --- | --- |
| `@repo/backend` | Logger, exception, middleware, service client, `runServer` |
| `@repo/backend/database` | `createDb`, `checkDatabase`, `runDatabaseCommand` (tách riêng để code không dùng database không kéo Knex vào) |
| `@repo/backend/redis` | `createRedis`, kiểu `RedisClient` và `redisRateLimitStore` |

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
| `readBearerToken(req)` | Đọc JWT từ header Bearer, chấp nhận scheme không phân biệt hoa thường, trả `undefined` nếu thiếu hoặc sai định dạng |
| `clientIpKey(req)` | Tạo khóa theo IP, gom các địa chỉ trong cùng dải IPv6 /56 |
| `notFoundHandler` | Route không tồn tại → `404 NOT_FOUND` |
| `createRateLimit({ name?, limit, windowMs?, key?, store? })` | Giới hạn số request trong một cửa sổ thời gian. Xem [Rate limit](#rate-limit) |

Lỗi Postgres được ánh xạ sang response HTTP theo SQLSTATE. Response dùng thông báo chung, còn mã lỗi và thông tin ràng buộc được ghi vào log của server.

| SQLSTATE | HTTP |
| --- | --- |
| `23505`, `23503` | 409 |
| `23514`, `23502` | 422 |
| `22P02` | 400 |

## Rate limit

`createRateLimit` đếm request theo cửa sổ cố định. Mặc định mỗi cửa sổ dài một phút và khóa là IP từ `clientIpKey(req)`. Vượt giới hạn trả `429 TOO_MANY_REQUESTS` kèm `Retry-After` và header `RateLimit`.

```ts
import { createRateLimit } from '@repo/backend';
import { redisRateLimitStore } from '@repo/backend/redis';

const store = redisRateLimitStore(redis, 'api', logger);
const reportLimit = createRateLimit({ name: 'report-read', limit: 20, store });
router.get('/reports', reportLimit, listReports);
```

- Có `store`, mọi instance dùng cùng prefix, tên limit và khóa sẽ cộng vào cùng bộ đếm Redis. Ví dụ trên dùng key `api:rl:report-read:<key>`. Đặt tên riêng cho các limit cần đếm độc lập. Tên mặc định là `global`.
- Redis lỗi thì `passOnStoreError` cho request đi tiếp và ghi log `warn` kèm tên limit. Store thử nạp lại script nếu lần khởi tạo trước bị lỗi.
- Không truyền `store` thì mỗi middleware có bộ đếm trong bộ nhớ. API dùng cách này cho giới hạn toàn cục và có thể dùng trong test.
- Trong API, truyền middleware theo route qua `rateLimit: [reportLimit]`. Middleware chạy sau `authenticate` và `authorize`, trước khi parse bằng Zod. Nếu cần đếm theo người dùng, có thể lấy khóa từ `req.auth` trên route bảo vệ. Nếu ghép IP với khóa khác, lấy phần IP bằng `clientIpKey(req)`.

### `trust proxy`

Trên Render, request đi qua load balancer. App phải đặt `app.set('trust proxy', env.TRUST_PROXY)` với `TRUST_PROXY=1` thì `req.ip` mới là IP người dùng. Để `0` thì mọi người có chung IP của load balancer và hết lượt cùng lúc; đặt lớn hơn số proxy thật thì client tự ghi `X-Forwarded-For` để đổi IP.

## Redis

Import từ `@repo/backend/redis`. `createRedis(env, logger)` dùng `REDIS_URL` và trả về client để app quản lý vòng đời kết nối. Client tự kết nối lại khi mất mạng và ghi lỗi kết nối ở mức `warn`. Xem [quy ước Redis](../../docs/architecture/redis.md).

Client chờ tối đa 5 giây cho các lệnh thông thường, kể cả khi đã gửi lệnh và đang chờ phản hồi. Nếu hết hạn sau khi gửi, Redis có thể đã thực hiện lệnh. Khi gặp lỗi này, tránh tự gửi lại thao tác như xác minh OTP vì thao tác đó có thể đã dùng mã hoặc tăng số lần nhập sai.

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
  app: () => createApp({ config, db, logger }),
  stop: async () => {
    await Promise.all([redis.isOpen ? redis.close() : undefined, db.destroy()]);
  },
});
```

- `checkDatabase(db)` chạy `select 1`. `runServer` gọi `start` trước khi listen. Nếu `start` lỗi hoặc vượt 30 giây, server ghi log `fatal`, thử dọn tài nguyên rồi thoát mã 1.
- Với `unhandledRejection` hoặc `uncaughtException`, server ghi log `fatal` rồi thoát mã 1.
- Với `SIGTERM` hoặc `SIGINT`, server ngừng nhận kết nối, chờ request đang xử lý rồi gọi `stop`. Sau 10 giây, timer báo lỗi shutdown nếu tiến trình còn chạy. Khi thoát, server chờ logger flush tối đa một giây.

## Token giữa các dịch vụ

Từ thư mục gốc, chạy `npm run keys:service` để tạo cặp khóa Ed25519. Lệnh in khóa riêng `private` theo định dạng PKCS#8 DER và khóa công khai `public` theo SPKI DER, cả hai đều mã hóa base64. Mỗi dịch vụ ký token dùng một cặp khóa riêng cho từng môi trường. Giữ khóa riêng ở dịch vụ phát hành và đặt khóa công khai tương ứng ở dịch vụ nhận.

Ví dụ ký token cho một yêu cầu từ API đến notification.

```ts
import { createServiceTokenSigner, importServicePrivateKey } from '@repo/backend';

const sign = createServiceTokenSigner('api', importServicePrivateKey(env.SERVICE_PRIVATE_KEY));
const token = await sign('notification', 'emails:send');
const headers = { Authorization: `Bearer ${token}` };
```

Ở notification, gắn guard trước handler gửi email.

```ts
import { importServicePublicKey, requireServiceToken } from '@repo/backend';

app.post(
  '/api/v1/internal/emails',
  requireServiceToken({
    audience: 'notification',
    scope: 'emails:send',
    trustedKeys: { api: importServicePublicKey(env.API_SERVICE_PUBLIC_KEY) },
  }),
  sendEmail,
);
```

Token có thời hạn 60 giây kể từ `iat`. Verifier chấp nhận `iat` tối đa 5 giây trong tương lai và `exp` tối đa 5 giây trong quá khứ để bù lệch đồng hồ giữa hai máy. Thời hạn `exp - iat` phải lớn hơn 0 và tối đa 60 giây. Token thiếu hoặc không hợp lệ trả `401 UNAUTHORIZED` kèm `WWW-Authenticate: Bearer` qua middleware xử lý lỗi chung.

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
    url: '/internal/payments',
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

`createPaymentBodySchema` dùng `expiresAt` cho hạn mở checkout và `providerExpiresAt` cho hạn cổng. Trường thứ hai có thể bỏ qua để dùng cùng hạn hoặc đặt muộn hơn tối đa 60 giây.

`createPaymentDtoSchema` hỗ trợ `checkoutExpiresAt` tùy chọn theo ISO UTC. Khi có trường này, Core kiểm tra thêm hạn hiệu lực của link trước khi trả URL cho Web.

Hợp đồng dữ liệu giữa hai backend (ví dụ `EMAIL_TEMPLATES`, `sendEmailBodySchema`, `sendEmailDtoSchema` cho `POST /api/v1/internal/emails` của `notification`; và `createPaymentBodySchema`, `createPaymentDtoSchema`, `PAYMENT_ERROR_CODE` cho `POST /api/v1/internal/payments` của `payment` với scope `payments:create`) đặt trong package này để cả bên gọi lẫn bên nhận cùng import, không khai báo lặp ở từng app.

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
| `reset` | Xóa schema của service rồi chạy như `setup`. Chỉ chạy với database trên máy và ngoài production |
| `reset-check` | Chỉ kiểm tra có được phép `reset` không. `npm run db:reset` ở gốc kiểm tra mọi service trước khi xóa |

- Migration và seed đọc từ `<thư mục cli>/migrations` và `/seeds`, chấp nhận `.ts` (dev) và `.js` (image). Tên lưu trong bảng lịch sử bỏ đuôi file, nên chạy bằng `tsx` và bằng image dùng chung một lịch sử.
- Đặt tên migration `YYYYMMDDHHMMSS_<việc>.ts`, ví dụ `20261129000000_create_users.ts`. Bảng lịch sử nằm trong schema của dịch vụ.
- Image chỉ chạy `migrate` khi khởi động. Seed chỉ dùng cho local và demo.
- `migrate` không báo lỗi khi bảng lịch sử có migration mà thư mục không có file (`disableMigrationsListValidation`). Nhờ vậy image của version cũ vẫn khởi động được trên database đã chạy migration mới, và production rollback được. Đổi lại, migration phải tương thích ngược: thêm bảng hoặc cột trước, bỏ cột cũ ở lần release sau. `rollback` vẫn kiểm đủ file.

## Phụ thuộc

- Được phép import `@repo/contracts`. `@repo/contracts` không bao giờ import package này, vì web cũng dùng contracts.
- Không import code trong `apps/`.
- Sửa package này thì CI kiểm tra lại mọi backend.

## Kiểm tra

Trong thư mục package: `npm run lint`, `npm run typecheck`, `npm test` (Vitest). Unit test HTTP dùng cổng ngẫu nhiên. Chạy `npm run test:int` để kiểm tra store Redis qua `TEST_REDIS_URL` (mặc định `redis://localhost:6379`, có trong `npm run docker:infra`).

## Scheduler

`@repo/backend/jobs` xuất `startScheduler(jobs, logger)`, kiểu `JobDefinition` gồm name, intervalMs, run và kiểu `Scheduler` với stop(). Mỗi tên job phải duy nhất. Mỗi chu kỳ chỉ chạy nếu lượt trước đã kết thúc. Scheduler ghi log lỗi và tiếp tục ở chu kỳ sau. Gọi `await scheduler.stop()` trước khi đóng kết nối để chờ các lượt đang chạy. Cơ chế này chỉ ngăn chạy chồng trong cùng process. Từng ứng dụng tự xử lý đồng thời giữa nhiều instance bằng khóa DB.

## Entry cho dịch vụ nội bộ

- `@repo/backend/env` cung cấp schema DB, public key của API và hàm parse env. CLI migrate chỉ cần phần DB.
- `@repo/backend/internal-http` mount endpoint theo khai báo method, path và scope. `API_PREFIX` là `/api/v1`. Đặt `/internal` hoặc `/mock` trong `route.path`, ví dụ `/internal/payments`. `@repo/backend/openapi` dùng cùng khai báo để sinh spec trong môi trường development và CI.
- `@repo/backend/test-database` chỉ dành cho Vitest. `databaseTests(service, root)` nhận tên app và đường dẫn tuyệt đối tới thư mục app, cung cấp `testDatabase()` và `useTestDb()`. Mỗi file dùng schema ngẫu nhiên và dọn schema khi kết thúc.
- Contract thanh toán giữ status và DTO liên dịch vụ. Danh sách provider do Payment quản lý.

## Thanh toán và phát vé

[Contract](../../docs/feature/ticket-delivery.md) và [fixture chung](test/booking.fixture.ts) dùng để kiểm tra dữ liệu giữa các dịch vụ. `signPaymentEvent` ký đúng bytes gửi qua HTTP bằng secret riêng cho Payment → Core.

- `reconciliationCaseSchema` mô tả hồ sơ đối soát nội bộ. `RECONCILIATION_CASE_STATUSES` gồm pending, resolved và dismissed. Trạng thái này độc lập với kết quả xác minh giao dịch và ACK của Core.
- [Payment events](src/payment-events.ts) xuất `paymentEventHeadersSchema`, `paymentEventSchema`, `paymentEventAckSchema`. Schema chỉ kiểm tra hình dạng. Bên nhận vẫn phải xác thực chữ ký trên raw body và kiểm tra thời gian, ID, quyền ghế.
- `outcome` của ACK thuộc `PAYMENT_EVENT_OUTCOMES`. `refund_pending` nghĩa là Core đã ghi nhận khoản tiền và sẽ hoàn đủ 100%, không cần đối soát. `LATE_PAYMENT_REASONS` là lý do hoàn, dùng chung cho `payment_events.reason` và [thư hoàn tiền](../../docs/feature/cancellation-refund.md#email-hoàn-tiền).
- `cancelPaymentBodySchema` và `cancelPaymentDtoSchema` mô tả `POST /internal/payments/cancel` với scope `payments:cancel`. `outcome` thuộc `PAYMENT_CANCEL_OUTCOMES`, `unknown` nghĩa là không được hủy đơn.
- `reconciliationCasesQuerySchema`, `closeReconciliationSchema` và `closeReconciliationBodySchema` dành cho `/internal/reconciliations`. Đọc bằng `payments:read`, đóng hồ sơ bằng `reconciliations:close`. Core tự thêm `resolvedBy` từ phiên đăng nhập. `RECONCILIATION_ERROR_HTTP_STATUS` gán 404 và 409 cho hai mã lỗi, dùng chung ở Core và Payment.
- `paymentAttemptsQuerySchema` và `paymentEventsQuerySchema` dành cho truy vấn nội bộ với scope `payments:read`. Bọc `paymentAttemptSchema` và `paymentEventHistorySchema` trong envelope phân trang. `transferNote` của mỗi lần thanh toán là nội dung chuyển khoản trên biên lai của khách, `null` khi chưa có mã.
- [Booking emails](src/booking-emails.ts) xuất `bookingTicketEmailSchema` và `bookingLookupOtpEmailSchema` cho trường data. Mỗi ghế xuất hiện một lần trên email, tối đa 8 vé và không trùng mã. Cả hai template đã được đăng ký trong `sendEmailBodySchema`.
