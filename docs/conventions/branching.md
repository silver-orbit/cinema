# Quy ước nhánh

| Nhánh | Vai trò | Tạo từ | Merge vào |
| --- | --- | --- | --- |
| `main` | Phát hành, thường nhận thay đổi từ `develop` | | |
| `develop` | Nhánh mặc định để gom thay đổi trong sprint và deploy staging | | |
| `<type>/<issue>/<summary>` | Mỗi issue có một nhánh | `develop` | `develop` (squash) |

Với sub-issue, dùng số của sub-issue. Chọn `<type>` theo [quy ước commit](commits.md), chẳng hạn `feat/21/seat-hold`, `ci/2/path-filter` và `chore/1/monorepo-layout`.

Mọi thay đổi vào `main` và `develop` đều đi qua PR theo [ruleset](rulesets.md).

## Quy trình

```text
<type>/<issue>/<summary> --PR, squash--> develop --PR, merge commit--> main --chạy tay--> production
                                            |
                                            +--> staging (tự động triển khai)
```

1. Cập nhật `develop` rồi tạo nhánh làm việc từ đó.
2. Mở PR vào `develop` và dùng **squash merge**. Commit trên `develop` lấy tiêu đề của PR.
3. Merge vào `develop` chạy workflow `staging` để tự deploy staging.
4. Cuối sprint, mở PR từ `develop` vào `main` và dùng **merge commit** để giữ lịch sử commit khi phát hành.
5. Deploy production bằng workflow chạy tay: tạo tag `vX.Y.Z` và dùng lại image đã chạy trên staging (workflow sẽ có từ Sprint 1).

Vì `develop` là nhánh mặc định, GitHub tự đóng issue khi merge PR có `Closes #N` vào nhánh này.

## Hotfix

Khi cần sửa lỗi gấp trên production, tạo nhánh `fix/<issue>/<summary>` từ `main` rồi mở PR vào `main`. Sau khi merge PR, phát hành bản vá rồi merge `main` về `develop`.

CI chỉ chấp nhận PR vào `main` từ `develop` hoặc `fix/*`.
