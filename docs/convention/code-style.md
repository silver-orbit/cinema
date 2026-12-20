# Quy ước viết code

Format do Prettier lo, lỗi thường gặp do ESLint bắt. File này ghi những quy ước công cụ chưa tự kiểm tra hết.

## Tên file

- Tên file viết `kebab-case`: `page-loading.tsx`, `query-client.ts`.
- Trong một module backend, tên file theo vai trò, có tiền tố là tên module (`users.service.ts`). File chứa một class thì tên file là tên class viết kebab-case (`AccessTokenService` → `access-token.service.ts`, `AdminUsersController` → `admin-users.controller.ts`, `SignInMethodsReader` → `sign-in-methods.reader.ts`). File route đi theo controller (`admin-users.routes.ts`).
- Đặt port liên module cạnh service sử dụng hoặc trong `<resource>.ports.ts` nếu có nhiều port liên quan. Trong cùng module, service nhận repository trực tiếp qua constructor.
- Class có phụ thuộc hoặc giữ cấu hình mang hậu tố theo vai trò (`Controller`, `Service`, `Repository`). Mapper và helper thuần viết bằng hàm.
- Trong file có class, đặt import, kiểu và hằng trước class. Đặt helper nội bộ phía sau và khai báo bằng `function`.

Xem [kiến trúc backend](../architecture/backend.md) để biết trách nhiệm của từng lớp và cách nối phụ thuộc.

## Module backend

- Factory `createXModule` trả những thành phần độc lập và hàm `wire(deps: XModuleDeps): XModule`. Đặt type và factory trong `x.module.ts`. Xem [cách nối module](../architecture/backend.md#làm-việc-giữa-các-module).
- Mã lỗi của resource lấy từ khóa của bảng HTTP status `as const`. Giữ `cause` khi chuyển lỗi constraint thành exception của module. Mã lạ đi tiếp đến middleware lỗi chung.
- Dùng `LockMode` từ `@/common/lock-mode` cho tham số chọn khóa. Các hàm bắt buộc transaction nhận repository đã gắn transaction hoặc nhận `trx` đầu tiên nếu là port đơn thao tác.

## Giá trị cố định

Giá trị mang nghĩa (vai trò, trạng thái, phạm vi, lý do thu hồi…) khai báo một lần bằng hằng `as const` kèm kiểu có tên, rồi dùng kiểu đó ở mọi nơi. Không viết union tay (`'active' | 'banned'`) hay chuỗi rời không có kiểu:

```ts
export const USER_STATUSES = ['active', 'banned'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
```

Vị trí đặt hằng trong module xem [kiến trúc backend](../architecture/backend.md#cấu-trúc-module). Chỉ đưa vào `@repo/contracts` khi web cũng phải chạy logic với nó (như `ROLES`, `PERMISSIONS`, `can()`).

## Đặt tên kiểu

| Hậu tố | Dùng cho | Ví dụ |
| --- | --- | --- |
| *(không hậu tố)* | Entity | `User`, `AuthSession` |
| `…Input` | Đầu vào của use case trong `services/` | `LoginInput` |
| `New…`, `…Params` | Tham số thêm bản ghi hoặc truy vấn của repository trong `model/` | `NewSession`, `ListUsersParams` |
| `…Result` | Kết quả của use case trong `services/` khi không phải entity | `SignInResult` |
| `Row` | Một dòng DB, chỉ nằm trong repository | `UserRow` |
| `Body`, `Query` | DTO request | `LoginBody`, `ListUsersQuery` |
| `Dto`, `Response` | DTO response, envelope | `UserAdminDto`, `UserAdminResponse` |

## Đặt tên trong DTO

| Vai trò | Tên schema | Kiểu | Ví dụ |
| --- | --- | --- | --- |
| Body | `<action>BodySchema` | `<Action>Body` | `loginBodySchema` → `LoginBody` |
| Query | `<action>QuerySchema` | `<Action>Query` | `listUsersQuerySchema` → `ListUsersQuery` |
| Params | Dùng chung ở `common/requests` | | `idParamsSchema` |
| Dữ liệu trả về | `<name>DtoSchema` | `<Name>Dto` | `userAdminDtoSchema` → `UserAdminDto` |
| Envelope | `<name>ResponseSchema` | `<Name>Response` | `userResponseSchema = successResponseSchema(userDtoSchema, 'UserResponse')` → `UserResponse` |

`Response` chỉ dùng cho envelope; dữ liệu bên trong gọi là `Dto`.

Xem [DTO của users](../../apps/api/src/modules/users/http/users.dto.ts) làm mẫu.

## `index.ts` chỉ để re-export

`index.ts` của một thư mục chỉ chứa `export … from '…'` hoặc `export * from '…'`. Hằng số, hàm và component đặt trong file riêng rồi re-export:

```ts
// config/index.ts
export { SERVICE_NAME, DB_SCHEMA } from './constants';
export { loadEnv, type Env } from './env';
```

Nhờ vậy, nhìn tên file là biết code nằm ở đâu, và import từ thư mục không kéo theo side effect. ESLint báo lỗi `no-restricted-syntax` khi `index.ts` có code khác.

## Import

- Trong cùng một module (hoặc cùng một thư mục như `config/`, `common/http/`), import bằng đường dẫn tương đối: `./users.dto`, `../model/users.model`.
- Khác module hoặc khác thư mục cấp cao thì import qua alias `@/` (trỏ tới `src/`): `import { loadEnv } from '@/config'`, `@/modules/users`. Package trong `packages/` không có alias nên dùng đường dẫn tương đối.
- Không ghi đuôi file (`.ts`, `.js`) trong import.
- Code dùng chung giữa các app import từ package: `@repo/backend`, `@repo/contracts`.
- Import một thư mục qua `index.ts` của nó: `@/common/middlewares`, `@/modules/users`, không trỏ vào file bên trong. Module khác chỉ dùng những gì `index.ts` của module export.
- Test và seed có thể import file bên trong module để kiểm hoặc dùng phần nội bộ. Dùng `@/openapi/zod` khi cần schema có `.openapi()`. Chỗ nào import thẳng để tránh vòng import (index của A kéo B, B lại cần A) thì ghi comment một dòng ngay trên import.

## Comment

Viết comment bằng tiếng Anh. Giải thích lý do khó thấy từ code, chẳng hạn thứ tự khóa hay một ràng buộc bảo mật.

## Dịch vụ có một domain

Payment và Notification đặt ba tầng `http/`, `services/`, `model/` trực tiếp trong `src/`. Nối dependency trong `app.module.ts`. Client HTTP tích hợp của Core đặt tại `src/clients/`, port đặt ở module sử dụng. Chỉ dùng `index.ts` cho re-export.
