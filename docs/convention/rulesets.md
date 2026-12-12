# GitHub Rulesets

Ruleset trên GitHub dùng để thực thi [quy ước nhánh](branching.md). Kiểm tra cấu hình đang dùng trong **Settings > Rules > Rulesets**. Các bảng dưới đây ghi lại cấu hình để tiện cài lại.

## Cài đặt repo (Settings > General)

| Cài đặt | Giá trị |
| --- | --- |
| Default branch | `develop` |
| Allow squash merging | Bật, dùng tiêu đề PR |
| Allow merge commits | Bật, dùng tiêu đề PR |
| Allow rebase merging | Tắt |
| Automatically delete head branches | Bật |

Bật cả squash merge và merge commit cho repo. Ruleset của từng nhánh sẽ quyết định dùng cách nào.

## `develop`

| Cài đặt | Giá trị | Ghi chú |
| --- | --- | --- |
| Restrict deletions | Bật | |
| Block force pushes | Bật | |
| Require pull request | Bật | |
| Required approvals | 1 | Cần ít nhất một người approve PR |
| Dismiss stale approvals on new push | Bật | |
| Require conversation resolution | Bật | |
| Allowed merge methods | Squash | Gom thay đổi của mỗi issue thành một commit trên `develop` |
| Required status check | `ci` | Job tổng hợp trong `ci.yml`. Có thể thêm job mà vẫn dùng check này |
| Require branches to be up to date | Tắt | Giảm số lần phải cập nhật nhánh làm việc |

## `main`

Dùng chung cấu hình với `develop` và chọn **merge commit** cho PR vào `main`.

| Cài đặt | Giá trị | Ghi chú |
| --- | --- | --- |
| Allowed merge methods | Merge commit | PR release giữ lịch sử commit của `develop` |

CI chỉ chấp nhận PR vào `main` từ `develop`. Hotfix cũng đi qua `develop`, xem [quy ước nhánh](branching.md#hotfix).

## Tag `v*`

| Cài đặt | Giá trị | Ghi chú |
| --- | --- | --- |
| Restrict updates | Bật | Giữ tag release ở commit ban đầu |
| Restrict deletions | Bật | |

## Ngoại lệ

Khi làm một mình hoặc thiếu người review, quản trị viên repo có thể dùng quyền bypass **qua pull request**. Bỏ ngoại lệ này khi đã có đủ người review PR thường xuyên.
