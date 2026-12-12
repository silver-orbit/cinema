# Quy ước nhánh

| Nhánh | Vai trò | Tạo từ | Merge vào |
| --- | --- | --- | --- |
| `main` | Release, thường nhận thay đổi từ `develop` | | |
| `develop` | Nhánh mặc định để gom thay đổi trong sprint và deploy staging | | |
| `<type>/<issue>/<summary>` | Mỗi issue có một nhánh | `develop` | `develop` (squash) |

Với sub-issue, dùng số của sub-issue. Chọn `<type>` theo [quy ước commit](commits.md), chẳng hạn `feat/21/seat-hold`, `ci/2/path-filter` và `chore/1/monorepo-layout`.

Mọi thay đổi vào `main` và `develop` đều đi qua PR theo [ruleset](rulesets.md).

## Quy trình

```text
<type>/<issue>/<summary> --PR, squash--> develop --PR, merge commit--> main --Release--> vX.Y.Z --Production--> production
                                            |
                                            +--> staging (auto deploy)
```

1. Cập nhật `develop` rồi tạo nhánh làm việc từ đó.
2. Mở PR vào `develop` và dùng **squash merge**. Commit trên `develop` lấy tiêu đề của PR.
3. Merge vào `develop` chạy workflow `staging` để tự deploy staging.
4. Cuối sprint, mở PR từ `develop` vào `main` và dùng **merge commit** để giữ lịch sử commit khi release.
5. Chạy workflow Release trên `main` để tạo version `vX.Y.Z` từ image đang chạy trên staging, rồi chạy workflow Production với version đó. Xem [Deploy](../workflows/deploy.md#release).

Vì `develop` là nhánh mặc định, GitHub tự đóng issue khi merge PR có `Closes #N` vào nhánh này.

## Hotfix

Hotfix đi như mọi thay đổi, vì Release chỉ gắn tag cho image đã chạy trên staging:

1. Tạo nhánh `fix/<issue>/<summary>` từ `develop`, mở PR vào `develop`. Staging tự deploy bản sửa.
2. Mở PR từ `develop` vào `main` (merge commit).
3. Chạy Release với `patch`, rồi Production với version mới.

Bản hotfix mang theo mọi thứ đã merge vào `develop`. Vì vậy chỉ merge vào `develop` những tính năng đã xong.

CI chỉ chấp nhận PR vào `main` từ `develop`.
