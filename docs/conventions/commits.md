# Quy ước commit

Nên dùng Conventional Commits khi viết commit message. Viết commit message bằng tiếng Anh.

```text
<type>(<scope>): <summary>
```

```text
feat(api): add seat hold endpoint
fix(web): fix refresh token retry
ci: run tests only for changed apps
docs: describe release flow
```

## Type

| Type | Dùng khi |
| --- | --- |
| `feat` | Thêm tính năng cho người dùng hoặc API |
| `fix` | Sửa lỗi |
| `refactor` | Sắp xếp lại code, giữ nguyên cách chương trình hoạt động |
| `test` | Chỉ thêm hoặc sửa test |
| `docs` | Chỉ sửa tài liệu |
| `ci` | Sửa GitHub Actions hoặc quy trình triển khai |
| `chore` | Bảo trì, chỉnh cấu hình hoặc cập nhật gói phụ thuộc |
| `build` | Chỉnh quy trình build, Dockerfile hoặc cách đóng gói |
| `revert` | Hoàn tác một commit trước đó |

## Scope

Có thể dùng tên Component viết thường làm scope, ví dụ `booking` hoặc `movie`. Bỏ scope nếu thay đổi dùng chung cho nhiều phần.

## Breaking change

```text
feat(api)!: rename order status

BREAKING CHANGE: status `pending_payment` is now `pending`.
```

## Kiểm tra định dạng

Commit message trên nhánh làm việc là quy ước tự nguyện. CI kiểm tra [định dạng tiêu đề PR](pull-requests.md#tiêu-đề) bằng commitlint. Khi squash merge vào `develop`, GitHub mặc định lấy tiêu đề PR làm dòng đầu của commit.
